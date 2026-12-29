export type FloorLayout = { kind: 'empty' | 'demo'; origin: { xM: number; yM: number } }
export type Floor = { id: string; name: string; lengthM: number; widthM: number; layout: FloorLayout }
export type Block = { id: string; name: string; floors: Floor[] }
export type Warehouse = { id: string; code: string; name: string; updatedAt: string; blocks: Block[]; lastFloorId?: string }
export type Workspace = { version: 2; warehouses: Warehouse[]; activeFloorId?: string }

export const defaultDimensions = { lengthM: 48, widthM: 25.8 }
export const validDimension = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0.001 && value <= 1_000_000 && Math.round(value * 1000) / 1000 === value

export function createFloor(name: string, dimensions = defaultDimensions): Floor {
  return { id: newId(), name, ...dimensions, layout: { kind: 'empty', origin: { xM: 0, yM: 0 } } }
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
      layout: { kind: 'demo', origin: { xM: 0, yM: 0 } },
    }
    return {
      id: slug, code, name, updatedAt: new Date().toISOString(), lastFloorId: floor.id,
      blocks: [{ id: slug + '-block', name: 'Блок А', floors: [floor] }],
    }
  })
  return { version: 2, warehouses, activeFloorId: 'north-floor' }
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
  return floor.lengthM * floor.widthM
}

export const formatMetres = (value: number, useGrouping = true) =>
  value.toLocaleString('ru', { useGrouping, maximumFractionDigits: 3 })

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

export const projectFile = (warehouse: Warehouse) => JSON.stringify({ version: 2, warehouse }, null, 2)

export function parseProjectFile(contents: string): Warehouse {
  let payload: Record<string, unknown>
  try { payload = asRecord(JSON.parse(contents)) }
  catch { throw new Error('Выберите корректный файл проекта JSON.') }
  if (payload.version !== 1 && payload.version !== 2) throw new Error('Версия файла проекта не поддерживается.')
  return parseWarehouse(payload.warehouse, payload.version)
}

function fromLegacyMillimetres(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value / 1000 : NaN
}

function parseWarehouse(value: unknown, version: 1 | 2): Warehouse {
  const source = asRecord(value)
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
      const lengthM = version === 1 ? fromLegacyMillimetres(floor.lengthMm) : floor.lengthM
      const widthM = version === 1 ? fromLegacyMillimetres(floor.widthMm) : floor.widthM
      const { kind } = layout
      if (!validDimension(lengthM) || !validDimension(widthM)) throw new Error('У этажа неверные размеры.')
      if (kind !== 'empty' && kind !== 'demo') throw new Error('Неизвестный тип планировки.')
      if (kind === 'demo' && (lengthM !== defaultDimensions.lengthM || widthM !== defaultDimensions.widthM)) {
        throw new Error('Размеры демонстрационной планировки не совпадают с шаблоном.')
      }
      const { xM, yM } = version === 1 ? { xM: origin.xMm, yM: origin.yMm } : origin
      if (xM !== 0 || yM !== 0) throw new Error('Неподдерживаемое начало координат этажа.')
      return {
        id: id(floor.id), name: asText(floor.name, 100), lengthM, widthM,
        layout: { kind, origin: { xM: 0, yM: 0 } },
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

export function migrateWorkspace(value: unknown): Workspace {
  const source = asRecord(value)
  if (source.version !== 1) throw new Error('Неизвестная версия данных для миграции.')
  const warehouses = asList(source.warehouses).map(warehouse => parseWarehouse(warehouse, 1))
  const workspace: Workspace = { version: 2, warehouses }
  if (typeof source.activeFloorId === 'string' && findFloor(warehouses, source.activeFloorId)) {
    workspace.activeFloorId = source.activeFloorId
  }
  return workspace
}
