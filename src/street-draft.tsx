import { ArrowDownUp, Crosshair, Grid2X2, Hash, Move, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { duplicateStreet, maxCopyCount, translated } from './street-copies'
import { boundsOf, mm, streetLimit, rowCorners, createStreet, groupStreets, isMillimetre, parseMetres, roundM, streetAxis, streetNumber, validDimension } from './geometry'
import type { RackRow, StreetMode } from './geometry'
import { formatMetres, newId } from './projects'

export type StreetDraft = {
  copies?: string; autoCopy?: boolean; otherFloor?: boolean; mode?: StreetMode; rectangleM?: number; wall?: string; inset?: string; id: string; original?: RackRow[]; copying?: boolean; reverse: boolean; number: string; x: string; y: string; angle: string; count: string
  width: string; depth: string; evenDepth?: string; gap: string; parity: 'left' | 'right'; neighbour: string; direction: 'left' | 'right'
}

export function nextStreetNumber(rows: RackRow[], from?: number) {
  const numbers = new Set(rows.flatMap(row => {
    const number = row.street && streetNumber(row.street.name)
    return number === undefined ? [] : [number]
  }))
  let next = (from ?? 0) + 1
  if (from === undefined) for (const number of numbers) if (number >= next) next = number + 1
  while (numbers.has(next)) next++
  if (next <= 999999) return next
  next = 1
  while (numbers.has(next)) next++
  return next
}

export function streetRows(draft: StreetDraft, rows: RackRow[], nextId: () => string, floor?: { lengthM: number; widthM: number }) {
  const mode = draft.mode ?? 'both'
  const both = mode === 'both'
  const number = Number(draft.number)
  const x = parseMetres(draft.x), y = parseMetres(draft.y), angle = parseMetres(draft.angle)
  const unitM = parseMetres(draft.width), depthM = parseMetres(draft.depth), gapM = both ? parseMetres(draft.gap) : 0
  const count = Number(draft.count)
  if (!/^\d+$/.test(draft.number) || !Number.isInteger(number) || number < 0 || number > 999999) throw new Error('Укажите целый номер от 0 до 999 999.')
  // A copy is a deep snapshot, not an approximation rebuilt from the first
  // section. Preserve legacy spacing, parity, gaps and arbitrary section sizes.
  if (draft.copying && draft.original && !draft.neighbour && !draft.wall && !draft.rectangleM) {
    const source=draft.original, saved=streetDraftFromRows(source,[],false)!, origin=streetAxis(source)!.start
    if (isMillimetre(x) && isMillimetre(y) && ['mode','reverse','count','width','depth','evenDepth','gap','parity','angle'].every(key=>draft[key as keyof StreetDraft]===saved[key as keyof StreetDraft])) {
      return duplicateStreet(translated(source, { dx: x - origin.x, dy: y - origin.y }), 'Улица ' + number, draft.id, nextId)
    }
  }
  const limit = streetLimit(mode)
  if (!Number.isInteger(count) || count < (both ? 2 : 1) || count > limit) throw new Error('Укажите от ' + (both ? 2 : 1) + ' до ' + limit + ' стеллажей. Последний номер не выше 999.')
  if (!validDimension(unitM) || !validDimension(roundM(unitM * (both ? Math.ceil(count / 2) : count)))) throw new Error('Длина секции должна быть не менее 0,001 м с точностью до миллиметра.')
  const split = both && draft.evenDepth !== undefined
  const evenDepthM = split ? parseMetres(draft.evenDepth!) : depthM
  if (!validDimension(depthM)) throw new Error(split ? 'Проверьте глубину нечётных стеллажей.' : 'Проверьте глубину секции.')
  if (!validDimension(evenDepthM)) throw new Error('Проверьте глубину чётных стеллажей.')
  if (both && !validDimension(gapM)) throw new Error('Проверьте проход внутри улицы.')
  if (!isMillimetre(x)) throw new Error('Проверьте координату X.')
  const legacyAngle = !both && draft.original?.length === 1 && draft.original[0].angle === angle
  if (!isMillimetre(y) || angle !== 0 && angle !== 90 && !legacyAngle) throw new Error('Проверьте координату Y и ориентацию.')
  const group = draft.neighbour ? groupStreets(rows).get(draft.neighbour) : undefined
  const axis = group ? streetAxis(group) : undefined
  if (draft.neighbour && (!axis || axis.angle !== 0 && axis.angle !== 90)) throw new Error('Выберите горизонтальную или вертикальную соседнюю улицу.')
  const result = createStreet({ rectangleM: draft.rectangleM, xM: x, yM: y, angle: axis?.angle ?? angle, evenDepthM, mode, id: draft.id, name: 'Улица ' + number, count, unitM, depthM, gapM, betweenM: draft.original?.[0].street?.betweenM ?? 0, oddOnLeft: draft.parity === 'left', reverse: draft.reverse }, nextId)
    .map(row => {
      const original = draft.original?.find(item => both && draft.original?.length === 2
        ? item.street?.odd === row.street?.odd : item.street?.side === row.street?.side)
      if (!original) return row
      const keepLengths = !draft.rectangleM && unitM === draft.original?.find(item => item.street?.side === 'left')?.sections[0].lengthM
      const keepDepths = row.depthM === original.depthM
      return {
        ...row,
        id: draft.copying ? row.id : original.id,
        sections: row.sections.map((section, index) => {
          const old = original.sections[index]
          return old ? { ...section, ...(keepLengths && { lengthM: old.lengthM }), ...(keepDepths && old.depthM && { depthM: old.depthM }), id: draft.copying ? section.id : old.id, ...(old.removed ? { removed: true as const } : {}) } : section
        }),
      }
    })
  if (axis && group) {
    const own = streetAxis(result)!
    const clearance = Math.max(mm(group[0].street!.betweenM), mm(result[0].street!.betweenM))
    const spacing = draft.direction === 'right' ? -(mm(axis.rightExtent) + mm(own.leftExtent) + clearance) : mm(axis.leftExtent) + mm(own.rightExtent) + clearance
    const dx = mm(axis.start.x) - mm(own.start.x) - (axis.angle === 90 ? spacing : 0)
    const dy = mm(axis.start.y) - mm(own.start.y) + (axis.angle === 0 ? spacing : 0)
    return result.map(row => ({ ...row, xM: (mm(row.xM) + dx) / 1000, yM: (mm(row.yM) + dy) / 1000 }))
  }
  if (!draft.wall || !floor) return result
  const inset = parseMetres(draft.inset ?? '0')
  if (!isMillimetre(inset) || inset < 0) throw Error('Проверьте отступ от стены.')
  const b = boundsOf(result.flatMap(item => rowCorners(item)))
  const dx = draft.wall === 'left' ? inset - b.minX : draft.wall === 'right' ? floor.lengthM - inset - b.maxX : 0
  const dy = draft.wall === 'bottom' ? inset - b.minY : draft.wall === 'top' ? floor.widthM - inset - b.maxY : 0
  return result.map(row => ({ ...row, xM: roundM(row.xM + dx), yM: roundM(row.yM + dy) }))
}

export function streetDraftFromRows(rows: RackRow[], floorRows: RackRow[], copying: boolean): StreetDraft | undefined {
  const axis = streetAxis(rows)
  const left = rows.find(row => row.street?.side === 'left')
  if (!axis || !left?.street) return undefined
  const fmt = (value: number) => formatMetres(value, false)
  const odd = rows.find(row => row.street?.odd) ?? left
  const even = rows.find(row => !row.street?.odd)
  const originalNumber = streetNumber(left.street.name)
  const number = copying ? nextStreetNumber(floorRows, originalNumber) : originalNumber ?? nextStreetNumber(floorRows)
  const copyX = axis.angle === 90 ? axis.start.x + (axis.leftExtent + axis.rightExtent) : axis.start.x
  const copyY = axis.angle === 0 ? axis.start.y - (axis.leftExtent + axis.rightExtent) : axis.start.y
  return {
    mode: left.street.mode ?? "both", id: copying ? newId() : left.street.id, original: rows, copying,
    number: String(number), x: fmt(copying ? copyX : axis.start.x), y: fmt(copying ? copyY : axis.start.y),
    angle: String(axis.angle), reverse: Boolean(left.reverse),
    count: String(rows.reduce((sum, row) => sum + row.sections.length, 0)),
    width: fmt(left.sections[0].lengthM), depth: fmt(odd.depthM),
    evenDepth: even && even.depthM !== odd.depthM ? fmt(even.depthM) : undefined, gap: fmt(left.street.gapM || 3),
    parity: left.street.odd ? 'left' : 'right', neighbour: '', direction: 'right',
  }
}

export function StreetDraftPanel({ draft, rows, preview, busy, onChange, close, save, pick, sketch, sourcePicker }: {
  sourcePicker?: ReactNode; draft: StreetDraft; rows: RackRow[]; preview?: RackRow[]; busy: boolean
  onChange: (draft: StreetDraft) => void; close: () => void; save: () => void; pick: () => void; sketch: () => void
}) {
  const streets = [...groupStreets(rows)].filter(([id, pair]) => id !== draft.id && (pair[0].angle === 0 || pair[0].angle === 90))
  const editing = draft.original && !draft.copying
  const title = editing ? 'Изменить улицу' : 'Новая улица'
  const axis = preview && (draft.neighbour || draft.wall || draft.autoCopy) ? streetAxis(preview) : undefined
  const calculated = axis ? { x: formatMetres(axis.start.x, false), y: formatMetres(axis.start.y, false), angle: formatMetres(axis.angle, false) } : undefined
  const angle = calculated?.angle ?? draft.angle
  const update = (patch: Partial<StreetDraft>) => {
    const resized = patch.width !== undefined || patch.count !== undefined || patch.mode !== undefined
    onChange({ ...draft, ...patch, ...(resized && { rectangleM: undefined }) })
  }
  const paired = !draft.mode || draft.mode === 'both'
  const split = paired && draft.evenDepth !== undefined
  const numberField = (key: 'x' | 'y' | 'width' | 'depth' | 'evenDepth' | 'gap', label: string, accessible: string) => {
    const coordinate = key === 'x' || key === 'y'
    return <label className="street-field"><span>{label}</span><div className="street-input">
      <input aria-label={accessible} inputMode="decimal" value={coordinate && calculated ? calculated[key] : draft[key]}
        onChange={event => update({ ...(coordinate && calculated ? { ...calculated, wall: undefined, neighbour: '' } : {}), ...(coordinate && { autoCopy: false }), [key]: event.currentTarget.value })} required/><span aria-hidden="true">м</span>
    </div></label>
  }
  return <aside className="inspector geometry-inspector street-panel" aria-label={title}>
    <div className="street-panel-heading"><span className="street-panel-icon"><Grid2X2 size={19}/></span><h2>{title}</h2>
      <button className="icon-button" disabled={busy} type="button" aria-label="Закрыть" onClick={close}><X size={16}/></button>
    </div>
    <form noValidate className="street-form" onSubmit={event => { event.preventDefault(); save() }}>
      {sourcePicker}
      {draft.copying && <section className="street-card"><h3>Копирование улицы</h3>
        <label className="street-field">Количество копий<div className="street-input">
          <input type="number" min={1} max={maxCopyCount} step={1} inputMode="numeric" value={draft.copies ?? '1'} onChange={e=>update({copies:e.target.value})}/>
        </div></label>
        <small>Это новые улицы, не считая исходной. На плане показана первая копия.</small>
      </section>}
      <section className="street-card street-card-identity" aria-label="Улица">
        <label className="street-field"><span>Номер улицы</span><div className="street-input"><Hash size={14} aria-hidden="true"/>
          <input type="text" inputMode="numeric" pattern="[0-9]+" aria-label="Номер улицы" value={draft.number}
            onChange={event => update({ number: event.currentTarget.value.replace(/[^0-9]/g, "") })} maxLength={6} required/>
        </div></label>
        <label className="street-field"><span>Стеллажи</span><div className="street-input">
          <input aria-label="Всего стеллажей" type="number" min={1} max={999} value={draft.count} onChange={event => update({ count: event.currentTarget.value })} required/>
        </div></label>
        <label className="street-field street-mode">Тип улицы
          <select aria-label="Тип улицы" value={draft.mode ?? 'both'} onChange={event => update({ mode: event.currentTarget.value as StreetMode })}>
            <option value="both">Нечётные + чётные</option><option value="odd">Только нечётные</option>
            <option value="even">Только чётные</option><option value="continuous">Сплошная</option>
          </select>
        </label>
      </section>
      <section className="street-card">
        <h3><Grid2X2 size={15}/> Габариты</h3>
        <div className="street-field-grid">
          {numberField('width', 'Длина секции', 'Длина секции, м')}
          {split ? numberField('gap', 'Проход', 'Проход внутри улицы, м') : numberField('depth', 'Глубина секции', 'Глубина секции, м')}
        </div>
        {draft.rectangleM && <small>Длина улицы {formatMetres(draft.rectangleM)} м · остаток распределён по секциям</small>}
        {paired && <label className="street-depth-toggle">
          <input type="checkbox" checked={split} onChange={event => update({ evenDepth: event.target.checked ? draft.depth : undefined })}/>
          Разные глубины стеллажей
        </label>}
        {split ? <div className="street-field-grid">
          {numberField('depth', 'Глубина нечётных', 'Глубина нечётных стеллажей, м')}
          {numberField('evenDepth', 'Глубина чётных', 'Глубина чётных стеллажей, м')}
        </div> : paired && numberField('gap', 'Проход внутри улицы', 'Проход внутри улицы, м')}
      </section>
      <section className="street-card">
        <h3><Move size={15}/> Положение</h3>
        <div className="street-field-grid">
          {numberField('x', 'Ось X', 'Координата X, м')}
          {numberField('y', 'Ось Y', 'Координата Y, м')}
        </div>
        {angle !== '0' && angle !== '90' && <small>Исходный угол {angle}° сохранится до выбора ориентации</small>}
        <div className="street-orientation" role="group" aria-label="Ориентация">
          {(['0', '90'] as const).map(value => <button key={value} type="button" aria-pressed={angle === value} onClick={() =>
            update({ ...(draft.autoCopy ? {} : calculated ?? {}), neighbour: '', angle: value })}>{value === '0' ? 'Горизонтально' : 'Вертикально'}</button>)}
        </div>
        <label className="street-field"><span>Размещение</span>
          <select aria-label="Размещение улицы" value={draft.autoCopy ? 'auto-copy' : draft.wall ? 'wall' : draft.neighbour} onChange={event => update({ ...(event.target.value === 'auto-copy' && draft.original ? {x:formatMetres(streetAxis(draft.original)!.start.x,false),y:formatMetres(streetAxis(draft.original)!.start.y,false)} : calculated ?? {}), autoCopy:event.target.value === 'auto-copy', wall: event.target.value === 'wall' ? 'left' : undefined, neighbour: ['wall','auto-copy'].includes(event.target.value) ? '' : event.target.value })}>
            {draft.copying && <option value="auto-copy">Авто · свободное место</option>}
            <option value="">По координатам X / Y</option><option value="wall">От стены</option>
            {streets.map(([id, pair]) => <option key={id} value={id}>Рядом с улицей {streetNumber(pair[0].street!.name)}</option>)}
          </select></label>
        {draft.wall && <div className="street-field-grid"><label className="street-field">Стена<select aria-label="Стена" value={draft.wall} onChange={event => update({ wall: event.target.value })}>
          <option value="left">Левая</option><option value="right">Правая</option><option value="top">Верхняя</option><option value="bottom">Нижняя</option>
        </select></label><label className="street-field">Отступ, м<div className="street-input"><input aria-label="Отступ, м" value={draft.inset ?? '0'} onChange={event => update({ inset: event.target.value })}/></div></label></div>}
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
          {(!draft.mode || draft.mode === 'both') && <label className="street-field"><span>Нечётные номера</span><select aria-label="Нечётные номера" value={draft.parity}
            onChange={event => update({ parity: event.currentTarget.value === 'right' ? 'right' : 'left' })}>
            <option value="left">Слева</option><option value="right">Справа</option>
          </select></label>}
        </div>
      </section>
      {draft.mode && draft.mode !== "both" && <button type="button" className="outline" onClick={sketch}>Задать прямоугольником</button>}
      <div className="street-actions">

        <button type="button" className="outline" disabled={busy} onClick={pick}><Crosshair size={14}/> Указать на плане</button>
        <button className="primary" disabled={busy}>{editing ? 'Применить изменения улицы' : draft.copying && Number(draft.copies)>1 ? 'Добавить копии · '+draft.copies : 'Добавить улицу'}</button>
      </div>
    </form>
  </aside>
}
