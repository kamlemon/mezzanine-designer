import { useState } from 'react'
import { colorFromRgb, defaultZoneColor, rgbFromColor } from './zone-color'
import type { RgbFields } from './zone-color'

export function ZoneColorField({ rgb, onChange }: { rgb: RgbFields; onChange: (value: RgbFields) => void }) {
  const color = colorFromRgb(rgb)
  return <fieldset className="zone-color"><legend>Цвет оперзоны · RGB</legend>
    <input type="color" aria-label="Палитра цвета оперзоны" value={color ?? defaultZoneColor}
      onChange={event => onChange(rgbFromColor(event.currentTarget.value))}/>
    {['R', 'G', 'B'].map((channel, index) => <label key={channel}>{channel}
      <input aria-label={'Цвет ' + channel} type="text" inputMode="numeric" maxLength={3}
        value={rgb[index]} onChange={event => {
          const next: RgbFields = [...rgb]
          next[index] = event.currentTarget.value
          onChange(next)
        }}/>
    </label>)}
    {!color && <small role="status">Каждый канал: от 0 до 255.</small>}
  </fieldset>
}

export function PlacedZoneColor({ color, save }: { color?: string; save: (hex: string) => void }) {
  const [rgb, setRgb] = useState(() => rgbFromColor(color ?? defaultZoneColor))
  const hex = colorFromRgb(rgb)
  return <form onSubmit={event => { event.preventDefault(); if (hex) save(hex) }}>
    <ZoneColorField rgb={rgb} onChange={setRgb}/>
    <button className="outline" type="submit" disabled={!hex || hex === color}>Применить цвет зоны</button>
  </form>
}
