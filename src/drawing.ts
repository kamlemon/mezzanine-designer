export const rows = [150, 200, 270, 330, 415, 475, 560, 620, 692, 732].map((x, index) => ({
  id: 'R-' + String(index + 1).padStart(2, '0'),
  x,
  y: 145,
  width: 32,
  height: 324,
}))
export const layers = ['Оси и размеры', 'Стеллажные ряды', 'Операционные зоны', 'Инфраструктура', 'Настил']
export type Projection = 'Фронт' | 'Сверху' | 'Сбоку'

export function drawPlan(c: CanvasRenderingContext2D, light: boolean, selected: string, visible: boolean[], zoom: number) {
  const edge = light ? '#485260' : '#87929d'
  const dim = light ? '#4d6170' : '#85939f'
  const faded = light ? '#667b87' : '#5c6976'
  const accent = light ? '#46791d' : '#b4ef75'
  const structure = light ? '#737d85' : '#596570'

  function line(x: number, y: number, endX: number, endY: number, color: string, width = 1) {
    c.strokeStyle = color; c.lineWidth = width
    c.beginPath(); c.moveTo(x, y); c.lineTo(endX, endY); c.stroke()
  }
  function rect(x: number, y: number, w: number, h: number, stroke: string, fill?: string) {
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
      if (i) label('9 600', x - 72.5, 53)
    })
    line(100, 61, 825, 61, dim, .8)
    line(100, 43, 416, 43, dim, .8); line(509, 43, 825, 43, dim, .8)
    label('48 000', 462.5, 43, edge, 12)
    ys.forEach((y, i) => {
      c.beginPath(); c.arc(76, y, 9, 0, Math.PI * 2); c.strokeStyle = dim; c.stroke()
      label('АБВГ'[i], 76, y)
      line(51, y, 59, y, dim)
      if (i) { c.save(); c.translate(47, y - 65); c.rotate(-Math.PI / 2); label('8 600', 0, 0); c.restore() }
    })
    line(55, 105, 55, 495, dim, .8)
    line(32, 105, 32, 270, dim, .8); line(32, 330, 32, 495, dim, .8)
    c.save(); c.translate(32, 300); c.rotate(-Math.PI / 2); label('25 800', 0, 0, edge, 12); c.restore()
  }

  if (visible[2]) {
    const zone = light ? '#456c6b' : '#659a9b'
    rect(103, 289, 719, 39, zone, light ? '#d9e8e7' : '#1c282d')
    hatch(104, 290, 717, 37, light ? '#c1d9d8' : '#30454a', 9)
    label('ПОПЕРЕЧНЫЙ ПРОХОД · 2 600', 462, 309, light ? '#355d60' : '#91b5b5', 11)
    rect(113, 127, 25, 341, zone)
    hatch(114, 128, 23, 339, zone, 10)
    rect(769, 125, 43, 149, zone)
    hatch(770, 126, 41, 147, light ? '#b5cccc' : '#32464a', 7)
    c.save(); c.translate(790, 199); c.rotate(-Math.PI / 2); label('ЗОНА КОМПЛЕКТАЦИИ', 0, 0, zone, 9); c.restore()
  }

  if (visible[1]) rows.forEach((row, i) => {
    const active = selected === row.id
    const tone = active ? accent : structure
    for (const [top, bottom] of [[145, 283], [335, 469]]) {
      rect(row.x, top, row.width, bottom - top, tone, active ? (light ? '#d8e6cb' : '#29372b') : (light ? '#d7dfe4' : '#202831'))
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
        if (zoom > 1.24) label(String(bay + 1).padStart(2, '0'), row.x + 16, y + 19, tone, 7)
      }
    }
    label(row.id, row.x + 16, 132, active ? accent : dim, 11)
    if (active) {
      for (const y of [145, 283, 335, 469]) {
        rect(row.x - 2, y - 2, 4, 4, accent, accent)
        rect(row.x + 30, y - 2, 4, 4, accent, accent)
      }
      line(row.x, 478, row.x + row.width, 478, accent, .8)
      for (const x of [row.x, row.x + row.width]) line(x, 474, x, 482, accent, .8)
      label('2 120', row.x + 16, 486, accent, 8)
      if (zoom >= 1.24) {
        line(row.x - 9, 145, row.x - 9, 283, accent, .8)
        c.save(); c.translate(row.x - 14, 214); c.rotate(-Math.PI / 2)
        label('9 130', 0, 0, accent, 9); c.restore()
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

const rack = { width: 2700, depth: 1100, height: 3200, shelves: 4 }
export function drawRack(c: CanvasRenderingContext2D, projection: Projection, light: boolean, selected: string) {
  const foreground = light ? '#455460' : '#8a9da9'
  const accent = light ? '#46791d' : '#b4ef75'
  const steel = light ? '#c5d0d6' : '#26343d'
  const width = (projection === 'Сбоку' ? rack.depth : rack.width) * .112
  const height = (projection === 'Сверху' ? rack.depth : rack.height) * .112
  const left = 460 - width / 2, top = 300 - height / 2
  function box(x: number, y: number, w: number, h: number, color = foreground, fill = steel) {
    c.fillStyle = fill; c.fillRect(x, y, w, h); c.strokeStyle = color; c.lineWidth = 1; c.strokeRect(x, y, w, h)
  }
  function path(points: number[][], color = foreground) {
    c.beginPath(); c.moveTo(points[0][0], points[0][1])
    points.slice(1).forEach(([x, y]) => c.lineTo(x, y))
    c.strokeStyle = color; c.stroke()
  }
  function label(str: string, x: number, y: number) {
    c.fillStyle = foreground; c.font = '12px monospace'; c.textAlign = 'center'; c.fillText(str, x, y)
  }
  box(left, top, width, height)
  for (const x of [left, left + width - 9]) {
    box(x, top, 9, height, accent)
    for (let y = top + 8; y < top + height - 4; y += 9) box(x + 3, y, 3, 2)
    box(x - 5, top + height - 3, 19, 5)
  }
  if (projection === 'Фронт') {
    for (let shelf = 1; shelf <= rack.shelves; shelf++) {
      const y = top + shelf * height / 4.65
      box(left + 9, y, width - 18, 8, selected === 'Полка ' + shelf ? accent : foreground)
      for (let bin = 0; bin < 4; bin++) {
        const x = left + 18 + bin * ((width - 30) / 4)
        const w = (width - 30) / 4 - 7
        box(x, y - 38, w, 38)
        box(x + 4, y - 34, w - 8, 29)
        path([[x + w / 3, y - 27], [x + w * 2 / 3, y - 27]])
      }
    }
  } else if (projection === 'Сбоку') {
    for (let shelf = 0; shelf < rack.shelves; shelf++) {
      const y = top + shelf * height / 4.65
      path([[left + 9, y], [left + width - 9, y + height / 4.65], [left + 9, y + height / 4.65]])
    }
  } else {
    for (let x = left + 15; x < left + width - 10; x += 16) path([[x, top], [x, top + height]])
    box(left, top + height - 10, width, 10, accent)
  }
  path([[left, top - 13], [left, top - 37], [left, top - 29], [left + width, top - 29], [left + width, top - 37], [left + width, top - 13]])
  label(projection === 'Сбоку' ? '1 100' : '2 700', 460, top - 38)
  path([[left - 10, top], [left - 43, top], [left - 43, top + height], [left - 10, top + height]])
  c.save(); c.translate(left - 51, 300); c.rotate(-Math.PI / 2); label(projection === 'Сверху' ? '1 100' : '3 200', 0, 0); c.restore()
}
