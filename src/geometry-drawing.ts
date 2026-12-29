import { boundsOf, groupStreets, rowCorners, rowPoint, rowLength, sectionNumber, streetAxis, streetNumber } from './geometry'
import type { Bounds, Guide, PointM, RackRow } from './geometry'
import { formatMetres } from './projects'
import type { Floor } from './projects'

export type View = { x: number; y: number; ppm: number }
export const toPixel = (view: View, p: PointM) => ({ x: view.x + p.x * view.ppm, y: view.y - p.y * view.ppm })
export const toMetres = (view: View, p: PointM) => ({ x: (p.x - view.x) / view.ppm, y: (view.y - p.y) / view.ppm })

type PlanLabel = { id: string; side: 'bottom' | 'right'; label: string; width: number; height: number; rowIds: string[]
  x: number; y: number; at: number; fontSize: number }

export function streetLabels(rows: RackRow[], view: View, bounds: { lengthM: number; widthM: number }, viewport: { width: number; height: number }) {
  const groups = groupStreets(rows)
  for (const row of rows) if (!row.street) groups.set(row.id, [row])
  const lanes: Record<'bottom' | 'right', PlanLabel[]> = { bottom: [], right: [] }
  const fontSize = Math.max(5, Math.min(42, view.ppm * Math.min(1.5, Math.max(.26, Math.min(bounds.lengthM, bounds.widthM) / 55))))
  const used = new Set(rows.map(row => streetNumber(row.street?.name ?? row.name)).filter(number => number !== undefined))
  let fallback = 1
  for (const [id, group] of groups) {
    const row = group[0]
    const axis = streetAxis(group) ?? { start: rowPoint(row, 0, row.depthM / 2), end: rowPoint(row, rowLength(row), row.depthM / 2) }
    const a = toPixel(view, axis.start), b = toPixel(view, axis.end)
    const vertical = Math.abs(b.y - a.y) >= Math.abs(b.x - a.x)
    const side = vertical ? 'bottom' : 'right'
    const name = row.street?.name ?? row.name
    let number = streetNumber(name)
    if (!number) {
      while (used.has(fallback)) fallback++
      number = fallback++
    }
    const label = String(number)
    const width = Math.max(fontSize * 1.65, (label.length * .72 + .65) * fontSize)
    const height = fontSize * 1.65
    lanes[side].push({ id, side, label, width, height, rowIds: group.map(item => item.id),
      x: 0, y: 0, at: vertical ? (a.y > b.y ? a.x : b.x) : (a.x > b.x ? a.y : b.y), fontSize })
  }

  const result: PlanLabel[] = []
  for (const side of ['bottom', 'right'] as const) {
    const bottom = side === 'bottom'
    const axisSize = bottom ? viewport.width : viewport.height
    const radialSize = bottom ? viewport.height : viewport.width
    const frame = bottom ? view.y : view.x + bounds.lengthM * view.ppm
    const maxRadial = Math.max(1, ...lanes[side].map(label => bottom ? label.height : label.width))
    const ends: number[] = []
    for (const label of lanes[side].sort((a, b) => a.at - b.at)) {
      const alongHalf = (bottom ? label.width : label.height) / 2
      const radialHalf = (bottom ? label.height : label.width) / 2
      if (label.at < 0 || label.at > axisSize || alongHalf * 2 > axisSize) continue
      const along = Math.max(alongHalf + 2, Math.min(axisSize - alongHalf - 2, label.at))
      let lane = ends.findIndex(end => end <= along - alongHalf - 4)
      if (lane < 0) lane = ends.length
      let radial = frame + radialHalf + 7 + lane * (maxRadial + 4)
      const collision = () => result.some(item => {
        const x = bottom ? along : radial, y = bottom ? radial : along
        return Math.abs(x - item.x) < (label.width + item.width) / 2 + 3 &&
          Math.abs(y - item.y) < (label.height + item.height) / 2 + 3
      })
      while (radial + radialHalf < radialSize && collision()) {
        lane++; radial += maxRadial + 4
      }
      if (radial - radialHalf < 1 || radial + radialHalf > radialSize - 1) continue
      ends[lane] = along + alongHalf
      result.push({ ...label, x: bottom ? along : radial, y: bottom ? radial : along })
    }
  }
  return result
}

type DrawingOptions = {
  floor: Floor; view: View; viewport: { width: number; height: number }; light: boolean
  visible: boolean[]; selected: ReadonlySet<string>; sectionIds?: ReadonlySet<string>
  draft?: RackRow[]; preview?: RackRow; streetPreview?: RackRow[]; conflicts: ReadonlySet<string>; guides: Guide[]
  marquee?: Bounds; measure: PointM[]; miniature: boolean
}

export function paintGeometry(c: CanvasRenderingContext2D, options: DrawingOptions) {
  const { floor, view, viewport, light, visible, selected, sectionIds, conflicts, draft, preview, streetPreview, guides, marquee, measure, miniature } = options
  const p = (point: PointM) => toPixel(view, point)
  const edge = light ? '#485866' : '#8295a7'
  const dim = light ? '#506176' : '#9aabba'
  const accent = light ? '#832b9b' : '#dc9cf7'
  const danger = light ? '#a92f46' : '#ff919a'
  const top = view.y - floor.widthM * view.ppm
  const width = floor.lengthM * view.ppm
  const height = floor.widthM * view.ppm

  function line(a: PointM, b: PointM, color: string) {
    c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y)
    c.strokeStyle = color; c.stroke()
  }
  function text(value: string, x: number, y: number, color = dim, size = 11, outlined = false) {
    c.font = size + 'px "Proxima Nova", "Inter Variable", sans-serif'; c.fillStyle = color
    c.textAlign = 'center'; c.textBaseline = 'middle'
    if (outlined) {
      c.lineWidth = 3; c.strokeStyle = light ? '#e5ebee' : '#1c252d'
      c.strokeText(value, x, y)
      c.lineWidth = 1
    }
    c.fillText(value, x, y)
  }
  function fittedText(value: string, x: number, y: number, color: string, width: number, height: number, size: number) {
    if (size < 4) return
    const font = (value: number) => value + 'px "Proxima Nova", "Inter Variable", sans-serif'
    c.font = font(size)
    const metrics = c.measureText(value)
    const shrink = Math.min(1, width * .8 / Math.max(1, metrics.width), height * .8 /
      Math.max(1, metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent))
    text(value, x, y, color, size * shrink)
  }

  function polygon(points: PointM[], stroke: string, fill: string) {
    c.beginPath()
    points.forEach((point, index) => {
      const pixel = p(point)
      if (index) c.lineTo(pixel.x, pixel.y)
      else c.moveTo(pixel.x, pixel.y)
    })
    c.closePath()
    c.fillStyle = fill; c.fill()
    c.strokeStyle = stroke; c.stroke()
  }

  c.lineWidth = 1
  c.fillStyle = light ? '#dee5eb' : '#1c252d'
  c.fillRect(view.x, top, width, height)
  if (visible[4] && !miniature && view.ppm >= 8) {
    c.save()
    c.beginPath(); c.rect(view.x, top, width, height); c.clip()
    const spacing = Math.max(5, Math.min(13, view.ppm / 5))
    const offset = (view.x + top) % spacing
    const steel = light ? '#d0dbe4' : '#28343e'
    for (let x = offset - viewport.height; x < viewport.width + viewport.height; x += spacing) {
      line({ x, y: 0 }, { x: x + viewport.height, y: viewport.height }, steel)
      line({ x, y: viewport.height }, { x: x + viewport.height, y: 0 }, steel)
    }
    c.restore()
  }
  c.strokeStyle = edge; c.strokeRect(view.x, top, width, height)

  if (visible[0] && !miniature) {
    const bottom = view.y, right = view.x + width
    const dx = view.x - 26, dy = top - 24
    line({ x: view.x, y: top - 4 }, { x: view.x, y: dy - 7 }, dim)
    line({ x: right, y: top - 4 }, { x: right, y: dy - 7 }, dim)
    line({ x: view.x, y: dy }, { x: right, y: dy }, dim)
    text(formatMetres(floor.lengthM) + ' м', view.x + width / 2, dy - 10)
    line({ x: view.x - 4, y: top }, { x: dx - 7, y: top }, dim)
    line({ x: view.x - 4, y: bottom }, { x: dx - 7, y: bottom }, dim)
    line({ x: dx, y: top }, { x: dx, y: bottom }, dim)
    c.save()
    c.translate(dx - 10, top + height / 2); c.rotate(-Math.PI / 2)
    text(formatMetres(floor.widthM) + ' м', 0, 0)
    c.restore()
    for (const x of [view.x, right]) line({ x: x - 3, y: dy + 3 }, { x: x + 3, y: dy - 3 }, edge)
    for (const y of [top, bottom]) line({ x: dx - 3, y: y + 3 }, { x: dx + 3, y: y - 3 }, edge)
    line({ x: view.x, y: bottom }, { x: view.x + 23, y: bottom }, accent)
    line({ x: view.x, y: bottom }, { x: view.x, y: bottom - 23 }, accent)
    text('0,0', view.x - 2, bottom + 12)
    text('X', view.x + 28, bottom + 12)
    text('Y', view.x - 9, bottom - 23)
  }

  const stored = floor.layout.kind === 'geometry' ? floor.layout.rows : []
  const moved = new Map(draft?.map(row => [row.id, row]))
  const previewIds = new Set(streetPreview?.map(row => row.id))
  const items = stored.filter(row => !previewIds.has(row.id)).map(row => moved.get(row.id) ?? row)
  if (preview) {
    const index = items.findIndex(row => row.id === preview.id)
    if (index >= 0) items[index] = preview
    else items.push(preview)
  }
  const streetPreviewIds = new Set(streetPreview?.map(row => row.id))
  if (streetPreview) items.push(...streetPreview)
  for (const row of items) {
    const isPreview = preview?.id === row.id || streetPreviewIds.has(row.id)
    if (!isPreview && !visible[1]) continue
    const corners = rowCorners(row)
    const b = boundsOf(corners.map(p))
    if (b.maxX < -24 || b.minX > viewport.width + 24 || b.maxY < -24 || b.minY > viewport.height + 24) continue
    const active = isPreview || selected.has(row.id)
    const invalid = conflicts.has(row.id) || b.minX < view.x - .01 || b.maxX > view.x + width + .01 ||
      b.minY < top - .01 || b.maxY > view.y + .01
    const color = invalid ? danger : active ? accent : edge
    const fill = isPreview ? (light ? '#d9c4e7' : '#3a294c') : (light ? '#c1cbd8' : '#303b47')
    if (isPreview) c.setLineDash([6, 3])
    const hasGaps = row.sections.some(section => section.removed)
    if (!hasGaps) polygon(corners, color, fill)
    c.setLineDash([])
    const sectionPixels = rowLength(row) * view.ppm / row.sections.length
    if (sectionPixels >= 2.5 || active || hasGaps) {
      let start = 0
      row.sections.forEach((section, index) => {
        const end = start + section.lengthM
        if (section.removed) { start = end; return }
        if (hasGaps) polygon(rowCorners(row, start, end), color, fill)
        if (sectionIds?.has(section.id)) polygon(rowCorners(row, start, end), accent, light ? '#a863c44a' : '#be71de66')
        if (index > 0) line(p(rowPoint(row, start, 0)), p(rowPoint(row, start, row.depthM)), color)
        if (!miniature) {
          const center = p(rowPoint(row, (start + end) / 2, row.depthM / 2))
          const angle = row.angle * Math.PI / 180
          const length = section.lengthM * view.ppm, depth = row.depthM * view.ppm
          const availableW = 1 / (Math.abs(Math.cos(angle)) / length + Math.abs(Math.sin(angle)) / depth)
          const availableH = 1 / (Math.abs(Math.sin(angle)) / length + Math.abs(Math.cos(angle)) / depth)
          fittedText(String(sectionNumber(row, index)), center.x, center.y, color, availableW, availableH, Math.min(48, availableH * .6))
        }
        start = end
      })
    }
    if (active && !hasGaps) {
      c.fillStyle = color
      corners.map(p).forEach(handle => c.fillRect(handle.x - 2, handle.y - 2, 4, 4))
    }
  }

  if (visible[1] && !miniature) for (const label of streetLabels(items, view, floor, viewport)) {
    const active = label.rowIds.every(id => selected.has(id)) || label.rowIds.some(id => streetPreviewIds.has(id))
    c.beginPath()
    c.roundRect(label.x - label.width / 2, label.y - label.height / 2, label.width, label.height, Math.min(6, label.height / 3))
    c.fillStyle = light ? (active ? '#f0d9fa' : '#f5f7fb') : (active ? '#493150' : '#20252e')
    c.fill()
    c.strokeStyle = active ? accent : dim
    c.stroke()
    fittedText(label.label, label.x, label.y, active ? accent : dim, label.width, label.height, label.fontSize)
  }

  if (visible[1] && !miniature) {
    let order = 0
    for (const pair of groupStreets(items).values()) {
      order++
      const row = pair.find(item => item.street?.side === 'left')
      if (!row?.street) continue
      const streetNumber = row.street.name.match(/\d+/)?.[0] ?? String(order)
      let along = 0
      row.sections.forEach((section, index) => {
        if (index % 3 === 1 && row.street!.gapM * view.ppm > 20) {
          const pixel = p(rowPoint(row, along + section.lengthM / 2, -row.street!.gapM / 2))
          fittedText(streetNumber, pixel.x, pixel.y, dim, row.street!.gapM * view.ppm, section.lengthM * 2 * view.ppm, Math.min(40, row.street!.gapM * view.ppm * .32))
        }
        along += section.lengthM
      })
    }
  }

  const guideRow = preview ?? streetPreview?.[0] ?? draft?.[0]
  if (guides.length && guideRow) {
    const anchor = p({ x: guideRow.xM, y: guideRow.yM })
    for (const guide of guides) {
      const at = p({ x: guide.target, y: guide.target })
      c.setLineDash([5, 5])
      if (guide.axis === 'x') line({ x: at.x, y: top }, { x: at.x, y: view.y }, accent)
      else line({ x: view.x, y: at.y }, { x: view.x + width, y: at.y }, accent)
      c.setLineDash([])
      const distance = formatMetres(Math.abs(guide.to - guide.from)) + ' м'
      if (guide.axis === 'x') text('ΔX ' + distance, (at.x + anchor.x) / 2, anchor.y + 17, accent)
      else text('ΔY ' + distance, anchor.x + 43, (at.y + anchor.y) / 2, accent)
    }
  }

  if (marquee) {
    c.fillStyle = light ? '#8e36a42c' : '#d394f632'
    c.fillRect(marquee.minX, marquee.minY, marquee.maxX - marquee.minX, marquee.maxY - marquee.minY)
    c.strokeStyle = accent; c.setLineDash([4, 3])
    c.strokeRect(marquee.minX, marquee.minY, marquee.maxX - marquee.minX, marquee.maxY - marquee.minY)
    c.setLineDash([])
  }

  const [a, b] = measure
  if (a) {
    for (const point of measure) {
      const marker = p(point)
      c.fillStyle = accent; c.fillRect(marker.x - 3, marker.y - 3, 6, 6)
    }
    if (b) {
      const from = p(a), to = p(b)
      line(from, to, accent)
      text(formatMetres(Math.hypot(a.x - b.x, a.y - b.y)) + ' м', (from.x + to.x) / 2, (from.y + to.y) / 2 - 13, accent)
    }
  }
}
