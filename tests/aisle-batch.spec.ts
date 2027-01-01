import { test,expect } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { copyPositions, makeStreetCopies } from '../src/street-copies'
import { boundsOf, rowConflicts, rowCorners, type RackRow } from '../src/geometry'
import { projectFile, parseProjectFile } from '../src/projects'
import { streetDraftFromRows, streetRows } from '../src/street-draft'
import { id, street, project, click, stored } from './review-fixtures'

const floor={lengthM:160,widthM:32}
const r=(x:number,n:number,angle=90)=>street({id:id(),number:String(n),mode:'continuous',angle:String(angle),count:'2',width:'1',depth:'1',x:String(x),y:'12'})
const z=(xM:number,yM:number,width:number,depthM:number):RackRow=>({id:id(),name:'Зона',zoneIcon:'Forklift',xM,yM,angle:0,depthM,sections:[{id:id(),lengthM:width}]})
function shape(src:RackRow[], occupied=src) {
  const d=streetDraftFromRows(src,occupied,true)!, base=streetDraftFromRows(src,[],false)!
  return streetRows({...d,x:base.x,y:base.y},occupied,id)
}

test('copy count is additional (1 + 71, 1 + 72); independent ids and one direction',()=>{
  const src=r(1,0); const copy=shape(src)
  for(const n of [71,72]) {
    const rows=[...src,...makeStreetCopies(copy,src,floor,n,true,id).flat()]
    expect(rows).toHaveLength(n+1);expect(rowConflicts(rows).size).toBe(0)
    expect(rows.map(r=>r.xM)).toEqual(Array.from({length:n+1},(_,i)=>i+1))
    const ids=rows.flatMap(r=>[r.id,r.street!.id,...r.sections.map(s=>s.id)])
    expect(new Set(ids).size).toBe(ids.length)
  }
})
test('right, left and occupied middle positions; touching is allowed, aisle and zones are reserved',()=>{
  const src=r(6,5), shape_=shape(src)
  for (const [other,want] of [[r(7,6),-1],[r(5,4),1]] as const)
    expect(copyPositions(shape_,[...src,...other],floor,1,true)[0].dx).toBe(want)
  const both=[...src,...r(5,4),...r(7,6),z(7,12,2,2)]
  expect(copyPositions(shape_,both,floor,1,true)[0].dx).toBe(-2)
  const pair=street({id:id(),x:'16',y:'12',gap:'8'})
  const result=makeStreetCopies(shape(src,[...both,...pair]),[...both,...pair],floor,32,true,id).flat()
  const b=boundsOf(pair.flatMap(r=>rowCorners(r)))
  for(const row of result) {const k=boundsOf(rowCorners(row));expect(k.maxX<=b.minX || k.minX>=b.maxX).toBeTruthy()}
})
test('horizontal streets, explicit spacing and non-uniform / removed reverse sections',()=>{
  const src=street({id:id(),x:'1',y:'22',angle:'0',reverse:true,evenDepth:'1.21'})
  src.forEach(r=>{r.street!.betweenM=.25; r.sections[0].lengthM=.7; r.sections[1].removed=true;r.sections[2].depthM=2.05})
  const copy=shape(src)
  const extra=makeStreetCopies(copy,src,floor,2,true,id)
  const strip=(rows:RackRow[])=>rows.map(r=>[r.reverse,r.street!.odd,r.street!.betweenM,r.sections.map(({id,...s})=>s)])
  expect(strip(extra[0])).toEqual(strip(src))
  const b=[src,...extra].map(g=>boundsOf(g.flatMap(r=>rowCorners(r))))
  expect(b[0].minY-b[1].maxY).toBeCloseTo(.25)
  expect(b[1].minY-b[2].maxY).toBeCloseTo(.25)
})
test('manually adjusted single-sided copies retain saved spacing',()=>{
  const src=r(10,4);src[0].street!.betweenM=.225
  const draft={...streetDraftFromRows(src,src,true)!,wall:'right',inset:'1',count:'4'}
  expect(streetRows(draft,src,id,floor)[0].street?.betweenM).toBe(.225)
})
test('batch failure is atomic and invalid quantities are rejected',()=>{
  const src=r(1,0);const orig=JSON.stringify(src);let minted=0
  expect(()=>makeStreetCopies(shape(src),src,{lengthM:5,widthM:20},5,true,()=>String(++minted))).toThrow('помещается 4 из 5')
  expect(minted).toBe(0);expect(JSON.stringify(src)).toBe(orig)
  for(const n of [0,-1,1.5,NaN,Infinity])expect(()=>copyPositions(src,src,floor,n,true)).toThrow('количество')
})
test('source floor does not dictate target coordinates: retry another clear longitudinal band',()=>{
  const src=r(100,50).map(r=>({...r,yM:2}))
  const existing=[z(0,0,10,5)]
  const all=makeStreetCopies(shape(src,existing),existing,{lengthM:10,widthM:20},3,true,id,true).flat()
  expect(all.every(r=>r.yM>=5 && r.xM<=10)).toBeTruthy()
  expect(rowConflicts([...existing,...all]).size).toBe(0)
})
test('schema 4 accepts only RGB on placed zones and keeps legacy colourless zones',()=>{
  const a=z(0,0,2,1);const b={...z(4,4,2,2),zoneColor:'#c337a0'}
  const p=project([a,b])
  expect(parseProjectFile(projectFile(p.warehouse)).blocks[0].floors[0].layout).toMatchObject({rows:[a,b]})
  expect(()=>parseProjectFile(JSON.stringify(project([{...a,zoneColor:'url(unsafe)'}])))).toThrow('zoneColor')
  expect(()=>parseProjectFile(JSON.stringify(project(r(4,1).map(r=>({...r,zoneColor:'#123456'})))))).toThrow('zoneColor')
})
test('offline standalone: pick another block’s aisle, create 72 independent copies, undo/redo and reopen',async({page},info)=>{
  const src=street({id:id(),number:'98',x:'6',y:'2',count:'8',reverse:true})
  src[0].sections[1].removed=true;src[1].sections[1].depthM=1.125;src[1].sections[2].lengthM=1.375
  const p=project(src,4,24,12),original=p.warehouse.blocks[0]
  original.name='Источник'
  p.warehouse.blocks.push({id:'targetblock',name:'Цель',floors:[{id:'targetfl',name:'Новый этаж',lengthM:400,widthM:24,layout:{kind:'geometry',origin:{xM:0,yM:0},rows:[]}}]})
  await page.context().setOffline(true)
  await page.goto(pathToFileURL(resolve('dist/recovery.html')).href+'#projects')
  await page.getByLabel('Файл проекта JSON').setInputFiles({name:'qa.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(p))})
  await click(page,'Открыть этаж Новый этаж');await click(page,'К редактированию');await click(page,'Улица')
  await page.getByText('Взять улицу с другого этажа',{exact:true}).click()
  await page.getByLabel('Этаж-источник').selectOption('fl')
  await click(page,'Взять за образец');await page.getByLabel('Количество копий').fill('72')
  await click(page,'Добавить копии · 72')
  await expect(page.locator('.canvas-footer')).toContainText('72 УЛ.')
  await click(page,'Отменить (Ctrl+Z)');await expect(page.locator('.canvas-footer')).toContainText('0 УЛ.')
  await click(page,'Повторить (Ctrl+Shift+Z)');await click(page,'Сохранить')
  await expect(page.getByText('К редактированию',{exact:true})).toBeVisible()
  await page.reload();await expect(page.locator('.canvas-footer')).toContainText('72 УЛ.')
  const wh=await stored(page)
  expect(wh.blocks[0].floors[0].layout.rows).toEqual(src)
  const target=wh.blocks[1].floors[0].layout.rows
  expect(target).toHaveLength(144);expect(rowConflicts(target).size).toBe(0)
  expect(target[0].reverse).toBe(true);expect(target[0].sections[1].removed).toBe(true)
  expect(target[1].sections[1].depthM).toBe(1.125);expect(target[1].sections[2].lengthM).toBe(1.375)
  expect(()=>parseProjectFile(projectFile(wh))).not.toThrow()
  for (const [w,h] of [[1440,900],[1920,1080],[2560,1440]]) {
    await page.setViewportSize({width:w,height:h}); await page.screenshot({path:info.outputPath('batch-'+w+'.png')})
  }
})
test('offline file: RGB picker, template edit/delete with cancel, saved instances and verified export',async({page})=>{
  const p=project([])
  await page.setViewportSize({width:1440,height:900});await page.context().setOffline(true)
  await page.goto(pathToFileURL(resolve('dist/recovery.html')).href+'#projects')
  await page.getByLabel('Файл проекта JSON').setInputFiles({name:'qa.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(p))})
  await click(page,'Открыть этаж Этаж');await click(page,'К редактированию')
  await page.getByText('Библиотека',{exact:true}).click();await click(page,'Создать зону')
  await page.getByLabel('Название зоны').fill('Сортировка');await page.getByLabel('Цвет R',{exact:true}).fill('196')
  await page.getByLabel('Цвет G',{exact:true}).fill('15');await page.getByLabel('Цвет B',{exact:true}).fill('72')
  await click(page,'Создать');await page.getByTitle('Разместить на плане').click()
  const box=(await page.getByLabel('Технический план мезонина').boundingBox())!
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2)
  await click(page,'Сохранить');await expect(page.getByText('К редактированию',{exact:true})).toBeVisible()
  await click(page,'К редактированию');await click(page,'Изменить цвет шаблона Сортировка')
  await page.getByLabel('Палитра цвета оперзоны').fill('#1054cf');await click(page,'Сохранить цвет')
  page.once('dialog',d=>d.dismiss());await click(page,'Удалить шаблон Сортировка');await expect(page.getByTitle('Разместить на плане')).toBeVisible()
  page.once('dialog',d=>d.accept());await click(page,'Удалить шаблон Сортировка');await expect(page.getByTitle('Разместить на плане')).toHaveCount(0)
  await page.reload()
  const wh=await stored(page);expect(wh.blocks[0].floors[0].layout.rows[0].zoneColor).toBe('#c40f48')
  await page.goto(pathToFileURL(resolve('dist/recovery.html')).href+'#projects')
  await click(page,'Управление складом QA');const downloaded=page.waitForEvent('download');await click(page,'Экспорт JSON')
  const exported=parseProjectFile(await readFile(await (await downloaded).path(),'utf8'))
  expect(exported.blocks[0].floors[0].layout).toMatchObject({rows:[{name:'Сортировка',zoneColor:'#c40f48'}]})
})
