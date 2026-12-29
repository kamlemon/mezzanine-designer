import { Crosshair, X } from 'lucide-react'
import { createStreet, groupStreets, isMillimetre, parseMetres, roundM, streetAxis, validDimension } from './geometry'
import type { RackRow } from './geometry'
import { formatMetres } from './projects'

export type StreetDraft = {
  id: string; name: string; x: string; y: string; angle: string; count: string
  width: string; depth: string; gap: string; between: string; parity: 'left' | 'right'; neighbour: string; direction: 'left' | 'right'
}

export function streetRows(draft: StreetDraft, rows: RackRow[], nextId: () => string) {
  const name = draft.name.trim()
  const x = parseMetres(draft.x), y = parseMetres(draft.y), angle = parseMetres(draft.angle)
  const unitM = parseMetres(draft.width), depthM = parseMetres(draft.depth), gapM = parseMetres(draft.gap), betweenM = parseMetres(draft.between)
  const count = Number(draft.count)
  if (!name || name.length > 100) throw new Error('Введите номер или название улицы.')
  if (!Number.isInteger(count) || count < 2 || count > 10000) throw new Error('Укажите от 2 до 10 000 стеллажей на обе стороны.')
  if (!validDimension(unitM) || !validDimension(depthM) || !validDimension(gapM) ||
    !isMillimetre(betweenM) || betweenM < 0 || betweenM > 1_000_000 ||
    !validDimension(roundM(unitM * Math.ceil(count / 2)))) throw new Error('Проверьте размеры и отступы в метрах.')
  if (!isMillimetre(x) || !isMillimetre(y) || !isMillimetre(angle) || Math.abs(angle) > 360) throw new Error('Проверьте координаты и угол поворота.')
  let position = { xM: x, yM: y, angle: roundM((angle % 360 + 360) % 360) }
  if (draft.neighbour) {
    const group = groupStreets(rows).get(draft.neighbour)
    const axis = group && streetAxis(group)
    if (!axis) throw new Error('Соседняя улица не найдена.')
    const spacing = (axis.halfWidth + betweenM + gapM / 2 + depthM) * (draft.direction === 'right' ? -1 : 1)
    const radians = axis.angle * Math.PI / 180
    position = { xM: roundM(axis.start.x - Math.sin(radians) * spacing), yM: roundM(axis.start.y + Math.cos(radians) * spacing), angle: axis.angle }
  }
  return createStreet({ ...position, id: draft.id, name, count, unitM, depthM, gapM, betweenM, oddOnLeft: draft.parity === 'left' }, nextId)
}

export function StreetDraftPanel({ draft, rows, preview, error, busy, onChange, close, save, pick }: {
  draft: StreetDraft; rows: RackRow[]; preview?: RackRow[]; error: string; busy: boolean
  onChange: (draft: StreetDraft) => void; close: () => void; save: () => void; pick: () => void
}) {
  const fields: { key: 'x' | 'y' | 'angle' | 'width' | 'depth' | 'gap' | 'between'; name: string }[] = [
    { key: 'x', name: 'Координата X, м' }, { key: 'y', name: 'Координата Y, м' },
    { key: 'angle', name: 'Поворот, °' }, { key: 'width', name: 'Ширина стеллажа, м' }, { key: 'depth', name: 'Глубина стеллажа, м' },
    { key: 'gap', name: 'Проход внутри улицы, м' }, { key: 'between', name: 'Проход между улицами, м' },
  ]
  const streets = [...groupStreets(rows)]
  const axis = preview && draft.neighbour ? streetAxis(preview) : undefined
  const calculated = axis ? { x: formatMetres(axis.start.x, false), y: formatMetres(axis.start.y, false), angle: formatMetres(axis.angle, false) } : undefined
  const update = (patch: Partial<StreetDraft>) => onChange({ ...draft, ...patch })
  return <aside className="inspector geometry-inspector row-draft" aria-label="Новая улица">
    <div className="panel-title"><h2>Новая улица</h2><button className="icon-button" disabled={busy} type="button" aria-label="Закрыть" onClick={close}><X size={16}/></button></div>
    <form className="project-form" onSubmit={event => { event.preventDefault(); save() }}>
      <label>Номер или название улицы<input value={draft.name} onChange={event => update({ name: event.currentTarget.value })} maxLength={100} required/></label>
      <label>Всего стеллажей<input type="number" min={2} max={10000} value={draft.count} onChange={event => update({ count: event.currentTarget.value })} required/></label>
      <div className="form-dimensions">
        {fields.map(field => {
          const key = field.key
          const linked = key === 'x' || key === 'y' || key === 'angle'
          const value = linked && calculated ? calculated[key] : draft[field.key]
          return <label key={field.key}>{field.name}<input inputMode="decimal" value={value}
            onChange={event => update({ [field.key]: event.currentTarget.value })} required readOnly={Boolean(draft.neighbour && linked)}/></label>
        })}
      </div>
      <label>Нечётные номера<select aria-label="Нечётные номера" value={draft.parity} onChange={event => update({ parity: event.currentTarget.value === 'right' ? 'right' : 'left' })}>
        <option value="left">Слева</option><option value="right">Справа</option>
      </select></label>
      {streets.length > 0 && <label>Размещение<select aria-label="Размещение улицы" value={draft.neighbour} onChange={event => update({ neighbour: event.currentTarget.value })}>
        <option value="">По координатам X / Y</option>
        {streets.map(([id, pair]) => <option key={id} value={id}>Рядом с {pair[0].street?.name}</option>)}
      </select></label>}
      {draft.neighbour && <label>Сторона соседней улицы<select value={draft.direction} onChange={event => update({ direction: event.currentTarget.value === 'left' ? 'left' : 'right' })}>
        <option value="left">Слева</option><option value="right">Справа</option>
      </select></label>}
      {error && <p className="draft-error" role="alert">{error}</p>}
      <div className="project-actions draft-actions">
        <button className="primary" disabled={busy}>Добавить улицу</button>
        <button type="button" className="outline" disabled={busy} onClick={pick}><Crosshair size={14}/> Указать на плане</button>
      </div>
    </form>
  </aside>
}
