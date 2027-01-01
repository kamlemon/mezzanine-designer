import { useErrors } from './notifications'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, Box, Check, ChevronDown, ChevronLeft, ChevronRight, Crosshair, Eye, EyeOff, Focus, FolderOpen, Grid2X2, Hand, Layers3, LayoutGrid, Maximize, Minus, Moon, MousePointer2, PanelLeftClose, PanelRightClose, Pencil, Plus, Ruler, Settings2, Sun, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import '@fontsource-variable/inter'
import { accentInk, drawPlan, drawRack, layers, rackDimensions, rackLevelAt, rackLevels, rows } from './drawing'
import type { Projection } from './drawing'
import { GeometryCanvas, initialCamera } from './geometry-canvas'
import { GeometryEditor, geometryLayers } from './geometry-editor'
import { ProjectCatalog } from './project-catalog'
import { areaM2, defaultDimensions, findFloor, floorsOf, formatMetres } from './projects'
import type { Floor, Workspace } from './projects'
import { readWorkspace, subscribeWorkspace, updateWorkspace } from './project-storage'
import type { WorkspaceChange } from './project-storage'
import './styles.css'

type Screen = 'projects' | 'plan' | 'rack'
type Tool = 'select' | 'pan' | 'measure'
type Point = { x: number; y: number }
const tools: { id: Tool; icon: LucideIcon; title: string; key: string }[] = [
  { id: 'select', icon: MousePointer2, title: 'Выбор', key: 'V' },
  { id: 'pan', icon: Hand, title: 'Перемещение', key: 'H' },
  { id: 'measure', icon: Ruler, title: 'Измерение', key: 'M' },
]
const allLayers = layers.map(() => true)
const noSelection = new Set<string>()
const formatArea = (floor: Floor) => areaM2(floor).toLocaleString('ru', { maximumFractionDigits: 6 })

function routeFromHash() {
  const [name, id] = location.hash.slice(1).split('/')
  const screen: Screen = name === 'projects' || name === 'rack' ? name : 'plan'
  return { screen, id }
}

function IconButton({ icon: Icon, label, action, active }: { icon: LucideIcon; label: string; action: () => void; active?: boolean }) {
  return <button type="button" className={'icon-button' + (active ? ' active' : '')} title={label} aria-label={label} aria-pressed={active} onClick={action}><Icon size={16}/></button>
}

function Drawing({ rack, projection, selected, visible, light, grid, zoom, setZoom, pan, setPan, tool, select, floor, miniature = false }: {
  rack: boolean; projection: Projection; selected: string; visible: boolean[]; light: boolean; grid: boolean; zoom: number; setZoom: (value: number) => void; pan: Point; setPan: (value: Point) => void; tool: Tool; select: (id: string) => void; floor?: Floor; miniature?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ pointer: Point; pan: Point } | null>(null)
  const [measure, setMeasure] = useState<Point[]>([])
  const [size, setSize] = useState({ width: 0, height: 0 })
  const scale = Math.min(size.width / 960, size.height / 640) * zoom
  const origin = { x: (size.width - 900 * scale) / 2 + pan.x, y: (size.height - 600 * scale) / 2 + pan.y }

  useEffect(() => {
    const canvas = ref.current!
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])
  useEffect(() => { setMeasure([]) }, [tool, rack, projection, floor?.id])
  useEffect(() => {
    const canvas = ref.current!
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const newZoom = Math.min(3, Math.max(.45, zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12)))
      const rect = canvas.getBoundingClientRect()
      const x = event.clientX - rect.left - size.width / 2
      const y = event.clientY - rect.top - size.height / 2
      const ratio = newZoom / zoom
      setPan({ x: x - (x - pan.x) * ratio, y: y - (y - pan.y) * ratio })
      setZoom(newZoom)
    }
    if (!miniature) canvas.addEventListener('wheel', wheel, { passive: false })
    return () => canvas.removeEventListener('wheel', wheel)
  }, [miniature, zoom, size, pan, setZoom, setPan])
  useEffect(() => {
    const canvas = ref.current!
    const c = canvas.getContext('2d')!
    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.round(size.width * ratio); canvas.height = Math.round(size.height * ratio)
    if (!scale) return
    c.scale(ratio, ratio)
    c.translate(origin.x, origin.y)
    c.scale(scale, scale)
    if (rack) drawRack(c, projection, light, selected)
    else if (floor?.layout.kind === 'demo') drawPlan(c, light, selected, visible, zoom)
    if (tool === 'measure' && measure.length) {
      const [from, to] = measure
      c.fillStyle = accentInk(light)
      measure.forEach(p => c.fillRect(p.x - 3, p.y - 3, 6, 6))
      if (to) {
        c.strokeStyle = c.fillStyle; c.lineWidth = 1.5
        c.beginPath(); c.moveTo(from.x, from.y); c.lineTo(to.x, to.y); c.stroke()
        const metresX = defaultDimensions.lengthM / 725
        const metresY = defaultDimensions.widthM / 390
        const distance = Math.hypot((to.x - from.x) * metresX, (to.y - from.y) * metresY)
        c.font = '12px "Proxima Nova", "Inter Variable", sans-serif'; c.fillText(formatMetres(distance) + ' м', (from.x + to.x) / 2 + 5, (from.y + to.y) / 2 - 9)
      }
    }
  }, [size, scale, origin.x, origin.y, rack, projection, light, selected, visible, zoom, measure, tool, floor])
  return <canvas ref={ref} aria-label={rack ? 'Техническая проекция стеллажа' : 'Технический план мезонина'} className={'drawing ' + (grid ? 'grid ' : '') + (light ? 'light ' : '') + (miniature ? 'miniature' : tool)}
    onPointerDown={event => {
      if (miniature) return
      if (tool === 'pan' || event.button === 1) {
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { pointer: { x: event.clientX, y: event.clientY }, pan }
        return
      }
      const bounds = event.currentTarget.getBoundingClientRect()
      const p = { x: (event.clientX - bounds.left - origin.x) / scale, y: (event.clientY - bounds.top - origin.y) / scale }
      if (tool === 'measure') setMeasure(previous => previous.length === 1 ? [...previous, p] : [p])
      else if (rack) {
        const level = rackLevelAt(p.x, p.y, projection)
        if (level) select(level)
      } else if (floor?.layout.kind === 'demo') select(visible[1] ? rows.find(row => p.x >= row.x && p.x <= row.x + row.width && ((p.y >= 145 && p.y <= 283) || (p.y >= 335 && p.y <= 469)))?.id ?? '' : '')
    }}
    onPointerMove={event => {
      if (drag.current) setPan({ x: drag.current.pan.x + event.clientX - drag.current.pointer.x, y: drag.current.pan.y + event.clientY - drag.current.pointer.y })
    }}
    onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}/>
}

function App({ initial }: { initial: Workspace }) {
  const [libraryHost, setLibraryHost] = useState<HTMLDivElement | null>(null)
  const [workspace, setWorkspace] = useState(initial)
  const [route, setRoute] = useState(routeFromHash)
  const [rename, setRename] = useState<{ floorId: string; name: string }>()
  const [renaming, setRenaming] = useState(false)
  const [viewingGeometry, setViewingGeometry] = useState(true)
  const [draftFloor, setDraftFloor] = useState<{ id: string; name: string }>()
  const geometryDirty = useRef(false)
  const reportDirty = useCallback((dirty: boolean) => { geometryDirty.current = dirty }, [])
  const clearDraftName = useCallback(() => { setDraftFloor(undefined); setRename(undefined) }, [])
  const { report: setStorageError, deck } = useErrors()
  const [selected, setSelected] = useState('R-04')
  const [shelf, setShelf] = useState('Каркас')
  const [projection, setProjection] = useState<Projection>('Фронт')
  const [visible, setVisible] = useState(layers.map(() => true))
  const [left, setLeft] = useState(true)
  const [right, setRight] = useState(true)
  const [openedBlock, setOpenedBlock] = useState<string>()
  const [tab, setTab] = useState<'objects' | 'library'>('objects')
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [light, setLight] = useState(false)
  const [grid, setGrid] = useState(true)
  const [tool, setTool] = useState<Tool>('select')
  const [notice, setNotice] = useState(false)
  const [panelWidth, setPanelWidth] = useState(234)
  const requestedFloor = route.screen !== 'projects' && route.id ? findFloor(workspace.warehouses, route.id) : undefined
  const active = requestedFloor ?? findFloor(workspace.warehouses, workspace.activeFloorId)
    ?? findFloor(workspace.warehouses, workspace.warehouses.flatMap(floorsOf)[0]?.id)
  const screen: Screen = route.screen === 'plan' && (!active || (route.id && !requestedFloor)) ? 'projects' : route.screen
  const rack = screen === 'rack'
  const floor = active?.floor
  const isDemo = floor?.layout.kind === 'demo'
  const editingGeometry = screen === 'plan' && floor?.layout.kind === 'geometry'
  const selectedRow = isDemo ? rows.find(row => row.id === selected) : undefined

  async function refresh() {
    const current = await readWorkspace()
    setWorkspace(current)
    return current
  }
  async function change(update: WorkspaceChange) {
    await updateWorkspace(update)
    const current = await readWorkspace()
    setWorkspace(current)
    setStorageError('')
    return current
  }
  async function renameFloor() {
    if (!rename || renaming) return
    const name = rename.name.trim()
    if (!name) { setStorageError('Введите имя этажа.', () => document.querySelector<HTMLInputElement>('.floor-rename input')?.focus()); return }
    if (editingGeometry) {
      setDraftFloor({ id: rename.floorId, name })
      setRename(undefined)
      return
    }
    setRenaming(true)
    try {
      await change(data => {
        const match = findFloor(data.warehouses, rename.floorId)
        if (!match) throw new Error('Этаж был удалён.')
        match.floor.name = name
        match.warehouse.updatedAt = new Date().toISOString()
        return data
      })
      setRename(undefined)
    } catch (failure) {
      setStorageError(failure instanceof Error ? failure.message : 'Не удалось переименовать этаж.')
    } finally { setRenaming(false) }
  }
  useEffect(() => subscribeWorkspace(() => {
    void readWorkspace().then(setWorkspace).catch(() => setStorageError('Не удалось обновить список проектов из хранилища.'))
  }), [])
  function fit() { setZoom(1); setPan({ x: 0, y: 0 }) }
  function navigate(next: Screen, id?: string) {
    const current = routeFromHash()
    if (current.screen === next && current.id === id) return true
    if (geometryDirty.current && !window.confirm('Выйти с этажа и сбросить несохранённые изменения?')) return false
    geometryDirty.current = false
    setDraftFloor(undefined)
    setRename(undefined)
    setViewingGeometry(true)
    location.hash = next + (id ? '/' + id : '')
    setRoute(routeFromHash())
    fit()
    setTool('select')
    return true
  }
  function openFloor(id: string) {
    if (!navigate('plan', id)) return
    setSelected('R-04')
    setVisible(allLayers)
    setOpenedBlock(undefined)
    void change(data => {
      const match = findFloor(data.warehouses, id)
      if (!match) throw new Error('Этот этаж был удалён.')
      match.warehouse.lastFloorId = id
      data.activeFloorId = id
      return data
    }).catch((failure: unknown) => setStorageError(failure instanceof Error ? failure.message : 'Не удалось сохранить последний открытый этаж.'))
  }
  useEffect(() => {
    const sync = (event: HashChangeEvent) => {
      if (geometryDirty.current) {
        if (!window.confirm('Выйти с этажа и сбросить несохранённые изменения?')) {
          history.replaceState(null, '', event.oldURL)
          return
        }
        geometryDirty.current = false
        setDraftFloor(undefined)
      }
      setRename(undefined); setViewingGeometry(true); setRoute(routeFromHash()); fit(); setTool('select')
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (editingGeometry || event.target instanceof HTMLInputElement || document.querySelector('dialog[open]') || event.ctrlKey || event.metaKey || event.altKey || screen === 'projects') return
      const item = tools.find(item => item.key.toLowerCase() === event.key.toLowerCase())
      if (item && !(rack && item.id === 'measure')) setTool(item.id)
      if (event.key === '0') fit()
      if (event.key === 'Escape') { setSelected(''); setTool('select') }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [screen, rack, editingGeometry])
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => { if (geometryDirty.current) event.preventDefault() }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [])
  const floorTitle = draftFloor?.id === floor?.id ? draftFloor?.name : floor?.name

  function exportDrawing() {
    const canvas = document.querySelector<HTMLCanvasElement>('.workspace canvas')
    if (!canvas) return
    const copy = document.createElement('canvas')
    copy.width = canvas.width; copy.height = canvas.height
    const context = copy.getContext('2d')!
    context.fillStyle = light ? '#ecf0f3' : '#14181d'
    context.fillRect(0, 0, copy.width, copy.height)
    context.drawImage(canvas, 0, 0)
    const link = document.createElement('a')
    link.href = copy.toDataURL(); link.download = rack ? 'rack-mz-2700.png' : 'mezzanine-plan.png'; link.click()
    setNotice(true); window.setTimeout(() => setNotice(false), 1800)
  }

  return <main className="app">
    <header className="top">
      <button className="brand" title="Открыть проекты" onClick={() => navigate('projects')}><div className="brand-icon"><Layers3 size={19}/></div><div>MEZZANINE<small>ENGINEERING DESIGN STUDIO</small></div></button>
      {screen !== 'projects' && <><div className="breadcrumbs"><button onClick={() => navigate('projects')}>Проекты</button><ChevronRight size={13}/><span>{active?.warehouse.name ?? 'Библиотека оборудования'}</span></div>
        <nav className="views" aria-label="Редакторы"><button className={!rack ? 'current' : ''} onClick={() => navigate('plan', floor?.id)}><LayoutGrid size={14}/> План этажа</button><button className={rack ? 'current' : ''} onClick={() => navigate('rack', floor?.id)}><Box size={15}/> Стеллаж</button></nav>
        <div className="top-actions"><span className="demo"><i/> {isDemo || rack ? 'Демо-проект' : 'Локальный проект'}</span><button className="outline" onClick={exportDrawing}><ArrowDownToLine size={15}/> Экспорт <span>PNG</span></button></div></>}
    </header>
    {deck}
    {screen === 'projects' ? <ProjectCatalog refresh={refresh} workspace={workspace} managedId={route.screen === 'projects' ? route.id : undefined}
      manage={id => navigate('projects', id)} openFloor={openFloor} change={change}
      preview={previewFloor => previewFloor.layout.kind === 'geometry'
        ? <GeometryCanvas floor={previewFloor} light={false} grid visible={allLayers} camera={initialCamera} tool="select" snap={false}
          selected={noSelection} conflicts={noSelection} miniature/>
        : <Drawing rack={false} floor={previewFloor} projection="Фронт" selected="" visible={allLayers} light={false} grid zoom={1}
        setZoom={setZoom} pan={{x:0,y:0}} setPan={setPan} tool="select" select={setSelected} miniature/>}/> : <>
      <div className="context">
        <IconButton icon={left ? PanelLeftClose : ChevronRight} label={left ? 'Свернуть навигатор' : 'Открыть навигатор'} action={() => setLeft(!left)}/>
        <div className="context-title"><span>{rack ? 'Библиотека оборудования' : active?.block.name}</span><ChevronRight size={13}/>{!rack && floor && !viewingGeometry && rename?.floorId === floor.id ?
          <form className="floor-rename" onSubmit={event => { event.preventDefault(); void renameFloor() }}
            onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); if (!renaming) setRename(undefined) } }}>
            <input autoFocus aria-label="Имя этажа" value={rename.name} maxLength={100} required onChange={event => setRename({ floorId: floor.id, name: event.currentTarget.value })}/>
            <button type="submit" className="icon-button" disabled={renaming} aria-label="Сохранить имя этажа"><Check size={15}/></button>
            <button type="button" className="icon-button" disabled={renaming} aria-label="Отменить переименование этажа" onClick={() => setRename(undefined)}><X size={15}/></button>
          </form> : <><strong>{rack ? 'МЗ-2700' : floorTitle}</strong>{!rack && floor && !viewingGeometry && <IconButton icon={Pencil} label="Переименовать этаж" action={() => { setStorageError(''); setRename({ floorId: floor.id, name: floorTitle ?? floor.name }) }}/>}</>}</div>
        <div className="context-spacer"/>
        {!rack && <details className="drawing-layers">
          <summary><Layers3 size={14}/> Слои чертежа</summary>
          <div className="layer-checks">{(isDemo ? layers.map((name, index) => ({ index, name })) : geometryLayers).map(({ name, index }) =>
            <label key={name}><input type="checkbox" checked={visible[index]} onChange={() => setVisible(current => current.map((value, i) => i === index ? !value : value))}/>{name}</label>)}</div>
        </details>}
        {!rack && active && <IconButton icon={Settings2} label="Управление складом" action={() => navigate('projects', active.warehouse.id)}/>}
        <IconButton icon={right ? PanelRightClose : ChevronLeft} label={right ? 'Свернуть свойства' : 'Открыть свойства'} action={() => setRight(!right)}/>
      </div>
      <div className="editor">
        {left && <aside className="sidebar" style={{width: panelWidth}}>
          <div className="panel-title warehouse-title"><IconButton icon={ArrowLeft} label="Назад к проектам" action={() => navigate('projects')}/><span>{active?.warehouse.name ?? 'Проекты'}</span></div>
          <div className="side-tabs"><button className={tab === 'objects' || viewingGeometry && !rack ? 'picked' : ''} onClick={() => setTab('objects')}>Блоки</button>{(!editingGeometry || !viewingGeometry) && !isDemo && <button className={tab === 'library' ? 'picked' : ''} onClick={() => setTab('library')}>Библиотека</button>}</div>
          {tab === 'objects' || viewingGeometry && !rack ? <>{active && <div className="tree hierarchy">
            {active.warehouse.blocks.map(block => {
              const collapsed = block.id !== (openedBlock ?? active.block.id)
              return <div key={block.id}>
                <button className="branch" aria-expanded={!collapsed} onClick={() => {
                  if (!collapsed) setOpenedBlock('')
                  else if (block.floors.length && block.id !== active.block.id) openFloor(block.floors[0].id)
                  else setOpenedBlock(block.id)
                }}>
                  {collapsed ? <ChevronRight/> : <ChevronDown/>}<Layers3/><span>{block.name}</span>
                </button>
                {!collapsed && block.floors.map(item => <button key={item.id} className={'leaf ' + (!rack && floor?.id === item.id ? 'picked' : '')} onClick={() => openFloor(item.id)}>
                  <Grid2X2/><span>{item.id === floor?.id ? floorTitle : item.name}</span>{item.layout.kind === 'demo' && <small>+3,6 м</small>}
                </button>)}
              </div>
            })}
          </div>}</> : editingGeometry ? <div ref={setLibraryHost} className="library-host"/> : <div className="side-section"><div className="section-title">Стеллажи</div><button className="layer" onClick={() => navigate('rack', floor?.id)}><Box size={15}/> МЗ-2700 <ArrowRight size={14}/></button></div>}
          {!rack && <div className="side-section calculation-panel"><div className="section-title">Расчёт</div>
            <dl><div><dt>Площадь</dt><dd>—</dd></div><div><dt>Объём</dt><dd>—</dd></div><div><dt>Вместимость</dt><dd>—</dd></div></dl>
          </div>}
          <div className="sidebar-footer"><Grid2X2 size={14}/> {rack ? '1 тип оборудования' : isDemo ? '1 этаж · 10 рядов' : 'Планировка этажа'}</div>
          <div className="resize" title="Ширина навигатора" onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)} onPointerMove={event => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) setPanelWidth(Math.min(330, Math.max(190, event.clientX)))
          }}/>
        </aside>}
        {editingGeometry && floor && active ? <GeometryEditor report={setStorageError} libraryHost={libraryHost} library={workspace.library} key={floor.id} floor={floor} warehouse={active.warehouse} blockName={active.block.name}
          showInspector={right} light={light} grid={grid} visible={visible} change={change} refresh={refresh}
          viewing={viewingGeometry} setViewing={setViewingGeometry} draftName={draftFloor?.id === floor.id ? draftFloor.name : undefined}
          clearDraftName={clearDraftName} onDirtyChange={reportDirty}
          toggleLight={() => setLight(!light)} toggleGrid={() => setGrid(!grid)}
          showRows={() => setVisible(current => current.map((item, index) => index === 1 || item))}
          showInspectorPanel={() => setRight(true)} exported={notice}/> : <>
        <section className={'workspace ' + (light ? 'light-workspace' : '')} aria-label="Область чертежа">
          <Drawing key={rack ? 'rack' : floor?.id} rack={rack} floor={floor} projection={projection} selected={rack ? shelf : selected} visible={visible} light={light} grid={grid} zoom={zoom} setZoom={setZoom} pan={pan} setPan={setPan} tool={tool} select={rack ? setShelf : setSelected}/>
          <div className="drawing-heading"><div className="eyebrow">{rack ? 'ОБОРУДОВАНИЕ / МЗ-2700' : (active ? active.block.name + ' / ' + active.floor.name : '').toLocaleUpperCase('ru')}</div><h1>{rack ? 'Секционный стеллаж' : 'План мезонина'}</h1><p>{rack ? Object.values(rackDimensions).map(value => formatMetres(value)).join(' × ') + ' м' : floor && formatMetres(floor.lengthM) + ' × ' + formatMetres(floor.widthM) + ' м · ' + formatArea(floor) + ' м²'}</p></div>
          <div className="canvas-actions">{rack && <div className="cluster projection">{(['Фронт','Сверху','Сбоку'] as const).map(view => <button key={view} className={projection === view ? 'picked' : ''} onClick={() => { setProjection(view); fit() }}>{view}</button>)}</div>}<div className="cluster"><IconButton icon={Grid2X2} label="Координатная сетка" active={grid} action={() => setGrid(!grid)}/><IconButton icon={light ? Moon : Sun} label="Тема чертежа" action={() => setLight(!light)}/></div></div>
          <div className="cluster floating" aria-label="Инструменты">{tools.filter(item => !rack || item.id !== 'measure').map(item => <IconButton key={item.id} icon={item.icon} label={item.title + ' (' + item.key + ')'} active={tool === item.id} action={() => setTool(item.id)}/>)}<span className="divider"/><IconButton icon={Focus} label="Вписать чертёж (0)" action={fit}/></div>
          <div className="canvas-footer"><span>{rack ? 'МЗ-2700  /  ' + projection.toUpperCase() : isDemo ? 'МЗ–А.01  /  ПЛАН СВЕРХУ' : 'ПЛАН СВЕРХУ'}</span><div className="cluster zoom"><IconButton icon={Minus} label="Уменьшить" action={() => setZoom(Math.max(.45, zoom / 1.15))}/><button className="percentage" onClick={fit} title="Сбросить масштаб">{Math.round(zoom * 100)}%</button><IconButton icon={Plus} label="Увеличить" action={() => setZoom(Math.min(3, zoom * 1.15))}/><span className="divider"/><IconButton icon={Maximize} label="Показать целиком" action={fit}/></div></div>
          {tool === 'measure' && <div className="toast">Выберите две точки на плане</div>}
          {notice && <div className="toast"><Check size={14}/> Чертёж экспортирован</div>}
        </section>
        {right && <aside className="inspector">
          <div className="panel-title">Свойства <Crosshair size={15}/></div>
          <div className="inspector-object"><div className="object-icon">{rack ? <Box size={19}/> : <Layers3 size={19}/>}</div><div><strong>{rack ? 'МЗ-2700' : selectedRow ? 'Ряд ' + selected : floor?.name}</strong><small>{rack ? 'Секционный стеллаж' : selectedRow ? 'Стеллажный ряд' : 'План мезонина'}</small></div></div>
          <PropertyGroup title="Габариты" fields={rack ? [['Длина',formatMetres(rackDimensions.width)],['Глубина',formatMetres(rackDimensions.depth)],['Высота',formatMetres(rackDimensions.height)]] : selectedRow ? [['Длина','21,43'],['Глубина','2,12'],['Секций','10','шт.']] : floor ? [['Длина',formatMetres(floor.lengthM)],['Ширина',formatMetres(floor.widthM)],['Площадь',formatArea(floor),'м²']] : []}/>
          {rack ? <div className="properties"><h2>Конструкция</h2>{['Каркас', ...rackLevels.map(level => level.label)].map(item => <button key={item} aria-pressed={shelf === item} className={'layer ' + (shelf === item ? 'picked' : '')} onClick={() => setShelf(item)}><Layers3 size={14}/>{item}</button>)}</div> : selectedRow && <>
            <PropertyGroup title="Положение" fields={[[ 'X', formatMetres((selectedRow.x - 100) * defaultDimensions.lengthM / 725)],['Y','2,65'],['Поворот','90','°']]}/>
            <div className="properties"><h2>Оборудование</h2><button className="equipment" onClick={() => navigate('rack', floor?.id)}><Box size={16}/><span>МЗ-2700<small>Секционный стеллаж</small></span><ArrowUpRight size={15}/></button></div>
          </>}
          {rack && <button className="outline back-plan" onClick={() => navigate('plan', floor?.id)}><ArrowLeft size={14}/> Вернуться к плану</button>}
        </aside>}
        </>}
      </div>
      <footer className="status"><span><i/> {rack || isDemo ? 'Демонстрационные данные' : 'Локальный проект'}</span><span>{rack ? 'Модель МЗ-2700' : floor?.name} <b>·</b> Единицы м</span></footer>
    </>}
  </main>
}

function PropertyGroup({ title, fields }: { title: string; fields: string[][] }) {
  return <section className="properties"><h2>{title}</h2>{fields.map(([label, value, unit]) => <div className="property" key={label}><span>{label}</span><div>{value}<small>{unit ?? 'м'}</small></div></div>)}</section>
}

const root = createRoot(document.getElementById('root')!)
root.render(<main className="projects"><p role="status">Открываем проекты…</p></main>)
void readWorkspace().then(initial => root.render(<App initial={initial}/>)).catch((error: unknown) => {
  root.render(<main className="projects">
    <h1>Не удалось открыть проекты</h1>
    <p className="project-error" role="alert">{error instanceof Error ? error.message : 'Проверьте доступ к IndexedDB.'}</p>
    <button className="outline" onClick={() => location.reload()}>Повторить</button>
  </main>)
})
