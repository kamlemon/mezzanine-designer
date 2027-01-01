import { boundsOf, groupStreets, roundM, rowCorners, streetNumber } from './geometry'
import type { RackRow } from './geometry'
import { maxProjectBytes } from './project-format'

type FloorSize = { lengthM: number; widthM: number }
type Interval = [number, number]
export const maxCopyCount = 1_000_000 // 0…999999, the project’s street-number namespace
const sizeError = 'Копии превысят лимит проекта 32 МиБ. Уменьшите количество. Копии не добавлены.'

export function duplicateStreet(rows: RackRow[], name: string, streetId: string, id: () => string): RackRow[] {
  return rows.map(row => {
    if (!row.street) throw Error('Выберите исходную улицу.')
    return {
      ...row, id: id(), name: rows.length === 1 ? name : name + (row.street.odd ? ' · Н' : ' · Ч'),
      sections: row.sections.map(section => ({ ...section, id: id() })),
      street: { ...row.street, id: streetId, name },
    }
  })
}

/** Lower bound for complete serialized rows, not just their ids.
 * Real names/numbers and coordinates may occupy more bytes, so the caller
 * checks the exact warehouse size before committing and again before saving. */
export function minimumBatchBytes(shape: RackRow[], count: number) {
  const sizedId = '0'.repeat(32)
  const rows = duplicateStreet(shape, 'Улица 0', sizedId, () => sizedId)
    .map(row => ({ ...row, xM: 0, yM: 0 }))
  return count * (new Blob([JSON.stringify(rows)]).size - 1) - 1
}

/** One-dimensional packing across the selected street. Reserve the envelope of
 * each whole street (including its traffic aisle), and each independent zone.
 * Closed positions are quantised to millimetres; equal edges may touch. */
export function copyPositions(shape: RackRow[], existing: RackRow[], floor: FloorSize, count: number, automatic: boolean, fromOtherFloor = false) {
  if (!Number.isSafeInteger(count) || count < 1 || count > maxCopyCount)
    throw Error('Введите количество копий: целое число от 1 до ' + maxCopyCount + '.')
  if (!shape.length) throw Error('Выберите исходную улицу.')
  if (minimumBatchBytes(shape, count) > maxProjectBytes) throw Error(sizeError)
  const rad = shape[0].angle * Math.PI / 180
  // Imported non-orthogonal single rows keep their angle. Pack their full
  // bounds along the dominant normal without squeezing through corners.
  const horizontalTravel = Math.abs(Math.sin(rad)) >= Math.abs(Math.cos(rad))
  const sign = horizontalTravel ? 1 : -1
  const get = (group: RackRow[]) => {
    const b = boundsOf(group.flatMap(r => rowCorners(r)))
    return horizontalTravel
      ? { lo: b.minX, hi: b.maxX, a: b.minY, b: b.maxY }
      : { lo: -b.maxY, hi: -b.minY, a: b.minX, b: b.maxX }
  }
  const raw = get(shape)
  // Foreign floor coordinates are not transferable: align to a target wall,
  // keep the longitudinal coordinate if it fits, then scan across free space.
  const extent = horizontalTravel ? floor.widthM : floor.lengthM
  const cross = fromOtherFloor && automatic ? Math.ceil(((horizontalTravel ? 0 : -floor.widthM) - raw.lo)*1000 - 1e-6)/1000 : 0
  const clampAlong = (value: number) => Math.min(Math.floor((extent - raw.b)*1000+1e-6)/1000, Math.max(Math.ceil(-raw.a*1000-1e-6)/1000, value))
  const obstacles = [...groupStreets(existing).values(), ...existing.filter(r => !r.street).map(r => [r])].map(group=>({
    bounds:get(group), street:group[0].street,
    parallel:group[0].angle===shape[0].angle,
  }))
  const requestedGap = shape[0].street?.betweenM ?? 0
  function packLine(along: number) {
    const moving = {lo:raw.lo+cross, hi:raw.hi+cross, a:raw.a+along, b:raw.b+along}
    const span = Math.ceil((moving.hi - moving.lo + requestedGap) * 1000 - 1e-6)
    const lo = Math.ceil(((horizontalTravel ? 0 : -floor.widthM) - moving.lo) * 1000 - 1e-6)
    const hi = Math.floor(((horizontalTravel ? floor.lengthM : 0) - moving.hi) * 1000 + 1e-6)
    const blocked: Interval[] = []
    let hasRight = false, hasLeft = false
    for (const {bounds:obstacle,street,parallel} of obstacles) {
      const gap = street && parallel ? Math.max(requestedGap, street.betweenM) : 0
      if (obstacle.b <= moving.a + 1e-8 || obstacle.a >= moving.b - 1e-8) continue
      // Integer offsets strictly inside the exclusion interval.
      const start = Math.floor((obstacle.lo - moving.hi - gap) * 1000 + 1e-6) + 1
      const end = Math.ceil((obstacle.hi - moving.lo + gap) * 1000 - 1e-6) - 1
      if (start <= end) blocked.push([start, end])
      if (street) {
        if (obstacle.lo >= moving.hi - 1e-8) hasRight = true
        if (obstacle.hi <= moving.lo + 1e-8) hasLeft = true
      }
    }
    const clear: Interval[] = []
    if (moving.a >= -1e-8 && moving.b <= (horizontalTravel ? floor.widthM : floor.lengthM) + 1e-8) {
      let cursor = lo
      for (const [a,b] of blocked.sort((a,b) => a[0]-b[0])) {
        if (a > cursor) clear.push([cursor, Math.min(hi, a-1)])
        cursor = Math.max(cursor, b+1)
        if (cursor > hi) break
      }
      if (cursor <= hi) clear.push([cursor, hi])
    }
    const ts: number[] = []
    if (!automatic) {
      if (!clear.some(([a,b]) => a <= 0 && b >= 0))
        throw Error('В указанном месте улица не помещается или пересекает другой объект. Копии не добавлены.')
      ts.push(0)
    }
    // With the source at zero, walk both halves outward across contiguous
    // free intervals, jumping directly past obstacles rather than stepping a grid.
    function side(direction: number) {
      const packed: number[] = []
      let cursor = fromOtherFloor && automatic && direction > 0 ? 0 : span
      for (const [a,b] of direction > 0 ? clear : clear.slice().reverse()) {
        const start = direction > 0 ? a : -b
        const end = direction > 0 ? b : -a
        cursor = Math.max(cursor, start)
        while (cursor <= end && packed.length < count) {
          packed.push(direction * cursor)
          cursor += span
        }
        if (packed.length >= count) break
      }
      return packed
    }
    const right = side(1), left = side(-1)
    const dr = right[0] ?? Infinity, dl = -(left[0] ?? -Infinity)
    const leftFirst = dl < dr || (dl === dr && hasRight && !hasLeft)
    for (const t of (leftFirst ? left.concat(right) : right.concat(left))) { if (ts.length>=count) break; ts.push(t) }
    return ts.map(t => horizontalTravel ? {dx: cross+t/1000, dy: along} : {dx: along, dy: sign*(cross+t/1000)})
  }
  let best = packLine(fromOtherFloor && automatic ? clampAlong(0) : 0)
  if (best.length < count && fromOtherFloor && automatic) {
    // When importing a pattern its longitudinal coordinate is also free.
    // Occupancy can change only at a wall or an obstacle boundary.
    const candidates = new Set([clampAlong(-Infinity),clampAlong(Infinity)])
    for (const {bounds:b} of obstacles) {
      candidates.add(clampAlong(Math.floor((b.a-raw.b)*1000+1e-6)/1000))
      candidates.add(clampAlong(Math.ceil((b.b-raw.a)*1000-1e-6)/1000))
    }
    for (const offset of [...candidates].sort((a,b)=>Math.abs(a)-Math.abs(b))) {
      const proposed = packLine(offset)
      if (proposed.length > best.length) best=proposed
      if (best.length===count) break
    }
  }
  if (best.length < count)
    throw Error('Недостаточно места: помещается ' + best.length + ' из ' + count + '. Копии не добавлены.')
  return best
}

export function translated(rows: RackRow[], {dx,dy}: {dx: number;dy: number}) {
  return rows.map(r => ({...r, xM:roundM(r.xM+dx), yM:roundM(r.yM+dy)}))
}

/** Allocate only after the whole batch fits. Every copy is an independent,
 * deep geometry snapshot; one caller commit makes it one Undo operation. */
export function makeStreetCopies(shape: RackRow[], existing: RackRow[], floor: FloorSize, count: number, automatic: boolean, id: () => string, fromOtherFloor = false, remainingBytes = maxProjectBytes) {
  const positions = copyPositions(shape, existing, floor, count, automatic, fromOtherFloor)
  if (minimumBatchBytes(shape, count) > remainingBytes) throw Error(sizeError)
  const used = new Set(existing.flatMap(r => r.street ? [streetNumber(r.street.name)] : []))
  let number = streetNumber(shape[0].street!.name)!
  if (used.has(number)) throw Error('Улица с таким номером уже существует.')
  return positions.map(offset => {
    let tries = 0
    while (used.has(number) && tries++ < 1_000_000) number = (number + 1) % 1_000_000
    if (used.has(number)) throw Error('Недостаточно свободных номеров улиц. Копии не добавлены.')
    used.add(number)
    const name = 'Улица ' + number, streetId = id()
    return duplicateStreet(translated(shape, offset), name, streetId, id)
  })
}
