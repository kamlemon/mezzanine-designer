import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { distributeSections, hitRow, placement, rowConflicts, rowLength, rowWithin, wallOffset } from '../src/geometry'
import { streetDraftFromRows, streetRows } from '../src/street-draft'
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
  await page.getByRole('button', { name: 'Открыть этаж Этаж 1' }).click()
  await expect(page.getByRole('heading', { name: 'План мезонина' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Библиотека', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'К редактированию' }).click()
  await expect(page.getByRole('button', { name: 'Библиотека', exact: true })).toBeVisible()
}

async function startSingleStreet(page: Page, values: { x?: string; y?: string; length?: string; count?: string; angle?: string } = {}) {
  await page.getByRole('button', { name: 'Улица', exact: true }).click()
  await page.getByLabel('Тип улицы').selectOption('continuous')
  await page.getByLabel('Размещение улицы').selectOption('')
  await page.getByLabel('Глубина секции, м').fill('1,2')
  for (const [label, value] of [
    ['Координата X, м', values.x ?? '1,5'],
    ['Координата Y, м', values.y ?? '2'],
    ['Длина секции, м', values.length ?? '2,334'],
    ['Всего стеллажей', values.count ?? '3'],
  ]) await page.getByLabel(label, { exact: true }).fill(value)
  await page.getByRole('button', { name: values.angle === '90' ? 'Вертикально' : 'Горизонтально' }).click()
}

async function planCoordinates(page: Page) {
  const canvas = page.getByLabel('Технический план мезонина')
  // Opening/closing the wider street inspector resizes the drawing. Wait
  // for ResizeObserver and the corresponding Canvas backing-store frame.
  await expect.poll(() => canvas.evaluate(el => {
    const drawing = el as HTMLCanvasElement
    const box = drawing.getBoundingClientRect()
    return Math.abs(drawing.width - box.width * devicePixelRatio) <= 1 &&
      Math.abs(drawing.height - box.height * devicePixelRatio) <= 1
  })).toBe(true)
  const b = (await canvas.boundingBox())!
  const ppm = Math.min((b.width - 190) / 24, (b.height - 234) / 12)
  const originX = b.x + b.width / 2 - 12 * ppm
  const originY = b.y + b.height / 2 + 6 * ppm + 14
  return (x: number, y: number) => [originX + x * ppm, originY - y * ppm] as const
}

const footer = (page: Page) => page.locator('.canvas-footer > span')
const inspector = (page: Page) => page.locator('.geometry-inspector')

async function expectRowFields(page: Page, fields: Record<string, string | RegExp>) {
  if (await page.getByLabel('Секция', { exact: true }).count()) await page.getByLabel('Секция', { exact: true }).selectOption({ index: 0 })
  await page.getByRole('button', { name: 'Изменить улицу' }).click()
  const form = page.getByRole('complementary', { name: 'Изменить улицу' })
  for (const [label, value] of Object.entries(fields)) await expect(form.getByLabel(label, { exact: true })).toHaveValue(value)
  await form.getByRole('button', { name: 'Закрыть', exact: true }).click()
}

async function savePlan(page: Page) {
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('button', { name: 'К редактированию' })).toBeVisible()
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

test('places neighboring streets back to back with zero clearance', () => {
  let index = 0
  const nextId = () => 'id-' + index++
  const draft = { id: 'a', number: '1', x: '6', y: '2', angle: '90', count: '6',
    width: '1,2', depth: '1', gap: '3', parity: 'left', neighbour: '', direction: 'right', reverse: false } as const
  const first = streetRows(draft, [], nextId)
  const second = streetRows({ ...draft, id: 'b', number: '2', neighbour: 'a' }, first, nextId)
  expect(second[0].xM - second[0].depthM).toBe(first[1].xM)
  expect(rowConflicts([...first, ...second]).size).toBe(0)
  expect(streetDraftFromRows(first, [...first, ...second], true)?.number).toBe('3')
})

test('creates exact one-sided streets, edits sections, aligns to wall and neighbour, and persists geometry', async ({ page }, testInfo) => {
  await openUserFloor(page)
  const floorUrl = page.url()
  await expect(footer(page)).toContainText('0 УЛ.')
  await startSingleStreet(page)
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expect(footer(page)).toContainText('1 УЛ. · 3 СЕКЦ.')
  await expectRowFields(page, { 'Координата X, м': '1,5', 'Координата Y, м': '2' })
  const section = page.getByLabel('Секция', { exact: true })
  await section.selectOption({ index: 2 })
  await expect(page.getByLabel('Длина секции, м')).toHaveValue('2,334')
  await page.getByLabel('Начало секции, м').fill('2,5')
  await page.getByLabel('Длина секции, м').fill('2,25')
  await page.getByRole('button', { name: 'Применить параметры секции' }).click()
  await expectRowFields(page, { 'Длина секции, м': '2,5', 'Глубина секции, м': '1,2' })

  await startSingleStreet(page, { length: '2', count: '2', y: '6' })
  await page.getByLabel('Размещение улицы', { exact: true }).selectOption('wall')
  await page.getByLabel('Стена', { exact: true }).selectOption('right')
  await page.getByLabel('Отступ, м').fill('0,503')
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expectRowFields(page, { 'Координата X, м': '19,497', 'Координата Y, м': '6' })
  await page.getByRole('button', { name: 'Копировать улицу' }).click()
  await page.getByLabel('Размещение улицы', { exact: true }).selectOption({label:'Рядом с улицей 2'})
  await page.getByLabel('Сторона соседней улицы').selectOption('left')
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expectRowFields(page, { 'Координата X, м': '19,497', 'Координата Y, м': '7,2' })
  await expect(footer(page)).toContainText('3 УЛ. · 7 СЕКЦ.')
  await page.getByRole('button', { name: 'Отменить (Ctrl+Z)', exact: true }).click()
  await expect(footer(page)).toContainText('2 УЛ.')
  await page.getByRole('button', { name: 'Повторить (Ctrl+Shift+Z)', exact: true }).click()
  await expect(footer(page)).toContainText('3 УЛ.')
  await savePlan(page)
  await page.reload()
  await expect(footer(page)).toContainText('3 УЛ. · 7 СЕКЦ.')
  await page.screenshot({ path: testInfo.outputPath('editor.png') })
  await page.getByRole('button', { name: 'Этаж 2', exact: true }).click()
  await expect(footer(page)).toContainText('0 УЛ. · 0 СЕКЦ.')
  await page.goto(floorUrl)

  const exported = await projectFileFromUI(page)
  expect(exported.version).toBe(4)
  const projectRows = exported.warehouse.blocks[0].floors[0].layout.rows
  expect(projectRows[0]).toMatchObject({
    name: 'Улица 1', xM: 1.5, yM: 2, depthM: 1.2,
    sections: [{ lengthM: 2.5 }, { lengthM: 2.25 }, { lengthM: 2.334 }],
  })
  expect(exported.warehouse.blocks[0].floors[1].layout.rows).toEqual([])
  expect(new Set(projectRows.flatMap((row: RackRow) => [row.id, ...row.sections.map(section => section.id)])).size).toBe(10)
  await page.getByRole('button', { name: 'Удалить склад' }).click()
  await page.getByRole('button', { name: 'Удалить', exact: true }).click()
  await page.getByLabel('Файл проекта JSON').setInputFiles({
    name: 'geometry.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
  })
  await page.getByRole('button', { name: 'Открыть этаж Этаж 1' }).click()
  await expect(footer(page)).toContainText('3 УЛ. · 7 СЕКЦ.')
})

test('rejects invalid input and bounds, allows precise rotation, and flags overlaps', async ({ page }) => {
  await openUserFloor(page)
  await startSingleStreet(page, { x: '23', y: '0,5' })
  const add = page.getByRole('button', { name: 'Добавить улицу' })
  await add.click()
  await expect(footer(page)).toContainText('1 УЛ.')
  await expect(page.getByRole('alert')).toContainText('Объект за контуром')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('выходит за границы')
  await page.getByRole('button', { name: 'Изменить улицу' }).click()
  await page.getByLabel('Координата X, м').fill('2')
  await page.getByLabel('Длина секции, м').fill('0,0005')
  await page.getByRole('button', { name: 'Применить изменения улицы' }).click()
  await expect(page.getByRole('alert')).toContainText('не менее 0,001 м')
  await page.getByLabel('Длина секции, м').fill('2')
  await page.getByRole('button', { name: 'Вертикально' }).click()
  await page.getByRole('button', { name: 'Применить изменения улицы' }).click()
  await expectRowFields(page, { 'Координата X, м': '2' })
  await startSingleStreet(page, { x: '1', y: '2', length: '1,667' })
  await add.click()
  await expect(inspector(page)).toContainText('Пересечения · 2')
  await page.locator('.geometry-warnings button').last().click()
  await page.getByRole('button', { name: 'Изменить улицу' }).click()
  await page.getByLabel('Координата X, м').fill('8')
  await page.getByRole('button', { name: 'Применить изменения улицы' }).click()
  await expect(inspector(page)).not.toContainText('Пересечения')
})

test('places on canvas, drags and selects with a marquee, with restorable edits', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await startSingleStreet(page, { length: '2', count: '2' })
  await page.getByRole('button', { name: 'Указать на плане' }).click()
  const canvas = page.getByLabel('Технический план мезонина')
  let pixel = await planCoordinates(page)
  await page.mouse.click(...pixel(3, 3))
  await expect(page.getByLabel('Координата X, м')).not.toHaveValue('1,5')
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expect(footer(page)).toContainText('1 УЛ.')
  pixel = await planCoordinates(page)
  await page.getByRole('button', { name: 'Геометрическая привязка' }).click()
  await expect(page.getByRole('button', { name: 'Геометрическая привязка' })).toHaveAttribute('aria-pressed', 'false')
  await page.mouse.move(...pixel(4, 3.5))
  await page.mouse.down()
  await page.mouse.move(...pixel(6, 4.5), { steps: 6 })
  await page.mouse.up()
  await expectRowFields(page, { 'Координата X, м': /^(?:4,9\d+|5(?:,0\d+)?)$/, 'Координата Y, м': /^(?:3,9\d+|4(?:,0\d+)?)$/ })
  await expect(footer(page)).toContainText('1 УЛ.')
  await page.screenshot({ path: testInfo.outputPath('selected.png') })
  await startSingleStreet(page, { length: '1', x: '10', y: '6' })
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await page.getByRole('button', { name: 'Выделение рамкой (B)' }).click()
  await page.mouse.move(...pixel(2, 8))
  await page.mouse.down()
  await page.mouse.move(...pixel(14, 2), { steps: 8 })
  await page.mouse.up()
  await expect(inspector(page)).toContainText('Выбрано объектов · 2')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Удалить выбранные объекты' }).click()
  await expect(footer(page)).toContainText('0 УЛ.')
  await page.keyboard.press('Control+z')
  await expect(footer(page)).toContainText('2 УЛ.')
  await page.getByText('Слои чертежа', { exact: true }).click()
  await page.getByRole('checkbox', { name: 'Улицы и зоны' }).uncheck()
  await expect(page.getByRole('checkbox', { name: 'Улицы и зоны' })).not.toBeChecked()
  await page.getByText('Слои чертежа', { exact: true }).click()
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
  await page.getByRole('button', { name: 'К редактированию' }).click()
  await expect(footer(page)).toContainText('0 УЛ.')
  await startSingleStreet(page, { x: '15', length: '1,3' })
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expect(footer(page)).toContainText('1 УЛ.')
  await savePlan(page)
  const exported = await projectFileFromUI(page)
  await page.getByRole('button', { name: 'Редактировать этаж Существующий этаж' }).click()
  await page.getByLabel('Длина, м', { exact: true }).fill('15')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('оставляют объекты за его границами')
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await expect(page.getByText('24 × 12 м', { exact: false })).toBeVisible()

  await page.getByRole('button', { name: 'Все проекты' }).click()
  const row = exported.warehouse.blocks[0].floors[0].layout.rows[0]
  row.xM = 25
  const picker = page.getByLabel('Файл проекта JSON')
  await picker.setInputFiles(file(exported))
  await expect(page.getByRole('alert')).toContainText('Объект выходит за границы')
  row.xM = 15
  row.sections[1].id = row.sections[0].id
  await picker.setInputFiles(file(exported))
  await expect(page.getByRole('alert')).toContainText('повторяется или повреждён идентификатор')
})

test('keeps the street editor beside the plan and synchronizes a dragged rectangle with the fields', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await page.getByRole('button', { name: 'Улица', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Новая улица' })
  const canvas = page.getByLabel('Технический план мезонина')
  await expect(panel).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const bounds = (await canvas.boundingBox())!
  expect((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(bounds.x + bounds.width - 1)
  const initial = await canvas.evaluate((item: HTMLCanvasElement) => item.toDataURL())
  await panel.getByLabel('Координата X, м').fill('4,125')
  await expect.poll(() => canvas.evaluate((item: HTMLCanvasElement) => item.toDataURL())).not.toBe(initial)
  await expect(footer(page)).toContainText('0 УЛ.')

  await panel.getByLabel('Тип улицы').selectOption('continuous')
  await panel.getByLabel('Всего стеллажей').fill('4')
  await panel.getByText('Задать прямоугольником').click()
  const pixel = await planCoordinates(page)
  await page.mouse.move(...pixel(5, 2))
  await page.mouse.down()
  await page.mouse.move(...pixel(7, 7), { steps: 10 })
  const decimals = async (label: string) => Number((await panel.getByLabel(label, { exact: true }).inputValue()).replace(',', '.'))
  await expect.poll(() => decimals('Длина секции, м')).toBeCloseTo(1.25, 1)
  await expect.poll(() => decimals('Глубина секции, м')).toBeCloseTo(2, 1)
  await expect.poll(() => decimals('Координата X, м')).toBeCloseTo(7, 1)
  await expect.poll(() => decimals('Координата Y, м')).toBeCloseTo(2, 1)
  await expect(panel.getByText('Вертикально')).toHaveAttribute('aria-pressed','true')
  await expect(panel.getByLabel('Всего стеллажей')).toHaveValue('4')
  await page.mouse.up()
  await page.screenshot({ path: testInfo.outputPath('live-rectangle.png') })
  await expect(panel).toBeVisible()
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expect(footer(page)).toContainText('1 УЛ. · 4 СЕКЦ.')
})

test('discards unsaved edits and renaming when leaving the editor', async ({ page }) => {
  await openUserFloor(page)
  await startSingleStreet(page)
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await savePlan(page)
  await page.getByRole('button', { name: 'К редактированию' }).click()
  await startSingleStreet(page, { x: '2', y: '6' })
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await page.getByRole('button', { name: 'Переименовать этаж' }).click()
  await page.getByLabel('Имя этажа', { exact: true }).fill('Временное имя')
  await page.getByRole('button', { name: 'Сохранить имя этажа' }).click()
  await expect(footer(page)).toContainText('2 УЛ.')
  await page.getByRole('button', { name: 'Не сохранять' }).click()
  await expect(page.getByRole('button', { name: 'К редактированию' })).toBeVisible()
  await expect(footer(page)).toContainText('1 УЛ.')
  await expect(page.locator('.context-title')).toContainText('Этаж 1')
  await expect(inspector(page)).toHaveText('Детализация')
})

test('creates consecutive streets, labels the outside of the floor, and deletes one numbered rack with layout-independent undo', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await page.getByRole('button', { name: 'Переименовать этаж' }).click()
  await page.getByRole('textbox', { name: 'Имя этажа' }).fill('Складской этаж')
  await page.getByRole('button', { name: 'Сохранить имя этажа' }).click()
  await expect(page.locator('.context-title')).toContainText('Складской этаж')

  await page.getByRole('button', { name: 'Улица', exact: true }).click()
  await page.getByLabel('Всего стеллажей').fill('7')
  await page.getByLabel('Координата X, м').fill('8')
  await page.getByLabel('Координата Y, м').fill('2')
  await page.getByLabel('Длина секции, м').fill('1,2')
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expect(footer(page)).toContainText('1 УЛ. · 7 СЕКЦ.')
  await page.getByRole('button', { name: 'Улица 1 · нижняя подпись' }).click()
  await expect(inspector(page)).toContainText('Стеллажи · 7')

  await page.getByRole('button', { name: 'Улица', exact: true }).click()
  await expect(page.getByLabel('Проход между улицами, м')).toHaveCount(0)
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await expect(footer(page)).toContainText('2 УЛ. · 15 СЕКЦ.')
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
  await savePlan(page)
  await expect(page.getByRole('button', { name: 'Улица', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Удалить стеллаж/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Улица 1 · нижняя подпись' }).click()
  await expect(inspector(page)).toHaveText('Детализация')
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
  expect(rows[2].xM - rows[2].depthM - rows[1].xM).toBeCloseTo(0, 6)
  expect(exported.version).toBe(4)
  await page.getByRole('button', { name: 'Удалить склад' }).click()
  await page.getByRole('button', { name: 'Удалить', exact: true }).click()
  await page.getByLabel('Файл проекта JSON').setInputFiles({
    name: 'street.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
  })
  await page.getByRole('button', { name: 'Открыть этаж Складской этаж' }).click()
  await expect(footer(page)).toContainText('2 УЛ. · 14 СЕКЦ.')
  await expect(page.getByRole('button', { name: 'Улица 2 · нижняя подпись' })).toBeVisible()

})

test('moves and edits a street draft, copies by keyboard or modifier drag, and removes several racks', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await page.getByRole('button', { name: 'Улица', exact: true }).click()
  const draft = page.getByRole('complementary', { name: 'Новая улица' })
  await draft.getByLabel('Координата X, м').fill('6')
  await draft.getByLabel('Координата Y, м').fill('2')
  await draft.getByLabel('Всего стеллажей').fill('6')
  await draft.getByLabel('Нумерация', { exact: true }).selectOption('reverse')
  const draftPoint = await planCoordinates(page)
  await page.mouse.move(...draftPoint(6, 3))
  await page.mouse.down()
  await page.mouse.move(...draftPoint(7, 4), { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Number((await draft.getByLabel('Координата X, м').inputValue()).replace(',', '.'))).toBeCloseTo(7, 1)
  await expect.poll(async () => Number((await draft.getByLabel('Координата Y, м').inputValue()).replace(',', '.'))).toBeCloseTo(3, 1)
  await page.screenshot({ path: testInfo.outputPath('street-draft.png') })
  await draft.getByRole('button', { name: 'Добавить улицу' }).click()
  const firstLabel = page.getByRole('button', { name: 'Улица 1 · нижняя подпись' })
  await firstLabel.click()
  await page.getByRole('button', { name: 'Изменить улицу' }).click()
  const editing = page.getByRole('complementary', { name: 'Изменить улицу' })
  await expect(editing.getByLabel('Нумерация', { exact: true })).toHaveValue('reverse')
  await editing.getByLabel('Координата X, м').fill('7')
  await editing.getByLabel('Координата Y, м').fill('3')
  await editing.getByRole('button', { name: 'Применить изменения улицы' }).click()
  await firstLabel.click()
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  await expect(draft).toBeVisible()
  await expect(draft.getByLabel('Номер улицы')).toHaveValue('2')
  await draft.getByLabel('Координата X, м').fill('14')
  await draft.getByRole('button', { name: 'Добавить улицу' }).click()
  await expect(footer(page)).toContainText('2 УЛ. · 12 СЕКЦ.')
  const point = await planCoordinates(page)
  await firstLabel.click()
  await page.keyboard.down('Control')
  await page.mouse.move(...point(5, 3.6))
  await page.mouse.down()
  await page.mouse.move(...point(5, 8.6), { steps: 10 })
  await page.mouse.up()
  await page.keyboard.up('Control')
  await expect(footer(page)).toContainText('3 УЛ. · 18 СЕКЦ.')
  await page.mouse.click(...point(5, 3.6))
  await expect(page.getByRole('button', { name: 'Удалить стеллаж 5' })).toBeVisible()
  await page.keyboard.down('Control')
  await page.mouse.click(...point(9, 3.6))
  await page.keyboard.up('Control')
  await expect(inspector(page)).toContainText('Выбрано стеллажей · 2')
  await page.getByRole('button', { name: 'Удалить выбранные стеллажи' }).click()
  await expect(footer(page)).toContainText('16 СЕКЦ.')
  await savePlan(page)
  await page.reload()
  await expect(footer(page)).toContainText('3 УЛ. · 16 СЕКЦ.')
})

test('uses numeric street identifiers and puts horizontal labels on the right', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await page.getByRole('button', { name: 'Улица', exact: true }).click()
  const draft = page.getByRole('complementary', { name: 'Новая улица' })
  await draft.getByLabel('Номер улицы').fill('03')
  await draft.getByRole('button', { name: 'Горизонтально', exact: true }).click()
  await draft.getByLabel('Координата X, м').fill('4')
  await draft.getByLabel('Координата Y, м').fill('6')
  await page.screenshot({ path: testInfo.outputPath('street-panel.png') })
  await draft.getByRole('button', { name: 'Добавить улицу' }).click()
  const label = page.getByRole('button', { name: 'Улица 3 · правая подпись', exact: true })
  await expect(label).toBeVisible()
  await expect(page.getByRole('button', { name: 'Улица 3 · нижняя подпись' })).toHaveCount(0)
  await label.click()
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  await expect(draft.getByLabel('Номер улицы')).toHaveValue('4')
  await draft.getByRole('button', { name: 'Закрыть', exact: true }).click()
  const before = (await label.boundingBox())!.height
  await page.getByRole('button', { name: 'Уменьшить', exact: true }).click()
  await expect.poll(async () => (await label.boundingBox())!.height).toBeLessThan(before)
  await savePlan(page)
  await expect(page.getByRole('button', { name: 'Библиотека', exact: true })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'К редактированию', exact: true })).toBeVisible()
})

test('limits each numbering mode to three digits and preserves reverse order', async () => {
  const { sectionNumber } = await import('../src/geometry')
  for (const [mode, first, last, limit] of [['odd',1,999,500], ['even',2,998,499], ['continuous',1,999,999], ['both',1,999,999]] as const) {
    const draft = { id: 's', number: '3', x: '6', y: '2', angle: '90', count: String(limit), mode,
      width: '1,2', depth: '1', gap: '3', parity: 'left', neighbour: '', direction: 'right', reverse: true } as const
    const rows = streetRows(draft, [], () => 'x')
    expect(rows.length).toBe(mode === 'both' ? 2 : 1)
    expect(sectionNumber(rows[0],0)).toBe(last)
    expect(sectionNumber(rows[0],rows[0].sections.length - 1)).toBe(first)
    expect(() => streetRows({...draft, count: String(limit+1)}, [], () => 'x')).toThrow('999')
  }
})

test('filters numeric input, focuses invalid fields and stacks up to three errors', async ({page}) => {
  await openUserFloor(page)
  await page.clock.install()
  await page.getByText('Новая улица',{exact:true}).click()
  const number = page.getByLabel('Номер улицы')
  await number.fill('1я.-2')
  await expect(number).toHaveValue('12')
  await number.fill('')
  for(let i=0;i<4;i++) await page.getByText('Добавить улицу').click()
  await expect(page.locator('.error-card')).toHaveCount(3)
  await page.getByRole('button',{name:'Закрыть сообщение'}).click()
  await expect(page.locator('.error-card')).toHaveCount(2)
  await page.getByRole('alert').getByText(/Укажите целый/).click()
  await expect(number).toBeFocused()
  await page.clock.fastForward(31000)
  await expect(page.locator('.error-card')).toHaveCount(0)
})

test('resizes only selected racks on both sides, undoes and restores through JSON', async ({ page }) => {
  await openUserFloor(page)
  await page.getByText('Новая улица',{exact:true}).click()
  await page.getByText('Добавить улицу').click()
  // Wait for the draft to be replaced and for the first pointer selection
  // before extending it with a modifier click (React commits asynchronously).
  await expect(footer(page)).toContainText('1 УЛ. · 8 СЕКЦ.')
  const pt = await planCoordinates(page)
  await page.mouse.click(...pt(6,2.5))
  await expect(page.getByRole('button', { name: 'Применить параметры секции' })).toBeVisible()
  await page.keyboard.down('Control')
  await page.mouse.click(...pt(10,2.5))
  await page.keyboard.up('Control')
  await expect(page.getByRole('button', { name: 'Применить ко всем' })).toBeVisible()
  await page.getByLabel('Длина секции, м').fill('1,751')
  await page.getByLabel('Глубина секции, м').fill('1,305')
  await page.getByText('Применить ко всем').click()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+y')
  await savePlan(page)
  const exported = await projectFileFromUI(page)
  const { parseProjectFile } = await import('../src/projects')
  const layout = parseProjectFile(JSON.stringify(exported)).blocks[0].floors[0].layout
  if (layout.kind !== 'geometry') throw Error()
  for (const row of layout.rows) {
    expect(row.sections[0]).toMatchObject({lengthM:1.751,depthM:1.305})
    expect(row.sections[1].lengthM).toBe(1.2)
    expect(row.sections[1].depthM).toBeUndefined()
  }
})

test('creates a shared folder and SVG zone template, places it, persists and exports it', async ({page},info) => {
  await openUserFloor(page)
  await page.getByText('Библиотека',{exact:true}).click()
  await page.getByLabel('Создать папку').click()
  await page.getByLabel('Название папки').fill('Паллетные')
  await page.getByText('Создать',{exact:true}).click()
  await page.getByLabel('Добавить профиль стеллажа').click()
  await page.getByLabel('Создать зону').click()
  await page.getByLabel('Название зоны').fill('Входной контроль')
  expect(await page.locator('.zone-icons svg').count()).toBeGreaterThanOrEqual(100)
  await page.getByLabel('Погрузчик',{exact:true}).click()
  await page.screenshot({path:info.outputPath('library.png')})
  await page.getByText('Создать',{exact:true}).click()
  await page.getByText('Входной контроль').click()
  await page.mouse.click(...(await planCoordinates(page))(4,3))
  await expect(inspector(page)).toContainText('Операционная зона')
  await expect(footer(page)).toContainText('0 УЛ. · 0 СЕКЦ.')
  await savePlan(page)
  await page.reload()
  await page.getByText('К редактированию').click()
  await page.getByText('Библиотека',{exact:true}).click()
  await expect(page.getByText('Паллетные')).toBeVisible()
  await expect(page.locator('svg[data-icon="Forklift"]')).toHaveCount(1)
  await page.screenshot({path:info.outputPath('zone.png')})
  const exported = await projectFileFromUI(page)
  const { parseProjectFile } = await import('../src/projects')
  expect(parseProjectFile(JSON.stringify(exported)).blocks[0].floors[0].layout).toMatchObject({rows:[{zoneIcon:'Forklift',depthM:2}]})
})

test('street zero survives reload and copy and rejects a second zero', async ({page}) => {
  await openUserFloor(page)
  await page.getByText('Новая улица',{exact:true}).click()
  const number = page.getByLabel('Номер улицы')
  await number.fill('0')
  await page.getByText('Добавить улицу').click()
  await savePlan(page)
  await page.reload()
  await page.getByText('К редактированию').click()
  await page.getByRole('button',{name:'Улица 0 · нижняя подпись'}).click()
  await page.getByText('Копировать улицу').click()
  await expect(number).toHaveValue('1')
  await number.fill('0')
  await page.getByText('Добавить улицу').click()
  await expect(page.getByRole('alert')).toContainText('уже существует')
})

test('dense street numbers occupy one line with distinct click targets', async () => {
  const { streetLabels } = await import('../src/geometry-drawing')
  const rows = Array.from({length:72}, (_,index) => streetRows({
    id: 's'+index, mode:'both', number:String(index), count:'100', width:'1', depth:'0,5', gap:'0,98',
    angle:'90', x:String(1+index*2), y:'1', parity:'left', neighbour:'', direction:'right', reverse:false,
  }, [], ()=>'side'+index)).flat()
  const labels = streetLabels(rows,{x:10,y:720,ppm:5},{lengthM:144,widthM:120},{width:800,height:800})
  expect(labels).toHaveLength(72)
  expect(new Set(labels.map(item=>item.y)).size).toBe(1)
  for(const [index,label] of labels.entries()) {
    expect(label.label).toBe(String(index))
    expect(label.width).toBeLessThan(10)
    expect(label.fontSize * .68 * label.label.length).toBeLessThanOrEqual(label.width*.87)
  }
})

test('keeps asymmetric depths tied to parity and aligns adjacent backs', () => {
  let index = 0
  const nextId = () => String(++index)
  for (const angle of ['90', '0']) {
    const draft = { id: 'a', number: '0', x: '10', y: '10', angle, count: '7',
      width: '1', depth: '0,801', evenDepth: '1,205', gap: '3,001', parity: 'right', neighbour: '', direction: 'right', reverse: true } as const
    const rows = streetRows(draft, [], nextId)
    expect(rows.map(r => r.depthM)).toEqual([1.205, .801])
    const across = (r: RackRow) => angle === '90' ? -r.xM : r.yM
    expect(across(rows[0]) - across(rows[1]) - rows[1].depthM).toBeCloseTo(3.001, 6)
    expect(streetRows(streetDraftFromRows(rows, rows, false)!, rows, nextId)).toEqual(rows)
    const copy = streetDraftFromRows(rows, rows, true)!
    for (const direction of ['left', 'right'] as const) {
      const other = streetRows({ ...copy, neighbour: 'a', direction, parity: 'left' }, rows, nextId)
      expect(other.map(r => r.depthM)).toEqual([.801, 1.205])
      const [left, right] = direction === 'left' ? [other, rows] : [rows, other]
      expect(across(left[1])).toBeCloseTo(across(right[0]) + right[0].depthM, 6)
      expect(rowConflicts([...rows, ...other]).size).toBe(0)
    }
    expect(() => streetRows({ ...draft, evenDepth: '0' }, [], nextId)).toThrow('глубину чётных')
    expect(() => streetRows({ ...draft, depth: '1.0001' }, [], nextId)).toThrow('глубину нечётных')
  }
})

test('edits separate rack depths and restores them from IndexedDB and JSON v4', async ({ page }, testInfo) => {
  await openUserFloor(page)
  await page.getByRole('button', { name: 'Улица', exact: true }).click()
  const toggle = page.getByLabel('Разные глубины стеллажей')
  const odd = page.getByLabel('Глубина нечётных стеллажей, м')
  const even = page.getByLabel('Глубина чётных стеллажей, м')
  for (const mode of ['even', 'odd', 'continuous']) {
    await page.getByLabel('Тип улицы').selectOption(mode)
    await expect(toggle).toHaveCount(0)
  }
  await page.getByLabel('Тип улицы').selectOption('both')
  await page.getByLabel('Глубина секции, м').fill('0,805')
  await toggle.check()
  await expect(even).toHaveValue('0,805')
  await even.fill('1,403')
  await page.getByLabel('Проход внутри улицы, м').fill('3,001')
  for (const [width, height] of [[1440,900], [1920,1080], [2560,1440]]) {
    await page.setViewportSize({ width, height })
    await page.screenshot({ path: testInfo.outputPath('depth-' + width + '.png') })
  }
  await page.getByRole('button', { name: 'Добавить улицу' }).click()
  await savePlan(page)
  await page.reload()
  await page.getByRole('button', { name: 'К редактированию' }).click()
  await page.getByRole('button', { name: 'Улица 1 · нижняя подпись' }).click()
  await page.getByRole('button', { name: 'Изменить улицу' }).click()
  await expect(toggle).toBeChecked()
  await expect(odd).toHaveValue('0,805')
  await expect(even).toHaveValue('1,403')
  await toggle.uncheck()
  await expect(page.getByLabel('Глубина секции, м')).toHaveValue('0,805')
  await toggle.check()
  await even.fill('1,307')
  await page.getByLabel('Нечётные номера').selectOption('right')
  await page.getByRole('button', { name: 'Применить изменения улицы' }).click()
  await savePlan(page)
  const exported = await projectFileFromUI(page)
  const { parseProjectFile } = await import('../src/projects')
  const layout = parseProjectFile(JSON.stringify(exported)).blocks[0].floors[0].layout
  if (layout.kind !== 'geometry') throw Error('Ожидался пользовательский план')
  const rows = layout.rows
  expect(rows.map(row => [row.street?.odd, row.depthM])).toEqual([[false, 1.307], [true, .805]])
})
