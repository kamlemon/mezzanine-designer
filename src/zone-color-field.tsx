import { useState } from 'react'
import { defaultZoneColor, isZoneColor } from './zone-color'

export function ZoneColorField({ color = defaultZoneColor, onChange }: {color?: string; onChange: (hex: string) => void}) {
  const channels = (hex: string) => [1,3,5].map(i => String(parseInt(hex.slice(i,i+2), 16)))
  const [rgb,setRgb] = useState(() => channels(color))
  const valid = rgb.every(v => /^\d{1,3}$/.test(v) && Number(v)<=255)
  return <fieldset className="zone-color"><legend>Цвет оперзоны · RGB</legend>
    <input type="color" aria-label="Палитра цвета оперзоны" value={isZoneColor(color) ? color : defaultZoneColor}
      onChange={e => { const hex=e.target.value; setRgb(channels(hex)); onChange(hex) }}/>
    {['R','G','B'].map((c,i) => <label key={c}>{c}<input aria-label={'Цвет '+c} type="text" inputMode="numeric" maxLength={3}
      value={rgb[i]} onChange={e => {
        const next=rgb.map((v,j) => i===j ? e.target.value : v); setRgb(next)
        onChange(next.every(v=>/^\d{1,3}$/.test(v) && Number(v)<=255) ? '#'+next.map(v=>Number(v).toString(16).padStart(2,'0')).join('') : '')
      }}/></label>)}
    {!valid && <small role="status">Каждый канал: от 0 до 255.</small>}
  </fieldset>
}

export function PlacedZoneColor({color,save}:{color?:string;save:(hex:string)=>void}) {
  const [hex,setHex] = useState(color ?? defaultZoneColor)
  return <form onSubmit={e=>{e.preventDefault();if(isZoneColor(hex)) save(hex)}}>
    <ZoneColorField color={hex} onChange={setHex}/>
    <button className="outline" type="submit" disabled={!isZoneColor(hex) || hex===color}>Применить цвет зоны</button>
  </form>
}
