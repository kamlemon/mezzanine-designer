export type FloorLayout = { kind: 'empty' | 'demo'; origin: { xMm: number; yMm: number } }
export type Floor = { id: string; name: string; lengthMm: number; widthMm: number; layout: FloorLayout }
export type Block = { id: string; name: string; floors: Floor[] }
export type Warehouse = { id: string; code: string; name: string; updatedAt: string; blocks: Block[]; lastFloorId?: string }
export type Workspace = { version: 1; warehouses: Warehouse[]; activeFloorId?: string }

export const defaultDimensions = { lengthMm: 48000, widthMm: 25800 }
export const validDimension = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 1_000_000_000

export function createFloor(name: string, dimensions = defaultDimensions): Floor {
  return { id: newId(), name, ...dimensions, layout: { kind: 'empty', origin: { xMm: 0, yMm: 0 } } }
}

export function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function seedWorkspace(): Workspace {
  const warehouses = [
    { slug: 'north', code: 'LC-NORTH', name: 'Логистический центр Север' },
    { slug: 'east', code: 'WH-EAST', name: 'Складской комплекс Восток' },
  ].map(({ slug, code, name }) => {
    const floor: Floor = {
      id: slug + '-floor',
      name: 'Этаж 01',
      ...defaultDimensions,
      layout: { kind: 'demo', origin: { xMm: 0, yMm: 0 } },
    }
    return {
      id: slug, code, name, updatedAt: new Date().toISOString(), lastFloorId: floor.id,
      blocks: [{ id: slug + '-block', name: 'Блок А', floors: [floor] }],
    }
  })
  return { version: 1, warehouses, activeFloorId: 'north-floor' }
}

export function findFloor(warehouses: Warehouse[], floorId?: string) {
  for (const warehouse of warehouses) {
    for (const block of warehouse.blocks) {
      const floor = block.floors.find(candidate => candidate.id === floorId)
      if (floor) return { warehouse, block, floor }
    }
  }
}

export function floorsOf(warehouse: Warehouse) {
  return warehouse.blocks.flatMap(block => block.floors)
}

export function areaM2(floor: Floor) {
  return floor.lengthMm / 1000 * (floor.widthMm / 1000)
}

const asRecord = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('В файле нарушена структура проекта.')
  return value as Record<string, unknown>
}
const asList = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('В файле нарушена структура проекта.')
  return value
}
function asText(value: unknown, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) throw new Error('В файле неверное имя или идентификатор.')
  return value.trim()
}

export const projectFile = (warehouse: Warehouse) => JSON.stringify({ version: 1, warehouse }, null, 2)

export function parseProjectFile(contents: string): Warehouse {
  let payload: Record<string, unknown>
  try { payload = asRecord(JSON.parse(contents)) }
  catch { throw new Error('Выберите корректный файл проекта JSON.') }
  if (payload.version !== 1) throw new Error('Версия файла проекта не поддерживается.')
  const source = asRecord(payload.warehouse)
  const ids = new Set<string>()
  function id(value: unknown) {
    const text = asText(value, 96)
    if (!/^[\w-]+$/.test(text) || ids.has(text)) throw new Error('В файле повторяется или повреждён идентификатор объекта.')
    ids.add(text)
    return text
  }
  const warehouseId = id(source.id)
  const blocks = asList(source.blocks).map(value => {
    const block = asRecord(value)
    const blockId = id(block.id)
    const floors = asList(block.floors).map(value => {
      const floor = asRecord(value)
      const layout = asRecord(floor.layout)
      const origin = asRecord(layout.origin)
      const { lengthMm, widthMm } = floor
      const { kind } = layout
      if (!validDimension(lengthMm) || !validDimension(widthMm)) throw new Error('У этажа неверные размеры.')
      if (kind !== 'empty' && kind !== 'demo') throw new Error('Неизвестный тип планировки.')
      if (kind === 'demo' && (lengthMm !== defaultDimensions.lengthMm || widthMm !== defaultDimensions.widthMm)) {
        throw new Error('Размеры демонстрационной планировки не совпадают с шаблоном.')
      }
      if (origin.xMm !== 0 || origin.yMm !== 0) throw new Error('Неподдерживаемое начало координат этажа.')
      return {
        id: id(floor.id), name: asText(floor.name, 100), lengthMm, widthMm,
        layout: { kind, origin: { xMm: 0, yMm: 0 } },
      } satisfies Floor
    })
    return { id: blockId, name: asText(block.name, 100), floors }
  })
  const code = asText(source.code, 32)
  if (!/^[\w-]+$/.test(code)) throw new Error('В файле неверный код склада.')
  const date = asText(source.updatedAt, 64)
  if (!Number.isFinite(Date.parse(date))) throw new Error('В файле неверная дата изменения.')
  const warehouse: Warehouse = { id: warehouseId, code, name: asText(source.name, 100), updatedAt: date, blocks }
  if (source.lastFloorId !== undefined) {
    const lastFloor = asText(source.lastFloorId, 96)
    if (!floorsOf(warehouse).some(floor => floor.id === lastFloor)) throw new Error('В файле нарушена ссылка на последний этаж.')
    warehouse.lastFloorId = lastFloor
  }
  return warehouse
}
