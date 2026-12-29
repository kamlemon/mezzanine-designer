import { formatMetres } from './projects'

export const rows = [150, 200, 270, 330, 415, 475, 560, 620, 692, 732].map((x, index) => ({
  id: 'R-' + String(index + 1).padStart(2, '0'),
  x,
  y: 145,
  width: 32,
  height: 324,
}))
export const layers = ['Оси и размеры', 'Стеллажные ряды', 'Операционные зоны', 'Инфраструктура', 'Настил']
export type Projection = 'Фронт' | 'Сверху' | 'Сбоку'

type Paint = string | CanvasGradient

export const accentInk = (light: boolean) => light ? '#7a20a1' : '#e5acf8'

function accentGradient(c: CanvasRenderingContext2D, light: boolean, x: number, y: number, endX: number, endY: number) {
  const gradient = c.createLinearGradient(x, y, endX, endY)
  gradient.addColorStop(0, light ? '#6325b3' : '#ae8cff')
  gradient.addColorStop(1, light ? '#ac177e' : '#f981d3')
  return gradient
}

export function drawPlan(c: CanvasRenderingContext2D, light: boolean, selected: string, visible: boolean[], zoom: number) {
  const edge = light ? '#485260' : '#87929d'
  const dim = light ? '#4d6170' : '#85939f'
  const faded = light ? '#667b87' : '#5c6976'
  const accent = accentInk(light)
  const structure = light ? '#737d85' : '#596570'

  function line(x: number, y: number, endX: number, endY: number, color: Paint, width = 1) {
    c.strokeStyle = color; c.lineWidth = width
    c.beginPath(); c.moveTo(x, y); c.lineTo(endX, endY); c.stroke()
  }
  function rect(x: number, y: number, w: number, h: number, stroke: Paint, fill?: Paint) {
    if (fill) { c.fillStyle = fill; c.fillRect(x, y, w, h) }
    c.strokeStyle = stroke; c.lineWidth = 1; c.strokeRect(x, y, w, h)
  }
  function label(value: string, x: number, y: number, color = dim, size = 10) {
    c.font = size + 'px "IBM Plex Mono", "Courier New", monospace'
    c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(value, x, y)
  }
  function hatch(x: number, y: number, w: number, h: number, color: string, step: number) {
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip()
    for (let offset = -h; offset < w; offset += step) line(x + offset, y + h, x + offset + h, y, color, .65)
    c.restore()
  }
  function column(x: number, y: number) {
    rect(x - 6, y - 6, 12, 12, edge, light ? '#bcc7cf' : '#29353d')
    line(x - 5, y - 5, x + 5, y + 5, edge); line(x - 5, y + 5, x + 5, y - 5, edge)
  }

  const xs = [100, 245, 390, 535, 680, 825]
  const ys = [105, 235, 365, 495]
  rect(100, 105, 725, 390, edge, light ? '#e5ebee' : '#171d23')
  if (visible[4] && zoom >= .9) {
    hatch(102, 107, 721, 386, light ? '#d2dbe1' : '#263039', 6)
    c.save(); c.translate(925, 0); c.scale(-1, 1)
    hatch(102, 107, 721, 386, light ? '#d2dbe1' : '#263039', 6); c.restore()
  }
  rect(106, 111, 713, 378, structure)
  if (visible[0]) {
    c.setLineDash([6, 4, 1, 4])
    xs.forEach(x => line(x, 68, x, 530, faded, .65))
    ys.forEach(y => line(66, y, 859, y, faded, .65))
    c.setLineDash([])
    xs.forEach((x, i) => {
      line(x, 57, x, 66, dim); line(x, 39, x, 48, dim)
      c.beginPath(); c.arc(x, 77, 9, 0, Math.PI * 2); c.strokeStyle = dim; c.stroke()
      label(String(i + 1), x, 77)
      if (i) label('9,6 м', x - 72.5, 53)
    })
    line(100, 61, 825, 61, dim, .8)
    line(100, 43, 416, 43, dim, .8); line(509, 43, 825, 43, dim, .8)
    label('48 м', 462.5, 43, edge, 12)
    ys.forEach((y, i) => {
      c.beginPath(); c.arc(76, y, 9, 0, Math.PI * 2); c.strokeStyle = dim; c.stroke()
      label('АБВГ'[i], 76, y)
      line(51, y, 59, y, dim)
      if (i) { c.save(); c.translate(47, y - 65); c.rotate(-Math.PI / 2); label('8,6 м', 0, 0); c.restore() }
    })
    line(55, 105, 55, 495, dim, .8)
    line(32, 105, 32, 270, dim, .8); line(32, 330, 32, 495, dim, .8)
    c.save(); c.translate(32, 300); c.rotate(-Math.PI / 2); label('25,8 м', 0, 0, edge, 12); c.restore()
  }

  if (visible[2]) {
    const zone = light ? '#456c6b' : '#659a9b'
    rect(103, 289, 719, 39, zone, light ? '#d9e8e7' : '#1c282d')
    hatch(104, 290, 717, 37, light ? '#c1d9d8' : '#30454a', 9)
    label('ПОПЕРЕЧНЫЙ ПРОХОД · 2,6 м', 462, 309, light ? '#355d60' : '#91b5b5', 11)
    rect(113, 127, 25, 341, zone)
    hatch(114, 128, 23, 339, zone, 10)
    rect(769, 125, 43, 149, zone)
    hatch(770, 126, 41, 147, light ? '#b5cccc' : '#32464a', 7)
    c.save(); c.translate(790, 199); c.rotate(-Math.PI / 2); label('ЗОНА КОМПЛЕКТАЦИИ', 0, 0, zone, 9); c.restore()
  }

  if (visible[1]) rows.forEach((row, i) => {
    const active = selected === row.id
    const tone = active ? accentGradient(c, light, row.x, 145, row.x + row.width, 469) : structure
    for (const [top, bottom] of [[145, 283], [335, 469]]) {
      rect(row.x, top, row.width, bottom - top, tone, active ? (light ? '#eee1f5' : '#32263c') : (light ? '#d7dfe4' : '#202831'))
      if (zoom < .75) continue
      line(row.x + 4, top, row.x + 4, bottom, tone)
      line(row.x + 28, top, row.x + 28, bottom, tone)
      for (let bay = 0; bay < 5; bay++) {
        const y = top + bay * (bottom - top) / 5
        rect(row.x + 6, y + 4, 20, (bottom - top) / 5 - 8, tone)
        line(row.x, y, row.x + row.width, y, tone)
        rect(row.x - 1, y - 1, 4, 3, tone)
        rect(row.x + 29, y - 1, 4, 3, tone)
        line(row.x + 9, y + 8, row.x + 23, y + 8, faded, .6)
        line(row.x + 9, y + 13, row.x + 23, y + 13, faded, .6)
        if (zoom > 1.24) label(String(bay + 1).padStart(2, '0'), row.x + 16, y + 19, active ? accent : structure, 7)
      }
    }
    label(row.id, row.x + 16, 132, active ? accent : dim, 11)
    if (active) {
      for (const y of [145, 283, 335, 469]) {
        rect(row.x - 2, y - 2, 4, 4, tone, tone)
        rect(row.x + 30, y - 2, 4, 4, tone, tone)
      }
      line(row.x, 478, row.x + row.width, 478, accent, .8)
      for (const x of [row.x, row.x + row.width]) line(x, 474, x, 482, accent, .8)
      label('2,12 м', row.x + 16, 486, accent, 8)
      if (zoom >= 1.24) {
        line(row.x - 9, 145, row.x - 9, 283, accent, .8)
        c.save(); c.translate(row.x - 14, 214); c.rotate(-Math.PI / 2)
        label('9,13 м', 0, 0, accent, 9); c.restore()
      }
    }
    if (i % 2 === 0) {
      c.save(); c.translate((row.x + row.width + rows[i + 1].x) / 2, 403); c.rotate(-Math.PI / 2)
      label('УЛИЦА ' + (i / 2 + 1), 0, 0, faded, 9); c.restore()
    }
  })

  if (visible[3]) {
    xs.forEach(x => ys.forEach(y => column(x, y)))
    for (const x of [114, 761]) {
      const y = 504
      rect(x, y, 50, 44, edge, light ? '#dbe3e7' : '#1d262e')
      rect(x + 4, y, 42, 44, dim)
      for (let step = 1; step <= 8; step++) line(x + 4, y + 4 * step, x + 46, y + 4 * step, faded)
      line(x + 25, y + 40, x + 25, y + 3, edge)
      line(x + 20, y + 8, x + 25, y + 3, edge)
      line(x + 30, y + 8, x + 25, y + 3, edge)
      label(x === 114 ? 'Л-01' : 'Л-02', x + 25, y + 56)
    }
    for (const x of [235, 670]) {
      rect(x - 5, 480, 10, 9, '#c98569')
      label('П', x, 485, '#c98569', 8)
    }
  }
  line(72, 554, 72, 532, dim); line(72, 554, 95, 554, dim)
  label('Y', 72, 524); label('X', 103, 554)
  line(390, 551, 465, 551, dim); line(390, 547, 390, 555, dim); line(465, 547, 465, 555, dim)
  label('5 м', 481, 551)
}

export const rackDimensions = { width: 2.7, depth: 1.1, height: 3.2 }
export const rackLevels = [4, 4, 4, 4, 3, 3, 1].map((cells, index) => ({
  number: index + 1,
  label: 'Полка ' + (index + 1),
  cells,
}))

function rackGeometry(projection: Projection) {
  const width = (projection === 'Сбоку' ? rackDimensions.depth : rackDimensions.width) * 130
  const height = (projection === 'Сверху' ? rackDimensions.depth : rackDimensions.height) * 130
  const left = 450 - width / 2
  const top = 300 - height / 2
  const cap = 7
  const pitch = (height - cap) / rackLevels.length
  const levels = rackLevels.map(level => ({
    ...level,
    top: top + cap + (rackLevels.length - level.number) * pitch,
    height: pitch,
  }))
  return { left, top, width, height, cap, levels }
}

export function rackLevelAt(x: number, y: number, projection: Projection) {
  if (projection !== 'Фронт') return undefined
  const { left, width, levels } = rackGeometry(projection)
  if (x < left + 13 || x > left + width + 34) return undefined
  return levels.find(level => y >= level.top && y < level.top + level.height)?.label
}

export function drawRack(c: CanvasRenderingContext2D, projection: Projection, light: boolean, selected: string) {
  const foreground = light ? '#4e4559' : '#a9a0b6'
  const steel = light ? '#c1b6cf' : '#938a9f'
  const steelEdge = light ? '#746980' : '#b0a7bd'
  const cellFill = light ? '#e2dce9' : '#2c2634'
  const cellEdge = light ? '#857791' : '#83788e'
  const { width, height, left, top, cap, levels } = rackGeometry(projection)
  const right = left + width
  const bottom = top + height
  const upright = 13
  const accent = accentGradient(c, light, left, top, right, bottom)

  function box(x: number, y: number, w: number, h: number, stroke: Paint, fill: Paint) {
    c.fillStyle = fill; c.fillRect(x, y, w, h)
    c.strokeStyle = stroke; c.lineWidth = 1; c.strokeRect(x, y, w, h)
  }
  function path(points: number[][], color: Paint = foreground) {
    c.beginPath(); c.moveTo(points[0][0], points[0][1])
    points.slice(1).forEach(([x, y]) => c.lineTo(x, y))
    c.strokeStyle = color; c.lineWidth = 1; c.stroke()
  }
  function label(value: string, x: number, y: number, color = foreground, font = '12px monospace') {
    c.fillStyle = color; c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'
    c.fillText(value, x, y)
  }

  box(left + upright, top, width - upright * 2, height, steelEdge, cellFill)
  box(left + upright, top, width - upright * 2, cap, steelEdge, steel)

  if (projection === 'Фронт' || projection === 'Сбоку') {
    for (const level of levels) {
      const beamY = level.top + level.height - cap
      const active = selected === level.label
      box(left + upright, beamY, width - upright * 2, cap, active ? accent : steelEdge, active ? accent : steel)
      if (projection === 'Сбоку') {
        path([[left + upright, level.top], [right - upright, beamY]], cellEdge)
        continue
      }
      const compartmentWidth = (width - upright * 2) / level.cells
      for (let cell = 0; cell < level.cells; cell++) {
        const x = left + upright + cell * compartmentWidth
        box(x + 1.4, level.top + 2.5, compartmentWidth - 2.8, level.height - cap - 4.5,
          active ? accent : cellEdge, active ? (light ? '#ecdef6' : '#392943') : cellFill)
      }
      const badgeX = right + 12
      const badgeY = level.top + (level.height - cap) / 2
      c.beginPath()
      c.roundRect(badgeX, badgeY - 11, 23, 22, 4)
      c.lineWidth = 1
      c.fillStyle = active ? accent : light ? '#e6e1ec' : '#24222a'
      c.strokeStyle = active ? accent : light ? '#a89cb4' : '#514a5a'
      c.fill(); c.stroke()
      label(String(level.number), badgeX + 11.5, badgeY, active ? (light ? '#fff' : '#211226') : foreground, '600 12px "Inter Variable", sans-serif')
    }
  } else {
    for (let cell = 1; cell < rackLevels[0].cells; cell++) {
      const x = left + upright + (width - upright * 2) * cell / rackLevels[0].cells
      path([[x, top + cap], [x, bottom - cap]], cellEdge)
    }
    box(left + upright, bottom - cap, width - upright * 2, cap, steelEdge, steel)
  }

  for (const x of [left, right - upright]) {
    const frameAccent = selected === 'Каркас'
    box(x, top, upright, height, frameAccent ? accent : steelEdge, steel)
    path([[x + 2.5, top + 2], [x + 2.5, bottom - 2]], steelEdge)
    for (let hole = top + 6; hole < bottom - 3; hole += 7) {
      c.fillStyle = light ? '#72677e' : '#352e3d'
      c.fillRect(x + 6, hole, 2.8, 3.2)
    }
    box(x - 2, top - 4, upright + 4, 4, steelEdge, steel)
    box(x - 6, bottom, upright + 12, 4, steelEdge, steel)
  }

  path([[left, top - 10], [left, top - 30], [left, top - 22], [right, top - 22], [right, top - 30], [right, top - 10]])
  label(formatMetres(projection === 'Сбоку' ? rackDimensions.depth : rackDimensions.width) + ' м', 450, top - 33)
  path([[left - 10, top], [left - 34, top], [left - 34, bottom], [left - 10, bottom]])
  c.save(); c.translate(left - 44, 300); c.rotate(-Math.PI / 2)
  label(formatMetres(projection === 'Сверху' ? rackDimensions.depth : rackDimensions.height) + ' м', 0, 0)
  c.restore()
}

export function floorPreviewBounds(lengthM: number, widthM: number) {
  const scale = Math.min(725 / lengthM, 390 / widthM)
  const width = lengthM * scale
  const height = widthM * scale
  return { x: 462.5 - width / 2, y: 300 - height / 2, width, height, scale }
}

export function drawFloorPreview(c: CanvasRenderingContext2D, light: boolean, lengthM: number, widthM: number) {
  const { x, y, width, height } = floorPreviewBounds(lengthM, widthM)
  c.fillStyle = light ? '#e5ebee' : '#1c2129'
  c.fillRect(x, y, width, height)
  c.strokeStyle = light ? '#566375' : '#87929d'
  c.lineWidth = 1
  c.strokeRect(x, y, width, height)
  c.beginPath()
  c.moveTo(x - 5, y + height); c.lineTo(x + 5, y + height)
  c.moveTo(x, y + height - 5); c.lineTo(x, y + height + 5)
  c.stroke()
  c.fillStyle = light ? '#4e5968' : '#a9b5c3'
  c.font = '10px monospace'
  c.fillText('0,0', x - 9, y + height + 18)
}
