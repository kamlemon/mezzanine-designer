export const defaultZoneColor = '#74d5cf'
export const isZoneColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
export function zoneGlyphColor(hex: string) {
  // Select an accessible symbol against the exact, opaque RGB fill.
  const [r,g,b] = [1,3,5].map(i => {
    const v = parseInt(hex.slice(i,i+2),16) / 255
    return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4
  })
  return .2126*r + .7152*g + .0722*b > .179 ? '#000000' : '#ffffff'
}
