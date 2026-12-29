import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Copy, Crosshair, Focus, Grid2X2, Hand, Layers3, Magnet, Maximize, Minus, Moon, MousePointer2, Plus, Redo2, Ruler, Scan, Sun, Trash2, Undo2, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { GeometryCanvas, initialCamera, limitedZoom } from './geometry-canvas'
import type { GeometryTool } from './geometry-canvas'
import { boundsOf, isMillimetre, parseMetres, roundM, rowConflicts, rowCorners, rowLength, rowWithin, validDimension } from './geometry'
import type { RackRow, RowRectangle } from './geometry'
import { areaM2, findFloor, formatMetres, newId } from './projects'
import type { Floor, Workspace } from './projects'
import type { WorkspaceChange } from './project-storage'
import { draftFromPlan, planRow, RowDraftPanel, startRowDraft } from './row-draft'
import type { RowDraft } from './row-draft'

export const geometryLayers = [
  { index: 0, name: 'Оси и размеры' },
  { index: 1, name: 'Стеллажные ряды' },
  { index: 4, name: 'Настил' },
]

const toolItems: { value: GeometryTool; label: string; key: string; icon: LucideIcon }[] = [
  { value: 'select', label: 'Выбор', key: 'V', icon: MousePointer2 },
  { value: 'pan', label: 'Перемещение', key: 'H', icon: Hand },
  { value: 'box', label: 'Выделение рамкой', key: 'B', icon: Scan },
  { value: 'measure', label: 'Измерение', key: 'M', icon: Ruler },
]

function ToolButton({ icon: Icon, label, action, active, disabled }: { icon: LucideIcon; label: string; action: () => void; active?: boolean; disabled?: boolean }) {
  return <button type="button" className={'icon-button' + (active ? ' active' : '')} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={action}><Icon size={16}/></button>
}

type EditorProps = {
  floor: Floor; blockName: string; showInspector: boolean; light: boolean; grid: boolean; visible: boolean[]
  toggleLight: () => void; toggleGrid: () => void; showRows: () => void; showInspectorPanel: () => void
  change: (update: WorkspaceChange) => Promise<Workspace>
  exported: boolean
}
type Selection = { ids: string[]; section?: string }
type Operation = { before: RackRow[]; after: RackRow[] }

function equalRows(left: RackRow[], right: RackRow[]) {
  return JSON.stringify(left) === JSON.stringify(right)
}

export function GeometryEditor({ floor, blockName, showInspector, light, grid, visible, toggleLight, toggleGrid, showRows, showInspectorPanel, change, exported }: EditorProps) {
  const rows = floor.layout.kind === 'geometry' ? floor.layout.rows : []
  const [camera, setCamera] = useState(initialCamera)
  const [tool, setTool] = useState<GeometryTool>('select')
  const [snap, setSnap] = useState(true)
  const [selection, setSelection] = useState<Selection>({ ids: [] })
  const [edit, setEdit] = useState<RowDraft>()
  const [history, setHistory] = useState<{ past: Operation[]; future: Operation[] }>({ past: [], future: [] })
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const selectedRows = rows.filter(row => selection.ids.includes(row.id))
  const selected = useMemo(() => new Set(selection.ids), [selection.ids])
  const conflicts = useMemo(() => rowConflicts(rows), [rows])
  const current = selectedRows.length === 1 ? selectedRows[0] : undefined
  const section = current?.sections.find(item => item.id === selection.section)
  const last = history.past.at(-1), next = history.future[0]
  const canUndo = Boolean(last && equalRows(last.after, rows))
  const canRedo = Boolean(next && equalRows(next.before, rows))
  const totalSections = rows.reduce((sum, row) => sum + row.sections.length, 0)

  const preview = useMemo(() => {
    if (!edit) return undefined
    try { return planRow(edit, floor, rows) } catch { return undefined }
  }, [edit, floor, rows])

  useEffect(() => {
    if (!showInspector) { setEdit(undefined); setTool('select') }
  }, [showInspector])

  function select(ids: string[], sectionId?: string) {
    setSelection({ ids, section: sectionId })
  }

  async function save(before: RackRow[], after: RackRow[]) {
    if (saving.current) return false
    saving.current = true
    setBusy(true); setError(''); setSaved(false)
    try {
      if (after.some(row => !validDimension(rowLength(row)) || !rowWithin(row, floor.lengthM, floor.widthM))) {
        throw new Error('Ряд выходит за границы этажа. Скорректируйте положение или размеры.')
      }
      await change(data => {
        const match = findFloor(data.warehouses, floor.id)
        if (!match || match.floor.layout.kind !== 'geometry') throw new Error('Этот этаж был удалён.')
        if (!equalRows(match.floor.layout.rows, before) || match.floor.lengthM !== floor.lengthM || match.floor.widthM !== floor.widthM) {
          throw new Error('План изменён в другой вкладке. Повторите действие на обновлённом плане.')
        }
        match.floor.layout.rows = after
        match.warehouse.updatedAt = new Date().toISOString()
        return data
      })
      setSaved(true)
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить геометрию.')
      return false
    } finally { saving.current = false; setBusy(false) }
  }

  async function commit(after: RackRow[]) {
    if (equalRows(rows, after)) return true
    if (!await save(rows, after)) return false
    setHistory({ past: [...(canUndo ? history.past : []), { before: rows, after }].slice(-50), future: [] })
    return true
  }

  async function undo() {
    if (!last || !canUndo || !await save(last.after, last.before)) return
    setHistory({ past: history.past.slice(0, -1), future: [last, ...history.future] })
  }

  async function redo() {
    if (!next || !canRedo || !await save(next.before, next.after)) return
    setHistory({ past: [...history.past, next], future: history.future.slice(1) })
  }

  function begin(options: { mode: RowDraft['mode']; row?: RackRow }) {
    if (busy) return
    setError('')
    setEdit(startRowDraft(floor, rows, options.mode, options.row))
    setTool(options.mode === 'create' ? 'rectangle' : 'select')
    showRows()
    showInspectorPanel()
  }

  function cancelEdit() {
    if (busy) return
    setEdit(undefined); setError(''); setTool('select')
  }

  function updateDraft(patch: Partial<RowRectangle>, done: boolean) {
    if (busy) return
    setEdit(current => current && draftFromPlan(current, patch))
    setError('')
    if (done) setTool('select')
  }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      const key = event.key.toLowerCase()
      if (key === 'escape' && edit) { event.preventDefault(); cancelEdit(); return }
      if (event.target instanceof HTMLElement && (event.target.matches('input, textarea, select') || event.target.isContentEditable)) return
      if ((event.ctrlKey || event.metaKey) && key === 'z') {
        event.preventDefault()
        if (!edit) void (event.shiftKey ? redo() : undo())
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const item = toolItems.find(item => item.key.toLowerCase() === key)
      if (item) setTool(item.value)
      if (key === '0') setCamera(initialCamera)
      if (key === 'escape') { select([]); setTool('select'); setError('') }
      if (key === 'n' && !edit) begin({ mode: 'create' })
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })

  async function submit() {
    if (!edit || busy) return
    let row: RackRow
    try {
      row = planRow(edit, floor, rows)
      row.sections = row.sections.map(section =>
        edit.mode !== 'edit' || section.id.startsWith('draft:') ? { ...section, id: newId() } : section)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Проверьте параметры ряда.')
      return
    }
    const after = edit.mode === 'edit' ? rows.map(item => item.id === row.id ? row : item) : [...rows, row]
    if (edit.mode === 'edit') {
      const current = rows.find(item => item.id === row.id)
      if (!current || JSON.stringify(current) !== JSON.stringify(edit.original)) {
        setError('Ряд изменился в другой вкладке. Закройте форму и откройте его снова.'); return
      }
    }
    if (!await commit(after)) return
    showRows(); showInspectorPanel()
    select([row.id])
    setEdit(undefined); setTool('select')
  }

  async function updateSection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!current || !section) return
    const values = new FormData(event.currentTarget)
    const lengthM = parseMetres(values.get('length'))
    if (!validDimension(lengthM)) { setError('Укажите положительную длину секции с точностью до 0,001 м.'); return }
    const sections = current.sections.map(item => item.id === section.id ? { ...item, lengthM } : item)
    if (sectionIndex > 0) {
      const offset = parseMetres(values.get('offset'))
      const previous = sections[sectionIndex - 1]
      const previousLength = roundM(previous.lengthM + offset - sectionOffset)
      if (!isMillimetre(offset) || !validDimension(previousLength)) {
        setError('Оставьте предыдущей секции не менее 0,001 м.'); return
      }
      sections[sectionIndex - 1] = { ...previous, lengthM: previousLength }
    }
    const updated = { ...current, sections }
    await commit(rows.map(row => row.id === updated.id ? updated : row))
  }

  async function remove() {
    if (!selectedRows.length || !window.confirm('Удалить выбранные ряды и их секции?')) return
    if (await commit(rows.filter(row => !selected.has(row.id)))) select([])
  }

  const sectionIndex = current && section ? current.sections.indexOf(section) : -1
  const sectionOffset = current && sectionIndex > 0
    ? roundM(current.sections.slice(0, sectionIndex).reduce((sum, item) => sum + item.lengthM, 0)) : 0
  const bounds = current && boundsOf(rowCorners(current))
  return <>
    <section className={'workspace ' + (light ? 'light-workspace' : '')} aria-label="Область чертежа">
      <GeometryCanvas floor={floor} light={light} grid={grid} visible={visible} camera={camera} setCamera={setCamera}
        tool={tool} snap={snap} selected={selected} sectionId={section?.id} conflicts={conflicts}
        editing={Boolean(edit)} preview={preview} updateDraft={updateDraft}
        select={select} move={moved => {
          const replacements = new Map(moved.map(row => [row.id, row]))
          void commit(rows.map(row => replacements.get(row.id) ?? row))
        }}/>
      <div className="drawing-heading">
        <div className="eyebrow">{(blockName + ' / ' + floor.name).toLocaleUpperCase('ru')}</div>
        <h1>План мезонина</h1>
        <p>{formatMetres(floor.lengthM)} × {formatMetres(floor.widthM)} м · {areaM2(floor).toLocaleString('ru', { maximumFractionDigits: 6 })} м²</p>
      </div>
      <div className="canvas-actions geometry-actions">
        <div className="cluster">
          <ToolButton icon={Undo2} label="Отменить (Ctrl+Z)" action={() => void undo()} disabled={busy || Boolean(edit) || !canUndo}/>
          <ToolButton icon={Redo2} label="Повторить (Ctrl+Shift+Z)" action={() => void redo()} disabled={busy || Boolean(edit) || !canRedo}/>
        </div>
        <div className="cluster">
          <ToolButton icon={Grid2X2} label="Координатная сетка" active={grid} action={toggleGrid}/>
          <ToolButton icon={light ? Moon : Sun} label="Тема чертежа" action={toggleLight}/>
        </div>
      </div>
      <div className="cluster floating geometry-tools" aria-label="Инструменты">
        {toolItems.map(item => <ToolButton key={item.value} icon={item.icon} label={item.label + ' (' + item.key + ')'} active={tool === item.value} action={() => setTool(item.value)}/>)}
        <span className="divider"/>
        <ToolButton icon={Magnet} label="Геометрическая привязка" active={snap} action={() => setSnap(!snap)}/>
        <ToolButton icon={Focus} label="Вписать чертёж (0)" action={() => setCamera(initialCamera)}/>
        <span className="divider"/>
        <button className="geometry-add" onClick={() => begin({ mode: 'create' })} disabled={Boolean(edit) || busy} title="Новый ряд (N)"><Plus size={16}/> <span>Ряд</span></button>
      </div>
      <div className="canvas-footer">
        <span>ПЛАН СВЕРХУ · {rows.length} РЯД. · {totalSections} СЕКЦ.</span>
        <div className="cluster zoom">
          <ToolButton icon={Minus} label="Уменьшить" action={() => setCamera({ ...camera, zoom: limitedZoom(camera.zoom / 1.15) })}/>
          <button className="percentage" onClick={() => setCamera(initialCamera)} title="Сбросить масштаб">{Math.round(camera.zoom * 100)}%</button>
          <ToolButton icon={Plus} label="Увеличить" action={() => setCamera({ ...camera, zoom: limitedZoom(camera.zoom * 1.15) })}/>
          <span className="divider"/>
          <ToolButton icon={Maximize} label="Показать целиком" action={() => setCamera(initialCamera)}/>
        </div>
      </div>
      {(error && !edit) || exported || tool !== 'select' && tool !== 'pan' ? <div className={'toast geometry-toast' + (error && !edit ? ' geometry-error' : '')} role={error && !edit ? 'alert' : 'status'}>
        {error && !edit ? <>{error}<ToolButton icon={X} label="Закрыть сообщение" action={() => setError('')}/></> : exported ? 'Чертёж экспортирован' :
          tool === 'rectangle' ? 'Протяните между противоположными углами ряда' : tool === 'angled' ?
          'Три точки: начало, конец продольной стороны и глубина' : tool === 'place' ? 'Укажите начало ряда на плане' : tool === 'box' ? 'Протяните рамку вокруг рядов' : 'Выберите две точки на плане'}
      </div> : null}
    </section>
    {edit ? <RowDraftPanel draft={edit} rows={rows} preview={preview} busy={busy} error={error} activeTool={tool}
      change={draft => { setEdit(draft); setError('') }} close={cancelEdit} save={() => void submit()}
      sketch={next => { setError(''); setTool(current => current === next ? 'select' : next) }}/>
    : showInspector && <aside className="inspector geometry-inspector">
      <div className="panel-title">Свойства <Crosshair size={15}/></div>
      <div className="inspector-object"><div className="object-icon"><Layers3 size={19}/></div><div>
        <strong>{current?.name ?? (selectedRows.length ? 'Выбрано рядов: ' + selectedRows.length : floor.name)}</strong>
        <small>{current ? 'Предварительный ряд' : selectedRows.length ? 'Множественное выделение' : 'План мезонина'}</small>
      </div></div>
      {current && bounds && <div className="properties geometry-properties">
        <h2>Габариты и положение</h2>
        <dl>
          <dt>Координаты X / Y</dt><dd>{formatMetres(current.xM)} / {formatMetres(current.yM)} м</dd>
          <dt>Длина × глубина</dt><dd>{formatMetres(rowLength(current))} × {formatMetres(current.depthM)} м</dd>
          <dt>Поворот</dt><dd>{formatMetres(current.angle)}°</dd>
          <dt>Отступы слева / снизу</dt><dd>{formatMetres(Math.max(0, bounds.minX))} / {formatMetres(Math.max(0, bounds.minY))} м</dd>
          <dt>Отступы справа / сверху</dt><dd>{formatMetres(Math.max(0, floor.lengthM - bounds.maxX))} / {formatMetres(Math.max(0, floor.widthM - bounds.maxY))} м</dd>
        </dl>
        <button className="outline" disabled={busy} onClick={() => begin({ mode: 'edit', row: current })}>Изменить ряд</button>
        <button className="outline" disabled={busy} onClick={() => begin({ mode: 'copy', row: current })}><Copy size={14}/> Копировать ряд</button>
      </div>}
      {current && <div className="properties geometry-properties">
        <h2>Секции · {current.sections.length}</h2>
        <label className="geometry-field">Выбрать секцию
          <select aria-label="Секция" value={section?.id ?? ''} onChange={event => select([current.id], event.currentTarget.value)}>
            <option value="">Весь ряд</option>
            {current.sections.map((item, index) => <option value={item.id} key={item.id}>Секция {index + 1} · {formatMetres(item.lengthM)} м</option>)}
          </select>
        </label>
        {section && <form className="geometry-field" key={section.id + ':' + section.lengthM + ':' + sectionOffset} onSubmit={updateSection}>
          <div className="section-offset">Секция {sectionIndex + 1} · начало {formatMetres(sectionOffset)} м от начала ряда</div>
          <label className="geometry-field">Длина секции, м<input name="length" inputMode="decimal" defaultValue={formatMetres(section.lengthM, false)} required/></label>
          {sectionIndex > 0 && <label className="geometry-field" title="Изменяет длину предыдущей секции">Начало секции, м<input name="offset" inputMode="decimal" defaultValue={formatMetres(sectionOffset, false)} required/></label>}
          <button className="outline" disabled={busy}>Применить параметры секции</button>
        </form>}
      </div>}
      {selectedRows.length ? <div className="properties"><button className="outline danger" disabled={busy} onClick={() => void remove()}><Trash2 size={14}/> {selectedRows.length > 1 ? 'Удалить выбранные ряды' : 'Удалить ряд'}</button></div> :
        <div className="properties">
          <h2>Стеллажные ряды · {rows.length}</h2>
          {rows.length ? <div className="geometry-row-list">{rows.map(row => <button key={row.id} className="layer" onClick={() => { showRows(); select([row.id]) }}>{row.name}<small>{row.sections.length} секц.</small></button>)}</div> :
            <button className="outline" onClick={() => begin({ mode: 'create' })}><Plus size={14}/> Новый ряд</button>}
        </div>}
      {conflicts.size > 0 && <div className="properties geometry-warnings"><h2>Пересечения · {conflicts.size} ряд.</h2>{rows.filter(row => conflicts.has(row.id)).map(row =>
        <button key={row.id} className="layer" onClick={() => { showRows(); select([row.id]); setCamera(initialCamera) }}>{row.name}</button>)}</div>}
      {saved && <div className="sidebar-footer" role="status">Геометрия сохранена</div>}
    </aside>}
  </>
}
