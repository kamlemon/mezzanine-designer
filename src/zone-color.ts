export const defaultZoneColor = '#74d5cf'
export const isZoneColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
export type RgbFields = [string, string, string]

export function rgbFromColor(hex: string): RgbFields {
  if (!isZoneColor(hex)) hex = defaultZoneColor
  return [String(parseInt(hex.slice(1, 3), 16)), String(parseInt(hex.slice(3, 5), 16)), String(parseInt(hex.slice(5, 7), 16))]
}

export function colorFromRgb(rgb: RgbFields) {
  if (rgb.some(value => !/^\d{1,3}$/.test(value) || Number(value) > 255)) return undefined
  return '#' + rgb.map(value => Number(value).toString(16).padStart(2, '0')).join('')
}

export function zoneGlyphColor(hex: string) {
  // Select an accessible symbol against the exact, opaque RGB fill.
  const [r,g,b] = [1,3,5].map(i => {
    const v = parseInt(hex.slice(i,i+2),16) / 255
    return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4
  })
  return .2126*r + .7152*g + .0722*b > .179 ? '#000000' : '#ffffff'
}

/** The symbol depends on its contrast ink, not all 24 bits of the zone fill. */
export function zoneGlyphKey(row: { zoneIcon?: string; zoneColor?: string }, light: boolean) {
  if (!row.zoneIcon) return undefined
  const ink = isZoneColor(row.zoneColor) ? zoneGlyphColor(row.zoneColor) : light ? '#07575d' : '#7ce6df'
  return row.zoneIcon + ':' + ink
}
