import { PlacedZoneColor } from './zone-color-field'
import { FloorStreetPicker } from './floor-street-picker'
import { copyPositions, duplicateStreet, makeStreetCopies, translated } from './street-copies'
import { Conflict } from './conflict'
import { checkVersion, ConcurrentEdit, replayRows, touch } from './concurrency'
import { checkProjectEditSize, checkProjectSize, maxProjectBytes, projectByteLength } from './project-format'
import { validateWarehouse } from './project-validation'
import { createPortal } from 'react-dom'
import { Library } from './library'
import type { useErrors } from './notifications'
import type { ZoneTemplate } from './projects'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, Copy, Crosshair, Eye, Focus, Grid2X2, Hand, Layers3, Magnet, Maximize, Minus, Moon, MousePointer2, Plus, Redo2, Ruler, Scan, Sun, Trash2, Undo2, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { GeometryCanvas, initialCamera, limitedZoom } from './geometry-canvas'
import type { GeometryTool } from './geometry-canvas'
import { asStreets, boundsOf, rowCorners, groupStreets, streetAxis, parseMetres, roundM, rowConflicts, rowLength, rowWithin, sectionNumber, streetNumber, validDimension } from './geometry'
import type { RackRow, RowRectangle } from './geometry'
import { areaM2, findFloor, formatMetres, newId } from './projects'
import type { Floor, Workspace, Warehouse } from './projects'
import type { WorkspaceChange } from './project-storage'
import { nextStreetNumber, StreetDraftPanel, streetDraftFromRows, streetRows } from './street-draft'
import type { StreetDraft } from './street-draft'

export const geometryLayers = [
  { index: 0, name: 'Оси и размеры' },
  { index: 1, name: 'Улицы и зоны' },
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
  report: ReturnType<typeof useErrors>['report']; libraryHost: HTMLDivElement | null; library: Workspace['library']
  warehouse: Warehouse; floor: Floor; blockName: string; showInspector: boolean; light: boolean; grid: boolean; visible: boolean[]
  toggleLight: () => void; toggleGrid: () => void; showRows: () => void; showInspectorPanel: () => void
  refresh: () => Promise<Workspace>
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

export function GeometryEditor({ refresh, report, libraryHost, library, floor: incoming, warehouse, blockName, showInspector, light, grid, visible, toggleLight, toggleGrid, showRows, showInspectorPanel, change, draftName, clearDraftName, onDirtyChange, exported, viewing, setViewing }: EditorProps) {
  const [snapshot, setSnapshot] = useState(incoming)
  const floor = viewing ? incoming : snapshot
  const storedRows = useMemo(() => floor.layout.kind === 'geometry' ? asStreets(floor.layout.rows) : [], [floor.layout])
  const [conflict, setConflict] = useState<{ latest: Floor; reason?: string }>()
  const [working, setWorking] = useState<RackRow[]>()
  const rows = working ?? storedRows
  const workingFloor = useMemo<Floor>(() => floor.layout.kind === 'geometry'
    ? { ...floor, layout: { ...floor.layout, rows } } : floor, [floor, rows])
  const modified = useMemo(() => Boolean(working && !equalRows(working, storedRows)), [working, storedRows])
  const [camera, setCamera] = useState(initialCamera)
  const [tool, setTool] = useState<GeometryTool>(viewing ? 'pan' : 'select')
  const [snap, setSnap] = useState(true)
  const [selection, setSelection] = useState<Selection>({ ids: [] })
  const [zone, setZone] = useState<ZoneTemplate>()
  const [streetDraft, setStreetDraft] = useState<StreetDraft>()
  const drafting = Boolean(zone || streetDraft)
  const dirty = Boolean(drafting || modified || draftName && draftName !== floor.name)
  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false) }, [dirty, onDirtyChange])
  const [history, setHistory] = useState<{ past: Operation[]; future: Operation[] }>({ past: [], future: [] })
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  function setError(message: string) {
    if (!message) return
    const invalid = rows.find(row => !rowWithin(row, floor.lengthM, floor.widthM))
    const field = /глубину нечётных/.test(message) ? 'Глубина нечётных стеллажей, м'
      : /глубину чётных/.test(message) ? 'Глубина чётных стеллажей, м'
      : /стеллажей/.test(message) ? 'Всего стеллажей' : /номер/i.test(message) ? 'Номер улицы' : /отступ/.test(message) ? 'Отступ, м'
      : /глубин/.test(message) ? 'Глубина секции, м' : /проход/.test(message) ? 'Проход внутри улицы, м'
      : /координату X/.test(message) ? 'Координата X, м' : /координату Y/.test(message) ? 'Координата Y, м'
      : /Предыдущ|предыдущ/.test(message) ? 'Начало секции, м' : 'Длина секции, м'
    report(message, () => {
      showInspectorPanel()
      if (invalid && message.includes('границ')) { locate(invalid); return }
      const target = document.querySelector<HTMLInputElement>('.geometry-inspector [aria-label="' + field + '"], .geometry-inspector input[name="' + (field.startsWith('Глуб') ? 'depth' : field.startsWith('Начало') ? 'offset' : 'length') + '"]')
      const control = target ?? document.querySelector<HTMLElement>('.street-actions .primary, .session-save')
      control?.focus()
      control?.scrollIntoView({ block: 'center' })
    })
  }
  function locate(row: RackRow) {
    showInspectorPanel()
    const group = rows.filter(item => item.id === row.id || row.street && row.street.id === item.street?.id)
    const b = boundsOf(group.flatMap(item => rowCorners(item)))
    const canvas = document.querySelector('.workspace canvas')!
    const scale = Math.min((canvas.clientWidth - 190) / floor.lengthM, (canvas.clientHeight - 234) / floor.widthM)
    const zoom = limitedZoom(Math.min(4, .55 * canvas.clientWidth / (b.maxX - b.minX) / scale, .55 * canvas.clientHeight / (b.maxY - b.minY) / scale))
    setCamera({ zoom, pan: { x: (floor.lengthM - b.minX - b.maxX) * scale * zoom / 2, y: (b.minY + b.maxY - floor.widthM) * scale * zoom / 2 } })
    setTool('select'); showRows(); select(group.map(item => item.id))
  }
  const selectedRows = rows.filter(row => selection.ids.includes(row.id))
  const selected = useMemo(() => new Set(selection.ids), [selection.ids])
  const conflicts = useMemo(() => rowConflicts(rows), [rows])
  const current = selectedRows.length === 1 ? selectedRows[0] : undefined
  const sectionIds = useMemo(() => new Set(selection.sections), [selection.sections])
  const pickedSections = useMemo(() => sectionIds.size
    ? rows.flatMap(row => row.sections.filter(item => sectionIds.has(item.id) && !item.removed)) : [], [rows, sectionIds])
  const section = pickedSections.length === 1 ? current?.sections.find(item => sectionIds.has(item.id) && !item.removed) : undefined
  const last = history.past.at(-1), next = history.future[0]
  const canUndo = last?.after === rows
  const canRedo = next?.before === rows
  const outside = useMemo(() => rows.find(row => !rowWithin(row, floor.lengthM, floor.widthM)), [rows, floor])
  useEffect(() => {
    if (outside && !viewing) report('Объект за контуром. Переместите его внутрь перед сохранением.', () => locate(outside))
  }, [outside?.id, viewing])
  const totalSections = useMemo(() => rows.filter(row => !row.zoneIcon)
    .reduce((sum, row) => sum + row.sections.filter(item => !item.removed).length, 0), [rows])
  const warnings = useMemo(() => [...new Map(rows.filter(row => conflicts.has(row.id))
    .map(row => [row.street?.id ?? row.id, row])).values()], [rows, conflicts])
  const streets = useMemo(() => groupStreets(rows), [rows])
  const firstStreet = selectedRows[0]?.street
  const selectedStreet = !pickedSections.length && firstStreet && streets.get(firstStreet.id)?.length === selectedRows.length &&
    selectedRows.every(row => row.street?.id === firstStreet.id) ? firstStreet : undefined
  const streetPreview = useMemo(() => {
    if (!streetDraft) return undefined
    let index = 0
    try {
      const shape = streetRows(streetDraft, rows, () => 'preview:' + index++, floor)
      if (!streetDraft.autoCopy) return shape
      let position
      try { [position] = copyPositions(shape,rows,floor,Number(streetDraft.copies ?? '1'),true,streetDraft.otherFloor) }
      catch { [position] = copyPositions(shape,rows,floor,1,true,streetDraft.otherFloor) }
      return translated(shape,position)
    } catch { return undefined }
  }, [streetDraft, rows, floor])


  function select(ids: string[], sectionId?: string, toggleSection?: boolean) {
    if (sectionId && rows.some(row => row.zoneIcon && ids.includes(row.id))) {
      setSelection({ ids }); return
    }
    if (toggleSection && sectionId) {
      const sections = selection.sections?.includes(sectionId) ? selection.sections.filter(id => id !== sectionId) : [...(selection.sections ?? []), sectionId]
      setSelection({ ids: rows.filter(row => row.sections.some(item => sections.includes(item.id))).map(row => row.id), sections })
      return
    }
    const whole = new Set(rows.filter(row => ids.includes(row.id)).map(row => row.street?.id).filter(Boolean))
    setSelection({ ids: sectionId ? ids : [...new Set([...ids, ...rows.filter(row => whole.has(row.street?.id)).map(row => row.id)])], sections: sectionId ? [sectionId] : undefined })
  }

  function editStreet() {
    const draft = streetDraftFromRows(selectedRows, rows, false)
    if (!draft) return
    cancelEdit()
    setStreetDraft(draft); showInspectorPanel()
  }

  function pasteStreet(source: RackRow[], otherFloor = !rows.some(r => r.street && r.street.id===source[0]?.street?.id)) {
    const draft = streetDraftFromRows(source, rows, true)
    if (!draft) return
    cancelEdit()
    const origin=streetAxis(source)!.start
    setStreetDraft({...draft, autoCopy:true, copies:'1', otherFloor, x:formatMetres(origin.x,false), y:formatMetres(origin.y,false),
      ...(otherFloor && {number:String(nextStreetNumber(rows))})})
    showInspectorPanel(); showRows()
  }

  function cloneStreet(moved: RackRow[]) {
    const draft = streetDraftFromRows(moved, rows, true)
    if (!draft) return
    const clones = duplicateStreet(moved, 'Улица ' + draft.number, draft.id, newId)
    if (commit([...rows, ...clones])) select(clones.map(row => row.id))
  }

  async function save(after: RackRow[], replay?: Floor) {
    if (saving.current) return false
    saving.current = true
    setBusy(true)
    try {
      if (after.some(row => !validDimension(rowLength(row)) || !rowWithin(row, floor.lengthM, floor.widthM))) {
        throw new Error('Объект выходит за границы этажа. Скорректируйте положение или размеры.')
      }
      await change(data => {
        const match = findFloor(data.warehouses, floor.id)
        if (!match || match.floor.layout.kind !== 'geometry') throw new Error('Этот этаж был удалён.')
        checkVersion(replay ?? floor, match.floor)
        const previousBytes = projectByteLength(match.warehouse)
        match.floor.layout.rows = replay ? replayRows(storedRows, after, asStreets(match.floor.layout.rows)) : after
        if (draftName && draftName !== floor.name) {
          if (replay && match.floor.name !== floor.name && match.floor.name !== draftName) throw Error('Имя этажа изменено в обеих вкладках.')
          match.floor.name = draftName
        }
        touch(match.warehouse, match.block, match.floor)
        validateWarehouse(match.warehouse)
        checkProjectEditSize(previousBytes, projectByteLength(match.warehouse))
        return data
      })
      return true
    } catch (failure) {
      if (failure instanceof ConcurrentEdit) setConflict({ latest: failure.latest as Floor })
      else if (replay && failure instanceof Error) setConflict({ latest: replay, reason: failure.message })
      else setError(failure instanceof Error ? failure.message : 'Не удалось сохранить геометрию.')
      return false
    } finally { saving.current = false; setBusy(false) }
  }

  function commit(after: RackRow[]) {
    if (viewing || saving.current) return false
    if (equalRows(rows, after)) return true
    if (after.some(row => !validDimension(rowLength(row)))) {
      setError('Проверьте длину улицы.')
      return false
    }
    setWorking(after)
    setHistory({ past: [...(canUndo ? history.past : []), { before: rows, after }].slice(-50), future: [] })
    return true
  }

  function undo() {
    if (!last || !canUndo || saving.current) return
    setWorking(last.before)
    setHistory({ past: history.past.slice(0, -1), future: [last, ...history.future] })
  }

  function redo() {
    if (!next || !canRedo || saving.current) return
    setWorking(next.after)
    setHistory({ past: [...history.past, next], future: history.future.slice(1) })
  }

  function cancelEdit() {
    if (busy) return
    setZone(undefined); setStreetDraft(undefined); setTool('select')
  }

  function updateDraft(patch: Partial<RowRectangle>, done: boolean) {
    if (busy) return
    if (zone && patch.xM !== undefined && patch.yM !== undefined) {
      const item: RackRow = { id: newId(), name: zone.name, zoneIcon: zone.icon, ...(zone.color && {zoneColor:zone.color}), angle: 0, depthM: zone.widthM,
        xM: patch.xM, yM: patch.yM, sections: [{ id: newId(), lengthM: zone.lengthM }] }
      if (commit([...rows, item])) select([item.id])
      setZone(undefined)
    } else if (streetDraft) {
      const rectangle = patch.lengthM && patch.depthM ? {
        rectangleM: patch.lengthM, angle: String(patch.angle), depth: formatMetres(patch.depthM, false),
        width: formatMetres(Math.ceil(Math.round(patch.lengthM * 1000) / Math.max(1, Number(streetDraft.count))) / 1000, false),
      } : {}
      setStreetDraft(current => current && {
        ...current, autoCopy:false, neighbour: '', angle: String(streetPreview?.[0]?.angle ?? current.angle),
        ...rectangle, wall: undefined, x: patch.xM === undefined ? current.x : formatMetres(patch.xM, false),
        y: patch.yM === undefined ? current.y : formatMetres(patch.yM, false),
      })
    }
    if (done) setTool('select')
  }

  function beginStreet() {
    if (busy || viewing) return
    const previous = [...streets.entries()].at(-1)
    const unit = Math.min(1.2, floor.widthM / 5)
    setZone(undefined); setTool('select')
    setStreetDraft({
      id: newId(), number: String(nextStreetNumber(rows)), x: formatMetres(floor.lengthM / 3, false),
      y: formatMetres(floor.widthM / 6, false), angle: '90', reverse: false, count: '8', width: formatMetres(unit, false),
      depth: '1', gap: '3', parity: 'left', neighbour: previous?.[0] ?? '', direction: 'right',
    })
    showRows(); showInspectorPanel()
  }

  async function submitStreet() {
    if (!streetDraft || busy || viewing) return
    let pair: RackRow[]
    try { pair = streetRows(streetDraft, rows, newId, floor) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Проверьте параметры улицы.'); return }
    if (rows.some(row => row.street && row.street.id !== streetDraft.id && streetNumber(row.street.name) === Number(streetDraft.number))) {
      setError('Улица с таким номером уже существует.'); return
    }
    if (streetDraft.copying) {
      try {
        // Include current unsaved rows and the entire warehouse in the backup budget.
        // Clone metadata only; never modify the original floor or incoming workspace.
        const candidate = (nextRows: RackRow[]): Warehouse => ({
          ...warehouse, blocks: warehouse.blocks.map(block => ({
            ...block, floors: block.floors.map(item => item.id === floor.id && item.layout.kind === 'geometry'
              ? { ...item, name: draftName ?? item.name, layout: { ...item.layout, rows: nextRows } } : item),
          })),
        })
        const remainingBytes = maxProjectBytes - projectByteLength(candidate(rows))
        const batch = makeStreetCopies(pair, rows, floor, Number(streetDraft.copies ?? '1'), Boolean(streetDraft.autoCopy), newId, streetDraft.otherFloor, remainingBytes)
        const after = [...rows, ...batch.flat()]
        checkProjectSize(projectByteLength(candidate(after)))
        if (!commit(after)) return
        setStreetDraft(undefined); setTool('select'); select(batch.at(-1)!.map(r=>r.id))
      } catch (e) { report(e instanceof Error ? e.message : 'Не удалось создать копии.',()=>document.querySelector<HTMLInputElement>('.street-panel input[type="number"]')?.focus()) }
      return
    }
    if (!await commit([...rows.filter(row => row.street?.id !== streetDraft.id), ...pair])) return
    setStreetDraft(undefined); setTool('select'); select(pair.map(row => row.id))
  }

  function finishEditing() {
    cancelEdit(); report(''); setConflict(undefined)
    setWorking(undefined); clearDraftName(); setHistory({ past: [], future: [] })
    setViewing(true); setTool('pan'); select([])
  }

  async function saveAndView() {
    if (zone) { report('Укажите место для зоны на плане или нажмите Esc.', () => setTool('place')); return }
    if (drafting) { showInspectorPanel(); setError('Сначала добавьте объект из боковой панели или закройте его черновик.'); return }
    if (!dirty || await save(rows)) finishEditing()
  }

  function returnToEditing() {
    setSnapshot(incoming); setViewing(false); setTool('select'); select([])
  }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || event.target instanceof HTMLElement && event.target.closest('.floor-rename')) return
      const key = /^Key[A-Z]$/.test(event.code) ? event.code.slice(3).toLowerCase() : event.key.toLowerCase()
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
        if (textInput) return
        if (!viewing && !drafting) {
          event.preventDefault()
          void (redoKey || event.shiftKey ? redo() : undo())
        }
        return
      }
      if (textInput || event.ctrlKey || event.metaKey || event.altKey) return
      if (key === 'delete' && !viewing && !drafting && pickedSections.length) { event.preventDefault(); void removeSection(); return }
      const item = toolItems.find(item => item.key.toLowerCase() === key)
      if (item && (!viewing || item.value === 'pan' || item.value === 'measure')) { setZone(undefined); setTool(item.value) }
      if (key === '0') setCamera(initialCamera)
      if (key === 'escape') { select([]); setTool(viewing ? 'pan' : 'select') }
      if (key === 'n' && !drafting && !viewing) beginStreet()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })

  function updateSection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const lengthM = values.get('length') ? parseMetres(values.get('length')) : undefined
    const depthM = values.get('depth') ? parseMetres(values.get('depth')) : undefined
    if (lengthM !== undefined && !validDimension(lengthM)) return setError('Проверьте длину секции.')
    if (depthM !== undefined && !validDimension(depthM)) return setError('Проверьте глубину секции.')
    if (!lengthM && !depthM) return setError('Задайте длину или глубину секции.')
    const after = rows.map(row => ({ ...row, sections: row.sections.map(item => sectionIds.has(item.id)
      ? { ...item, ...(lengthM && { lengthM }), ...(depthM && { depthM }) } : item) }))
    if (current && sectionIndex > 0) {
      const previous = after.find(row => row.id === current.id)!.sections[sectionIndex - 1]
      const offset = parseMetres(values.get('offset'))
      const previousLength = roundM(previous.lengthM + offset - sectionOffset)
      if (!validDimension(previousLength)) return setError('Оставьте предыдущей секции не менее 0,001 м.')
      after.find(row => row.id === current.id)!.sections[sectionIndex - 1] = { ...previous, lengthM: previousLength }
    }
    if (commit(after) && document.activeElement instanceof HTMLElement) document.activeElement.blur()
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
    if (!selectedRows.length || viewing || !window.confirm('Удалить выбранные объекты?')) return
    const streetIds = new Set(selectedRows.flatMap(row => row.street ? [row.street.id] : []))
    if (await commit(rows.filter(row => !selected.has(row.id) && !(row.street && streetIds.has(row.street.id))))) select([])
  }

  const sectionIndex = current && section ? current.sections.indexOf(section) : -1
  const sectionOffset = current && sectionIndex > 0
    ? roundM(current.sections.slice(0, sectionIndex).reduce((sum, item) => sum + item.lengthM, 0)) : 0
  return <>
    {conflict && <Conflict busy={busy} reason={conflict.reason} cancel={() => setConflict(undefined)}
      refresh={() => void refresh().then(finishEditing).catch(() => setConflict({ ...conflict, reason: 'Не удалось обновить этаж.' }))}
      replay={() => void save(rows, conflict.latest).then(ok => { if (ok) finishEditing() })}/>}
    {libraryHost && !viewing && createPortal(<Library library={library} change={change} report={report} disabled={drafting || busy}
      place={item => { setZone(item); showRows(); setTool('place'); select([]) }}/>, libraryHost)}
    <section className={'workspace floor-workspace ' + (light ? 'light-workspace' : '')} aria-label="Область чертежа">
      <GeometryCanvas floor={workingFloor} light={light} grid={grid} visible={visible} camera={camera} setCamera={setCamera}
        tool={tool} snap={snap} selected={selected} sectionIds={sectionIds} conflicts={conflicts}
        editing={drafting} clone={viewing ? undefined : cloneStreet} streetPreview={streetPreview} updateDraft={updateDraft}
        partialDrag={() => report('Для перемещения выберите улицы целиком по номерам или рамкой.')}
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
            <button type="button" className="session-save" disabled={busy} onClick={() => void saveAndView()}><Check size={16}/>Сохранить</button>
            <button type="button" className="session-discard" disabled={busy} onClick={finishEditing}><X size={16}/>Не сохранять</button>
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
        {toolItems.filter(item => !viewing || item.value === 'pan' || item.value === 'measure').map(item => <ToolButton key={item.value} icon={item.icon} label={item.label + ' (' + item.key + ')'} active={tool === item.value} action={() => { setZone(undefined); setTool(item.value) }}/>)}
        <span className="divider"/>
        {!viewing && <ToolButton icon={Magnet} label="Геометрическая привязка" active={snap} action={() => setSnap(!snap)}/>}
        <ToolButton icon={Focus} label="Вписать чертёж (0)" action={() => setCamera(initialCamera)}/>
        {!viewing && <>
          <span className="divider"/>
          <button className="geometry-add" onClick={beginStreet} disabled={drafting || busy} title="Новая улица (N)"><Plus size={16}/> <span>Улица</span></button>
        </>}
      </div>
      <div className="canvas-footer">
        <span>ПЛАН СВЕРХУ · {streets.size} УЛ. · {totalSections} СЕКЦ.</span>
        <div className="cluster zoom">
          <ToolButton icon={Minus} label="Уменьшить" action={() => setCamera({ ...camera, zoom: limitedZoom(camera.zoom / 1.15) })}/>
          <button className="percentage" onClick={() => setCamera(initialCamera)} title="Сбросить масштаб">{Math.round(camera.zoom * 100)}%</button>
          <ToolButton icon={Plus} label="Увеличить" action={() => setCamera({ ...camera, zoom: limitedZoom(camera.zoom * 1.15) })}/>
          <span className="divider"/>
          <ToolButton icon={Maximize} label="Показать целиком" action={() => setCamera(initialCamera)}/>
        </div>
      </div>
      {(exported || tool !== 'select' && tool !== 'pan') && <div className="toast geometry-toast" role="status">
        {exported ? 'Чертёж экспортирован' : tool === 'rectangle' ? 'Протяните между противоположными углами улицы' : tool === 'place' ? zone ? 'Укажите левый нижний угол зоны · Esc для отмены' : 'Укажите начало улицы' : tool === 'box' ? 'Протяните рамку вокруг объектов' : 'Выберите две точки на плане'}
      </div>}
    </section>
    {streetDraft && showInspector ? <StreetDraftPanel draft={streetDraft} sourcePicker={(!streetDraft.original || streetDraft.copying) && <FloorStreetPicker
      warehouse={warehouse} current={floor.id} choose={source=>pasteStreet(source,true)}/>} rows={rows} preview={streetPreview} busy={busy}
      onChange={draft => { setStreetDraft(draft); if (tool === 'rectangle' && draft.mode === 'both') setTool('select') }} close={cancelEdit} save={() => void submitStreet()}
      sketch={() => setTool('rectangle')} pick={() => setTool('place')}/>
    : showInspector && viewing ? <aside className="inspector geometry-inspector"><div className="panel-title">Детализация</div></aside>
    : showInspector && <aside className="inspector geometry-inspector">
      <div className="panel-title">Свойства <Crosshair size={15}/></div>
      <div className="inspector-object"><div className="object-icon"><Layers3 size={19}/></div><div>
        <strong>{selectedStreet?.name ?? current?.street?.name ?? current?.name ?? (selectedRows.length ? 'Выбрано объектов · ' + selectedRows.length : floor.name)}</strong>
        <small>{selectedStreet ? selectedRows.length === 2 ? 'Двусторонняя улица' : 'Односторонняя улица' : current?.street && section ? current.street.name + ' · Стеллаж ' + sectionNumber(current, sectionIndex) : current?.zoneIcon ? 'Операционная зона' : selectedRows.length ? 'Множественное выделение' : 'План мезонина'}</small>
      </div></div>
      {selectedStreet && <div className="properties geometry-properties">
        <h2>Стеллажи · {selectedRows.reduce((count, row) => count + row.sections.filter(item => !item.removed).length, 0)}</h2>
        <button className="outline" type="button" onClick={editStreet}>Изменить улицу</button>
        <button className="outline" type="button" onClick={() => pasteStreet(selectedRows)}><Copy size={14}/> Копировать улицу</button>
      </div>}
      {pickedSections.length > 1 && <div className="properties"><h2>Выбрано стеллажей · {pickedSections.length}</h2>
        <button className="outline danger" type="button" onClick={removeSection}><Trash2 size={14}/> Удалить выбранные стеллажи</button>
      </div>}
      {current?.zoneIcon && <div className="properties">{formatMetres(rowLength(current))} × {formatMetres(current.depthM)} м
        <PlacedZoneColor key={current.id+':'+(current.zoneColor ?? '')} color={current.zoneColor} save={color=>{
          commit(rows.map(r=>r.id===current.id ? {...r,zoneColor:color} : r))
        }}/>
      </div>}
      {current?.street && pickedSections.length <= 1 && <div className="properties geometry-properties">
        <h2>Секции · {current.sections.filter(item => !item.removed).length}</h2>
        <label className="geometry-field">Выбрать секцию
          <select aria-label="Секция" value={section?.id ?? ''} onChange={event => select([current.id], event.currentTarget.value)}>
            <option value="">Вся улица</option>
            {current.sections.map((item, index) => !item.removed && <option value={item.id} key={item.id}>{current.street ? 'Стеллаж' : 'Секция'} {sectionNumber(current, index)} · {formatMetres(item.lengthM)} м</option>)}
          </select>
        </label>
        {section && !viewing && <button className="outline danger" disabled={busy} onClick={() => void removeSection()}>
          <Trash2 size={14}/> Удалить стеллаж {sectionNumber(current, sectionIndex)}
        </button>}
      </div>}
      {pickedSections.length > 0 && <form className="properties geometry-field" key={JSON.stringify(pickedSections) + sectionOffset} onSubmit={updateSection}>
        <label className="geometry-field">Длина секции, м<input name="length" inputMode="decimal" placeholder="Без изменений" defaultValue={section ? formatMetres(section.lengthM, false) : ''}/></label>
        <label className="geometry-field">Глубина секции, м<input name="depth" inputMode="decimal" placeholder="Без изменений" defaultValue={section && current ? formatMetres(section.depthM ?? current.depthM, false) : ''}/></label>
        {sectionIndex > 0 && <label className="geometry-field" title="Изменяет длину предыдущей секции">Начало секции, м<input name="offset" inputMode="decimal" defaultValue={formatMetres(sectionOffset, false)}/></label>}
        <button className="primary" disabled={busy}>{section ? 'Применить параметры секции' : 'Применить ко всем'}</button>
      </form>}
      {selectedRows.length > 0 && !pickedSections.length && <div className="properties"><button className="outline danger" disabled={busy} onClick={() => void remove()}><Trash2 size={14}/> {selectedStreet ? 'Удалить улицу' : current?.zoneIcon ? 'Удалить зону' : 'Удалить выбранные объекты'}</button></div>}
      {!selectedRows.length && <div className="properties">
          {!viewing && <button className="outline" disabled={busy || drafting} onClick={beginStreet}><Plus size={14}/> Новая улица</button>}
          {streets.size > 0 && <div className="geometry-row-list">{[...streets].map(([id, pair]) =>
            <button type="button" className="layer" key={id} onClick={() => { showRows(); select(pair.map(row => row.id)) }}>{pair[0].street?.name}</button>)}</div>}
          {rows.filter(row => row.zoneIcon).map(row => <button key={row.id} className="layer" onClick={() => locate(row)}>{row.name}</button>)}
        </div>}
      {conflicts.size > 0 && <div className="properties geometry-warnings"><h2>Пересечения · {warnings.length}</h2>{warnings.map(row =>
        <button key={row.id} className="layer" onClick={() => { locate(row) }}>{row.street?.name ?? row.name}</button>)}</div>}
    </aside>}
  </>
}
