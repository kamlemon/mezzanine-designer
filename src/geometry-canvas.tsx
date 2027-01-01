import { zoneGlyphColor } from './zone-color'
import { zoneIcons } from './zone-icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { boundsOf, hitRow, placement, rectangleFromCorners, rectanglesOverlap, roundM, rowConflicts, rowCorners, streetAxis } from './geometry'
import type { Bounds, Guide, PointM, RackRow, RowRectangle } from './geometry'
import { paintGeometry, streetLabels, toMetres, toPixel } from './geometry-drawing'
import type { Floor } from './projects'

export type GeometryTool = 'select' | 'pan' | 'measure' | 'box' | 'place' | 'rectangle'
export type Camera = { zoom: number; pan: PointM }
export const initialCamera: Camera = { zoom: 1, pan: { x: 0, y: 0 } }
export const limitedZoom = (value: number) => Math.min(20, Math.max(.25, value))

type Props = {
  floor: Floor; light: boolean; grid: boolean; visible: boolean[]; camera: Camera
  setCamera?: (camera: Camera) => void; tool: GeometryTool; snap: boolean
  selected: ReadonlySet<string>; sectionIds?: ReadonlySet<string>; conflicts: ReadonlySet<string>
  select?: (ids: string[], sectionId?: string, toggleSection?: boolean) => void
  partialDrag?: () => void
  move?: (rows: RackRow[]) => void; clone?: (rows: RackRow[]) => void
  editing?: boolean; preview?: RackRow; streetPreview?: RackRow[]; updateDraft?: (patch: Partial<RowRectangle>, done: boolean) => void
  miniature?: boolean
}
type Gesture = { start: PointM } & (
  { kind: 'pan'; initial: Camera }
  | { kind: 'box'; additive: boolean }
  | { kind: 'rectangle'; origin: PointM }
  | { kind: 'draft-move'; initial: RackRow; streetOrigin?: PointM; streetRows?: RackRow[] }
  | { kind: 'move'; rows: RackRow[]; hit: RackRow; section: string; alreadySelected: boolean; modifier?: boolean; clone?: boolean; partial?: boolean; blocked?: boolean }
)

export function GeometryCanvas({ floor, light, grid, visible, camera, setCamera, tool, snap, selected, sectionIds, conflicts, select, partialDrag, move, clone, editing, preview, streetPreview, updateDraft, miniature = false }: Props) {
  const symbols = useRef<HTMLDivElement>(null)
  const icons = useRef(new Map<string, HTMLImageElement>())
  const [revision, redraw] = useState(0)
  const ref = useRef<HTMLCanvasElement>(null)
  const gesture = useRef<Gesture | undefined>(undefined)
  const transient = useRef<RackRow[] | undefined>(undefined)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [draft, setDraft] = useState<RackRow[]>()
  const [guides, setGuides] = useState<Guide[]>([])
  const [box, setBox] = useState<Bounds>()
  const [measure, setMeasure] = useState<PointM[]>([])
  const rows = floor.layout.kind === 'geometry' ? floor.layout.rows : []
  const keys = [...new Set(rows.flatMap(row => row.zoneIcon ? [row.zoneIcon + ':' + (row.zoneColor ?? '')] : []))]
  useEffect(() => {
    const cache = icons.current
    cache.clear()
    symbols.current?.querySelectorAll('svg').forEach(svg => {
      const key = svg.dataset.cache!
      if (cache.has(key)) return
      const image = new Image()
      cache.set(key, image)
      image.onload = () => redraw(value => value + 1)
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
    })
  }, [keys.join(","), light])
  const ppm = Math.min(Math.max(1, size.width - (miniature ? 30 : 190)) / floor.lengthM, Math.max(1, size.height - (miniature ? 34 : 234)) / floor.widthM) * camera.zoom
  const view = {
    x: size.width / 2 - floor.lengthM * ppm / 2 + camera.pan.x,
    y: size.height / 2 + floor.widthM * ppm / 2 + camera.pan.y + (miniature ? 0 : 14),
    ppm,
  }

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const canvas = ref.current!
    if (!setCamera) return
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const pivot = { x: event.clientX - rect.left - size.width / 2, y: event.clientY - rect.top - size.height / 2 - 14 }
      const zoom = limitedZoom(camera.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12))
      const ratio = zoom / camera.zoom
      setCamera({ zoom, pan: { x: pivot.x + (camera.pan.x - pivot.x) * ratio, y: pivot.y + (camera.pan.y - pivot.y) * ratio } })
    }
    canvas.addEventListener('wheel', handleWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', handleWheel)
  }, [setCamera, size, camera])
  useEffect(() => { setMeasure([]); clearGesture() }, [tool, floor.id, editing])

  const drawnConflicts = useMemo(() => {
    if (!draft && !preview && !streetPreview) return conflicts
    const moved = new Map(draft?.map(row => [row.id, row]))
    if (preview) moved.set(preview.id, preview)
    const streetPreviewIds = new Set(streetPreview?.map(row => row.street?.id))
    const candidates = rows.filter(row => !streetPreviewIds.has(row.street?.id)).map(row => moved.get(row.id) ?? row)
    if (preview && !rows.some(row => row.id === preview.id)) candidates.push(preview)
    if (streetPreview) candidates.push(...streetPreview)
    return rowConflicts(candidates)
  }, [conflicts, draft, rows, preview, streetPreview])

  useEffect(() => {
    if (!size.width || !size.height) return
    const canvas = ref.current!
    const dpr = devicePixelRatio || 1
    const width = Math.round(size.width * dpr), height = Math.round(size.height * dpr)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const context = canvas.getContext('2d')!
    context.clearRect(0, 0, width, height)
    context.save()
    context.scale(dpr, dpr)
    paintGeometry(context, { icons: icons.current, floor, view, viewport: size, light, visible, selected, sectionIds, draft, preview, streetPreview, guides, conflicts: drawnConflicts, marquee: box, measure, miniature })
    context.restore()
  }, [revision, floor, view.x, view.y, view.ppm, size, light, visible, selected, sectionIds, draft, preview, streetPreview, guides, drawnConflicts, box, measure, miniature, rows])

  function clearGesture() {
    gesture.current = undefined
    transient.current = undefined
    setDraft(undefined); setGuides([]); setBox(undefined)
  }

  function pointer(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (miniature || gesture.current || (event.button !== 0 && event.button !== 1)) return
    const start = pointer(event)
    const point = toMetres(view, start)
    if (tool === 'pan' || event.button === 1) {
      gesture.current = { kind: 'pan', start, initial: camera }
    } else if (tool === 'measure') {
      let target = point
      if (snap) {
        const points = [{ x: 0, y: 0 }, { x: floor.lengthM, y: 0 }, { x: 0, y: floor.widthM }, { x: floor.lengthM, y: floor.widthM }]
        if (visible[1]) for (const row of rows) points.push(...rowCorners(row))
        let closest = 8 / ppm
        for (const corner of points) {
          const distance = Math.hypot(corner.x - point.x, corner.y - point.y)
          if (distance < closest) { target = corner; closest = distance }
        }
      }
      setMeasure(previous => previous.length === 1 ? [...previous, target] : [target])
    } else if (tool === 'place') {
      updateDraft?.({ xM: roundM(point.x), yM: roundM(point.y) }, true)
    } else if (tool === 'rectangle') {
      gesture.current = { kind: 'rectangle', start, origin: point }
    } else if (tool === 'box') {
      gesture.current = { kind: 'box', start, additive: event.shiftKey }
      setBox(boundsOf([start, start]))
    } else if (editing) {
      if (preview && hitRow(preview, point)) gesture.current = { kind: 'draft-move', start, initial: preview }
      const axis = streetPreview && streetAxis(streetPreview)
      const first = streetPreview?.[0]
      if (first && axis) {
        const angle = axis.angle * Math.PI / 180
        const dx = point.x - axis.start.x, dy = point.y - axis.start.y
        const along = dx * Math.cos(angle) + dy * Math.sin(angle)
        const across = -dx * Math.sin(angle) + dy * Math.cos(angle)
        if (along >= 0 && along <= Math.hypot(axis.end.x - axis.start.x, axis.end.y - axis.start.y) && across >= -axis.rightExtent && across <= axis.leftExtent) {
          gesture.current = { kind: 'draft-move', start, initial: first, streetOrigin: axis.start, streetRows: streetPreview }
        }
      }
    } else {
      const match = visible[1] && rows.reduceRight<{ row: RackRow; section: string } | undefined>((hit, row) => {
        if (hit) return hit
        const section = hitRow(row, point)
        return section && { row, section: section.id }
      }, undefined)
      if (!match) { select?.([]); return }
      const alreadySelected = selected.has(match.row.id)
      const modifier = event.metaKey || event.ctrlKey
      const pairedIds = new Set(rows.filter(row => match.row.street && row.street?.id === match.row.street.id).map(row => row.id))
      if (event.shiftKey && !modifier) {
        const ids = pairedIds.size ? pairedIds : new Set([match.row.id])
        select?.(alreadySelected ? [...selected].filter(id => !ids.has(id)) : [...selected, ...ids])
        return
      }
      const group = rows.filter(row => row.id === match.row.id || pairedIds.has(row.id) || alreadySelected && selected.has(row.id))
      if (alreadySelected) {
        const streetIds = new Set(group.flatMap(row => row.street ? [row.street.id] : []))
        for (const row of rows) if (row.street && streetIds.has(row.street.id) && !group.includes(row)) group.push(row)
      }
      const copy = Boolean(modifier && match.row.street && pairedIds.size > 0 && [...pairedIds].every(id => selected.has(id)) && !sectionIds?.size)
      gesture.current = { kind: 'move', start, partial: !!sectionIds?.size && !!match.row.street, rows: copy ? group.filter(row => pairedIds.has(row.id)) : group, hit: match.row, section: match.section, alreadySelected, modifier, clone: copy }
      if (!alreadySelected && !modifier) select?.([match.row.id], match.section)
    }
    if (gesture.current) {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
    }
  }

  function motion(event: PointerEvent<HTMLCanvasElement>) {
    const current = gesture.current
    const end = pointer(event)
    if (!current) return
    const dx = end.x - current.start.x, dy = end.y - current.start.y
    if (current.kind === 'pan') {
      setCamera?.({ zoom: current.initial.zoom, pan: { x: current.initial.pan.x + dx, y: current.initial.pan.y + dy } })
    } else if (current.kind === 'box') {
      setBox(boundsOf([current.start, end]))
    } else if (current.kind === 'rectangle') {
      const rectangle = rectangleFromCorners(current.origin, toMetres(view, end))
      if (rectangle) updateDraft?.(rectangle, false)
    } else if (current.kind === 'draft-move') {
      if (current.streetOrigin && current.streetRows) {
        const moved = current.streetRows.map(row => ({ ...row, xM: row.xM + dx / ppm, yM: row.yM - dy / ppm }))
        const ids = new Set(moved.map(row => row.id))
        const aligned = placement(moved[0], rows.filter(row => !ids.has(row.id)), floor.lengthM, floor.widthM, 8 / ppm, snap, moved)
        updateDraft?.({ xM: roundM(current.streetOrigin.x + aligned.row.xM - current.initial.xM),
          yM: roundM(current.streetOrigin.y + aligned.row.yM - current.initial.yM) }, false)
        setGuides(aligned.guides)
        return
      }
      const row = { ...current.initial, xM: current.initial.xM + dx / ppm, yM: current.initial.yM - dy / ppm }
      const aligned = placement(row, rows.filter(item => item.id !== row.id), floor.lengthM, floor.widthM, 8 / ppm, snap)
      updateDraft?.({ xM: aligned.row.xM, yM: aligned.row.yM }, false)
      setGuides(aligned.guides)
    } else if ((!current.modifier || current.clone) && (transient.current || Math.hypot(dx, dy) >= 3)) {
      if (current.partial) {
        if (!current.blocked) partialDrag?.()
        current.blocked = true
        return
      }
      const ids = new Set(current.rows.map(row => row.id))
      const others = rows.filter(row => !ids.has(row.id))
      const moved = { ...current.hit, xM: current.hit.xM + dx / ppm, yM: current.hit.yM - dy / ppm }
      const movingRows = current.rows.map(row => ({ ...row, xM: row.xM + dx / ppm, yM: row.yM - dy / ppm }))
      const aligned = placement(moved, others, floor.lengthM, floor.widthM, 8 / ppm, snap, movingRows)
      const deltaX = aligned.row.xM - current.hit.xM, deltaY = aligned.row.yM - current.hit.yM
      const next = current.rows.map(row => ({ ...row, xM: roundM(row.xM + deltaX), yM: roundM(row.yM + deltaY) }))
      transient.current = next
      setDraft(next); setGuides(aligned.guides)
    }
  }

  function up(event: PointerEvent<HTMLCanvasElement>) {
    const current = gesture.current
    if (!current) return
    if (current.kind === 'rectangle') {
      const end = pointer(event)
      const rectangle = rectangleFromCorners(current.origin, toMetres(view, end))
      if (rectangle && Math.hypot(end.x - current.start.x, end.y - current.start.y) >= 3) updateDraft?.(rectangle, true)
    }
    if (current.kind === 'move' && !current.blocked) {
      if (transient.current) (current.clone ? clone : move)?.(transient.current)
      else select?.([current.hit.id], current.section, current.modifier)
    }
    if (current.kind === 'box') {
      const { minX, minY, maxX, maxY } = boundsOf([current.start, pointer(event)])
      const rectangle = [{ x: minX, y: minY }, { x: maxX, y: minY }, { x: maxX, y: maxY }, { x: minX, y: maxY }]
      const ids = maxX > minX && maxY > minY && visible[1]
        ? rows.filter(row => rectanglesOverlap(rectangle, rowCorners(row).map(point => toPixel(view, point)))).map(row => row.id)
        : []
      select?.(current.additive ? [...new Set([...selected, ...ids])] : ids)
    }
    clearGesture()
  }

  return <><div hidden ref={symbols}>{keys.map(key => {
    const [icon,color] = key.split(':'); const { Icon } = zoneIcons[icon]
    return <Icon key={key} data-cache={key} data-icon={icon} color={color ? zoneGlyphColor(color) : light ? "#07575d" : "#7ce6df"} size={256}/>
  })}</div><canvas ref={ref} aria-label="Технический план мезонина"
    className={'drawing ' + (grid ? 'grid ' : '') + (light ? 'light ' : '') + (miniature ? 'miniature' : tool)}
    onPointerDown={down} onPointerMove={motion} onPointerUp={up} onPointerCancel={clearGesture} onLostPointerCapture={clearGesture}
  />
    {!miniature && !editing && visible[1] && !draft && streetLabels(rows, view, floor, size, true).map(label =>
      label.x > 0 && label.x < size.width && label.y > 0 && label.y < size.height &&
      <button key={label.id} type="button" className="street-map-target"
        aria-label={'Улица ' + label.label + (label.side === 'bottom' ? ' · нижняя подпись' : ' · правая подпись')}
        title={'Выбрать улицу ' + label.label} aria-pressed={label.rowIds.every(id => selected.has(id))}
        style={{ left: label.x, top: label.y, width: label.width, height: label.height }} onClick={() => select?.(label.rowIds)}/>)}
  </>
}
