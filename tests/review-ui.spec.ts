import { test, expect } from '@playwright/test'
import { asStreets } from '../src/geometry'
import { parseProjectFile, projectFile } from '../src/projects'
import { button, click, dense, edit, floor, openStreet, pixel, project, street } from './review-fixtures'

test('N01 Shift toggles both street sides together',async({page})=>{
  await edit(page)
  const target=button(page,'Улица 0 · нижняя подпись')
  await target.click()
  const at=await pixel(page)
  for(const [x,selected] of [[4,false],[8,true],[8,false]] as const) {
    await page.keyboard.down('Shift'); await page.mouse.click(...at(x,3.5)); await page.keyboard.up('Shift')
    await expect(target).toHaveAttribute('aria-pressed',String(selected))
  }
})

test('N02 discard clears an unsubmitted name',async({page})=>{
  await edit(page)
  await click(page,'Переименовать этаж')
  await page.getByLabel('Имя этажа',{exact:true}).fill('NEW')
  await click(page,'Не сохранять')
  await click(page,'К редактированию')
  await expect(page.getByLabel('Имя этажа',{exact:true})).toHaveCount(0)
  await click(page,'Переименовать этаж')
  await expect(page.getByLabel('Имя этажа',{exact:true})).toHaveValue('Этаж')
})

test('N03 list one conflict per street and select the whole object',async({page})=>{
  await edit(page)
  await click(page,'Улица')
  await page.getByLabel('Размещение улицы').selectOption('')
  await page.getByLabel('Координата X, м').fill('6')
  await click(page,'Добавить улицу')
  const warnings=page.locator('.geometry-warnings')
  await expect(warnings.locator('button')).toHaveText(['Улица 0','Улица 1'])
  await warnings.locator('button').first().click()
  await expect(button(page,'Изменить улицу')).toBeVisible()
})

test('N04 physical shortcuts work on Cyrillic layout and ignore text input',async({page})=>{
  await edit(page)
  const press=(key:string,code:string)=>page.evaluate(([key,code])=>document.activeElement?.dispatchEvent(
    new KeyboardEvent('keydown',{key,code:'Key'+code,bubbles:true})),[key,code])
  for(const [key,code] of [['р','H'],['и','B'],['ь','M'],['м','V']]) {
    await press(key,code)
    await expect(page.locator('.geometry-tools .active[aria-label*="("]')).toHaveAttribute('aria-label',new RegExp('[(]'+code+'[)]'))
  }
  await press('т','N')
  await page.getByLabel('Номер улицы').focus()
  await press('и','B')
  await expect(button(page,'Выбор (V)')).toHaveAttribute('aria-pressed','true')
})

test('N05 camera changes reuse canvas, avoid serializing history and scanning all font sizes',async({page})=>{
  await edit(page,dense())
  await click(page,'Улица 0 · нижняя подпись')
  await click(page,'Изменить улицу')
  await page.getByLabel('Номер улицы').fill('88')
  await click(page,'Применить изменения улицы')
  await expect(page.locator('.street-map-target')).toHaveCount(72)
  await page.waitForTimeout(150)
  const result=await page.evaluate(async()=>{
    let resets=0, serialized=0, reductions=0
    const canvas=document.querySelector('.workspace canvas')!
    const obs=new MutationObserver(entries=>{ resets+=entries.length })
    obs.observe(canvas,{attributes:true,attributeFilter:['width','height']})
    const stringify=JSON.stringify, reduce=Array.prototype.reduce
    JSON.stringify=new Proxy(stringify,{apply(fn,self,args){
      if(Array.isArray(args[0]) && args[0].length===144) serialized++
      return Reflect.apply(fn,self,args)
    }})
    Array.prototype.reduce=new Proxy(reduce,{apply(fn,self,args){
      if(self.length===100 && self[0]?.lengthM) reductions++
      return Reflect.apply(fn,self,args)
    }})
    const frames:number[]=[]
    try {
      for(let i=0;i<30;i++){
        canvas.dispatchEvent(new WheelEvent('wheel',{clientX:720,clientY:450,deltaY:i<15?-110:110,cancelable:true}))
        frames.push(await new Promise<number>(resolve=>requestAnimationFrame(resolve)))
      }
    } finally { obs.disconnect(); JSON.stringify=stringify; Array.prototype.reduce=reduce }
    return {resets,serialized,reductions,p95:frames.slice(1).map((t,i)=>t-frames[i]).sort((a,b)=>a-b)[27]}
  })
  console.log('14400 racks zoom',result)
  expect(result.resets).toBe(0)
  expect(result.serialized).toBe(0)
  expect(result.reductions).toBe(0)
})

test('N06 dense labels stay clear of overlays at three resolutions',async({page},info)=>{
  const data=dense()
  data.warehouse.blocks[0].name='Б'.repeat(100)
  await edit(page,data)
  await click(page,'Выделение рамкой (B)')
  for(const [width,height] of [[1440,900],[1920,1080],[2560,1440]]) {
    await page.setViewportSize({width,height})
    await page.waitForTimeout(250)
    await expect(page.locator('.street-map-target')).toHaveCount(72)
    await page.screenshot({path:info.outputPath('dense-'+width+'.png')})
    const collision=()=>page.evaluate(()=>{
      const ui=Array.from(document.querySelectorAll('.geometry-toast,.drawing-heading,.geometry-actions,.geometry-tools,.zoom')).map(el=>el.getBoundingClientRect())
      return Array.from(document.querySelectorAll('.street-map-target')).some(el=>{
        const a=el.getBoundingClientRect()
        return ui.some(b=>a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top)
      })
    })
    expect.soft(await collision()).toBe(false)
    await click(page,'Перемещение (H)')
    const b=(await page.locator('.workspace canvas').boundingBox())!
    await page.mouse.move(b.x+200,b.y+b.height-110)
    await page.mouse.down()
    await page.mouse.move(b.x+200,b.y+30,{steps:5})
    await page.mouse.up()
    await page.waitForTimeout(100)
    expect.soft(await collision()).toBe(false)
    await click(page,'Вписать чертёж (0)')
    await click(page,'Выделение рамкой (B)')
  }
})

test('N07 migrate 96-character ids and collisions deterministically',()=>{
  const legacy=street({mode:'continuous'})
  delete legacy[0].street
  legacy[0].id='a'.repeat(96)
  const second=street({mode:'continuous',x:'15'})[0]
  delete second.street
  second.id='b'
  legacy[0].sections[0].id='legacy-b'
  const source=JSON.stringify(project([...legacy,second],3))
  const w=parseProjectFile(source)
  const layout=w.blocks[0].floors[0].layout
  if(layout.kind!=='geometry') throw Error()
  layout.rows=asStreets(layout.rows)
  const file=projectFile(w)
  expect(parseProjectFile(file)).toEqual(parseProjectFile(source))
  expect(layout.rows.every(r=>r.street!.id.length<=96)).toBe(true)
})

test('N08 collapsing the inspector and cancelling navigation retain the draft',async({page})=>{
  await edit(page)
  await openStreet(page)
  await page.getByLabel('Номер улицы').fill('45')
  await click(page,'Свернуть свойства')
  await expect(page.getByLabel('Номер улицы')).toHaveCount(0)
  await click(page,'Открыть свойства')
  await expect(page.getByLabel('Номер улицы')).toHaveValue('45')
  let warned=false
  page.once('dialog',async d=>{warned=true;await d.dismiss()})
  await click(page,'Управление складом')
  expect(warned).toBe(true)
  await expect(page.getByLabel('Номер улицы')).toHaveValue('45')
})

test('N09 drag of partial selection preserves both streets and explains how to move',async({page})=>{
  const data=project([...street(),...street({x:'13',number:'1',id:'s2'})])
  await edit(page,data)
  const at=await pixel(page)
  await page.mouse.click(...at(4,3.5))
  await page.keyboard.down('Control')
  await page.mouse.click(...at(11,3.5))
  await page.keyboard.up('Control')
  await expect(page.getByText('Выбрано стеллажей · 2')).toBeVisible()
  await page.mouse.move(...at(4,3.5))
  await page.mouse.down()
  await page.mouse.move(...at(8,3.5),{steps:6})
  await page.mouse.up()
  await expect(page.getByRole('alert')).toContainText('улицы целиком')
  await expect(page.getByText('Выбрано стеллажей · 2')).toBeVisible()
  await click(page,'Сохранить')
  await expect(button(page,'К редактированию')).toBeVisible()
  expect((await floor(page)).layout.rows).toEqual(data.warehouse.blocks[0].floors[0].layout.rows)
})
