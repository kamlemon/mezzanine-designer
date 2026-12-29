import { ArrowDownUp, Crosshair, Grid2X2, Hash, Move, X } from 'lucide-react'
import { createStreet, groupStreets, isMillimetre, parseMetres, roundM, streetAxis, streetNumber, validDimension } from './geometry'
import type { RackRow } from './geometry'
import { formatMetres, newId } from './projects'

export type StreetDraft = {
  id: string; original?: RackRow[]; copying?: boolean; reverse: boolean; number: string; x: string; y: string; angle: string; count: string
  width: string; depth: string; gap: string; parity: 'left' | 'right'; neighbour: string; direction: 'left' | 'right'
}

export function nextStreetNumber(rows: RackRow[], from = 0) {
  const numbers = new Set(rows.flatMap(row => {
    const number = row.street && streetNumber(row.street.name)
    return number ? [number] : []
  }))
  let next = from + 1
  if (!from) for (const number of numbers) if (number >= next) next = number + 1
  while (numbers.has(next)) next++
  if (next <= 999999) return next
  next = 1
  while (numbers.has(next)) next++
  return next
}

export function streetRows(draft: StreetDraft, rows: RackRow[], nextId: () => string) {
  const number = Number(draft.number)
  const x = parseMetres(draft.x), y = parseMetres(draft.y), angle = parseMetres(draft.angle)
  const unitM = parseMetres(draft.width), depthM = parseMetres(draft.depth), gapM = parseMetres(draft.gap)
  const count = Number(draft.count)
  if (!/^\d+$/.test(draft.number) || !Number.isInteger(number) || number < 1 || number > 999999) throw new Error('Укажите целый номер от 1 до 999 999.')
  if (!Number.isInteger(count) || count < 2 || count > 10000) throw new Error('Укажите от 2 до 10 000 стеллажей на обе стороны.')
  if (!validDimension(unitM) || !validDimension(depthM) || !validDimension(gapM) ||
    !validDimension(roundM(unitM * Math.ceil(count / 2)))) throw new Error('Проверьте размеры в метрах.')
  if (!isMillimetre(x) || !isMillimetre(y) || angle !== 0 && angle !== 90) throw new Error('Проверьте координаты и выберите ориентацию.')
  let position = { xM: x, yM: y, angle }
  if (draft.neighbour) {
    const group = groupStreets(rows).get(draft.neighbour)
    const axis = group && streetAxis(group)
    if (!axis || axis.angle !== 0 && axis.angle !== 90) throw new Error('Выберите горизонтальную или вертикальную соседнюю улицу.')
    const spacing = (axis.halfWidth + gapM / 2 + depthM) * (draft.direction === 'right' ? -1 : 1)
    const radians = axis.angle * Math.PI / 180
    position = { xM: roundM(axis.start.x - Math.sin(radians) * spacing), yM: roundM(axis.start.y + Math.cos(radians) * spacing), angle: axis.angle }
  }
  return createStreet({ ...position, id: draft.id, name: 'Улица ' + number, count, unitM, depthM, gapM, betweenM: 0, oddOnLeft: draft.parity === 'left', reverse: draft.reverse }, nextId)
    .map(row => {
      const original = draft.original?.find(item => item.street?.side === row.street?.side)
      if (!original) return row
      return {
        ...row,
        id: draft.copying ? row.id : original.id,
        sections: row.sections.map((section, index) => {
          const old = original.sections[index]
          return old ? { ...section, id: draft.copying ? section.id : old.id, ...(old.removed ? { removed: true as const } : {}) } : section
        }),
      }
    })
}

export function streetDraftFromRows(rows: RackRow[], floorRows: RackRow[], copying: boolean): StreetDraft | undefined {
  const axis = streetAxis(rows)
  const left = rows.find(row => row.street?.side === 'left')
  if (!axis || !left?.street) return undefined
  const fmt = (value: number) => formatMetres(value, false)
  const originalNumber = streetNumber(left.street.name)
  const number = copying ? nextStreetNumber(floorRows, originalNumber) : originalNumber ?? nextStreetNumber(floorRows)
  const copyX = axis.angle === 90 ? axis.start.x + axis.halfWidth * 2 : axis.start.x
  const copyY = axis.angle === 0 ? axis.start.y - axis.halfWidth * 2 : axis.start.y
  return {
    id: copying ? newId() : left.street.id, original: rows, copying,
    number: String(number), x: fmt(copying ? copyX : axis.start.x), y: fmt(copying ? copyY : axis.start.y),
    angle: axis.angle === 90 ? '90' : '0', reverse: Boolean(left.reverse),
    count: String(rows.reduce((sum, row) => sum + row.sections.length, 0)),
    width: fmt(left.sections[0].lengthM), depth: fmt(left.depthM), gap: fmt(left.street.gapM),
    parity: left.street.odd ? 'left' : 'right', neighbour: '', direction: 'right',
  }
}

export function StreetDraftPanel({ draft, rows, preview, error, busy, onChange, close, save, pick }: {
  draft: StreetDraft; rows: RackRow[]; preview?: RackRow[]; error: string; busy: boolean
  onChange: (draft: StreetDraft) => void; close: () => void; save: () => void; pick: () => void
}) {
  const streets = [...groupStreets(rows)].filter(([id, pair]) => id !== draft.id && (pair[0].angle === 0 || pair[0].angle === 90))
  const editing = draft.original && !draft.copying
  const title = editing ? 'Изменить улицу' : 'Новая улица'
  const axis = preview && draft.neighbour ? streetAxis(preview) : undefined
  const calculated = axis ? { x: formatMetres(axis.start.x, false), y: formatMetres(axis.start.y, false), angle: formatMetres(axis.angle, false) } : undefined
  const angle = calculated?.angle ?? draft.angle
  const update = (patch: Partial<StreetDraft>) => onChange({ ...draft, ...patch })
  const numberField = (key: 'x' | 'y' | 'width' | 'depth' | 'gap', label: string, accessible: string) => {
    const coordinate = key === 'x' || key === 'y'
    return <label className="street-field"><span>{label}</span><div className="street-input">
      <input aria-label={accessible} inputMode="decimal" value={coordinate && calculated ? calculated[key] : draft[key]}
        onChange={event => update({ ...(coordinate && calculated ? { ...calculated, neighbour: '' } : {}), [key]: event.currentTarget.value })} required/><span aria-hidden="true">м</span>
    </div></label>
  }
  return <aside className="inspector geometry-inspector row-draft street-panel" aria-label={title}>
    <div className="street-panel-heading"><span className="street-panel-icon"><Grid2X2 size={19}/></span><h2>{title}</h2>
      <button className="icon-button" disabled={busy} type="button" aria-label="Закрыть" onClick={close}><X size={16}/></button>
    </div>
    <form className="street-form" onSubmit={event => { event.preventDefault(); save() }}>
      <section className="street-card street-card-identity" aria-label="Улица">
        <label className="street-field"><span>Номер улицы</span><div className="street-input"><Hash size={14} aria-hidden="true"/>
          <input type="text" inputMode="numeric" pattern="[0-9]+" aria-label="Номер улицы" value={draft.number}
            onChange={event => update({ number: event.currentTarget.value })} maxLength={6} required/>
        </div></label>
        <label className="street-field"><span>Стеллажи</span><div className="street-input">
          <input aria-label="Всего стеллажей" type="number" min={2} max={10000} value={draft.count} onChange={event => update({ count: event.currentTarget.value })} required/>
        </div></label>
      </section>
      <section className="street-card">
        <h3><Grid2X2 size={15}/> Габариты</h3>
        <div className="street-field-grid">
          {numberField('width', 'Длина секции', 'Длина секции, м')}
          {numberField('depth', 'Глубина секции', 'Глубина секции, м')}
        </div>
        {numberField('gap', 'Проход внутри улицы', 'Проход внутри улицы, м')}
      </section>
      <section className="street-card">
        <h3><Move size={15}/> Положение</h3>
        <div className="street-field-grid">
          {numberField('x', 'Ось X', 'Координата X, м')}
          {numberField('y', 'Ось Y', 'Координата Y, м')}
        </div>
        <div className="street-orientation" role="group" aria-label="Ориентация">
          {(['0', '90'] as const).map(value => <button key={value} type="button" aria-pressed={angle === value} onClick={() =>
            update({ ...(calculated ?? {}), neighbour: '', angle: value })}>{value === '0' ? 'Горизонтально' : 'Вертикально'}</button>)}
        </div>
        {streets.length > 0 && <label className="street-field"><span>Размещение</span>
          <select aria-label="Размещение улицы" value={draft.neighbour} onChange={event => update({ ...(calculated ?? {}), neighbour: event.currentTarget.value })}>
            <option value="">По координатам X / Y</option>
            {streets.map(([id, pair]) => <option key={id} value={id}>Рядом с {pair[0].street?.name}</option>)}
          </select></label>}
        {draft.neighbour && <label className="street-field"><span>Сторона соседней улицы</span><select
          value={draft.direction} onChange={event => update({ direction: event.currentTarget.value === 'left' ? 'left' : 'right' })}>
          <option value="left">Слева</option><option value="right">Справа</option>
        </select></label>}
      </section>
      <section className="street-card">
        <h3><ArrowDownUp size={15}/> Нумерация</h3>
        <div className="street-field-grid">
          <label className="street-field"><span>Направление</span><select aria-label="Нумерация" value={draft.reverse ? 'reverse' : 'direct'}
            onChange={event => update({ reverse: event.currentTarget.value === 'reverse' })}>
            <option value="direct">{angle === '90' ? 'Снизу вверх' : 'Слева направо'}</option>
            <option value="reverse">{angle === '90' ? 'Сверху вниз' : 'Справа налево'}</option>
          </select></label>
          <label className="street-field"><span>Нечётные номера</span><select aria-label="Нечётные номера" value={draft.parity}
            onChange={event => update({ parity: event.currentTarget.value === 'right' ? 'right' : 'left' })}>
            <option value="left">Слева</option><option value="right">Справа</option>
          </select></label>
        </div>
      </section>
      <div className="street-actions">
        {error && <p className="draft-error" role="alert">{error}</p>}
        <button type="button" className="outline" disabled={busy} onClick={pick}><Crosshair size={14}/> Указать на плане</button>
        <button className="primary" disabled={busy}>{editing ? 'Применить изменения улицы' : 'Добавить улицу'}</button>
      </div>
    </form>
  </aside>
}
