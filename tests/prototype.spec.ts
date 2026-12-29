import { expect, test } from '@playwright/test'

for (const [width, height] of [[1440, 900], [1920, 1080], [2560, 1440]]) {
  test(`plan and rack render at ${width}×${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready)
    await expect(page.getByRole('heading', { name: 'План мезонина' })).toBeVisible()
    const canvas = page.getByLabel('Технический план мезонина')
    await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => {
      const pixels = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data
      return pixels.some((channel, index) => index % 4 === 3 && channel > 0)
    })).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height)
    await page.screenshot({ path: testInfo.outputPath('plan.png') })
    await page.getByRole('button', { name: 'Стеллаж', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Секционный стеллаж' })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('rack.png') })
    await page.getByRole('button', { name: 'Сверху' }).click()
    await expect(page.getByText('МЗ-2700 / СВЕРХУ')).toBeVisible()
  })
}

test('drawing controls change the canvas and inspector', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const canvas = page.getByLabel('Технический план мезонина')
  const bounds = (await canvas.boundingBox())!
  const scale = Math.min(bounds.width / 960, bounds.height / 640)
  await canvas.click({ position: { x: (bounds.width - 900 * scale) / 2 + 166 * scale, y: (bounds.height - 600 * scale) / 2 + 175 * scale } })
  await expect(page.getByText('Ряд R-01')).toBeVisible()
  await page.getByRole('button', { name: 'Увеличить', exact: true }).click()
  await expect(page.getByText('115%', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Показать целиком' }).click()
  await expect(page.getByText('100%', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Тема чертежа' }).click()
  await expect(canvas).toHaveClass(/light/)
  const layer = page.getByRole('button', { name: 'Стеллажные ряды' })
  await layer.click()
  await expect(layer).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Свернуть навигатор' }).click()
  await expect(layer).toHaveCount(0)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Экспорт PNG' }).click()
  expect((await download).suggestedFilename()).toBe('mezzanine-plan.png')
})

test('project catalog supports list view and a session-only demo project', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#projects')
  await expect(page.getByRole('heading', { name: 'Проекты' })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('projects.png') })
  await page.getByRole('button', { name: 'Таблица' }).click()
  await expect(page.getByLabel('Технический план мезонина')).toHaveCount(0)
  await page.getByRole('button', { name: 'Новый склад' }).click()
  await page.getByLabel('Название склада').fill('Демо-склад')
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await page.getByRole('button', { name: /Демо-склад/ }).click()
  await expect(page.getByRole('heading', { name: 'План мезонина' })).toBeVisible()
})

test('all seven rack levels can be selected in the inspector and front view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#rack')
  await expect(page.getByRole('button', { name: /^Полка [1-7]$/ })).toHaveCount(7)
  const bottomShelf = page.getByRole('button', { name: 'Полка 1', exact: true })
  await bottomShelf.click()
  await expect(bottomShelf).toHaveAttribute('aria-pressed', 'true')

  const canvas = page.getByLabel('Техническая проекция стеллажа')
  const bounds = (await canvas.boundingBox())!
  const scale = Math.min(bounds.width / 960, bounds.height / 640)
  await canvas.click({ position: {
    x: (bounds.width - 900 * scale) / 2 + 649 * scale,
    y: (bounds.height - 600 * scale) / 2 + 125 * scale,
  } })
  await expect(page.getByRole('button', { name: 'Полка 7', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(bottomShelf).toHaveAttribute('aria-pressed', 'false')
})
