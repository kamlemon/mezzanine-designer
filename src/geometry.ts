export type PointM = { x: number; y: number }
export type Bounds = { minX: number; minY: number; maxX: number; maxY: number }
export type Section = { id: string; lengthM: number; depthM?: number; removed?: true }
export type StreetMode = "both" | "odd" | "even" | "continuous"
export type StreetSide = { mode?: StreetMode; id: string; name: string; side: 'left' | 'right'; odd: boolean; gapM: number; betweenM: number }
export type RackRow = { zoneIcon?: string; zoneColor?: string; id: string; name: string; xM: number; yM: number; depthM: number; angle: number; sections: Section[]; street?: StreetSide; parity?: 'odd' | 'even'; reverse?: true }

export const maxSectionsPerRow = 5000
export const mm = (value: number) => Math.round(value * 1000)
export const roundM = (value: number) => mm(value) / 1000
export const isMillimetre = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && roundM(value) === value
export const validDimension = (value: unknown): value is number =>
  isMillimetre(value) && value >= 0.001 && value <= 1_000_000

export function parseMetres(value: FormDataEntryValue | null) {
  const match = /^(-?)(\d+)(?:[,.](\d{1,3}))?$/.exec(String(value ?? '').trim())
  if (!match) return NaN
  const [, sign, whole, fraction = ''] = match
  const metres = (Number(whole) * 1000 + Number(fraction.padEnd(3, '0'))) / 1000
  return sign && metres ? -metres : metres
}

export function rowLength(row: RackRow) {
  return row.sections.reduce((sum, section) => sum + mm(section.lengthM), 0) / 1000
}

export function distributeSections(lengthM: number, count: number, existing: Section[], newId: () => string): Section[] {
  const mm = Math.round(lengthM * 1000)
  if (!validDimension(lengthM) || !Number.isInteger(count) || count < 1 || count > maxSectionsPerRow || mm < count) {
    throw new Error('Укажите от 1 до 5 000 секций. На каждую секцию должно приходиться минимум 0,001 м.')
  }
  const base = Math.floor(mm / count)
  const remainder = mm % count
  return Array.from({ length: count }, (_, i) => ({
    id: existing[i]?.id ?? newId(),
    lengthM: (base + (i < remainder ? 1 : 0)) / 1000,
    ...(existing[i]?.removed ? { removed: true as const } : {}),
  }))
}

export function rowPoint(row: Pick<RackRow, 'xM' | 'yM' | 'angle'>, along: number, across: number): PointM {
  if (row.angle === 0) return { x: row.xM + along, y: row.yM + across }
  if (row.angle === 90) return { x: row.xM - across, y: row.yM + along }
  const angle = row.angle * Math.PI / 180
  return { x: row.xM + along * Math.cos(angle) - across * Math.sin(angle), y: row.yM + along * Math.sin(angle) + across * Math.cos(angle) }
}

export function maxDepth(row: RackRow) {
  return row.sections.reduce((max, section) => Math.max(max, section.depthM ?? row.depthM), 0)
}

// Keep the face along the aisle fixed, including for the opposite side.
export function rowCorners(row: RackRow, from = 0, to = rowLength(row), depth = maxDepth(row)) {
  const base = row.street?.side === 'right' ? row.depthM - depth : 0
  return [rowPoint(row, from, base), rowPoint(row, to, base), rowPoint(row, to, base + depth), rowPoint(row, from, base + depth)]
}

export function boundsOf(points: PointM[]): Bounds {
  return {
    minX: Math.min(...points.map(p => p.x)), minY: Math.min(...points.map(p => p.y)),
    maxX: Math.max(...points.map(p => p.x)), maxY: Math.max(...points.map(p => p.y)),
  }
}

export const boundsOverlap = (a: Bounds, b: Bounds) =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY

export function rowWithin(row: RackRow, lengthM: number, widthM: number) {
  const bounds = boundsOf(rowCorners(row))
  const e = 1e-8
  return bounds.minX >= -e && bounds.minY >= -e && bounds.maxX <= lengthM + e && bounds.maxY <= widthM + e
}

export function hitRow(row: RackRow, point: PointM) {
  const dx = point.x - row.xM
  const dy = point.y - row.yM
  const angle = row.angle * Math.PI / 180
  const along = dx * Math.cos(angle) + dy * Math.sin(angle)
  const across = -dx * Math.sin(angle) + dy * Math.cos(angle)
  if (along < 0 || along > rowLength(row)) return undefined
  let end = 0
  const section = row.sections.find(section => {
    end = roundM(end + section.lengthM)
    return along <= end
  })
  const depth = section?.depthM ?? row.depthM
  const distance = row.street?.side === 'right' ? row.depthM - across : across
  return section?.removed || distance < 0 || distance > depth ? undefined : section
}

export function rectanglesOverlap(a: PointM[], b: PointM[]) {
  const axes = [a, b].flatMap(([start, next, , last]) => [
    { x: next.x - start.x, y: next.y - start.y },
    { x: last.x - start.x, y: last.y - start.y },
  ])
  return axes.every(axis => {
    const magnitude = Math.hypot(axis.x, axis.y)
    const project = (point: PointM) => (axis.x * point.x + axis.y * point.y) / magnitude
    const ap = a.map(project), bp = b.map(project)
    return Math.min(Math.max(...ap), Math.max(...bp)) - Math.max(Math.min(...ap), Math.min(...bp)) > 1e-8
  })
}

export function rowConflicts(rows: RackRow[], firstOnly = false) {
  const conflicts = new Set<string>()
  const entries = rows.flatMap(row => {
    const spans: { from: number; to: number; depth: number }[] = []
    let offset = 0
    for (const section of row.sections) {
      const end = roundM(offset + section.lengthM)
      if (!section.removed) {
        const previous = spans.at(-1)
        const depth = section.depthM ?? row.depthM
        if (previous?.to === offset && previous.depth === depth) previous.to = end
        else spans.push({ from: offset, to: end, depth })
      }
      offset = end
    }
    return spans.map(span => {
      const corners = rowCorners(row, span.from, span.to, span.depth)
      return { row, corners, bounds: boundsOf(corners) }
    })
  }).sort((a, b) => a.bounds.minX - b.bounds.minX)
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i]
    for (let j = i + 1; j < entries.length; j++) {
      const b = entries[j]
      if (b.bounds.minX >= a.bounds.maxX) break
      if (a.row.id === b.row.id || !boundsOverlap(a.bounds, b.bounds)) continue
      if (rectanglesOverlap(a.corners, b.corners)) {
        conflicts.add(a.row.id); conflicts.add(b.row.id)
        if (firstOnly) return conflicts
      }
    }
  }
  return conflicts
}

export type Guide = { axis: 'x' | 'y'; target: number; from: number; to: number }

export function placement(row: RackRow, otherRows: RackRow[], lengthM: number, widthM: number, tolerance: number, snap: boolean, movingRows = [row]) {
  const movingCorners = movingRows.flatMap(item => rowCorners(item))
  const bounds = boundsOf(movingCorners)
  const fixedCorners = otherRows.flatMap(item => rowCorners(item))
  const others = otherRows.map(item => boundsOf(rowCorners(item)))
  const targetsX = [0, lengthM, ...others.flatMap(b => [b.minX, b.maxX])]
  const targetsY = [0, widthM, ...others.flatMap(b => [b.minY, b.maxY])]
  function align(axis: Guide['axis'], edges: number[], targets: number[]) {
    let edge = edges[0], target = targets[0], best = Infinity
    for (const candidate of edges) for (const guide of targets) {
      if (Math.abs(guide - candidate) < best) {
        best = Math.abs(guide - candidate); edge = candidate; target = guide
      }
    }
    const offset = snap && best <= tolerance ? target - edge : 0
    const guide = { axis, target, from: edge + offset, to: target }
    return { offset, guide }
  }
  if (snap) {
    const fixed = [...fixedCorners, { x: 0, y: 0 }, { x: lengthM, y: 0 }, { x: 0, y: widthM }, { x: lengthM, y: widthM }]
    let closest = tolerance
    let corner: { from: PointM; to: PointM } | undefined
    for (const from of movingCorners) for (const to of fixed) {
      const distance = Math.hypot(to.x - from.x, to.y - from.y)
      if (distance < closest) { corner = { from, to }; closest = distance }
    }
    if (corner) {
      const { from, to } = corner
      const guides: Guide[] = [{ axis: 'x', target: to.x, from: to.x, to: to.x }, { axis: 'y', target: to.y, from: to.y, to: to.y }]
      return { row: { ...row, xM: roundM(row.xM + to.x - from.x), yM: roundM(row.yM + to.y - from.y) }, guides }
    }
  }
  const x = align('x', [bounds.minX, bounds.maxX], targetsX)
  const y = align('y', [bounds.minY, bounds.maxY], targetsY)
  return { row: { ...row, xM: roundM(row.xM + x.offset), yM: roundM(row.yM + y.offset) }, guides: [x.guide, y.guide] }
}

export function wallOffset(row: RackRow, wall: 'left' | 'right' | 'bottom' | 'top', offset: number, lengthM: number, widthM: number): RackRow {
  const b = boundsOf(rowCorners(row))
  const dx = wall === 'left' ? offset - b.minX : wall === 'right' ? lengthM - offset - b.maxX : 0
  const dy = wall === 'bottom' ? offset - b.minY : wall === 'top' ? widthM - offset - b.maxY : 0
  // Round toward the floor interior so a fractional rotated extent cannot cross the wall.
  const inside = (value: number, end: boolean) => (end ? Math.floor(value * 1000 + 1e-7) : Math.ceil(value * 1000 - 1e-7)) / 1000
  return { ...row, xM: dx ? inside(row.xM + dx, wall === 'right') : row.xM, yM: dy ? inside(row.yM + dy, wall === 'top') : row.yM }
}

export type RowRectangle = { xM: number; yM: number; lengthM: number; depthM: number; angle: number }

export function rectangleFromCorners(start: PointM, end: PointM): RowRectangle | undefined {
  const width = roundM(Math.abs(end.x - start.x)), height = roundM(Math.abs(end.y - start.y))
  if (!width || !height) return undefined
  const bottom = roundM(Math.min(start.y, end.y))
  if (height > width) {
    return { xM: roundM(Math.max(start.x, end.x)), yM: bottom, lengthM: height, depthM: width, angle: 90 }
  }
  return { xM: roundM(Math.min(start.x, end.x)), yM: bottom, lengthM: width, depthM: height, angle: 0 }
}

export function streetLimit(mode: StreetMode) {
  return mode === 'even' ? 499 : mode === 'odd' ? 500 : 999
}

export function sectionNumber(row: RackRow, index: number) {
  const ordered = row.reverse ? row.sections.length - 1 - index : index
  if (row.street?.mode === "continuous") return ordered + 1
  return row.street || row.parity ? ordered * 2 + ((row.street ? row.street.odd : row.parity === 'odd') ? 1 : 2) : ordered + 1
}

export function streetNumber(name: string) {
  const match = name.match(/\d+/)
  const value = Number(match?.[0])
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

export function groupStreets(rows: RackRow[]) {
  const groups = new Map<string, RackRow[]>()
  for (const row of rows) {
    if (!row.street) continue
    const group = groups.get(row.street.id)
    if (group) group.push(row)
    else groups.set(row.street.id, [row])
  }
  return groups
}

// Assign the extra millimetre to the right so both faces stay on the grid.
function leftGapMm(gapM: number) {
  return Math.floor(mm(gapM) / 2)
}

function offsetPoint(row: Pick<RackRow, 'angle' | 'xM' | 'yM'>, offsetMm: number) {
  if (row.angle === 90) return { x: (mm(row.xM) - offsetMm) / 1000, y: row.yM }
  if (row.angle === 0) return { x: row.xM, y: (mm(row.yM) + offsetMm) / 1000 }
  return rowPoint(row, 0, offsetMm / 1000)
}

export function streetAxis(rows: RackRow[]) {
  const row = rows.find(row => row.street?.side === 'left')
  if (!row?.street) return undefined
  const single = rows.length === 1
  const left = single ? 0 : leftGapMm(row.street.gapM)
  const start = single ? { x: row.xM, y: row.yM } : offsetPoint(row, -left)
  return {
    start,
    end: rowPoint(row, Math.max(...rows.map(rowLength)), -left / 1000),
    angle: row.angle,
    leftExtent: (left + mm(maxDepth(row))) / 1000,
    rightExtent: single ? 0 : (mm(row.street.gapM) - left + mm(maxDepth(rows.find(item => item !== row)!))) / 1000,
  }
}

export function createStreet(input: {
  id: string; name: string; xM: number; yM: number; angle: number
  mode?: StreetMode; rectangleM?: number; count: number; unitM: number; depthM: number; evenDepthM?: number; gapM: number; betweenM: number; oddOnLeft: boolean; reverse?: boolean
}, newId: () => string): RackRow[] {
  if (input.mode && input.mode !== 'both') {
    const { id, name, xM, yM, angle, depthM, mode } = input
    return [{ id: newId(), name, xM, yM, angle, depthM, ...(input.reverse ? { reverse: true as const } : {}),
      sections: distributeSections(input.rectangleM ?? mm(input.unitM) * input.count / 1000, input.count, [], newId),
      street: { id, name, mode, side: 'left', odd: mode === 'odd', gapM: 0, betweenM: input.betweenM } }]
  }
  return (['left', 'right'] as const).map(side => {
    const odd = (side === 'left') === input.oddOnLeft
    const count = odd ? Math.ceil(input.count / 2) : Math.floor(input.count / 2)
    const depthM = odd ? input.depthM : input.evenDepthM ?? input.depthM
    const offset = leftGapMm(input.gapM) - (side === 'left' ? 0 : mm(input.gapM) + mm(depthM))
    const { x, y } = offsetPoint(input, offset)
    const name = input.name
    return {
      id: newId(), ...(input.reverse ? { reverse: true as const } : {}), name: name.slice(0, 94) + (odd ? ' · Н' : ' · Ч'),
      xM: roundM(x), yM: roundM(y), angle: input.angle, depthM,
      sections: Array.from({ length: count }, () => ({ id: newId(), lengthM: input.unitM })),
      street: { id: input.id, name, side, odd, gapM: input.gapM, betweenM: input.betweenM },
    }
  })
}

// Give pre-street imports stable numeric identities without changing their geometry.
export function asStreets(rows: RackRow[], reserved = new Set<string>()) {
  if (rows.every(row => row.street || row.zoneIcon)) return rows
  const ids = new Set(reserved)
  for (const row of rows) {
    ids.add(row.id)
    if (row.street) ids.add(row.street.id)
    for (const section of row.sections) ids.add(section.id)
  }
  function legacyId(id: string) {
    const stem = ('legacy-' + id).slice(0, 96)
    let candidate = stem
    for (let i = 1; ids.has(candidate); i++) {
      const suffix = '-' + i
      candidate = stem.slice(0, 96 - suffix.length) + suffix
    }
    ids.add(candidate)
    return candidate
  }
  const used = new Set(rows.map(row => row.street && streetNumber(row.street.name)))
  let next = 1
  return rows.map((row): RackRow => {
    if (row.street || row.zoneIcon) return row
    let number = streetNumber(row.name)
    if (number === undefined || used.has(number)) {
      while (used.has(next)) next++
      number = next++
    }
    used.add(number)
    const name = 'Улица ' + number
    return { ...row, name, street: { id: legacyId(row.id), name, side: 'left', mode: row.parity ?? 'continuous',
      odd: row.parity === 'odd', gapM: 0, betweenM: 0 } }
  })
}
