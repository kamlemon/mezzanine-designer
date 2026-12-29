import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function createWarehouse(page: Page, name: string, code: string) {
  await page.getByRole('button', { name: 'Новый склад' }).click()
  await page.getByLabel('Название склада').fill(name)
  await page.getByLabel('Код склада').fill(code)
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}

test('manage a hierarchy, restore separate floors, and confirm cascading deletion', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#projects')
  await createWarehouse(page, 'Распределительный центр', 'RC-01')
  const projectUrl = page.url()
  await page.getByRole('button', { name: 'Редактировать склад' }).click()
  await page.getByLabel('Название склада').fill('Распределительный центр Запад')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Распределительный центр Запад' })).toBeVisible()

  await page.getByRole('button', { name: 'Новый блок' }).click()
  await page.getByLabel('Название блока').fill('Блок Б')
  await page.getByLabel('Количество этажей').fill('2')
  await page.getByLabel('Длина, м').fill('30')
  await page.getByLabel('Ширина, м').fill('14')
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Открыть этаж Этаж 01' })).toBeVisible()
  await page.getByRole('button', { name: 'Редактировать блок Блок Б' }).click()
  await page.getByLabel('Название блока').fill('Блок отгрузки')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Блок отгрузки' })).toBeVisible()
  await page.getByRole('button', { name: 'Новый этаж' }).click()
  await page.getByLabel('Название этажа').fill('Антресоль')
  await page.getByLabel('Длина, м').fill('12')
  await page.getByLabel('Ширина, м').fill('8')
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Открыть этаж Антресоль' })).toBeVisible()
  await page.getByRole('button', { name: 'Редактировать этаж Этаж 02' }).click()
  await page.getByLabel('Название этажа').fill('Хранение')
  await page.getByLabel('Длина, м').fill('20,125')
  await page.getByLabel('Ширина, м').fill('10')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()

  await page.getByRole('button', { name: 'Редактировать этаж Хранение' }).click()
  await expect(page.getByLabel('Длина, м')).toHaveValue('20,125')
  await page.getByRole('button', { name: 'Закрыть' }).click()
  await page.screenshot({ path: testInfo.outputPath('management.png') })
  await page.getByRole('button', { name: 'Открыть этаж Хранение' }).click()
  await expect(page.getByRole('heading', { name: 'План мезонина' })).toBeVisible()
  await expect(page.locator('.drawing-heading')).toContainText('20,125 × 10 м · 201,25 м²')
  await expect(page.getByRole('button', { name: 'Стеллажные ряды' })).toHaveCount(0)
  const floorUrl = page.url()
  await page.reload()
  await expect(page.locator('.drawing-heading')).toContainText('20,125 × 10 м · 201,25 м²')
  await page.screenshot({ path: testInfo.outputPath('custom-floor.png') })
  await page.getByRole('button', { name: 'Этаж 01', exact: true }).click()
  await expect(page.locator('.drawing-heading')).toContainText('420 м²')
  await expect(page).not.toHaveURL(floorUrl)

  await page.goto(projectUrl)
  await page.getByRole('button', { name: 'Удалить этаж Антресоль' }).click()
  await page.getByRole('button', { name: 'Отмена' }).click()
  await expect(page.getByRole('button', { name: 'Открыть этаж Антресоль' })).toBeVisible()
  await page.getByRole('button', { name: 'Удалить этаж Антресоль' }).click()
  await page.getByRole('button', { name: 'Удалить', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Открыть этаж Антресоль' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Удалить блок Блок отгрузки' }).click()
  await expect(page.getByRole('dialog')).toContainText('Этажей в блоке: 2')
  await page.getByRole('button', { name: 'Удалить', exact: true }).click()
  await expect(page.getByText('Создайте блок, чтобы добавить этажи.')).toBeVisible()
  await page.goto(floorUrl)
  await expect(page.getByRole('heading', { name: 'Проекты', exact: true })).toBeVisible()
})

test('project JSON restores data and rejects duplicate or malformed imports', async ({ page }) => {
  await page.goto('/#projects')
  await createWarehouse(page, 'Экспортный склад', 'EX-01')
  await page.getByRole('button', { name: 'Новый блок' }).click()
  await page.getByLabel('Название блока').fill('Зона экспорта')
  await expect(page.getByLabel('Длина, м')).toHaveValue('48')
  await expect(page.getByLabel('Ширина, м')).toHaveValue('25,8')
  await page.getByLabel('Длина, м').fill('12,3456')
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('до трёх знаков')
  await page.getByLabel('Длина, м').fill('12.345')
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Зона экспорта' })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Экспорт JSON' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('EX-01.json')
  const path = await file.path()
  const exported = JSON.parse(await readFile(path, 'utf8'))
  expect(exported.version).toBe(2)
  expect(exported.warehouse.blocks[0].floors[0]).toMatchObject({ lengthM: 12.345, widthM: 25.8 })
  expect(exported.warehouse.blocks[0].floors[0]).not.toHaveProperty('lengthMm')

  await page.getByRole('button', { name: 'Все проекты' }).click()
  const picker = page.getByLabel('Файл проекта JSON')
  await picker.setInputFiles(path)
  await expect(page.getByRole('alert')).toContainText('кодом склада уже существует')
  await picker.setInputFiles({ name: 'wrong.json', mimeType: 'application/json', buffer: Buffer.from('{"version":99}') })
  await expect(page.getByRole('alert')).toContainText('Версия файла проекта не поддерживается')
  await page.getByRole('button', { name: 'Управление складом Экспортный склад' }).click()
  await page.getByRole('button', { name: 'Удалить склад' }).click()
  await expect(page.getByRole('dialog')).toContainText('Будут удалены блоки (1) и этажи (1)')
  await page.getByRole('button', { name: 'Удалить', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Управление складом Экспортный склад' })).toHaveCount(0)
  await picker.setInputFiles(path)
  await expect(page.getByRole('heading', { name: 'Зона экспорта' })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('Проект импортирован')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Открыть этаж Этаж 01' })).toBeVisible()
})

test('independent tabs preserve both concurrent writes', async ({ context, page }) => {
  const other = await context.newPage()
  await Promise.all([page.goto('/#projects'), other.goto('/#projects')])
  await Promise.all([
    createWarehouse(page, 'Склад первой вкладки', 'TAB-1'),
    createWarehouse(other, 'Склад второй вкладки', 'TAB-2'),
  ])
  await page.getByRole('button', { name: 'Все проекты' }).click()
  await expect(page.getByRole('button', { name: 'Управление складом Склад первой вкладки' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Управление складом Склад второй вкладки' })).toBeVisible()
})

const legacyWarehouse = {
  id: 'legacy',
  code: 'OLD-01',
  name: 'Ранее сохранённый склад',
  updatedAt: '2026-01-01T00:00:00.000Z',
  lastFloorId: 'legacy-floor',
  blocks: [{
    id: 'legacy-block',
    name: 'Существующий блок',
    floors: [{
      id: 'legacy-floor',
      name: 'Существующий этаж',
      lengthMm: 12345,
      widthMm: 25800,
      layout: { kind: 'empty', origin: { xMm: 0, yMm: 0 } },
    }],
  }],
}

test('migrates the existing IndexedDB in place while preserving project links', async ({ page }) => {
  await page.route('**/storage-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto('/storage-fixture')
  await page.evaluate(warehouse => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('mezzanine-designer', 1)
    open.onupgradeneeded = () => {
      open.result.createObjectStore('workspace').put({
        version: 1, warehouses: [warehouse], activeFloorId: warehouse.lastFloorId,
      }, 'catalog')
    }
    open.onerror = () => reject(open.error)
    open.onsuccess = () => { open.result.close(); resolve() }
  }), legacyWarehouse)

  await page.goto('/')
  await expect(page.locator('.drawing-heading')).toContainText('12,345 × 25,8 м')
  await expect(page.locator('.context-title')).toContainText('Существующий этаж')
  const migrated = await page.evaluate(() => new Promise<{ version: number; catalog: unknown }>((resolve, reject) => {
    const open = indexedDB.open('mezzanine-designer')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const database = open.result
      const read = database.transaction('workspace').objectStore('workspace').get('catalog')
      read.onerror = () => { database.close(); reject(read.error) }
      read.onsuccess = () => { database.close(); resolve({ version: database.version, catalog: read.result }) }
    }
  }))
  expect(migrated).toMatchObject({
    version: 2,
    catalog: { version: 2, activeFloorId: 'legacy-floor', warehouses: [{
      id: 'legacy', lastFloorId: 'legacy-floor', blocks: [{
        id: 'legacy-block', floors: [{
          id: 'legacy-floor', lengthM: 12.345, widthM: 25.8, layout: { origin: { xM: 0, yM: 0 } },
        }],
      }],
    }] },
  })
  expect(JSON.stringify(migrated.catalog)).not.toContain('lengthMm')
  await page.reload()
  await expect(page.locator('.drawing-heading')).toContainText('12,345 × 25,8 м')
})

test('imports the old JSON format, then exports the same project in metres', async ({ page }) => {
  await page.goto('/#projects')
  await page.getByLabel('Файл проекта JSON').setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, warehouse: legacyWarehouse })),
  })
  await expect(page.getByRole('heading', { name: legacyWarehouse.name })).toBeVisible()
  await expect(page.getByText('12,345 × 25,8 м', { exact: false })).toBeVisible()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Экспорт JSON' }).click()
  const exported = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  expect(exported).toMatchObject({
    version: 2, warehouse: { id: 'legacy', lastFloorId: 'legacy-floor', blocks: [{
      floors: [{ id: 'legacy-floor', lengthM: 12.345, widthM: 25.8 }],
    }] },
  })
})
