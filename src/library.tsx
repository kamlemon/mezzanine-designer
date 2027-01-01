import { useState } from 'react'
import { Folder, FolderPlus, Plus, Box, Scan, MapPinPlus, Check, X, Trash2, Palette } from 'lucide-react'
import type { WorkspaceChange } from './project-storage'
import type { Workspace, ZoneTemplate } from './projects'
import { formatMetres, newId } from './projects'
import { parseMetres, validDimension } from './geometry'
import { ZoneColorField } from './zone-color-field'
import { defaultZoneColor, isZoneColor, colorFromRgb, rgbFromColor } from './zone-color'
import { librarySymbols, zoneIcons } from './zone-icons'

export function Library({ library, change, place, report, disabled }: {
  library: Workspace['library']; change: (update: WorkspaceChange) => Promise<Workspace>
  place: (zone: ZoneTemplate) => void; report: (message: string, jump?: () => void) => void; disabled: boolean
}) {
  const [form, setForm] = useState<'folder' | 'zone'>()
  const [icon, setIcon] = useState('StairFlight')
  const [search, setSearch] = useState('')
  const [rgb, setRgb] = useState(() => rgbFromColor(defaultZoneColor))
  const color = colorFromRgb(rgb)
  const [editing,setEditing] = useState<ZoneTemplate>()
  const [saving, setSaving] = useState(false)
  const matches = librarySymbols.filter(([, item]) => item.label.toLowerCase().replaceAll('ё', 'е').includes(search.trim().toLowerCase().replaceAll('ё', 'е')))
  async function changeTemplate(item: ZoneTemplate, action: { kind: 'delete' } | { kind: 'color'; color: string }) {
    if (saving || (action.kind === 'color' && !isZoneColor(action.color))) return
    if (action.kind === 'delete' && !window.confirm('Удалить шаблон «'+item.name+'» из библиотеки? Уже размещённые зоны останутся на планах.')) return
    setSaving(true)
    try {
      await change(workspace => {
        const zones=workspace.library?.zones, index=zones?.findIndex(z=>z.id===item.id) ?? -1
        if (!zones || index<0 || zones[index].revision!==item.revision || zones[index].color!==item.color)
          throw Error('Шаблон изменён или удалён в другой вкладке. Откройте его заново.')
        if (action.kind === 'delete') zones.splice(index, 1)
        else zones[index] = { ...zones[index], color: action.color.toLowerCase(), revision: newId() }
        return workspace
      })
      setEditing(undefined)
    } catch (e) { report(e instanceof Error ? e.message : 'Не удалось изменить шаблон.') }
    finally { setSaving(false) }
  }
  function editor(kind: typeof form) {
    const zone = kind === 'zone'
    return form === kind && <form className="library-form" noValidate onSubmit={async event => {
      event.preventDefault()
      if (saving) return
      const element = event.currentTarget
      const data = new FormData(element)
      const name = String(data.get('title')).trim()
      const lengthM = parseMetres(data.get('length')), widthM = parseMetres(data.get('width'))
      const focus = (field: string) => () => element.querySelector<HTMLInputElement>('[name=' + field + ']')?.focus()
      if (!name) return report('Введите название.', focus('title'))
      if (zone && !isZoneColor(color)) return report('Укажите значения R, G и B от 0 до 255.')
      if (zone && !validDimension(lengthM)) return report('Проверьте длину зоны в метрах.', focus('length'))
      if (zone && !validDimension(widthM)) return report('Проверьте ширину зоны в метрах.', focus('width'))
      setSaving(true)
      try {
        await change(workspace => {
          const lib = workspace.library ??= { folders: [], zones: [] }
          if ((zone ? lib.zones : lib.folders).some(item => item.name.toLowerCase() === name.toLowerCase())) throw Error('Название уже занято.')
          if (zone) lib.zones.push({ revision: newId(), id: newId(), name, lengthM, widthM, icon, color })
          else lib.folders.push({ revision: newId(), id: newId(), name })
          return workspace
        })
        setForm(undefined); setSearch('')
      } catch (e) { report(e instanceof Error ? e.message : 'Не удалось сохранить.', focus('title')) }
      finally { setSaving(false) }
    }}>
      <label>Название {zone ? 'зоны' : 'папки'}<input autoFocus name="title" maxLength={100}/></label>
      {zone && <>
        <div className="street-field-grid">
          <label>Длина, м<input name="length" inputMode="decimal" defaultValue="3"/></label>
          <label>Ширина, м<input name="width" inputMode="decimal" defaultValue="2"/></label>
        </div>
        <ZoneColorField rgb={rgb} onChange={setRgb}/>
        <label>Символ · {zoneIcons[icon].label}<input type="search" placeholder={'Поиск по ' + librarySymbols.length + ' SVG'} value={search} onChange={event => setSearch(event.target.value)}/></label>
        <div className="zone-icons">{matches.map(([key, { Icon, label }]) =>
          <button type="button" key={key} aria-pressed={key === icon} title={label} aria-label={label} onClick={() => setIcon(key)}><Icon size={18}/></button>)}</div>
        {!matches.length && <small>Символов не найдено</small>}
      </>}
      <div className="library-line"><button className="primary" disabled={saving}><Check size={14}/> Создать</button>
        <button type="button" className="icon-button" aria-label="Отмена" onClick={() => setForm(undefined)}><X size={15}/></button></div>
    </form>
  }
  return <div className="library">
    <section className="street-card">
      <div className="library-line"><h3><Box size={15}/>Стеллаж</h3><button className="icon-button" aria-label="Создать папку" onClick={() => {setForm('folder');setEditing(undefined)}}><FolderPlus size={16}/></button></div>
      {editor('folder')}
      {library?.folders.map(item => <div className="library-line" key={item.id}><Folder size={15}/><span>{item.name}</span>
        <button className="icon-button" title="Добавить профиль стеллажа" aria-label="Добавить профиль стеллажа"><Plus size={15}/></button></div>)}
    </section>
    <section className="street-card">
      <div className="library-line"><h3><Scan size={15}/>Операционные зоны</h3><button className="icon-button" aria-label="Создать зону" onClick={() => {setEditing(undefined);setRgb(rgbFromColor(defaultZoneColor));setForm('zone')}}><Plus size={16}/></button></div>
      {editor('zone')}
      {library?.zones.map(zone => {
        const { Icon } = zoneIcons[zone.icon]
        return <div key={zone.id} className="zone-template">
          <div className="library-line"><button className="library-line template" disabled={disabled || saving} title="Разместить на плане" onClick={() => place(zone)}>
            <Icon size={19} style={{color: zone.color}}/><span>{zone.name}<small>{formatMetres(zone.lengthM)} × {formatMetres(zone.widthM)} м</small></span><MapPinPlus size={15}/>
          </button>
          <button type="button" className="icon-button" disabled={disabled || saving} aria-label={'Изменить цвет шаблона '+zone.name}
            onClick={()=>{setForm(undefined);setEditing(zone);setRgb(rgbFromColor(zone.color ?? defaultZoneColor))}}><Palette size={15}/></button>
          <button type="button" className="icon-button danger" disabled={disabled || saving} aria-label={'Удалить шаблон '+zone.name}
            onClick={()=>void changeTemplate(zone, { kind: 'delete' })}><Trash2 size={15}/></button></div>
          {editing?.id===zone.id && <form className="library-form" onSubmit={e=>{e.preventDefault();if (color) void changeTemplate(editing, { kind: 'color', color })}}>
            <ZoneColorField rgb={rgb} onChange={setRgb}/>
            <small>Новый цвет получат следующие размещения. Зоны на планах не изменятся.</small>
            <div className="library-line"><button className="primary" disabled={saving || !isZoneColor(color)}>Сохранить цвет</button>
              <button type="button" className="icon-button" aria-label="Отмена цвета" onClick={()=>setEditing(undefined)}><X size={15}/></button></div>
          </form>}
        </div>
      })}
    </section>
  </div>
}
