import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, Box, Building2, Check, ChevronDown, ChevronLeft, ChevronRight, Crosshair, Eye, EyeOff, Focus, FolderOpen, Grid2X2, Hand, Layers3, LayoutGrid, List, Maximize, Minus, Moon, MousePointer2, PanelLeftClose, PanelRightClose, Plus, Ruler, Sun, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import '@fontsource-variable/inter'
import { accentInk, drawPlan, drawRack, layers, rackLevelAt, rackLevels, rows } from './drawing'
import type { Projection } from './drawing'
import './styles.css'

type Screen = 'projects' | 'plan' | 'rack'
type Tool = 'select' | 'pan' | 'measure'
type Point = { x: number; y: number }
const tools: { id: Tool; icon: LucideIcon; title: string; key: string }[] = [
  { id: 'select', icon: MousePointer2, title: 'Выбор', key: 'V' },
  { id: 'pan', icon: Hand, title: 'Перемещение', key: 'H' },
  { id: 'measure', icon: Ruler, title: 'Измерение', key: 'M' },
]
const initialProjects = ['Логистический центр Север', 'Складской комплекс Восток']

function IconButton({ icon: Icon, label, action, active }: { icon: LucideIcon; label: string; action: () => void; active?: boolean }) {
  return <button type="button" className={'icon-button' + (active ? ' active' : '')} title={label} aria-label={label} aria-pressed={active} onClick={action}><Icon size={16}/></button>
}

function Drawing({ rack, projection, selected, visible, light, grid, zoom, setZoom, pan, setPan, tool, select, miniature = false }: {
  rack: boolean; projection: Projection; selected: string; visible: boolean[]; light: boolean; grid: boolean; zoom: number; setZoom: (value: number) => void; pan: Point; setPan: (value: Point) => void; tool: Tool; select: (id: string) => void; miniature?: boolean;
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
  useEffect(() => { setMeasure([]) }, [tool, rack, projection])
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
    else drawPlan(c, light, selected, visible, zoom)
    if (tool === 'measure' && measure.length) {
      const [from, to] = measure
      c.fillStyle = accentInk(light)
      measure.forEach(p => c.fillRect(p.x - 3, p.y - 3, 6, 6))
      if (to) {
        c.strokeStyle = c.fillStyle; c.lineWidth = 1.5
        c.beginPath(); c.moveTo(from.x, from.y); c.lineTo(to.x, to.y); c.stroke()
        const distance = Math.round(Math.hypot((to.x - from.x) * 48000 / 725, (to.y - from.y) * 25800 / 390))
        c.font = '12px monospace'; c.fillText(distance.toLocaleString('ru') + ' мм', (from.x + to.x) / 2 + 5, (from.y + to.y) / 2 - 9)
      }
    }
  }, [size, scale, origin.x, origin.y, rack, projection, light, selected, visible, zoom, measure, tool])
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
      } else select(visible[1] ? rows.find(row => p.x >= row.x && p.x <= row.x + row.width && ((p.y >= 145 && p.y <= 283) || (p.y >= 335 && p.y <= 469)))?.id ?? '' : '')
    }}
    onPointerMove={event => {
      if (drag.current) setPan({ x: drag.current.pan.x + event.clientX - drag.current.pointer.x, y: drag.current.pan.y + event.clientY - drag.current.pointer.y })
    }}
    onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}/>
}

function App() {
  const [screen, setScreen] = useState<Screen>(() => location.hash === '#projects' ? 'projects' : location.hash === '#rack' ? 'rack' : 'plan')
  const [projects, setProjects] = useState(initialProjects)
  const [project, setProject] = useState(initialProjects[0])
  const [selected, setSelected] = useState('R-04')
  const [shelf, setShelf] = useState('Каркас')
  const [projection, setProjection] = useState<Projection>('Фронт')
  const [visible, setVisible] = useState(layers.map(() => true))
  const [left, setLeft] = useState(true)
  const [right, setRight] = useState(true)
  const [tree, setTree] = useState(true)
  const [floor, setFloor] = useState(true)
  const [tab, setTab] = useState<'objects' | 'library'>('objects')
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [light, setLight] = useState(false)
  const [grid, setGrid] = useState(true)
  const [tool, setTool] = useState<Tool>('select')
  const [catalog, setCatalog] = useState(true)
  const [name, setName] = useState('')
  const [dialog, setDialog] = useState(false)
  const [notice, setNotice] = useState(false)
  const [panelWidth, setPanelWidth] = useState(234)
  const rack = screen === 'rack'
  const selectedRow = rows.find(row => row.id === selected)
  function fit() { setZoom(1); setPan({ x: 0, y: 0 }) }
  function navigate(next: Screen) {
    setScreen(next); location.hash = next; fit(); setTool('select')
  }
  useEffect(() => {
    const sync = () => { setScreen(location.hash === '#projects' ? 'projects' : location.hash === '#rack' ? 'rack' : 'plan'); fit(); setTool('select') }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (dialog || event.ctrlKey || event.metaKey || event.altKey || screen === 'projects') return
      const item = tools.find(item => item.key.toLowerCase() === event.key.toLowerCase())
      if (item && !(rack && item.id === 'measure')) setTool(item.id)
      if (event.key === '0') fit()
      if (event.key === 'Escape') { setSelected(''); setTool('select') }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [dialog, screen, rack])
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
      {screen !== 'projects' && <><div className="breadcrumbs"><button onClick={() => navigate('projects')}>Проекты</button><ChevronRight size={13}/><span>{project}</span></div>
        <nav className="views" aria-label="Редакторы"><button className={!rack ? 'current' : ''} onClick={() => navigate('plan')}><LayoutGrid size={14}/> План этажа</button><button className={rack ? 'current' : ''} onClick={() => navigate('rack')}><Box size={15}/> Стеллаж</button></nav>
        <div className="top-actions"><span className="demo"><i/> Демо-проект</span><button className="outline" onClick={exportDrawing}><ArrowDownToLine size={15}/> Экспорт <span>PNG</span></button></div></>}
    </header>
    {screen === 'projects' ? <section className="projects">
      <div className="projects-heading"><div><div className="eyebrow"><FolderOpen size={15}/> РАБОЧЕЕ ПРОСТРАНСТВО</div><h1>Проекты</h1></div><button className="primary" onClick={() => setDialog(true)}><Plus size={16}/> Новый склад</button></div>
      <div className="catalog-controls"><span>Склады <b>{projects.length}</b></span><div><IconButton icon={LayoutGrid} label="Каталог" active={catalog} action={() => setCatalog(true)}/><IconButton icon={List} label="Таблица" active={!catalog} action={() => setCatalog(false)}/></div></div>
      <div className={catalog ? 'catalog cards' : 'catalog table'}>{projects.map((title, index) => <button key={title} className="project-card" onClick={() => { setProject(title); navigate('plan') }}>
        {catalog && <Drawing rack={false} projection="Фронт" selected={index % 2 ? 'R-07' : ''} visible={visible} light={false} grid zoom={1} setZoom={setZoom} pan={{x:0,y:0}} setPan={setPan} tool="select" select={setSelected} miniature/>}
        <div className="project-meta"><Building2 size={17}/><div><strong>{title}</strong><small>1 блок · 1 этаж · {index < 2 ? 'Демонстрационная планировка' : 'Создан в этой сессии'}</small></div><ArrowUpRight size={17}/></div>
      </button>)}</div>
    </section> : <>
      <div className="context">
        <IconButton icon={left ? PanelLeftClose : ChevronRight} label={left ? 'Свернуть навигатор' : 'Открыть навигатор'} action={() => setLeft(!left)}/>
        <div className="context-title"><span>{rack ? 'Библиотека оборудования' : 'Блок А'}</span><ChevronRight size={13}/><strong>{rack ? 'МЗ-2700' : 'Этаж 01'}</strong></div>
        <div className="context-spacer"/>
        <IconButton icon={right ? PanelRightClose : ChevronLeft} label={right ? 'Свернуть свойства' : 'Открыть свойства'} action={() => setRight(!right)}/>
      </div>
      <div className="editor">
        {left && <aside className="sidebar" style={{width: panelWidth}}>
          <div className="panel-title">Навигатор</div>
          <div className="side-tabs"><button className={tab === 'objects' ? 'picked' : ''} onClick={() => setTab('objects')}>Объекты</button><button className={tab === 'library' ? 'picked' : ''} onClick={() => setTab('library')}>Библиотека</button></div>
          {tab === 'objects' ? <><div className="tree">
            <button onClick={() => setTree(!tree)} aria-expanded={tree}>{tree ? <ChevronDown/> : <ChevronRight/>}<Building2/>{project}</button>
            {tree && <><button className="branch" onClick={() => setFloor(!floor)} aria-expanded={floor}>{floor ? <ChevronDown/> : <ChevronRight/>}<Layers3/> Блок А</button>
              {floor && <button className={'leaf ' + (!rack ? 'picked' : '')} onClick={() => navigate('plan')}><Grid2X2/> Этаж 01 <small>+3.600</small></button>}</>}
          </div>{!rack && <div className="side-section"><div className="section-title"><Layers3 size={14}/> Слои чертежа</div>
            {layers.map((layer, index) => <button className="layer" key={layer} aria-pressed={visible[index]} onClick={() => setVisible(visible.map((value, i) => i === index ? !value : value))}><i className={'layer-mark swatch-' + index}/>{layer}{visible[index] ? <Eye size={14}/> : <EyeOff size={14}/>}</button>)}
          </div>}</> : <div className="side-section"><div className="section-title">Стеллажи</div><button className="layer" onClick={() => navigate('rack')}><Box size={15}/> МЗ-2700 <ArrowRight size={14}/></button></div>}
          <div className="sidebar-footer"><Grid2X2 size={14}/> {rack ? '1 тип оборудования' : '1 этаж · 10 рядов'}</div>
          <div className="resize" title="Ширина навигатора" onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)} onPointerMove={event => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) setPanelWidth(Math.min(330, Math.max(190, event.clientX)))
          }}/>
        </aside>}
        <section className={'workspace ' + (light ? 'light-workspace' : '')} aria-label="Область чертежа">
          <Drawing rack={rack} projection={projection} selected={rack ? shelf : selected} visible={visible} light={light} grid={grid} zoom={zoom} setZoom={setZoom} pan={pan} setPan={setPan} tool={tool} select={rack ? setShelf : setSelected}/>
          <div className="drawing-heading"><div className="eyebrow">{rack ? 'ОБОРУДОВАНИЕ / МЗ-2700' : 'БЛОК А / ЭТАЖ 01'}</div><h1>{rack ? 'Секционный стеллаж' : 'План мезонина'}</h1><p>{rack ? '2 700 × 1 100 × 3 200 мм' : '48 000 × 25 800 мм · 1 238,4 м²'}</p></div>
          <div className="canvas-actions">{rack && <div className="cluster projection">{(['Фронт','Сверху','Сбоку'] as const).map(view => <button key={view} className={projection === view ? 'picked' : ''} onClick={() => { setProjection(view); fit() }}>{view}</button>)}</div>}<div className="cluster"><IconButton icon={Grid2X2} label="Координатная сетка" active={grid} action={() => setGrid(!grid)}/><IconButton icon={light ? Moon : Sun} label="Тема чертежа" action={() => setLight(!light)}/></div></div>
          <div className="cluster floating" aria-label="Инструменты">{tools.filter(item => !rack || item.id !== 'measure').map(item => <IconButton key={item.id} icon={item.icon} label={item.title + ' (' + item.key + ')'} active={tool === item.id} action={() => setTool(item.id)}/>)}<span className="divider"/><IconButton icon={Focus} label="Вписать чертёж (0)" action={fit}/></div>
          <div className="canvas-footer"><span>{rack ? 'МЗ-2700  /  ' + projection.toUpperCase() : 'МЗ–А.01  /  ПЛАН СВЕРХУ'}</span><div className="cluster zoom"><IconButton icon={Minus} label="Уменьшить" action={() => setZoom(Math.max(.45, zoom / 1.15))}/><button className="percentage" onClick={fit} title="Сбросить масштаб">{Math.round(zoom * 100)}%</button><IconButton icon={Plus} label="Увеличить" action={() => setZoom(Math.min(3, zoom * 1.15))}/><span className="divider"/><IconButton icon={Maximize} label="Показать целиком" action={fit}/></div></div>
          {tool === 'measure' && <div className="toast">Выберите две точки на плане</div>}
          {notice && <div className="toast"><Check size={14}/> Чертёж экспортирован</div>}
        </section>
        {right && <aside className="inspector">
          <div className="panel-title">Свойства <Crosshair size={15}/></div>
          <div className="inspector-object"><div className="object-icon">{rack ? <Box size={19}/> : <Layers3 size={19}/>}</div><div><strong>{rack ? 'МЗ-2700' : selectedRow ? 'Ряд ' + selected : 'Этаж 01'}</strong><small>{rack ? 'Секционный стеллаж' : selectedRow ? 'Стеллажный ряд' : 'План мезонина'}</small></div></div>
          <PropertyGroup title="Габариты" fields={rack ? [['Длина','2 700'],['Глубина','1 100'],['Высота','3 200']] : selectedRow ? [['Длина','21 430'],['Глубина','2 120'],['Секций','10','шт.']] : [['Длина','48 000'],['Ширина','25 800'],['Площадь','1 238,4','м²']]}/>
          {rack ? <div className="properties"><h2>Конструкция</h2>{['Каркас', ...rackLevels.map(level => level.label)].map(item => <button key={item} aria-pressed={shelf === item} className={'layer ' + (shelf === item ? 'picked' : '')} onClick={() => setShelf(item)}><Layers3 size={14}/>{item}</button>)}</div> : selectedRow && <>
            <PropertyGroup title="Положение" fields={[[ 'X', Math.round((selectedRow.x - 100) * 48000 / 725).toLocaleString('ru')],['Y','2 650'],['Поворот','90','°']]}/>
            <div className="properties"><h2>Оборудование</h2><button className="equipment" onClick={() => navigate('rack')}><Box size={16}/><span>МЗ-2700<small>Секционный стеллаж</small></span><ArrowUpRight size={15}/></button></div>
          </>}
          {rack && <button className="outline back-plan" onClick={() => navigate('plan')}><ArrowLeft size={14}/> Вернуться к плану</button>}
        </aside>}
      </div>
      <footer className="status"><span><i/> Демонстрационные данные</span><span>{rack ? 'Модель МЗ-2700' : 'Этаж 01'} <b>·</b> Единицы мм</span></footer>
    </>}
    {dialog && <dialog open className="modal" onKeyDown={event => { if (event.key === 'Escape') setDialog(false) }}>
      <form onSubmit={event => { event.preventDefault(); const title = name.trim(); if (!title || projects.includes(title)) return; setProjects([...projects, title]); setName(''); setDialog(false) }}>
        <div className="modal-head"><h2>Новый склад</h2><IconButton icon={X} label="Закрыть" action={() => setDialog(false)}/></div>
        <label>Название склада<input autoFocus required value={name} onChange={event => setName(event.target.value)} placeholder="Название"/></label>
        {projects.includes(name.trim()) && <p>Склад с таким названием уже есть.</p>}
        <button className="primary" disabled={!name.trim() || projects.includes(name.trim())}>Создать</button>
      </form>
    </dialog>}
  </main>
}

function PropertyGroup({ title, fields }: { title: string; fields: string[][] }) {
  return <section className="properties"><h2>{title}</h2>{fields.map(([label, value, unit]) => <div className="property" key={label}><span>{label}</span><div>{value}<small>{unit ?? 'мм'}</small></div></div>)}</section>
}

createRoot(document.getElementById('root')!).render(<App/>)
