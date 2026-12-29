import { useId } from 'react'
import { Crosshair, Rotate3D, Square, X } from 'lucide-react'
import { boundsOf, distributeSections, isMillimetre, maxSectionsPerRow, parseMetres, roundM, rowCorners, rowLength, validDimension, wallOffset } from './geometry'
import type { RackRow, RowRectangle } from './geometry'
import { formatMetres, newId } from './projects'
import type { Floor } from './projects'

type DraftMode = 'create' | 'copy' | 'edit'
type Method = 'coordinates' | 'wall' | 'row'
type Wall = Parameters<typeof wallOffset>[1]
type Side = 'right' | 'left' | 'above' | 'below'
type SketchTool = 'place' | 'rectangle' | 'angled'
type InputField = 'name' | 'count' | 'length' | 'depth' | 'x' | 'y' | 'angle' | 'offset'

export type RowDraft = {
  id: string; mode: DraftMode; original?: RackRow
  preferredCount: string; method: Method; wall: Wall; side: Side; neighbour: string
} & Record<InputField, string>

export function startRowDraft(floor: Floor, rows: RackRow[], mode: DraftMode, original?: RackRow): RowDraft {
  const fmt = (value: number) => formatMetres(value, false)
  const name = original?.name ?? 'Ряд ' + String(rows.length + 1).padStart(2, '0')
  const count = String(original?.sections.length ?? Math.max(1, Math.min(4, Math.round(floor.lengthM * 1000))))
  return {
    id: mode === 'edit' && original ? original.id : newId(), mode, original,
    name: mode === 'copy' ? name.slice(0, 92) + ' — копия' : name,
    length: fmt(original ? rowLength(original) : Math.min(6, floor.lengthM)),
    depth: fmt(original?.depthM ?? Math.min(1.2, floor.widthM)),
    count, preferredCount: count,
    x: fmt(original?.xM ?? 0), y: fmt(original?.yM ?? 0), angle: fmt(original?.angle ?? 0),
    method: 'coordinates', wall: 'left', side: 'right', neighbour: rows.find(row => mode !== 'edit' || row.id !== original?.id)?.id ?? '',
    offset: '0,5',
  }
}

export function draftFromPlan(draft: RowDraft, patch: Partial<RowRectangle>): RowDraft {
  const updated = { ...draft, method: 'coordinates' as const }
  if (patch.xM !== undefined) updated.x = formatMetres(patch.xM, false)
  if (patch.yM !== undefined) updated.y = formatMetres(patch.yM, false)
  if (patch.angle !== undefined) updated.angle = formatMetres(patch.angle, false)
  if (patch.depthM !== undefined) updated.depth = formatMetres(patch.depthM, false)
  if (patch.lengthM !== undefined) {
    updated.length = formatMetres(patch.lengthM, false)
    const count = Number(draft.preferredCount)
    const requested = Number.isInteger(count) && count > 0 ? count : 4
    updated.count = String(Math.min(requested, maxSectionsPerRow, Math.round(patch.lengthM * 1000)))
  }
  return updated
}

export function planRow(draft: RowDraft, floor: Floor, rows: RackRow[]): RackRow {
  const name = draft.name.trim()
  const lengthM = parseMetres(draft.length), depthM = parseMetres(draft.depth)
  const xM = parseMetres(draft.x), yM = parseMetres(draft.y), rotation = parseMetres(draft.angle)
  const count = Number(draft.count)
  if (!name || name.length > 100) throw new Error('Введите название от 1 до 100 символов.')
  if (!validDimension(depthM) || !isMillimetre(xM) || !isMillimetre(yM) || !isMillimetre(rotation) || Math.abs(rotation) > 360) {
    throw new Error('Проверьте глубину, координаты и угол поворота от −360° до 360°.')
  }
  const original = draft.original
  let sectionIndex = 0
  const unchanged = original && lengthM === rowLength(original) && count === original.sections.length
  const sections = unchanged ? original.sections :
    distributeSections(lengthM, count, draft.mode === 'edit' ? original?.sections ?? [] : [], () => 'draft:' + sectionIndex++)
  const candidate: RackRow = { id: draft.id, name, xM, yM, depthM, angle: roundM((rotation % 360 + 360) % 360), sections }
  if (draft.method === 'coordinates') return candidate
  const offset = parseMetres(draft.offset)
  if (!isMillimetre(offset) || offset < 0 || offset > 1_000_000) throw new Error('Укажите неотрицательный отступ до 1 000 000 м.')
  if (draft.method === 'wall') return wallOffset(candidate, draft.wall, offset, floor.lengthM, floor.widthM)
  const neighbour = rows.find(row => row.id === draft.neighbour && row.id !== draft.id)
  if (!neighbour) throw new Error('Выберите соседний ряд.')
  const b = boundsOf(rowCorners(neighbour))
  switch (draft.side) {
    case 'above': return wallOffset(candidate, 'bottom', b.maxY + offset, floor.lengthM, floor.widthM)
    case 'below': return wallOffset(candidate, 'top', floor.widthM - b.minY + offset, floor.lengthM, floor.widthM)
    case 'left': return wallOffset(candidate, 'right', floor.lengthM - b.minX + offset, floor.lengthM, floor.widthM)
    default: return wallOffset(candidate, 'left', b.maxX + offset, floor.lengthM, floor.widthM)
  }
}

type Props = {
  draft: RowDraft; rows: RackRow[]; preview?: RackRow; busy: boolean; error: string; activeTool: string
  change: (draft: RowDraft) => void; close: () => void; save: () => void; sketch: (tool: SketchTool) => void
}

export function RowDraftPanel({ draft, rows, preview, busy, error, activeTool, change, close, save, sketch }: Props) {
  const titleId = useId()
  const title = draft.mode === 'edit' ? 'Изменить ряд' : draft.mode === 'copy' ? 'Копировать ряд' : 'Новый ряд'
  const neighbours = rows.filter(row => row.id !== draft.id)
  const fields: { name: InputField; label: string }[] = [
    { name: 'length', label: 'Длина ряда, м' }, { name: 'depth', label: 'Глубина ряда, м' },
    { name: 'x', label: 'Координата X, м' }, { name: 'y', label: 'Координата Y, м' }, { name: 'angle', label: 'Поворот, °' },
  ]
  function update(patch: Partial<RowDraft>) {
    change({ ...draft, ...patch })
  }

  return <aside className="inspector geometry-inspector row-draft" aria-labelledby={titleId}>
    <div className="panel-title"><h2 id={titleId}>{title}</h2><button className="icon-button" disabled={busy} type="button" aria-label="Закрыть" onClick={close}><X size={16}/></button></div>
    <div className="sketch-controls" role="group" aria-label="Построение ряда на плане">
      <button type="button" className="outline" aria-pressed={activeTool === 'rectangle'} disabled={busy} onClick={() => sketch('rectangle')}><Square size={15}/> Прямоугольник</button>
      <button type="button" className="outline" aria-pressed={activeTool === 'angled'} disabled={busy} onClick={() => sketch('angled')}><Rotate3D size={15}/> Под углом</button>
    </div>
    <form className="project-form" onSubmit={event => { event.preventDefault(); save() }}>
      <label>Название ряда<input name="name" maxLength={100} value={draft.name} onChange={event => update({ name: event.currentTarget.value })} required/></label>
      <div className="form-dimensions">
        <label>Количество секций<input name="count" type="number" min={1} max={maxSectionsPerRow} step={1} value={draft.count} onChange={event => update({ count: event.currentTarget.value, preferredCount: event.currentTarget.value })} required/></label>
        {fields.map(field => {
          const axis = field.name === 'x' || field.name === 'y' ? field.name : undefined
          const alignment = draft.method === 'wall' ? draft.wall : draft.method === 'row' ? draft.side : undefined
          const linked = Boolean(preview && (axis === 'x' && (alignment === 'left' || alignment === 'right') ||
            axis === 'y' && (alignment === 'top' || alignment === 'bottom' || alignment === 'above' || alignment === 'below')))
          const value = linked && preview ? formatMetres(axis === 'x' ? preview.xM : preview.yM, false) : draft[field.name]
          return <label key={field.name}>{field.label}<input name={field.name} inputMode="decimal" value={value}
            onChange={event => update({ [field.name]: event.currentTarget.value })} readOnly={linked} required/></label>
        })}
      </div>
      <label>Размещение<select aria-label="Размещение" value={draft.method} onChange={event => {
        update({ method: event.currentTarget.value as Method, ...(preview ? { x: formatMetres(preview.xM, false), y: formatMetres(preview.yM, false) } : {}) })
      }}>
        <option value="coordinates">По координатам X / Y</option>
        <option value="wall">По отступу от стены</option>
        <option value="row" disabled={!neighbours.length}>От соседнего ряда</option>
      </select></label>
      {draft.method !== 'coordinates' && <div className="form-dimensions">
        {draft.method === 'wall' ? <label>Стена<select name="wall" aria-label="Стена" value={draft.wall} onChange={event => update({ wall: event.currentTarget.value as Wall })}><option value="left">Левая · X = 0</option><option value="right">Правая</option><option value="bottom">Нижняя · Y = 0</option><option value="top">Верхняя</option></select></label> :
          <><label>Соседний ряд<select name="neighbour" aria-label="Соседний ряд" value={draft.neighbour} onChange={event => update({ neighbour: event.currentTarget.value })}>{neighbours.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Сторона<select name="side" aria-label="Сторона" value={draft.side} onChange={event => update({ side: event.currentTarget.value as Side })}><option value="right">Справа по X</option><option value="left">Слева по X</option><option value="above">Выше по Y</option><option value="below">Ниже по Y</option></select></label></>}
        <label>Отступ, м<input name="offset" inputMode="decimal" value={draft.offset} onChange={event => update({ offset: event.currentTarget.value })} required/></label>
      </div>}
      {error && <p className="draft-error" role="alert">{error}</p>}
      <div className="project-actions draft-actions">
        <button className="primary" disabled={busy}>{draft.mode === 'edit' ? 'Сохранить ряд' : 'Добавить ряд'}</button>
        <button type="button" className="outline" aria-pressed={activeTool === 'place'} disabled={busy} onClick={() => sketch('place')}><Crosshair size={14}/> Указать на плане</button>
      </div>
    </form>
  </aside>
}
