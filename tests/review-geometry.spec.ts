import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { asStreets, boundsOf, rowConflicts, rowCorners, rowLength, roundM, type RackRow } from '../src/geometry'
import { streetDraftFromRows, streetRows } from '../src/street-draft'
import { parseProjectFile, projectFile } from '../src/projects'
import { button, click, dense, edit, floor, id, pixel, project, street, upload } from './review-fixtures'

const restore = (json:string) => {
  const layout = parseProjectFile(json).blocks[0].floors[0].layout
  if (layout.kind !== 'geometry') throw Error('missing geometry')
  return layout.rows
}

test('B03 ten save cycles preserve millimetres', () => {
  for (const angle of ['0','90']) for (const gap of ['3.001','3.003']) {
    const first = street({angle,gap})
    first[0].sections[1].depthM = 1.301
    first[1].sections[0].lengthM = 1.003
    const axis = angle === '90' ? 'xM' : 'yM'
    expect(roundM(Math.abs(first[0][axis]-first[1][axis])-first[1].depthM)).toBe(Number(gap))
    let rows = first
    for (let n=0;n<10;n++) {
      rows = restore(projectFile(project(streetRows(streetDraftFromRows(rows,rows,false)!,rows,id)).warehouse))
      expect(rows).toEqual(first)
    }
  }
})

test('B04 rectangle of 10 m divided into 300 slots survives storage and JSON', async ({page}) => {
  await edit(page,project([]))
  await click(page,'Улица')
  await page.getByLabel('Тип улицы').selectOption('continuous')
  await page.getByLabel('Всего стеллажей').fill('300')
  await click(page,'Задать прямоугольником')
  const point = await pixel(page)
  await page.mouse.move(...point(3,5))
  await page.mouse.down()
  await page.mouse.move(...point(13,4),{steps:5})
  await page.mouse.up()
  await click(page,'Добавить улицу')
  await click(page,'Сохранить')
  await expect(button(page,'К редактированию')).toBeVisible()
  await page.reload()
  const rows = (await floor(page)).layout.rows
  expect(rowLength(rows[0])).toBe(10)
  expect(rows[0].sections.map(s=>s.lengthM)).toEqual([...Array(100).fill(.034),...Array(200).fill(.033)])
  expect(restore(projectFile(project(rows).warehouse))).toEqual(rows)
  expect(streetRows(streetDraftFromRows(rows,rows,false)!,rows,id)).toEqual(rows)
})

test('B05 copying a custom depth does not introduce 0.5 m overlap', () => {
  for (const angle of ['90','0']) for (const direction of ['right','left'] as const) {
    const rows = street({angle})
    rows[0].sections[0].depthM = 1.5
    rows[1].sections[2].depthM = 1.305
    const copy = streetRows({...streetDraftFromRows(rows,rows,true)!,neighbour:'s',direction},rows,id)
    expect(rowConflicts([...rows,...copy]).size).toBe(0)
    const bounds = (items:RackRow[]) => boundsOf(items.flatMap(r=>rowCorners(r)))
    const a=bounds(rows), b=bounds(copy)
    expect(angle==='90'?Math.min(Math.abs(a.minX-b.maxX),Math.abs(b.minX-a.maxX)):Math.min(Math.abs(a.minY-b.maxY),Math.abs(b.minY-a.maxY))).toBeCloseTo(0,6)
  }
})

test('B05 explicitly handles existing intersections before writing',async ({page})=>{
  await edit(page)
  await click(page,'Улица')
  await page.getByLabel('Размещение улицы').selectOption('')
  await page.getByLabel('Координата X, м').fill('6')
  await click(page,'Добавить улицу')
  await click(page,'Сохранить')
  await expect(page.getByRole('alert')).toContainText(/пересеч/i)
  expect((await floor(page)).layout.rows).toHaveLength(2)
})

for (const count of [200,998]) test('B06 export and clean import 72 × '+count,async ({page,browser})=>{
  test.setTimeout(90000)
  const data = dense(count)
  await upload(page,JSON.stringify(data))
  const pending = page.waitForEvent('download')
  await click(page,'Экспорт JSON')
  const json = await readFile(await (await pending).path(),'utf8')
  const other = await browser.newPage()
  try {
    await upload(other,json)
    expect((await floor(other)).layout.rows).toEqual(data.warehouse.blocks[0].floors[0].layout.rows)
  } finally { await other.close() }
})

test('B07 rejects malformed v4 with field paths',()=>{
  const pair=street()
  const [single]=street({mode:'continuous',count:'999'})
  const damaged = [
    [...pair,...street({id:'other',x:'16'})],
    [...pair,...street({id:'other',number:'1'})],
    [pair[0],{...pair[1],xM:8.501}],
    pair.map(row=>({...row,street:{...row.street!,name:'Alpha'}})),
    [{...single,sections:[...single.sections,{id:id(),lengthM:0.001}]}],
    [{...pair[0],sections:pair[0].sections.slice(0,1)},pair[1]],
    [pair[0],{...pair[1],reverse:true}],
    [{...pair[0],xM:-2},pair[1]], [{...pair[0],depthM:'2'},pair[1]],
    [{...pair[0],sections:undefined},pair[1]], [{...pair[0],street:undefined}],
    [{...single,street:{...single.street,mode:'unknown'}}],
  ]
  for (const rows of damaged) expect.soft(()=>restore(JSON.stringify(project(rows as RackRow[],4,2000,2000)))).toThrow(/blocks\[0\].floors\[0\].layout.rows\[/)
})

test('B08 renumbering a v3 street preserves its orientation and slots',()=>{
  for (const angle of [0,45,90,135,270]) {
    const [old]=street({mode:'continuous',x:'10',y:'10',count:'3'})
    delete old.street
    old.angle=angle
    const rows=asStreets(restore(JSON.stringify(project([old],3,24,24))))
    const updated=streetRows({...streetDraftFromRows(rows,rows,false)!,number:'88'},rows,id)
    const [saved]=restore(projectFile(project(updated,4,24,24).warehouse))
    expect(saved).toMatchObject({angle,xM:10,yM:10,sections:old.sections,street:{name:'Улица 88'}})
  }
})
