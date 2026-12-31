import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve, basename } from 'node:path'
import { expect,test } from '@playwright/test'
import { button, click, floor } from './review-fixtures'
import { parseProjectFile } from '../src/projects'

test('B09 stage 1 release → migrate → rollback → same-origin recovery and export',async({page},info)=>{
  test.setTimeout(90000)
  // Compile the actual published commit. It uses the same Vite and application dependency versions.
  const prod='54df692b7913a28bf871822fd1be0b6e7feeaa6a'
  const root=info.outputDir
  mkdirSync(root,{recursive:true})
  const files=execFileSync('git',['archive',prod,'index.html','src','vite.config.ts','package.json','tsconfig.json'])
  execFileSync('tar',['-xf','-','-C',root],{input:files})
  execFileSync(process.execPath,[resolve('node_modules/vite/bin/vite.js'),'build'],{cwd:root,stdio:'pipe'})
  let old=true
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if (!old || url.pathname==='/recovery.html') return route.continue()
    const file=url.pathname==='/'?'index.html':'assets/'+basename(url.pathname)
    await route.fulfill({path:resolve(root,'dist',file)})
  })
  await page.goto('/#projects')
  await click(page,'Новый склад')
  await page.getByLabel('Название склада').fill('Контрольный')
  await page.getByLabel('Код склада').fill('QA')
  await click(page,'Создать')
  await click(page,'Новый блок')
  await page.getByLabel('Название блока').fill('Блок')
  await page.getByLabel('Длина, м').fill('24,001')
  await page.getByLabel('Ширина, м').fill('12')
  await click(page,'Создать')
  await click(page,'Открыть этаж Этаж 01')
  const original=await floor(page)
  expect(original.layout.kind).toBe('empty')
  old=false
  await page.reload()
  await click(page,'К редактированию')
  expect(await floor(page)).toMatchObject({id:original.id,lengthM:24.001,widthM:12,layout:{kind:'geometry',rows:[]}})
  await click(page,'Улица')
  await click(page,'Добавить улицу')
  await click(page,'Сохранить')
  await expect(button(page,'К редактированию')).toBeVisible()
  const saved=await floor(page)
  expect(saved.layout.rows).toHaveLength(2)
  old=true
  await page.reload()
  await expect(page.getByText('Не удалось открыть хранилище проектов.')).toBeVisible()
  // Only the archived single-file artifact is restored, all assets are still from stage 1.
  await page.goto('/recovery.html#projects')
  await click(page,'Управление складом Контрольный')
  expect(await floor(page)).toEqual(saved)
  const pending=page.waitForEvent('download')
  await click(page,'Экспорт JSON')
  const warehouse=parseProjectFile(await readFile(await (await pending).path(),'utf8'))
  expect(warehouse.blocks[0].floors[0].layout).toEqual(saved.layout)
  await click(page,'Открыть этаж Этаж 01')
  await expect(page.locator('.canvas-footer')).toContainText('8 СЕКЦ.')
})
