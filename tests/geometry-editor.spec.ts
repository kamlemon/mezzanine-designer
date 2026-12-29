import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { distributeSections, hitRow, placement, rowConflicts, rowLength, rowWithin, wallOffset } from '../src/geometry'
import type { RackRow } from '../src/geometry'

async function openUserFloor(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#projects')
  await page.getByRole('button', { name: 'Новый склад' }).click()
  await page.getByLabel('Название склада').fill('Рабочий склад')
  await page.getByLabel('Код склада').fill('STAGE-02')
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await page.getByRole('button', { name: 'Новый блок' }).click()
  await page.getByLabel('Название блока').fill('Блок Б')
  await page.getByLabel('Количество этажей').fill('2')
  await page.getByLabel('Длина, м').fill('24')
  await page.getByLabel('Ширина, м').fill('12')
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await page.getByRole('button', { name: 'Открыть этаж Этаж 01' }).click()
  await expect(page.getByRole('heading', { name: 'План мезонина' })).toBeVisible()
}

async function startRow(page: Page, name: string, values: { x?: string; y?: string; length?: string; count?: string; angle?: string } = {}) {
  await page.getByRole('button', { name: 'Ряд', exact: true }).click()
  await page.getByLabel('Название ряда').fill(name)
  for (const [label, value] of [
    ['Координата X, м', values.x ?? '1,5'],
    ['Координата Y, м', values.y ?? '2'],
    ['Длина ряда, м', values.length ?? '7,001'],
    ['Количество секций', values.count ?? '3'],
    ['Поворот, °', values.angle ?? '0'],
  ]) await page.getByLabel(label, { exact: true }).fill(value)
}

async function planCoordinates(page: Page) {
  const b = (await page.getByLabel('Технический план мезонина').boundingBox())!
  const ppm = Math.min((b.width - 144) / 24, (b.height - 234) / 12)
  const originX = b.x + b.width / 2 - 12 * ppm
  const originY = b.y + b.height / 2 + 6 * ppm + 14
  return (x: number, y: number) => [originX + x * ppm, originY - y * ppm] as const
}

const footer = (page: Page) => page.locator('.canvas-footer > span')
const inspector = (page: Page) => page.locator('.geometry-inspector')

async function expectRowFields(page: Page, fields: Record<string, string | RegExp>) {
  await page.getByRole('button', { name: 'Изменить ряд' }).click()
  const form = page.getByRole('complementary', { name: 'Изменить ряд' })
  for (const [label, value] of Object.entries(fields)) await expect(form.getByLabel(label, { exact: true })).toHaveValue(value)
  await form.getByRole('button', { name: 'Закрыть' }).click()
}

async function projectFileFromUI(page: Page) {
  await page.getByRole('button', { name: 'Управление складом', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Экспорт JSON' }).click()
  return JSON.parse(await readFile(await (await pending).path(), 'utf8'))
}

test('distributes exact millimetres, handles rotation, boundaries and snapping', () => {
  let index = 0
  const row: RackRow = { id: 'a', name: 'A', xM: 1, yM: 1, angle: 90, depthM: 1,
    sections: distributeSections(7.001, 3, [], () => String(++index)) }
  expect(row.sections.map(section => section.lengthM)).toEqual([2.334, 2.334, 2.333])
  expect(rowLength(row)).toBe(7.001)
  expect(rowWithin(row, 10, 10)).toBe(true)
  expect(rowWithin({ ...row, xM: .999 }, 10, 10)).toBe(false)
  expect(hitRow(row, { x: .5, y: 5 })?.id).toBe('2')
  expect(rowConflicts([row, { ...row, id: 'b', xM: 2 }]).size).toBe(0)
  expect(rowConflicts([row, { ...row, id: 'b', xM: 1.999 }]).size).toBe(2)
  const angled = { ...row, angle: 45 }
  const aligned = wallOffset(angled, 'right', 0, 10, 10)
  expect(rowWithin(aligned, 10, 10)).toBe(true)
  expect(placement({ ...row, xM: 1.042 }, [], 10, 10, .1, true).row.xM).toBe(1)
  expect(placement({ ...row, xM: 1.042 }, [], 10, 10, .1, false).row.xM).toBe(1.042)
})

test('creates exact rows, edits sections, aligns to wall and neighbour, and persists geometry', async ({ page }, testInfo) => {
  await openUserFloor(page)
  const floorUrl = page.url()
  await expect(footer(page)).toContainText('0 РЯД.')
  await startRow(page, 'Ряд А')
  await page.getByRole('button', { name: 'Добавить ряд' }).click()
  await expect(footer(page)).toContainText('1 РЯД. · 3 СЕКЦ.')
  await expectRowFields(page, { 'Координата X, м': '1,5', 'Координата Y, м': '2' })
  const section = page.getByLabel('Секция', { exact: true })
  await section.selectOption({ index: 2 })
  await expect(page.getByLabel('Длина секции, м')).toHaveValue('2,334')
  await page.getByLabel('Начало секции, м').fill('2,5')
  await page.getByLabel('Длина секции, м').fill('2,25')
  await page.getByRole('button', { name: 'Применить параметры секции' }).click()
  await expectRowFields(page, { 'Длина ряда, м': '7,083', 'Глубина ряда, м': '1,2' })

  await startRow(page, 'Ряд у стены', { length: '4', count: '2', y: '6' })
  await page.getByLabel('Размещение', { exact: true }).selectOption('wall')
  await page.getByLabel('Стена', { exact: true }).selectOption('right')
  await page.getByLabel('Отступ, м').fill('0,503')
  await page.getByRole('button', { name: 'Добавить ряд' }).click()
  await expectRowFields(page, { 'Координата X, м': '19,497', 'Координата Y, м': '6' })
  await page.getByRole('button', { name: 'Копировать ряд' }).click()
  await page.getByLabel('Размещение', { exact: true }).selectOption('row')
  await page.getByLabel('Соседний ряд').selectOption({ label: 'Ряд у стены' })
  await page.getByLabel('Сторона').selectOption('above')
  await page.getByLabel('Отступ, м').fill('0,25')
  await page.getByRole('button', { name: 'Добавить ряд' }).click()
  await expectRowFields(page, { 'Координата X, м': '19,497', 'Координата Y, м': '7,45' })
  await expect(footer(page)).toContainText('3 РЯД. · 7 СЕКЦ.')
  await page.getByRole('button', { name: 'Отменить (Ctrl+Z)', exact: true }).click()
  await expect(footer(page)).toContainText('2 РЯД.')
  await page.getByRole('button', { name: 'Повторить (Ctrl+Shift+Z)', exact: true }).click()
  await expect(footer(page)).toContainText('3 РЯД.')
  await page.reload()
  await expect(footer(page)).toContainText('3 РЯД. · 7 СЕКЦ.')
  await page.screenshot({ path: testInfo.outputPath('editor.png') })
  await page.getByRole('button', { name: 'Этаж 02', exact: true }).click()
  await expect(footer(page)).toContainText('0 РЯД. · 0 СЕКЦ.')
  await page.goto(floorUrl)

  const exported = await projectFileFromUI(page)
  expect(exported.version).toBe(4)
  const projectRows = exported.warehouse.blocks[0].floors[0].layout.rows
  expect(projectRows[0]).toMatchObject({
    name: 'Ряд А', xM: 1.5, yM: 2, depthM: 1.2,
    sections: [{ lengthM: 2.5 }, { lengthM: 2.25 }, { lengthM: 2.333 }],
  })
  expect(exported.warehouse.blocks[0].floors[1].layout.rows).toEqual([])
  expect(new Set(projectRows.flatMap((row: RackRow) => [row.id, ...row.sections.map(section => section.id)])).size).toBe(10)
  await page.getByRole('button', { name: 'Удалить склад' }).click()
  await page.getByRole('button', { name: 'Удалить', exact: true }).click()
  await page.getByLabel('Файл проекта JSON').setInputFiles({
    name: 'geometry.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
  })
  await page.getByRole('button', { name: 'Открыть этаж Этаж 01' }).click()
  await expect(footer(page)).toContainText('3 РЯД. · 7 СЕКЦ.')
})

test('rejects invalid input and bounds, allows precise rotation, and flags overlaps', async ({ page }) => {
  await openUserFloor(page)
  await startRow(page, 'Граница', { x: '23', y: '0,5' })
  const add = page.getByRole('button', { name: 'Добавить ряд' })
  await add.click()
  await expect(page.getByRole('alert')).toContainText('выходит за границы')
  await page.getByLabel('Координата X, м').fill('2')
  await page.getByLabel('Длина ряда, м').fill('0,002')
  await add.click()
  await expect(page.getByRole('alert')).toContainText('минимум 0,001 м')
  await page.getByLabel('Длина ряда, м').fill('6')
  await page.getByLabel('Поворот, °').fill('90')
  await add.click()
  await expectRowFields(page, { 'Поворот, °': '90' })
  await startRow(page, 'Пересечение', { x: '1', y: '2', length: '5' })
  await add.click()
  await expect(inspector(page)).toContainText('Пересечения · 2 ряд.')
  await page.getByRole('button', { name: 'Пересечение', exact: true }).click()
  await page.getByRole('button', { name: 'Изменить ряд' }).click()
  await page.getByLabel('Координата X, м').fill('8')
  await page.getByRole('button', { name: 'Сохранить ряд' }).click()
  await expect(inspector(page)).not.toContainText('Пересечения')
})

test('places on canvas, drags and selects with a marquee, with restorable edits', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await startRow(page, 'На плане', { length: '4', count: '2' })
  await page.getByRole('button', { name: 'Указать на плане' }).click()
  const canvas = page.getByLabel('Технический план мезонина')
  let pixel = await planCoordinates(page)
  await page.mouse.click(...pixel(3, 3))
  await expect(page.getByLabel('Координата X, м')).not.toHaveValue('1,5')
  await page.getByRole('button', { name: 'Добавить ряд' }).click()
  await expect(footer(page)).toContainText('1 РЯД.')
  pixel = await planCoordinates(page)
  await page.getByRole('button', { name: 'Геометрическая привязка' }).click()
  await expect(page.getByRole('button', { name: 'Геометрическая привязка' })).toHaveAttribute('aria-pressed', 'false')
  await page.mouse.move(...pixel(4, 3.5))
  await page.mouse.down()
  await page.mouse.move(...pixel(6, 4.5), { steps: 6 })
  await page.mouse.up()
  await expectRowFields(page, { 'Координата X, м': /^(?:4,9\d+|5(?:,0\d+)?)$/, 'Координата Y, м': /^(?:3,9\d+|4(?:,0\d+)?)$/ })
  await expect(page.getByRole('status')).toContainText('Геометрия сохранена')
  await page.screenshot({ path: testInfo.outputPath('selected.png') })
  await startRow(page, 'Второй', { length: '3', x: '10', y: '6' })
  await page.getByRole('button', { name: 'Добавить ряд' }).click()
  await page.getByRole('button', { name: 'Выделение рамкой (B)' }).click()
  await page.mouse.move(...pixel(2, 8))
  await page.mouse.down()
  await page.mouse.move(...pixel(14, 2), { steps: 8 })
  await page.mouse.up()
  await expect(inspector(page)).toContainText('Выбрано рядов: 2')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Удалить выбранные ряды' }).click()
  await expect(footer(page)).toContainText('0 РЯД.')
  await page.keyboard.press('Control+z')
  await expect(footer(page)).toContainText('2 РЯД.')
  await page.getByRole('button', { name: 'Стеллажные ряды' }).click()
  await expect(page.getByRole('button', { name: 'Стеллажные ряды' })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Тема чертежа' }).click()
  await expect(canvas).toHaveClass(/light/)
})

test('opens schema 2 floors as editable, rejects an invalid resize and malformed geometry on import', async ({ page }) => {
  const prior = {
    version: 2,
    warehouse: {
      id: 'existing', name: 'Проект этапа 1', code: 'OLD-TWO', updatedAt: '2026-03-01T00:00:00.000Z',
      blocks: [{ id: 'existing-block', name: 'Блок', floors: [{
        id: 'existing-floor', name: 'Существующий этаж', lengthM: 24, widthM: 12,
        layout: { kind: 'empty', origin: { xM: 0, yM: 0 } },
      }] }],
    },
  }
  await page.goto('/#projects')
  const file = (contents: unknown) => ({ name: 'project.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(contents)) })
  await page.getByLabel('Файл проекта JSON').setInputFiles(file(prior))
  await page.getByRole('button', { name: 'Открыть этаж Существующий этаж' }).click()
  await expect(footer(page)).toContainText('0 РЯД.')
  await startRow(page, 'Дальний ряд', { x: '15', length: '4' })
  await page.getByRole('button', { name: 'Добавить ряд' }).click()
  await expect(footer(page)).toContainText('1 РЯД.')
  const exported = await projectFileFromUI(page)
  await page.getByRole('button', { name: 'Редактировать этаж Существующий этаж' }).click()
  await page.getByLabel('Длина, м', { exact: true }).fill('15')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('оставляют ряды за его границами')
  await page.getByRole('button', { name: 'Закрыть' }).click()
  await expect(page.getByText('24 × 12 м', { exact: false })).toBeVisible()

  await page.getByRole('button', { name: 'Все проекты' }).click()
  const row = exported.warehouse.blocks[0].floors[0].layout.rows[0]
  row.xM = 25
  const picker = page.getByLabel('Файл проекта JSON')
  await picker.setInputFiles(file(exported))
  await expect(page.getByRole('alert')).toContainText('Ряд выходит за границы')
  row.xM = 15
  row.sections[1].id = row.sections[0].id
  await picker.setInputFiles(file(exported))
  await expect(page.getByRole('alert')).toContainText('повторяется или повреждён идентификатор')
})

test('keeps the row editor beside the plan and synchronizes a dragged rectangle with the fields', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await page.getByRole('button', { name: 'Ряд', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Новый ряд' })
  const canvas = page.getByLabel('Технический план мезонина')
  await expect(panel).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const bounds = (await canvas.boundingBox())!
  expect((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(bounds.x + bounds.width - 1)
  const initial = await canvas.evaluate((item: HTMLCanvasElement) => item.toDataURL())
  await panel.getByLabel('Координата X, м').fill('4,125')
  await expect.poll(() => canvas.evaluate((item: HTMLCanvasElement) => item.toDataURL())).not.toBe(initial)
  await expect(footer(page)).toContainText('0 РЯД.')

  const pixel = await planCoordinates(page)
  await page.mouse.move(...pixel(5, 2))
  await page.mouse.down()
  await page.mouse.move(...pixel(7, 7), { steps: 10 })
  const decimals = async (label: string) => Number((await panel.getByLabel(label, { exact: true }).inputValue()).replace(',', '.'))
  await expect.poll(() => decimals('Длина ряда, м')).toBeCloseTo(5, 1)
  await expect.poll(() => decimals('Глубина ряда, м')).toBeCloseTo(2, 1)
  await expect.poll(() => decimals('Координата X, м')).toBeCloseTo(7, 1)
  await expect.poll(() => decimals('Координата Y, м')).toBeCloseTo(2, 1)
  await expect(panel.getByLabel('Поворот, °')).toHaveValue('90')
  await expect(panel.getByLabel('Количество секций')).toHaveValue('4')
  await page.mouse.up()
  await page.screenshot({ path: testInfo.outputPath('live-rectangle.png') })
  await expect(panel).toBeVisible()
  await page.getByRole('button', { name: 'Добавить ряд' }).click()
  await expect(footer(page)).toContainText('1 РЯД. · 4 СЕКЦ.')
})

test('derives angle and depth from three points and discards an unsaved draft', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await page.getByRole('button', { name: 'Ряд', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Новый ряд' })
  await panel.getByRole('button', { name: 'Под углом', exact: true }).click()
  const pixel = await planCoordinates(page)
  await page.mouse.click(...pixel(5, 3))
  await page.mouse.click(...pixel(9, 6))
  await page.mouse.move(...pixel(7.8, 7.6))
  const decimals = async (label: string) => Number((await panel.getByLabel(label, { exact: true }).inputValue()).replace(',', '.'))
  await expect.poll(() => decimals('Поворот, °')).toBeCloseTo(36.87, 0)
  await expect.poll(() => decimals('Длина ряда, м')).toBeCloseTo(5, 1)
  await expect.poll(() => decimals('Глубина ряда, м')).toBeCloseTo(2, 1)
  await page.mouse.click(...pixel(7.8, 7.6))
  await page.screenshot({ path: testInfo.outputPath('live-angled.png') })
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(footer(page)).toContainText('0 РЯД.')
  await page.reload()
  await expect(footer(page)).toContainText('0 РЯД.')
})

test('creates consecutive streets, labels both ends, and deletes one numbered rack with layout-independent undo', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await page.getByRole('button', { name: 'Переименовать этаж' }).click()
  await page.getByRole('textbox', { name: 'Имя этажа' }).fill('Складской этаж')
  await page.getByRole('button', { name: 'Сохранить имя этажа' }).click()
  await expect(page.locator('.context-title')).toContainText('Складской этаж')

  await page.getByRole('button', { name: 'Улица', exact: true }).click()
  await page.getByLabel('Всего стеллажей').fill('7')
  await page.getByLabel('Координата X, м').fill('8')
  await page.getByLabel('Координата Y, м').fill('2')
  await page.getByLabel('Ширина стеллажа, м').fill('1,2')
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expect(footer(page)).toContainText('1 УЛ. · 2 РЯД. · 7 СЕКЦ.')
  await expect(page.getByRole('button', { name: 'Улица 01 · верхняя подпись' })).toBeVisible()
  await page.getByRole('button', { name: 'Улица 01 · нижняя подпись' }).click()
  await expect(inspector(page)).toContainText('Стеллажи · 7')

  await page.getByRole('button', { name: 'Улица', exact: true }).click()
  await page.getByLabel('Проход между улицами, м').fill('1,5')
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expect(footer(page)).toContainText('2 УЛ. · 4 РЯД. · 15 СЕКЦ.')
  const point = await planCoordinates(page)
  await page.mouse.click(...point(6, 2.6))
  await expect(page.getByLabel('Секция', { exact: true })).toHaveValue(/\w+/)
  await expect(page.getByRole('button', { name: 'Удалить стеллаж 1', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Удалить стеллаж 1', exact: true }).click()
  await expect(footer(page)).toContainText('14 СЕКЦ.')
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'я', code: 'KeyZ', ctrlKey: true })))
  await expect(footer(page)).toContainText('15 СЕКЦ.')
  await page.keyboard.press('Control+y')
  await expect(footer(page)).toContainText('14 СЕКЦ.')
  await page.mouse.click(...point(10, 2.6))
  await expect(page.getByRole('button', { name: 'Удалить стеллаж 2', exact: true })).toBeVisible()
  await page.mouse.click(...point(6, 3.8))
  await expect(page.getByRole('button', { name: 'Удалить стеллаж 3', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Режим просмотра', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Улица', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Удалить стеллаж/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Улица 01 · нижняя подпись' }).click()
  await expect(inspector(page)).toContainText('Стеллажи · 6')
  await page.screenshot({ path: testInfo.outputPath('street-view.png') })
  await page.getByRole('button', { name: 'К редактированию', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Улица', exact: true })).toBeEnabled()
  await page.reload()
  await expect(page.locator('.context-title')).toContainText('Складской этаж')
  await expect(footer(page)).toContainText('14 СЕКЦ.')
  const exported = await projectFileFromUI(page)
  const rows: RackRow[] = exported.warehouse.blocks[0].floors[0].layout.rows
  expect(rows[0].sections[0]).toMatchObject({ removed: true, lengthM: 1.2 })
  expect(rows[0].sections).toHaveLength(4)
  expect(rows[1].sections).toHaveLength(3)
  expect(rows[2].xM - rows[2].depthM - rows[1].xM).toBeCloseTo(1.5, 6)
  expect(exported.version).toBe(4)
  await page.getByRole('button', { name: 'Удалить склад' }).click()
  await page.getByRole('button', { name: 'Удалить', exact: true }).click()
  await page.getByLabel('Файл проекта JSON').setInputFiles({
    name: 'street.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
  })
  await page.getByRole('button', { name: 'Открыть этаж Складской этаж' }).click()
  await expect(footer(page)).toContainText('2 УЛ. · 4 РЯД. · 14 СЕКЦ.')
  await expect(page.getByRole('button', { name: 'Улица 02 · нижняя подпись' })).toBeVisible()

})
