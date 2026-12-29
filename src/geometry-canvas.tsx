import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { boundsOf, hitRow, placement, rectanglesOverlap, roundM, rowConflicts, rowCorners } from './geometry'
import type { Bounds, Guide, PointM, RackRow } from './geometry'
import { paintGeometry, toMetres, toPixel } from './geometry-drawing'
import type { Floor } from './projects'

export type GeometryTool = 'select' | 'pan' | 'measure' | 'box' | 'place'
export type Camera = { zoom: number; pan: PointM }
export const initialCamera: Camera = { zoom: 1, pan: { x: 0, y: 0 } }
export const limitedZoom = (value: number) => Math.min(20, Math.max(.25, value))

type Props = {
  floor: Floor; light: boolean; grid: boolean; visible: boolean[]; camera: Camera
  setCamera?: (camera: Camera) => void; tool: GeometryTool; snap: boolean
  selected: ReadonlySet<string>; sectionId?: string; conflicts: ReadonlySet<string>
  select?: (ids: string[], sectionId?: string) => void
  move?: (rows: RackRow[]) => void
  place?: (point: PointM) => void
  miniature?: boolean
}
type Gesture = { start: PointM } & (
  { kind: 'pan'; initial: Camera }
  | { kind: 'box'; additive: boolean }
  | { kind: 'move'; rows: RackRow[]; hit: RackRow; section: string; alreadySelected: boolean }
)

export function GeometryCanvas({ floor, light, grid, visible, camera, setCamera, tool, snap, selected, sectionId, conflicts, select, move, place, miniature = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const gesture = useRef<Gesture | undefined>(undefined)
  const transient = useRef<RackRow[] | undefined>(undefined)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [draft, setDraft] = useState<RackRow[]>()
  const [guides, setGuides] = useState<Guide[]>([])
  const [box, setBox] = useState<Bounds>()
  const [measure, setMeasure] = useState<PointM[]>([])
  const rows = floor.layout.kind === 'geometry' ? floor.layout.rows : []
  const ppm = Math.min(Math.max(1, size.width - (miniature ? 30 : 144)) / floor.lengthM, Math.max(1, size.height - (miniature ? 34 : 234)) / floor.widthM) * camera.zoom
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
  useEffect(() => { setMeasure([]); clearGesture() }, [tool, floor.id])

  useEffect(() => {
    if (!size.width || !size.height) return
    const canvas = ref.current!
    const dpr = devicePixelRatio || 1
    canvas.width = Math.round(size.width * dpr)
    canvas.height = Math.round(size.height * dpr)
    const context = canvas.getContext('2d')!
    context.scale(dpr, dpr)
    const moved = new Map(draft?.map(row => [row.id, row]))
    const drawnConflicts = draft ? rowConflicts(rows.map(row => moved.get(row.id) ?? row)) : conflicts
    paintGeometry(context, { floor, view, viewport: size, light, visible, selected, sectionId, draft, guides, conflicts: drawnConflicts, marquee: box, measure, miniature })
  }, [floor, view.x, view.y, view.ppm, size, light, visible, selected, sectionId, draft, guides, conflicts, box, measure, miniature, rows])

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
      place?.({ x: roundM(point.x), y: roundM(point.y) })
    } else if (tool === 'box') {
      gesture.current = { kind: 'box', start, additive: event.shiftKey }
      setBox(boundsOf([start, start]))
    } else {
      const match = visible[1] && rows.reduceRight<{ row: RackRow; section: string } | undefined>((hit, row) => {
        if (hit) return hit
        const section = hitRow(row, point)
        return section && { row, section: section.id }
      }, undefined)
      if (!match) { select?.([]); return }
      const alreadySelected = selected.has(match.row.id)
      if (event.shiftKey) {
        select?.(alreadySelected ? [...selected].filter(id => id !== match.row.id) : [...selected, match.row.id])
        return
      }
      const group = alreadySelected ? rows.filter(row => selected.has(row.id)) : [match.row]
      gesture.current = { kind: 'move', start, rows: group, hit: match.row, section: match.section, alreadySelected }
      if (!alreadySelected) select?.([match.row.id])
    }
    if (gesture.current) {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
    }
  }

  function motion(event: PointerEvent<HTMLCanvasElement>) {
    const current = gesture.current
    if (!current) return
    const end = pointer(event)
    const dx = end.x - current.start.x, dy = end.y - current.start.y
    if (current.kind === 'pan') {
      setCamera?.({ zoom: current.initial.zoom, pan: { x: current.initial.pan.x + dx, y: current.initial.pan.y + dy } })
    } else if (current.kind === 'box') {
      setBox(boundsOf([current.start, end]))
    } else if (transient.current || Math.hypot(dx, dy) >= 3) {
      const ids = new Set(current.rows.map(row => row.id))
      const others = rows.filter(row => !ids.has(row.id))
      const moved = { ...current.hit, xM: current.hit.xM + dx / ppm, yM: current.hit.yM - dy / ppm }
      const aligned = placement(moved, others, floor.lengthM, floor.widthM, 8 / ppm, snap)
      const deltaX = aligned.row.xM - current.hit.xM, deltaY = aligned.row.yM - current.hit.yM
      const next = current.rows.map(row => ({ ...row, xM: roundM(row.xM + deltaX), yM: roundM(row.yM + deltaY) }))
      transient.current = next
      setDraft(next); setGuides(aligned.guides)
    }
  }

  function up(event: PointerEvent<HTMLCanvasElement>) {
    const current = gesture.current
    if (!current) return
    if (current.kind === 'move') {
      if (transient.current) move?.(transient.current)
      else if (current.alreadySelected) select?.([current.hit.id], current.section)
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

  return <canvas ref={ref} aria-label="Технический план мезонина"
    className={'drawing ' + (grid ? 'grid ' : '') + (light ? 'light ' : '') + (miniature ? 'miniature' : tool)}
    onPointerDown={down} onPointerMove={motion} onPointerUp={up} onPointerCancel={clearGesture} onLostPointerCapture={clearGesture}
  />
}
