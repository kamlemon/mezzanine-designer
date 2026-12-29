import { boundsOf, groupStreets, rowCorners, rowPoint, rowLength, sectionNumber, streetAxis } from './geometry'
import type { Bounds, Guide, PointM, RackRow } from './geometry'
import { formatMetres } from './projects'
import type { Floor } from './projects'

export type View = { x: number; y: number; ppm: number }
export const toPixel = (view: View, p: PointM) => ({ x: view.x + p.x * view.ppm, y: view.y - p.y * view.ppm })
export const toMetres = (view: View, p: PointM) => ({ x: (p.x - view.x) / view.ppm, y: (view.y - p.y) / view.ppm })

export function streetLabels(rows: RackRow[], view: View) {
  return [...groupStreets(rows)].flatMap(([id, pair]) => {
    const axis = streetAxis(pair)
    if (!axis || !pair[0].street) return []
    const a = toPixel(view, axis.start), b = toPixel(view, axis.end)
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length < 16) return []
    const dx = (b.x - a.x) / length * 16, dy = (b.y - a.y) / length * 16
    const name = pair[0].street.name
    const label = name.startsWith('Улица ') ? name : 'Улица ' + name
    const width = Math.min(196, Math.max(62, label.length * 7 + 16))
    const points = [{ x: a.x - dx, y: a.y - dy }, { x: b.x + dx, y: b.y + dy }]
    const bottom = points[0].y >= points[1].y ? 0 : 1
    return points.map((point, index) => ({ ...point, id, index, bottom: index === bottom, label, width, rowIds: pair.map(row => row.id) }))
  })
}

type DrawingOptions = {
  floor: Floor; view: View; viewport: { width: number; height: number }; light: boolean
  visible: boolean[]; selected: ReadonlySet<string>; sectionId?: string
  draft?: RackRow[]; preview?: RackRow; streetPreview?: RackRow[]; conflicts: ReadonlySet<string>; guides: Guide[]
  marquee?: Bounds; measure: PointM[]; miniature: boolean
}

export function paintGeometry(c: CanvasRenderingContext2D, options: DrawingOptions) {
  const { floor, view, viewport, light, visible, selected, sectionId, conflicts, draft, preview, streetPreview, guides, marquee, measure, miniature } = options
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
    c.font = size + 'px monospace'; c.fillStyle = color
    c.textAlign = 'center'; c.textBaseline = 'middle'
    if (outlined) {
      c.lineWidth = 3; c.strokeStyle = light ? '#e5ebee' : '#1c252d'
      c.strokeText(value, x, y)
      c.lineWidth = 1
    }
    c.fillText(value, x, y)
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
  const items = stored.map(row => moved.get(row.id) ?? row)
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
    const fill = isPreview ? (light ? '#b77bd445' : '#ba7be73d') : (light ? '#a6b0bd44' : '#8d9da733')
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
        if (sectionId === section.id) polygon(rowCorners(row, start, end), accent, light ? '#a863c44a' : '#be71de66')
        if (index > 0) line(p(rowPoint(row, start, 0)), p(rowPoint(row, start, row.depthM)), color)
        if (!miniature && section.lengthM * view.ppm >= 15 && row.depthM * view.ppm >= 11) {
          const center = p(rowPoint(row, (start + end) / 2, row.depthM / 2))
          text(String(sectionNumber(row, index)), center.x, center.y, color, 9)
        }
        start = end
      })
    }
    if (!miniature && !row.street && (b.maxX - b.minX >= 30 || active)) {
      text(row.name.length > 26 ? row.name.slice(0, 25) + '…' : row.name, (b.minX + b.maxX) / 2, b.minY - 8, color, 11, true)
    }
    if (active && !hasGaps) {
      c.fillStyle = color
      corners.map(p).forEach(handle => c.fillRect(handle.x - 2, handle.y - 2, 4, 4))
    }
  }

  if (visible[1] && !miniature) for (const label of streetLabels(items, view)) {
    const active = label.rowIds.every(id => selected.has(id)) || label.rowIds.some(id => streetPreviewIds.has(id))
    c.beginPath()
    c.roundRect(label.x - label.width / 2, label.y - 11, label.width, 22, 4)
    c.fillStyle = light ? (active ? '#f0d9fa' : '#f5f7fb') : (active ? '#493150' : '#20252e')
    c.fill()
    c.strokeStyle = active ? accent : dim
    c.stroke()
    text(label.label.length > 25 ? label.label.slice(0, 24) + '…' : label.label, label.x, label.y, active ? accent : dim)
  }

  const guideRow = preview ?? draft?.[0]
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
