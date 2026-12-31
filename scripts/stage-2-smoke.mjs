import { chromium, expect } from '@playwright/test'
import { readFileSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

const url = process.env.SMOKE_LOCAL || 'https://kamlemon.github.io/mezzanine-designer/'
const hash = data => createHash('sha256').update(data).digest('hex')
const browser = await chromium.launch({executablePath:process.env.MEZZANINE_CHROMIUM})
const errors = []
const mark = line => {
  console.log(line)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- '+line+'\n')
}
const fresh = async () => {
  const page = await browser.newPage({viewport:{width:1440,height:900}})
  page.setDefaultTimeout(9000)
  page.on('pageerror', e => errors.push(e.message))
  return page
}
const btn=(page,name)=>page.getByRole('button',{name,exact:true})
const click=(page,name)=>btn(page,name).click()
const label=(page,name)=>page.getByLabel(name,{exact:true})
const load=async(page,bytes)=>{
  await page.goto(url+'?release='+Date.now()+'#projects')
  await label(page,'Файл проекта JSON').setInputFiles({name:'stage2.json',mimeType:'application/json',buffer:bytes})
  await click(page,'Открыть этаж Контрольный этаж')
  await expect(page.locator('.drawing-heading')).toContainText('24 × 12 м')
  await expect(btn(page,'К редактированию')).toBeVisible()
}
const exported=async page=>{
  await click(page,'Управление складом')
  const pending=page.waitForEvent('download')
  await click(page,'Экспорт JSON')
  return readFileSync(await (await pending).path())
}
const payload={version:2,warehouse:{id:'qa2',code:'QA2',name:'Smoke QA',updatedAt:new Date().toISOString(),blocks:[{id:'b',name:'Test',floors:[{id:'f',name:'Контрольный этаж',lengthM:24,widthM:12,layout:{kind:'empty',origin:{xM:0,yM:0}}}]}]}}
const p=await fresh()
mkdirSync('evidence',{recursive:true})
try {
  const html=readFileSync('dist/index.html','utf8')
  const assets=['',...Array.from(html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g),m=>m[1]),'recovery.html']
  assert.equal(assets.length,4)
  for(const path of assets) {
    const expected=hash(readFileSync('dist/'+(path||'index.html')))
    let match=false
    for(let i=0;i<12;i++){
      const res=await p.request.get(url+path+'?release='+Date.now())
      if(res.ok() && hash(await res.body())===expected){match=true;break}
      await sleep(5000)
    }
    assert.ok(match,'Wrong bytes on Pages: '+path)
    mark('SHA-256 '+(path||'index.html')+' '+expected)
  }
  await load(p,Buffer.from(JSON.stringify(payload)))
  assert.equal(new URL(p.url()).origin,new URL(url).origin)
  for(const file of assets.slice(1,3)) assert.ok(await p.evaluate(f=>performance.getEntriesByType('resource').some(r=>r.name.endsWith(f)),file))
  mark('Loaded v2 project and opened floor on '+url)
  await click(p,'К редактированию')
  await click(p,'Улица')
  await label(p,'Номер улицы').fill('0')
  await label(p,'Координата X, м').fill('6')
  await label(p,'Разные глубины стеллажей').check()
  await label(p,'Глубина чётных стеллажей, м').fill('1,307')
  await label(p,'Проход внутри улицы, м').fill('3,001')
  await click(p,'Добавить улицу')
  const street='Улица 0 · нижняя подпись'
  await click(p,street)
  await click(p,'Изменить улицу')
  await label(p,'Всего стеллажей').fill('10')
  await click(p,'Применить изменения улицы')
  const footer=p.locator('.canvas-footer')
  await expect(footer).toContainText('10 СЕКЦ.')
  mark('Street 0 created, edited 8 → 10')
  await p.keyboard.press('Control+z')
  await expect(footer).toContainText('8 СЕКЦ.')
  await p.keyboard.press('Control+y')
  await expect(footer).toContainText('10 СЕКЦ.')
  mark('Undo and redo')
  await click(p,'Сохранить')
  await expect(btn(p,'К редактированию')).toBeVisible()
  await p.reload()
  await expect(footer).toContainText('1 УЛ. · 10 СЕКЦ.')
  mark('Persisted after reload')
  await click(p,'К редактированию')
  await click(p,'Улица')
  await label(p,'Размещение улицы').selectOption('')
  await label(p,'Координата X, м').fill('6')
  await click(p,'Добавить улицу')
  await click(p,'Сохранить')
  await expect(p.getByRole('alert')).toContainText(/пересеч/i)
  await expect(p.locator('.geometry-warnings button')).toHaveCount(2)
  await p.screenshot({path:'evidence/overlap.png'})
  await click(p,'Не сохранять')
  await p.reload()
  await expect(footer).toContainText('1 УЛ. · 10 СЕКЦ.')
  mark('Intersecting streets rejected and persisted layout intact')
  const raw=await exported(p)
  const data=JSON.parse(raw)
  assert.equal(data.version,4)
  const rows=data.warehouse.blocks[0].floors[0].layout.rows
  assert.deepEqual(rows.map(r=>[r.depthM,r.street.gapM,r.sections.length]),[[1,3.001,5],[1.307,3.001,5]])
  const other=await fresh()
  await load(other,raw)
  await expect(other.locator('.canvas-footer')).toContainText('1 УЛ. · 10 СЕКЦ.')
  await other.screenshot({path:'evidence/restored.png'})
  assert.deepEqual(JSON.parse(await exported(other)),data)
  assert.deepEqual(errors,[])
  mark('v4 round trip in clean profile; identical project; no browser exceptions')
  writeFileSync('evidence/stage2.json',raw)
} catch(error) {
  await p.screenshot({path:'evidence/error.png'}).catch(()=>{})
  throw error
} finally { await browser.close() }
