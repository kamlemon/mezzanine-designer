import { useState } from 'react'
import { Folder, FolderPlus, Plus, Box, Scan, MapPinPlus, Check, X } from 'lucide-react'
import type { WorkspaceChange } from './project-storage'
import type { Workspace, ZoneTemplate } from './projects'
import { formatMetres, newId } from './projects'
import { parseMetres, validDimension } from './geometry'
import { librarySymbols, zoneIcons } from './zone-icons'

export function Library({ library, change, place, report, disabled }: {
  library: Workspace['library']; change: (update: WorkspaceChange) => Promise<Workspace>
  place: (zone: ZoneTemplate) => void; report: (message: string, jump?: () => void) => void; disabled: boolean
}) {
  const [form, setForm] = useState<'folder' | 'zone'>()
  const [icon, setIcon] = useState('StairFlight')
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const matches = librarySymbols.filter(([, item]) => item.label.toLowerCase().replaceAll('ё', 'е').includes(search.trim().toLowerCase().replaceAll('ё', 'е')))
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
      if (zone && !validDimension(lengthM)) return report('Проверьте длину зоны в метрах.', focus('length'))
      if (zone && !validDimension(widthM)) return report('Проверьте ширину зоны в метрах.', focus('width'))
      setSaving(true)
      try {
        await change(workspace => {
          const lib = workspace.library ??= { folders: [], zones: [] }
          if ((zone ? lib.zones : lib.folders).some(item => item.name.toLowerCase() === name.toLowerCase())) throw Error('Название уже занято.')
          if (zone) lib.zones.push({ revision: newId(), id: newId(), name, lengthM, widthM, icon })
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
      <div className="library-line"><h3><Box size={15}/>Стеллаж</h3><button className="icon-button" aria-label="Создать папку" onClick={() => setForm('folder')}><FolderPlus size={16}/></button></div>
      {editor('folder')}
      {library?.folders.map(item => <div className="library-line" key={item.id}><Folder size={15}/><span>{item.name}</span>
        <button className="icon-button" title="Добавить профиль стеллажа" aria-label="Добавить профиль стеллажа"><Plus size={15}/></button></div>)}
    </section>
    <section className="street-card">
      <div className="library-line"><h3><Scan size={15}/>Операционные зоны</h3><button className="icon-button" aria-label="Создать зону" onClick={() => setForm('zone')}><Plus size={16}/></button></div>
      {editor('zone')}
      {library?.zones.map(zone => {
        const { Icon } = zoneIcons[zone.icon]
        return <button key={zone.id} className="library-line template" disabled={disabled} title="Разместить на плане" onClick={() => place(zone)}>
          <Icon size={19}/><span>{zone.name}<small>{formatMetres(zone.lengthM)} × {formatMetres(zone.widthM)} м</small></span><MapPinPlus size={15}/>
        </button>
      })}
    </section>
  </div>
}
