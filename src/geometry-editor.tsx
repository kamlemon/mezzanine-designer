import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Copy, Crosshair, Eye, Focus, Grid2X2, Hand, Layers3, Magnet, Maximize, Minus, Moon, MousePointer2, Plus, Redo2, Ruler, Scan, Sun, Trash2, Undo2, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { GeometryCanvas, initialCamera, limitedZoom } from './geometry-canvas'
import type { GeometryTool } from './geometry-canvas'
import { groupStreets, isMillimetre, parseMetres, roundM, rowConflicts, rowLength, rowWithin, sectionNumber, streetAxis, validDimension } from './geometry'
import type { RackRow, RowRectangle } from './geometry'
import { areaM2, findFloor, formatMetres, newId } from './projects'
import type { Floor, Workspace } from './projects'
import type { WorkspaceChange } from './project-storage'
import { draftFromPlan, planRow, RowDraftPanel, startRowDraft } from './row-draft'
import type { RowDraft } from './row-draft'
import { StreetDraftPanel, streetDraftFromRows, streetRows } from './street-draft'
import type { StreetDraft } from './street-draft'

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
  draftName?: string; clearDraftName: () => void; onDirtyChange: (dirty: boolean) => void
  exported: boolean; viewing: boolean; setViewing: (viewing: boolean) => void
}
type Selection = { ids: string[]; sections?: string[] }
let copiedStreet: RackRow[] | undefined
type Operation = { before: RackRow[]; after: RackRow[] }

function equalRows(left: RackRow[], right: RackRow[]) {
  return JSON.stringify(left) === JSON.stringify(right)
}

export function GeometryEditor({ floor, blockName, showInspector, light, grid, visible, toggleLight, toggleGrid, showRows, showInspectorPanel, change, draftName, clearDraftName, onDirtyChange, exported, viewing, setViewing }: EditorProps) {
  const storedRows = floor.layout.kind === 'geometry' ? floor.layout.rows : []
  const baseline = useRef({ rows: storedRows, name: floor.name, lengthM: floor.lengthM, widthM: floor.widthM })
  const [working, setWorking] = useState<RackRow[]>()
  const rows = working ?? storedRows
  const workingFloor: Floor = floor.layout.kind === 'geometry' ? { ...floor, layout: { ...floor.layout, rows } } : floor
  const dirty = Boolean(working && !equalRows(working, baseline.current.rows) || draftName && draftName !== baseline.current.name)
  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false) }, [dirty, onDirtyChange])
  const [camera, setCamera] = useState(initialCamera)
  const [tool, setTool] = useState<GeometryTool>('select')
  const [snap, setSnap] = useState(true)
  const [selection, setSelection] = useState<Selection>({ ids: [] })
  const [edit, setEdit] = useState<RowDraft>()
  const [streetDraft, setStreetDraft] = useState<StreetDraft>()
  const drafting = Boolean(edit || streetDraft)
  const [history, setHistory] = useState<{ past: Operation[]; future: Operation[] }>({ past: [], future: [] })
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const [error, setError] = useState('')
  const selectedRows = rows.filter(row => selection.ids.includes(row.id))
  const selected = useMemo(() => new Set(selection.ids), [selection.ids])
  const conflicts = useMemo(() => rowConflicts(rows), [rows])
  const current = selectedRows.length === 1 ? selectedRows[0] : undefined
  const sectionIds = useMemo(() => new Set(selection.sections), [selection.sections])
  const pickedSections = rows.flatMap(row => row.sections.filter(item => sectionIds.has(item.id) && !item.removed))
  const section = pickedSections.length === 1 ? current?.sections.find(item => sectionIds.has(item.id) && !item.removed) : undefined
  const last = history.past.at(-1), next = history.future[0]
  const canUndo = Boolean(last && equalRows(last.after, rows))
  const canRedo = Boolean(next && equalRows(next.before, rows))
  const totalSections = rows.reduce((sum, row) => sum + row.sections.filter(item => !item.removed).length, 0)
  const streets = useMemo(() => groupStreets(rows), [rows])
  const selectedStreet = !pickedSections.length && selectedRows.length === 2 && selectedRows[0].street?.id === selectedRows[1].street?.id ? selectedRows[0].street : undefined
  const streetPreview = useMemo(() => {
    if (!streetDraft) return undefined
    let index = 0
    try { return streetRows(streetDraft, rows, () => 'preview:' + index++) } catch { return undefined }
  }, [streetDraft, rows])

  const preview = useMemo(() => {
    if (!edit) return undefined
    try { return planRow(edit, floor, rows) } catch { return undefined }
  }, [edit, floor, rows])

  useEffect(() => {
    if (!showInspector) { setEdit(undefined); setStreetDraft(undefined); setTool('select') }
  }, [showInspector])

  function select(ids: string[], sectionId?: string, toggleSection?: boolean) {
    if (toggleSection && sectionId) {
      setSelection(current => ({
        ids: [...new Set([...current.ids, ...ids])],
        sections: current.sections?.includes(sectionId) ? current.sections.filter(id => id !== sectionId) : [...(current.sections ?? []), sectionId],
      }))
      return
    }
    setSelection({ ids, sections: sectionId ? [sectionId] : undefined })
  }

  function editStreet() {
    const draft = streetDraftFromRows(selectedRows, rows, false)
    if (!draft) return
    cancelEdit()
    setStreetDraft(draft); showInspectorPanel()
  }

  function pasteStreet(source: RackRow[]) {
    const draft = streetDraftFromRows(source, rows, true)
    if (!draft) return
    cancelEdit()
    // Keep an out-of-bounds proposal movable instead of silently committing a copy.
    setStreetDraft(draft); showInspectorPanel(); showRows()
  }

  function cloneStreet(moved: RackRow[]) {
    const draft = streetDraftFromRows(moved, rows, true)
    if (!draft) return
    const clones = moved.map(row => ({
      ...row, id: newId(), name: draft.name.slice(0, 94) + (row.street?.odd ? ' · Н' : ' · Ч'),
      sections: row.sections.map(section => ({ ...section, id: newId() })),
      street: row.street && { ...row.street, id: draft.id, name: draft.name },
    }))
    if (commit([...rows, ...clones])) select(clones.map(row => row.id))
  }

  async function save(before: RackRow[], after: RackRow[]) {
    if (saving.current) return false
    saving.current = true
    setBusy(true); setError('')
    try {
      if (after.some(row => !validDimension(rowLength(row)) || !rowWithin(row, floor.lengthM, floor.widthM))) {
        throw new Error('Ряд выходит за границы этажа. Скорректируйте положение или размеры.')
      }
      await change(data => {
        const match = findFloor(data.warehouses, floor.id)
        if (!match || match.floor.layout.kind !== 'geometry') throw new Error('Этот этаж был удалён.')
        if (!equalRows(match.floor.layout.rows, before) || match.floor.lengthM !== baseline.current.lengthM || match.floor.widthM !== baseline.current.widthM || draftName && match.floor.name !== baseline.current.name) {
          throw new Error('План изменён в другой вкладке. Повторите действие на обновлённом плане.')
        }
        match.floor.layout.rows = after
        if (draftName) match.floor.name = draftName
        match.warehouse.updatedAt = new Date().toISOString()
        return data
      })
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить геометрию.')
      return false
    } finally { saving.current = false; setBusy(false) }
  }

  function commit(after: RackRow[]) {
    if (viewing || saving.current) return false
    if (equalRows(rows, after)) return true
    if (after.some(row => !validDimension(rowLength(row)) || !rowWithin(row, floor.lengthM, floor.widthM))) {
      setError('Ряд выходит за границы этажа. Скорректируйте положение или размеры.')
      return false
    }
    if (!working && !draftName) baseline.current = { rows, name: floor.name, lengthM: floor.lengthM, widthM: floor.widthM }
    setError(''); setWorking(after)
    setHistory({ past: [...(canUndo ? history.past : []), { before: rows, after }].slice(-50), future: [] })
    return true
  }

  function undo() {
    if (!last || !canUndo || saving.current) return
    setError(''); setWorking(last.before)
    setHistory({ past: history.past.slice(0, -1), future: [last, ...history.future] })
  }

  function redo() {
    if (!next || !canRedo || saving.current) return
    setError(''); setWorking(next.after)
    setHistory({ past: [...history.past, next], future: history.future.slice(1) })
  }

  function begin(options: { mode: RowDraft['mode']; row?: RackRow }) {
    if (busy || viewing) return
    setError('')
    setStreetDraft(undefined)
    setEdit(startRowDraft(floor, rows, options.mode, options.row))
    setTool(options.mode === 'create' ? 'rectangle' : 'select')
    showRows()
    showInspectorPanel()
  }

  function cancelEdit() {
    if (busy) return
    setEdit(undefined); setStreetDraft(undefined); setError(''); setTool('select')
  }

  function updateDraft(patch: Partial<RowRectangle>, done: boolean) {
    if (busy) return
    if (streetDraft) {
      setStreetDraft(current => current && {
        ...current, neighbour: '', angle: streetPreview?.[0]?.angle === 90 ? '90' : streetPreview ? '0' : current.angle,
        x: patch.xM === undefined ? current.x : formatMetres(patch.xM, false),
        y: patch.yM === undefined ? current.y : formatMetres(patch.yM, false),
      })
    } else setEdit(current => current && draftFromPlan(current, patch))
    setError('')
    if (done) setTool('select')
  }

  function beginStreet() {
    if (busy || viewing) return
    const previous = [...streets.entries()].at(-1)
    let number = streets.size + 1
    const names = new Set(rows.flatMap(row => row.street ? [row.street.name] : []))
    while (names.has('Улица ' + String(number).padStart(2, '0'))) number++
    const unit = Math.min(1.2, floor.widthM / 5)
    setEdit(undefined); setError(''); setTool('select')
    setStreetDraft({
      id: newId(), name: 'Улица ' + String(number).padStart(2, '0'), x: formatMetres(floor.lengthM / 3, false),
      y: formatMetres(floor.widthM / 6, false), angle: '90', reverse: false, count: '8', width: formatMetres(unit, false),
      depth: '1', gap: '3', between: formatMetres(previous?.[1][0].street?.betweenM ?? 1, false), parity: 'left', neighbour: previous?.[0] ?? '', direction: 'right',
    })
    showRows(); showInspectorPanel()
  }

  async function submitStreet() {
    if (!streetDraft || busy || viewing) return
    let pair: RackRow[]
    try { pair = streetRows(streetDraft, rows, newId) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Проверьте параметры улицы.'); return }
    if (rows.some(row => row.street?.id !== streetDraft.id && row.street?.name.toLowerCase() === streetDraft.name.trim().toLowerCase())) {
      setError('Улица с таким номером или названием уже существует.'); return
    }
    if (!await commit([...rows.filter(row => row.street?.id !== streetDraft.id), ...pair])) return
    setStreetDraft(undefined); setTool('select'); select(pair.map(row => row.id))
  }

  function finishEditing() {
    cancelEdit()
    setWorking(undefined); clearDraftName(); setHistory({ past: [], future: [] })
    setViewing(true); setTool('pan'); select([])
  }

  async function saveAndView() {
    if (drafting) { setError('Сначала добавьте объект из боковой панели или закройте его черновик.'); return }
    if (!dirty || await save(baseline.current.rows, rows)) finishEditing()
  }

  function returnToEditing() {
    baseline.current = { rows: storedRows, name: floor.name, lengthM: floor.lengthM, widthM: floor.widthM }
    setViewing(false); setTool('select'); select([])
  }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || event.target instanceof HTMLElement && event.target.closest('.floor-rename')) return
      const key = event.key.toLowerCase()
      if (key === 'escape' && drafting) { event.preventDefault(); cancelEdit(); return }
      const textInput = event.target instanceof HTMLElement &&
        (event.target.matches('input, textarea, select') || event.target.isContentEditable)
      if ((event.ctrlKey || event.metaKey) && !textInput && !viewing && !drafting) {
        if ((event.code === 'KeyC' || key === 'c') && selectedStreet) {
          event.preventDefault(); copiedStreet = selectedRows; return
        }
        if ((event.code === 'KeyV' || key === 'v') && copiedStreet) {
          event.preventDefault(); pasteStreet(copiedStreet); return
        }
      }
      const undoKey = event.code === 'KeyZ' || key === 'z'
      const redoKey = event.code === 'KeyY' || key === 'y'
      if ((event.ctrlKey || event.metaKey) && (undoKey || redoKey)) {
        if (textInput && drafting) return
        if (!viewing && !drafting) {
          event.preventDefault()
          void (redoKey || event.shiftKey ? redo() : undo())
        }
        return
      }
      if (textInput || event.ctrlKey || event.metaKey || event.altKey) return
      if (key === 'delete' && !viewing && !drafting && pickedSections.length) { event.preventDefault(); void removeSection(); return }
      const item = toolItems.find(item => item.key.toLowerCase() === key)
      if (item && (!viewing || item.value === 'pan' || item.value === 'measure')) setTool(item.value)
      if (key === '0') setCamera(initialCamera)
      if (key === 'escape') { select([]); setTool(viewing ? 'pan' : 'select'); setError('') }
      if (key === 'n' && !drafting && !viewing) beginStreet()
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
    if (await commit(rows.map(row => row.id === updated.id ? updated : row)) && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
  }

  function removeSection() {
    if (!pickedSections.length || viewing || busy) return
    const removed = new Set(pickedSections.map(item => item.id))
    const after = rows.map(row => row.sections.some(section => removed.has(section.id))
      ? { ...row, sections: row.sections.map(section => removed.has(section.id) ? { ...section, removed: true as const } : section) }
      : row)
    if (commit(after)) select(selection.ids)
  }

  async function remove() {
    if (!selectedRows.length || viewing || !window.confirm(selectedStreet ? 'Удалить эту улицу и оба её ряда?' : 'Удалить выбранные ряды и их секции?')) return
    const streetIds = new Set(selectedRows.flatMap(row => row.street ? [row.street.id] : []))
    if (await commit(rows.filter(row => !selected.has(row.id) && !(row.street && streetIds.has(row.street.id))))) select([])
  }

  const sectionIndex = current && section ? current.sections.indexOf(section) : -1
  const sectionOffset = current && sectionIndex > 0
    ? roundM(current.sections.slice(0, sectionIndex).reduce((sum, item) => sum + item.lengthM, 0)) : 0
  return <>
    <section className={'workspace ' + (light ? 'light-workspace' : '')} aria-label="Область чертежа">
      <GeometryCanvas floor={workingFloor} light={light} grid={grid} visible={visible} camera={camera} setCamera={setCamera}
        tool={tool} snap={snap} selected={selected} sectionIds={sectionIds} conflicts={conflicts}
        editing={drafting} preview={preview} clone={viewing ? undefined : cloneStreet} streetPreview={streetPreview} updateDraft={updateDraft}
        select={select} move={viewing ? undefined : moved => {
          const replacements = new Map(moved.map(row => [row.id, row]))
          void commit(rows.map(row => replacements.get(row.id) ?? row))
        }}/>
      <div className="drawing-heading">
        <div className="eyebrow">{(blockName + ' / ' + (draftName ?? floor.name)).toLocaleUpperCase('ru')}</div>
        <h1>План мезонина</h1>
        <p>{formatMetres(floor.lengthM)} × {formatMetres(floor.widthM)} м · {areaM2(floor).toLocaleString('ru', { maximumFractionDigits: 6 })} м²</p>
      </div>
      <div className="canvas-actions geometry-actions">
        <div className="cluster session-actions">
          {viewing ? <button type="button" className="geometry-mode" onClick={returnToEditing}><Eye size={14}/> К редактированию</button> : <>
            <button type="button" className="session-save" disabled={busy} onClick={() => void saveAndView()}>Сохранить</button>
            <button type="button" className="session-discard" disabled={busy} onClick={finishEditing}>Не сохранять</button>
          </>}
        </div>
        {!viewing && <div className="cluster">
          <ToolButton icon={Undo2} label="Отменить (Ctrl+Z)" action={() => void undo()} disabled={busy || drafting || !canUndo}/>
          <ToolButton icon={Redo2} label="Повторить (Ctrl+Shift+Z)" action={() => void redo()} disabled={busy || drafting || !canRedo}/>
        </div>}
        <div className="cluster">
          <ToolButton icon={Grid2X2} label="Координатная сетка" active={grid} action={toggleGrid}/>
          <ToolButton icon={light ? Moon : Sun} label="Тема чертежа" action={toggleLight}/>
        </div>
      </div>
      <div className="cluster floating geometry-tools" aria-label="Инструменты">
        {toolItems.filter(item => !viewing || item.value === 'pan' || item.value === 'measure').map(item => <ToolButton key={item.value} icon={item.icon} label={item.label + ' (' + item.key + ')'} active={tool === item.value} action={() => setTool(item.value)}/>)}
        <span className="divider"/>
        {!viewing && <ToolButton icon={Magnet} label="Геометрическая привязка" active={snap} action={() => setSnap(!snap)}/>}
        <ToolButton icon={Focus} label="Вписать чертёж (0)" action={() => setCamera(initialCamera)}/>
        {!viewing && <>
          <span className="divider"/>
          <button className="geometry-add" onClick={beginStreet} disabled={drafting || busy} title="Новая улица (N)"><Plus size={16}/> <span>Улица</span></button>
          <button className="geometry-legacy" onClick={() => begin({ mode: 'create' })} disabled={drafting || busy} title="Отдельный ряд">Ряд</button>
        </>}
      </div>
      <div className="canvas-footer">
        <span>ПЛАН СВЕРХУ · {streets.size > 0 && streets.size + ' УЛ. · '}{rows.length} РЯД. · {totalSections} СЕКЦ.</span>
        <div className="cluster zoom">
          <ToolButton icon={Minus} label="Уменьшить" action={() => setCamera({ ...camera, zoom: limitedZoom(camera.zoom / 1.15) })}/>
          <button className="percentage" onClick={() => setCamera(initialCamera)} title="Сбросить масштаб">{Math.round(camera.zoom * 100)}%</button>
          <ToolButton icon={Plus} label="Увеличить" action={() => setCamera({ ...camera, zoom: limitedZoom(camera.zoom * 1.15) })}/>
          <span className="divider"/>
          <ToolButton icon={Maximize} label="Показать целиком" action={() => setCamera(initialCamera)}/>
        </div>
      </div>
      {(error && !drafting) || exported || tool !== 'select' && tool !== 'pan' ? <div className={'toast geometry-toast' + (error && !drafting ? ' geometry-error' : '')} role={error && !drafting ? 'alert' : 'status'}>
        {error && !drafting ? <>{error}<ToolButton icon={X} label="Закрыть сообщение" action={() => setError('')}/></> : exported ? 'Чертёж экспортирован' :
          tool === 'rectangle' ? 'Протяните между противоположными углами ряда' : tool === 'place' ? streetDraft ? 'Укажите начало оси улицы' : 'Укажите начало ряда на плане' : tool === 'box' ? 'Протяните рамку вокруг рядов' : 'Выберите две точки на плане'}
      </div> : null}
    </section>
    {streetDraft ? <StreetDraftPanel draft={streetDraft} rows={rows} preview={streetPreview} busy={busy} error={error}
      onChange={draft => { setStreetDraft(draft); setError('') }} close={cancelEdit} save={() => void submitStreet()}
      pick={() => setTool('place')}/>
    : edit ? <RowDraftPanel draft={edit} rows={rows} preview={preview} busy={busy} error={error} activeTool={tool}
      change={draft => { setEdit(draft); setError('') }} close={cancelEdit} save={() => void submit()}
      sketch={next => { setError(''); setTool(current => current === next ? 'select' : next) }}/>
    : showInspector && viewing ? <aside className="inspector geometry-inspector"><div className="panel-title">Детализация</div></aside>
    : showInspector && <aside className="inspector geometry-inspector">
      <div className="panel-title">Свойства <Crosshair size={15}/></div>
      <div className="inspector-object"><div className="object-icon"><Layers3 size={19}/></div><div>
        <strong>{selectedStreet?.name ?? current?.name ?? (selectedRows.length ? 'Выбрано рядов: ' + selectedRows.length : floor.name)}</strong>
        <small>{selectedStreet ? 'Два ряда' : current?.street && section ? current.street.name + ' · Стеллаж ' + sectionNumber(current, sectionIndex) : current ? 'Предварительный ряд' : selectedRows.length ? 'Множественное выделение' : 'План мезонина'}</small>
      </div></div>
      {selectedStreet && <div className="properties geometry-properties">
        <h2>Стеллажи · {selectedRows.reduce((count, row) => count + row.sections.filter(item => !item.removed).length, 0)}</h2>
        <button className="outline" type="button" onClick={editStreet}>Изменить улицу</button>
        <button className="outline" type="button" onClick={() => pasteStreet(selectedRows)}><Copy size={14}/> Копировать улицу</button>
      </div>}
      {pickedSections.length > 1 && <div className="properties"><h2>Выбрано стеллажей · {pickedSections.length}</h2>
        <button className="outline danger" type="button" onClick={removeSection}><Trash2 size={14}/> Удалить выбранные стеллажи</button>
      </div>}
      {current && !current.street && !viewing && <div className="properties geometry-properties">
        <button className="outline" disabled={busy} onClick={() => begin({ mode: 'edit', row: current })}>Изменить ряд</button>
        <button className="outline" disabled={busy} onClick={() => begin({ mode: 'copy', row: current })}><Copy size={14}/> Копировать ряд</button>
      </div>}
      {current && <div className="properties geometry-properties">
        <h2>Секции · {current.sections.filter(item => !item.removed).length}</h2>
        <label className="geometry-field">Выбрать секцию
          <select aria-label="Секция" value={section?.id ?? ''} onChange={event => select([current.id], event.currentTarget.value)}>
            <option value="">Весь ряд</option>
            {current.sections.map((item, index) => !item.removed && <option value={item.id} key={item.id}>{current.street ? 'Стеллаж' : 'Секция'} {sectionNumber(current, index)} · {formatMetres(item.lengthM)} м</option>)}
          </select>
        </label>
        {section && !viewing && <button className="outline danger" disabled={busy} onClick={() => void removeSection()}>
          <Trash2 size={14}/> Удалить стеллаж {sectionNumber(current, sectionIndex)}
        </button>}
        {section && !current.street && !viewing && <form className="geometry-field" key={section.id + ':' + section.lengthM + ':' + sectionOffset} onSubmit={updateSection}>
          <div className="section-offset">Секция {sectionIndex + 1} · начало {formatMetres(sectionOffset)} м от начала ряда</div>
          <label className="geometry-field">Длина секции, м<input name="length" inputMode="decimal" defaultValue={formatMetres(section.lengthM, false)} required/></label>
          {sectionIndex > 0 && <label className="geometry-field" title="Изменяет длину предыдущей секции">Начало секции, м<input name="offset" inputMode="decimal" defaultValue={formatMetres(sectionOffset, false)} required/></label>}
          <button className="outline" disabled={busy}>Применить параметры секции</button>
        </form>}
      </div>}
      {!viewing && selectedRows.length > 0 && !pickedSections.length && (!current?.street || selectedStreet) && <div className="properties"><button className="outline danger" disabled={busy} onClick={() => void remove()}><Trash2 size={14}/> {selectedStreet ? 'Удалить улицу' : selectedRows.length > 1 ? 'Удалить выбранные ряды' : 'Удалить ряд'}</button></div>}
      {!selectedRows.length && <div className="properties">
          {!viewing && <button className="outline" disabled={busy} onClick={beginStreet}><Plus size={14}/> Новая улица</button>}
          {streets.size > 0 && <div className="geometry-row-list">{[...streets].map(([id, pair]) =>
            <button type="button" className="layer" key={id} onClick={() => { showRows(); select(pair.map(row => row.id)) }}>{pair[0].street?.name}</button>)}</div>}
          <h2>Отдельные ряды · {rows.filter(row => !row.street).length}</h2>
          {rows.some(row => !row.street) ? <div className="geometry-row-list">{rows.filter(row => !row.street).map(row => <button key={row.id} className="layer" onClick={() => { showRows(); select([row.id]) }}>{row.name}<small>{row.sections.filter(section => !section.removed).length} секц.</small></button>)}</div> :
            !viewing && <button className="outline" onClick={() => begin({ mode: 'create' })}><Plus size={14}/> Новый ряд</button>}
        </div>}
      {conflicts.size > 0 && <div className="properties geometry-warnings"><h2>Пересечения · {conflicts.size} ряд.</h2>{rows.filter(row => conflicts.has(row.id)).map(row =>
        <button key={row.id} className="layer" onClick={() => { showRows(); select([row.id]); setCamera(initialCamera) }}>{row.name}</button>)}</div>}
    </aside>}
  </>
}
