import { zoneIcons } from './zone-icons'
import { groupStreets, isMillimetre, rowPoint, maxSectionsPerRow, rowLength, rowWithin, validDimension } from './geometry'
import type { RackRow } from './geometry'

export { validDimension } from './geometry'

type Origin = { xM: number; yM: number }
export type FloorLayout = { kind: 'geometry'; origin: Origin; rows: RackRow[] } | { kind: 'demo'; origin: Origin }
export type Floor = { id: string; name: string; lengthM: number; widthM: number; layout: FloorLayout }
export type Block = { id: string; name: string; floors: Floor[] }
export type Warehouse = { id: string; code: string; name: string; updatedAt: string; blocks: Block[]; lastFloorId?: string }
export type ZoneTemplate = { id: string; name: string; icon: string; lengthM: number; widthM: number }
export type Workspace = { library?: { folders: { id: string; name: string }[]; zones: ZoneTemplate[] }; version: 3; warehouses: Warehouse[]; activeFloorId?: string }

export const defaultDimensions = { lengthM: 48, widthM: 25.8 }
export function createFloor(name: string, dimensions = defaultDimensions): Floor {
  return { id: newId(), name, ...dimensions, layout: { kind: 'geometry', origin: { xM: 0, yM: 0 }, rows: [] } }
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
  return { version: 3, warehouses, activeFloorId: 'north-floor' }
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

export const projectFile = (warehouse: Warehouse) => JSON.stringify({ version: 4, warehouse }, null, 2)

export function parseProjectFile(contents: string): Warehouse {
  let payload: Record<string, unknown>
  try { payload = asRecord(JSON.parse(contents)) }
  catch { throw new Error('Выберите корректный файл проекта JSON.') }
  if (payload.version !== 1 && payload.version !== 2 && payload.version !== 3 && payload.version !== 4) throw new Error('Версия файла проекта не поддерживается.')
  return parseWarehouse(payload.warehouse, payload.version)
}

function fromLegacyMillimetres(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value / 1000 : NaN
}

function parseWarehouse(value: unknown, version: 1 | 2 | 3 | 4): Warehouse {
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
      if (kind !== 'demo' && (version >= 3 ? kind !== 'geometry' : kind !== 'empty')) throw new Error('Неизвестный тип планировки.')
      if (kind === 'demo' && (lengthM !== defaultDimensions.lengthM || widthM !== defaultDimensions.widthM)) {
        throw new Error('Размеры демонстрационной планировки не совпадают с шаблоном.')
      }
      const { xM, yM } = version === 1 ? { xM: origin.xMm, yM: origin.yMm } : origin
      if (xM !== 0 || yM !== 0) throw new Error('Неподдерживаемое начало координат этажа.')
      const floorId = id(floor.id)
      const floorOrigin = { xM: 0, yM: 0 }
      const rows = kind !== 'geometry' ? [] : asList(layout.rows).map(value => {
        const row = asRecord(value)
        const { xM, yM, depthM, angle } = row
        if (!isMillimetre(xM) || !isMillimetre(yM) || !validDimension(depthM) ||
          !isMillimetre(angle) || angle < 0 || angle >= 360) throw new Error('Некорректная геометрия объекта.')
        const rowId = id(row.id)
        const items = asList(row.sections)
        if (!items.length || items.length > maxSectionsPerRow) throw new Error('Недопустимое количество секций на стороне улицы.')
        const sections = items.map(value => {
          const section = asRecord(value)
          if (!validDimension(section.lengthM)) throw new Error('У секции неверная длина.')
          if (section.removed !== undefined && section.removed !== true) throw new Error('Некорректное состояние секции.')
          if (section.depthM !== undefined && !validDimension(section.depthM)) throw new Error('У секции неверная глубина.')
          return { ...(validDimension(section.depthM) && { depthM: section.depthM }), id: id(section.id), lengthM: section.lengthM, ...(section.removed === true ? { removed: true as const } : {}) }
        })
        const result: RackRow = { id: rowId, name: asText(row.name, 100), xM, yM, depthM, angle, sections }
        if (row.zoneIcon !== undefined) {
          const icon = asText(row.zoneIcon, 60)
          if (!Object.hasOwn(zoneIcons, icon) || row.street || sections.length !== 1 || sections[0].removed || sections[0].depthM || angle !== 0) throw new Error('Некорректная зона.')
          result.zoneIcon = icon
        }
        if (row.reverse === true) result.reverse = true
        else if (row.reverse !== undefined) throw new Error('Неизвестный порядок нумерации.')
        if (row.parity === 'odd' || row.parity === 'even') result.parity = row.parity
        else if (row.parity !== undefined) throw new Error('Неизвестный тип нумерации.')
        if (row.street !== undefined) {
          const street = asRecord(row.street)
          const { side, odd, gapM, betweenM, mode } = street
          if (mode !== undefined && mode !== 'odd' && mode !== 'even' && mode !== 'continuous') throw new Error('Неизвестный тип улицы.')
          if ((side !== 'left' && side !== 'right') || typeof odd !== 'boolean' || !(mode ? gapM === 0 : validDimension(gapM)) ||
            !isMillimetre(betweenM) || betweenM < 0 || betweenM > 1_000_000) throw new Error('У улицы неверные параметры.')
          result.street = { mode, id: asText(street.id, 96), name: asText(street.name, 100), side, odd, gapM: Number(gapM), betweenM }
        }
        if (!validDimension(rowLength(result)) || !rowWithin(result, lengthM, widthM)) throw new Error('Объект выходит за границы этажа.')
        return result
      })
      for (const [streetId, pair] of groupStreets(rows)) {
        id(streetId)
        const [a, b] = pair
        if (a.street?.mode && pair.length === 1 && a.street.side === 'left' && a.street.odd === (a.street.mode === 'odd')) continue
        if (a.street?.mode || b?.street?.mode || pair.length !== 2 || !a.street || !b.street || a.street.side === b.street.side || a.street.odd === b.street.odd ||
          a.angle !== b.angle || a.street.name !== b.street.name || a.street.gapM !== b.street.gapM || a.street.betweenM !== b.street.betweenM) {
          throw new Error('Улица должна содержать две согласованные стороны.')
        }
        const left = a.street.side === 'left' ? a : b
        const right = left === a ? b : a
        const opposite = rowPoint(left, 0, -(left.street!.gapM + right.depthM))
        if (Math.abs(opposite.x - right.xM) > .0011 || Math.abs(opposite.y - right.yM) > .0011) {
          throw new Error('Стороны улицы должны располагаться напротив друг друга.')
        }
      }
      return {
        id: floorId, name: asText(floor.name, 100), lengthM, widthM,
        layout: kind === 'demo' ? { kind, origin: floorOrigin } : { kind: 'geometry', origin: floorOrigin, rows },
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
  if (source.version !== 1 && source.version !== 2) throw new Error('Неизвестная версия данных для миграции.')
  const version = source.version
  const warehouses = asList(source.warehouses).map(warehouse => parseWarehouse(warehouse, version))
  const workspace: Workspace = { version: 3, warehouses }
  if (typeof source.activeFloorId === 'string' && findFloor(warehouses, source.activeFloorId)) {
    workspace.activeFloorId = source.activeFloorId
  }
  return workspace
}

export function warehouseIds(warehouse: Warehouse) {
  return [warehouse.id, ...warehouse.blocks.flatMap(block => [block.id, ...block.floors.flatMap(floor => [
    floor.id,
    ...(floor.layout.kind === 'geometry' ? floor.layout.rows.flatMap(row => [row.id, ...(row.street && row.street.side === 'left' ? [row.street.id] : []), ...row.sections.map(section => section.id)]) : []),
  ])])]
}
