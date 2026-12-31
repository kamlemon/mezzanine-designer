import { Conflict } from './conflict'
import { checkVersion, ConcurrentEdit, touch } from './concurrency'
import { validateWarehouse } from './project-validation'
import { useErrors } from './notifications'
import { useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowDownToLine, ArrowLeft, ArrowUpRight, Building2, FolderOpen, Grid2X2, Layers3, LayoutGrid, List, Pencil, Plus, Settings2, Trash2, Upload, X } from 'lucide-react'
import { checkProjectSize, areaM2, createFloor, defaultDimensions, findFloor, floorsOf, formatMetres, newId, parseProjectFile, projectFile, validDimension, warehouseIds } from './projects'
import type { Floor, Warehouse, Workspace } from './projects'
import { parseMetres, rowWithin } from './geometry'
import type { WorkspaceChange } from './project-storage'

type Edit = { kind: 'warehouse' | 'block' | 'floor'; warehouseId?: string; blockId?: string; floorId?: string }
type Removal = { warehouseId: string; blockId?: string; floorId?: string; label: string; contents: string }
type Props = {
  refresh: () => Promise<Workspace>
  workspace: Workspace
  managedId?: string
  manage: (id?: string) => void
  openFloor: (id: string) => void
  change: (update: WorkspaceChange) => Promise<Workspace>
  preview: (floor: Floor) => ReactNode
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function inside(workspace: Workspace, id: string | undefined) {
  const warehouse = workspace.warehouses.find(item => item.id === id)
  if (!warehouse) throw new Error('Склад уже удалён. Обновите список.')
  return warehouse
}

function requireBlock(warehouse: Warehouse, id: string | undefined) {
  const block = warehouse.blocks.find(item => item.id === id)
  if (!block) throw new Error('Блок уже удалён. Обновите список.')
  return block
}

function requireFloor(block: ReturnType<typeof requireBlock>, id: string) {
  const floor = block.floors.find(item => item.id === id)
  if (!floor) throw new Error('Этаж уже удалён. Обновите список.')
  return floor
}

export function ProjectCatalog({ refresh, workspace, managedId, manage, openFloor, change, preview }: Props) {
  const [catalog, setCatalog] = useState(true)
  const [snapshot, setSnapshot] = useState(workspace)
  const [conflict, setConflict] = useState<ConcurrentEdit>()
  const form = useRef<HTMLFormElement>(null)
  const replay = useRef<ConcurrentEdit | undefined>(undefined)
  const [edit, setEdit] = useState<Edit>()
  const [removal, setRemoval] = useState<Removal>()
  const [busy, setBusy] = useState(false)
  const { report, deck } = useErrors()
  function setError(message: string) {
    const field = /код/i.test(message) ? 'code' : /размер/i.test(message) ? 'length' : /этажей/i.test(message) ? 'count' : 'name'
    report(message, () => {
      const widthInvalid = field === 'length' && validDimension(parseMetres(document.querySelector<HTMLInputElement>('dialog [name=length]')?.value ?? null))
      const control = document.querySelector<HTMLElement>('dialog [name="' + (widthInvalid ? 'width' : field) + '"], dialog .danger, .projects-heading .outline')
      control?.focus()
    })
  }
  const [notice, setNotice] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const managed = workspace.warehouses.find(item => item.id === managedId)
  const currentWarehouse = snapshot.warehouses.find(item => item.id === edit?.warehouseId)
  const currentBlock = currentWarehouse?.blocks.find(item => item.id === edit?.blockId)
  const currentFloor = currentBlock?.floors.find(item => item.id === edit?.floorId)
  const existing = edit?.kind === 'warehouse' ? currentWarehouse : edit?.kind === 'block' ? currentBlock : currentFloor
  const editing = Boolean(existing)
  const subject = edit?.kind === 'warehouse' ? 'склад' : edit?.kind === 'block' ? 'блок' : 'этаж'
  const editTitle = editing ? 'Редактировать ' + subject : 'Новый ' + subject

  function start(next: Edit) {
    setError(''); setNotice(''); setSnapshot(workspace); setEdit(next)
  }

  function confirm(next: Removal) {
    setError(''); setNotice(''); setSnapshot(workspace); setRemoval(next)
  }

  function go(id?: string) {
    setError(''); setNotice(''); manage(id)
  }

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true); setNotice('')
    try { await action(); setError('') }
    catch (failure) {
      if (failure instanceof ConcurrentEdit && edit) setConflict(failure)
      else setError(failure instanceof Error ? failure.message : 'Операцию выполнить не удалось.')
    }
    finally { setBusy(false) }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!edit) return
    const values = new FormData(event.currentTarget)
    const name = String(values.get('name') ?? '').trim()
    const code = String(values.get('code') ?? '').trim().toUpperCase()
    const count = Number(values.get('count'))
    const lengthM = parseMetres(values.get('length'))
    const widthM = parseMetres(values.get('width'))
    const dimensions = { lengthM, widthM }
    const kind = edit.kind
    const expected = replay.current?.latest ?? existing
    replay.current = undefined
    setConflict(undefined)

    void run(async () => {
      if (!name || name.length > 100) throw new Error('Введите название от 1 до 100 символов.')
      if (kind === 'warehouse' && !/^[A-Z0-9_-]{1,32}$/.test(code)) throw new Error('Код склада должен содержать от 1 до 32 латинских букв, цифр, дефисов или подчёркиваний.')
      if (kind === 'block' && !edit.blockId && (!values.get('count') || !Number.isInteger(count) || count < 0 || count > 100)) throw new Error('Укажите от 0 до 100 этажей.')
      if ((kind === 'floor' && currentFloor?.layout.kind !== 'demo') || (kind === 'block' && !edit.blockId && count > 0)) {
        if (!validDimension(lengthM) || !validDimension(widthM)) throw new Error('Введите размеры от 0,001 до 1 000 000 м, до трёх знаков после запятой.')
      }
      const updatedAt = new Date().toISOString()
      const newWarehouseId = kind === 'warehouse' && !edit.warehouseId ? newId() : undefined
      await change(data => {
        if (expected) {
          const w = inside(data,edit.warehouseId)
          const b = edit.blockId ? requireBlock(w,edit.blockId) : undefined
          const latest = edit.floorId ? requireFloor(b!,edit.floorId) : b ?? w
          checkVersion(expected, latest)
          if (existing && expected !== existing) {
            const clash = (a: unknown, mine: unknown, theirs: unknown) => a !== mine && a !== theirs && mine !== theirs
            if (clash(existing.name, name, latest.name) ||
              ('code' in latest && clash(currentWarehouse?.code,code,latest.code)) ||
              ('lengthM' in latest && (clash(currentFloor?.lengthM,lengthM,latest.lengthM) || clash(currentFloor?.widthM,widthM,latest.widthM)))) {
              throw Error('Одно поле изменено с обеих сторон. Закройте форму и проверьте актуальные значения.')
            }
          }
        }
        if (kind === 'warehouse') {
          const target = newWarehouseId ? undefined : inside(data,edit.warehouseId)
          const nextCode = target && currentWarehouse?.code === code ? target.code : code
          if (data.warehouses.some(item => item.id !== edit.warehouseId && item.code.toUpperCase() === nextCode)) throw new Error('Склад с таким кодом уже существует.')
          if (newWarehouseId) data.warehouses.push({ id: newWarehouseId, code, name, updatedAt, blocks: [] })
          else if (target) {
            if (name !== currentWarehouse?.name) target.name = name
            target.code = nextCode
            touch(target)
          }
          return data
        }
        const warehouse = inside(data, edit.warehouseId)
        if (kind === 'block' && !edit.blockId) {
          const floors = Array.from({ length: count }, (_, index) => createFloor('Этаж ' + (index + 1), dimensions))
          warehouse.blocks.push({ id: newId(), name, floors })
        } else {
          const block = requireBlock(warehouse, edit.blockId)
          if (kind === 'block') {
            if (name !== currentBlock?.name) block.name = name
          }
          else if (!edit.floorId) block.floors.push(createFloor(name, dimensions))
          else {
            const floor = requireFloor(block, edit.floorId)
            if (name !== currentFloor?.name) floor.name = name
            const resized = {
              lengthM: lengthM === currentFloor?.lengthM ? floor.lengthM : lengthM,
              widthM: widthM === currentFloor?.widthM ? floor.widthM : widthM,
            }
            if (floor.layout.kind === 'geometry') {
              if (floor.layout.rows.some(row => !rowWithin(row, resized.lengthM, resized.widthM))) {
                throw new Error('Новые размеры этажа оставляют объекты за его границами.')
              }
              Object.assign(floor, resized)
            }
          }
        }
        const block = warehouse.blocks.find(item => item.id === edit.blockId)
        touch(warehouse, block, block?.floors.find(item => item.id === edit.floorId))
        validateWarehouse(warehouse)
        return data
      })
      setEdit(undefined)
      if (newWarehouseId) manage(newWarehouseId)
    })
  }

  async function remove() {
    if (!removal) return
    await run(async () => {
      await change(data => {
        const warehouse = inside(data, removal.warehouseId)
        checkVersion(inside(snapshot, removal.warehouseId), warehouse)
        if (!removal.blockId) data.warehouses = data.warehouses.filter(item => item.id !== warehouse.id)
        else {
          const block = requireBlock(warehouse, removal.blockId)
          if (removal.floorId) {
            requireFloor(block, removal.floorId)
            block.floors = block.floors.filter(item => item.id !== removal.floorId)
          } else warehouse.blocks = warehouse.blocks.filter(item => item.id !== block.id)
          if (warehouse.lastFloorId && !floorsOf(warehouse).some(item => item.id === warehouse.lastFloorId)) delete warehouse.lastFloorId
          touch(warehouse, block)
        }
        if (data.activeFloorId && !findFloor(data.warehouses, data.activeFloorId)) delete data.activeFloorId
        return data
      })
      if (!removal.blockId) manage()
      setRemoval(undefined)
      setNotice('Объект удалён.')
    })
  }

  function exportProject(warehouse: Warehouse) {
    let contents: string
    try { contents = projectFile(warehouse) }
    catch (error) { setError(error instanceof Error ? error.message : 'Ошибка экспорта.'); return }
    const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url; link.download = warehouse.code + '.json'; link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function importProject(file: File) {
    void run(async () => {
      checkProjectSize(file.size)
      const warehouse = parseProjectFile(await file.text())
      await change(data => {
        if (data.warehouses.some(item => item.code.toUpperCase() === warehouse.code.toUpperCase())) throw new Error('Проект с таким кодом склада уже существует. Импорт ничего не изменил.')
        const ids = new Set(data.warehouses.flatMap(warehouseIds))
        if (warehouseIds(warehouse).some(id => ids.has(id))) {
          throw new Error('В файле есть идентификаторы существующего проекта. Импорт ничего не изменил.')
        }
        data.warehouses.push(warehouse)
        return data
      })
      manage(warehouse.id)
      setNotice('Проект импортирован.')
    })
  }

  return <section className="projects">
    {managed ? <>
      <button className="outline project-back" onClick={() => go()}><ArrowLeft size={15}/> Все проекты</button>
      <div className="projects-heading">
        <div><div className="eyebrow"><Building2 size={15}/> {managed.code}</div><h1>{managed.name}</h1></div>
        <div className="project-actions">
          <button className="outline" aria-label="Редактировать склад" onClick={() => start({ kind: 'warehouse', warehouseId: managed.id })}><Pencil size={15}/> Склад</button>
          <button className="outline" onClick={() => exportProject(managed)}><ArrowDownToLine size={15}/> Экспорт JSON</button>
          <button className="primary" onClick={() => start({ kind: 'block', warehouseId: managed.id })}><Plus size={16}/> Новый блок</button>
        </div>
      </div>
      <div className="catalog-controls"><span>Блоки <b>{managed.blocks.length}</b> · Этажи <b>{floorsOf(managed).length}</b></span><small>Изменён {formatDate(managed.updatedAt)}</small></div>
      {managed.blocks.length === 0 && <p className="project-empty">Создайте блок, чтобы добавить этажи.</p>}
      <div className="project-blocks">{managed.blocks.map(block => <section className="project-block" key={block.id}>
        <header><h2><Layers3 size={16}/> {block.name}</h2><div className="project-actions">
          <button className="outline" onClick={() => start({ kind: 'floor', warehouseId: managed.id, blockId: block.id })}><Plus size={14}/> Новый этаж</button>
          <button className="icon-button" aria-label={'Редактировать блок ' + block.name} title="Редактировать блок" onClick={() => start({ kind: 'block', warehouseId: managed.id, blockId: block.id })}><Pencil size={15}/></button>
          <button className="icon-button danger" aria-label={'Удалить блок ' + block.name} title="Удалить блок" onClick={() => confirm({ warehouseId: managed.id, blockId: block.id, label: block.name, contents: 'Этажей в блоке: ' + block.floors.length + '.' })}><Trash2 size={15}/></button>
        </div></header>
        {block.floors.length === 0 && <p className="project-empty">В этом блоке пока нет этажей.</p>}
        {block.floors.map(floor => <div className="project-floor" key={floor.id}>
          <button className="floor-link" aria-label={'Открыть этаж ' + floor.name} onClick={() => openFloor(floor.id)}><Grid2X2 size={15}/><strong>{floor.name}</strong><ArrowUpRight size={15}/></button>
          <small>{formatMetres(floor.lengthM)} × {formatMetres(floor.widthM)} м · {areaM2(floor).toLocaleString('ru', { maximumFractionDigits: 6 })} м²</small>
          <div className="project-actions">
            <button className="icon-button" aria-label={'Редактировать этаж ' + floor.name} title="Редактировать этаж" onClick={() => start({ kind: 'floor', warehouseId: managed.id, blockId: block.id, floorId: floor.id })}><Pencil size={15}/></button>
            <button className="icon-button danger" aria-label={'Удалить этаж ' + floor.name} title="Удалить этаж" onClick={() => confirm({ warehouseId: managed.id, blockId: block.id, floorId: floor.id, label: floor.name, contents: 'Планировка этажа также будет удалена.' })}><Trash2 size={15}/></button>
          </div>
        </div>)}
      </section>)}</div>
      <button className="outline danger delete-warehouse" onClick={() => confirm({ warehouseId: managed.id, label: managed.name, contents: 'Будут удалены блоки (' + managed.blocks.length + ') и этажи (' + floorsOf(managed).length + ').' })}><Trash2 size={15}/> Удалить склад</button>
    </> : <>
      <div className="projects-heading">
        <div><div className="eyebrow"><FolderOpen size={15}/> РАБОЧЕЕ ПРОСТРАНСТВО</div><h1>Проекты</h1></div>
        <div className="project-actions">
          <button className="outline" disabled={busy} onClick={() => picker.current?.click()}><Upload size={15}/> Импорт JSON</button>
          <input ref={picker} type="file" accept=".json,application/json" hidden aria-label="Файл проекта JSON" onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) importProject(file)
          }}/>
          <button className="primary" onClick={() => start({ kind: 'warehouse' })}><Plus size={16}/> Новый склад</button>
        </div>
      </div>
      <div className="catalog-controls"><span>Склады <b>{workspace.warehouses.length}</b></span><div>
        <button className={'icon-button ' + (catalog ? 'active' : '')} aria-label="Каталог" aria-pressed={catalog} title="Каталог" onClick={() => setCatalog(true)}><LayoutGrid size={16}/></button>
        <button className={'icon-button ' + (!catalog ? 'active' : '')} aria-label="Таблица" aria-pressed={!catalog} title="Таблица" onClick={() => setCatalog(false)}><List size={16}/></button>
      </div></div>
      {workspace.warehouses.length === 0 && <p className="project-empty">Создайте или импортируйте склад.</p>}
      <div className={catalog ? 'catalog cards' : 'catalog table'}>{workspace.warehouses.map(warehouse => {
        const floors = floorsOf(warehouse)
        const latest = floors.find(floor => floor.id === warehouse.lastFloorId) ?? floors[0]
        return <article className="project-card" key={warehouse.id}>
          <button className="project-open" onClick={() => latest ? openFloor(latest.id) : go(warehouse.id)}>
            {catalog && (latest ? preview(latest) : <div className="project-placeholder"><Building2 size={21}/> Нет этажей</div>)}
            <div className="project-meta"><Building2 size={17}/><div><strong>{warehouse.name}</strong><small>{warehouse.code} · Блоки {warehouse.blocks.length} · Этажи {floors.length}</small><small>Изменён {formatDate(warehouse.updatedAt)}</small></div><ArrowUpRight size={17}/></div>
          </button>
          <button className="project-manage" onClick={() => go(warehouse.id)} aria-label={'Управление складом ' + warehouse.name}><Settings2 size={15}/> Управление</button>
        </article>
      })}</div>
    </>}
    {!edit && !removal && deck}
    {notice && <p className="project-message" role="status">{notice}</p>}
    {edit && <Modal title={editTitle} busy={busy} close={() => { setEdit(undefined); setError('') }}>
      {conflict && <Conflict busy={busy} cancel={() => setConflict(undefined)}
        refresh={() => void run(async () => { await refresh(); setConflict(undefined); setEdit(undefined) })}
        replay={() => { replay.current = conflict; form.current?.requestSubmit() }}/>}
      <form ref={form} className="project-form" noValidate onSubmit={submit}>
        <label>Название {edit.kind === 'warehouse' ? 'склада' : edit.kind === 'block' ? 'блока' : 'этажа'}<input name="name" required maxLength={100} defaultValue={existing?.name} autoFocus/></label>
        {edit.kind === 'warehouse' && <label>Код склада<input name="code" required maxLength={32} placeholder="WH-01" defaultValue={currentWarehouse?.code}/></label>}
        {edit.kind === 'block' && !editing && <label>Количество этажей<input name="count" type="number" min="0" max="100" step="1" defaultValue="1" required/></label>}
        {((edit.kind === 'block' && !editing) || (edit.kind === 'floor' && currentFloor?.layout.kind !== 'demo')) && <div className="form-dimensions">
          <label>Длина, м<input name="length" inputMode="decimal" defaultValue={formatMetres(currentFloor?.lengthM ?? defaultDimensions.lengthM, false)} required/></label>
          <label>Ширина, м<input name="width" inputMode="decimal" defaultValue={formatMetres(currentFloor?.widthM ?? defaultDimensions.widthM, false)} required/></label>
        </div>}
        {deck}
        <button className="primary" disabled={busy}>{editing ? 'Сохранить' : 'Создать'}</button>
      </form>
    </Modal>}
    {removal && <Modal title={'Удалить «' + removal.label + '»?'} busy={busy} close={() => { setRemoval(undefined); setError('') }}>
      <p className="removal-text">{removal.contents} Восстановить удалённые данные можно из заранее экспортированного JSON.</p>
      {deck}
      <div className="project-actions"><button className="outline" autoFocus disabled={busy} onClick={() => { setRemoval(undefined); setError('') }}>Отмена</button><button className="outline danger" disabled={busy} onClick={() => void remove()}>Удалить</button></div>
    </Modal>}
  </section>
}

function Modal({ title, busy, close, children }: { title: string; busy: boolean; close: () => void; children: ReactNode }) {
  return <dialog ref={element => {
    if (element && !element.open) element.showModal()
  }} className="modal project-modal" aria-labelledby="project-dialog-title" onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <div className="modal-head"><h2 id="project-dialog-title">{title}</h2><button className="icon-button" aria-label="Закрыть" disabled={busy} onClick={close}><X size={16}/></button></div>
    {children}
  </dialog>
}
