import { isZoneColor } from './zone-color'
import { zoneIcons } from './zone-icons'
import { asStreets, groupStreets, isMillimetre, rowPoint, maxSectionsPerRow, rowLength, rowWithin, validDimension, streetLimit, streetNumber, rowConflicts } from './geometry'
import type { RackRow } from './geometry'
import type { Floor, Warehouse, Workspace } from './projects'

export function migrateLegacyRows(rows: RackRow[], reserved?: Set<string>) {
  return asStreets(rows, reserved)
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

export const defaultDimensions = { lengthM: 48, widthM: 25.8 }
export const maxProjectBytes = 32 * 1024 * 1024

export function checkProjectSize(bytes: number) {
  if (bytes > maxProjectBytes) throw new Error('Файл проекта превышает 32 МиБ. Обмен таким файлом невозможен.')
}

export function projectFile(warehouse: Warehouse) {
  const contents = JSON.stringify({ version: 4, warehouse }, (key, value) => key === 'revision' ? undefined : value)
  // Validate the actual serialized representation before offering a backup.
  parseProjectFile(contents)
  return contents
}

export function parseProjectFile(contents: string): Warehouse {
  checkProjectSize(new Blob([contents]).size)
  let payload: Record<string, unknown>
  try { payload = asRecord(JSON.parse(contents)) }
  catch { throw new Error('Выберите корректный файл проекта JSON.') }
  if (payload.version !== 1 && payload.version !== 2 && payload.version !== 3 && payload.version !== 4) throw new Error('version — Версия файла проекта не поддерживается.')
  return validateWarehouse(payload.warehouse, payload.version)
}

function fromLegacyMillimetres(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value / 1000 : NaN
}

export function validateWarehouse(value: unknown, version: 1 | 2 | 3 | 4 = 4): Warehouse {
  let path = 'warehouse'
  try {
    return decodeWarehouse(value, version, field => { path = field })
  } catch (error) {
    throw new Error(path + ' — ' + (error instanceof Error ? error.message : 'Повреждённые данные.'))
  }
}

function decodeWarehouse(value: unknown, version: 1 | 2 | 3 | 4, at: (field: string) => void): Warehouse {
  const source = asRecord(value)
  // Reserve even ids in later floors before synthesizing legacy street ids.
  const legacyIds = new Set<string>()
  if (version === 3) {
    const pending: unknown[] = [source]
    while (pending.length) {
      const item = pending.pop()
      if (!item || typeof item !== 'object') continue
      for (const [k,v] of Object.entries(item)) {
        if (k === 'id' && typeof v === 'string') legacyIds.add(v.trim())
        else if (v && typeof v === 'object') pending.push(v)
      }
    }
  }
  const ids = new Set<string>()
  function id(value: unknown) {
    const text = asText(value, 96)
    if (!/^[\w-]+$/.test(text) || ids.has(text)) throw new Error('В файле повторяется или повреждён идентификатор объекта.')
    ids.add(text)
    return text
  }
  at('warehouse.id')
  const warehouseId = id(source.id)
  at('warehouse.blocks')
  const blocks = asList(source.blocks).map((value, bi) => {
    const bp = 'warehouse.blocks[' + bi + ']'
    at(bp + '.id')
    const block = asRecord(value)
    const blockId = id(block.id)
    at(bp + '.floors')
    const floors = asList(block.floors).map((value, fi) => {
      const fp = bp + '.floors[' + fi + ']'
      at(fp + '.layout')
      const floor = asRecord(value)
      const layout = asRecord(floor.layout)
      at(fp + '.layout.origin')
      const origin = asRecord(layout.origin)
      const lengthM = version === 1 ? fromLegacyMillimetres(floor.lengthMm) : floor.lengthM
      const widthM = version === 1 ? fromLegacyMillimetres(floor.widthMm) : floor.widthM
      const { kind } = layout
      at(fp + (!validDimension(lengthM) ? '.lengthM' : '.widthM'))
      if (!validDimension(lengthM) || !validDimension(widthM)) throw new Error('У этажа неверные размеры.')
      at(fp + '.layout.kind')
      if (kind !== 'demo' && (version >= 3 ? kind !== 'geometry' : kind !== 'empty')) throw new Error('Неизвестный тип планировки.')
      if (kind === 'demo' && (lengthM !== defaultDimensions.lengthM || widthM !== defaultDimensions.widthM)) {
        throw new Error('Размеры демонстрационной планировки не совпадают с шаблоном.')
      }
      const { xM, yM } = version === 1 ? { xM: origin.xMm, yM: origin.yMm } : origin
      at(fp + '.layout.origin')
      if (xM !== 0 || yM !== 0) throw new Error('Неподдерживаемое начало координат этажа.')
      at(fp + '.id')
      const floorId = id(floor.id)
      const floorOrigin = { xM: 0, yM: 0 }
      const rp = fp + '.layout.rows'
      at(rp)
      const paths = new Map<string, string>()
      const raw = kind !== 'geometry' ? [] : asList(layout.rows).map((value, ri) => {
        const path = rp + '[' + ri + ']'
        at(path)
        const row = asRecord(value)
        const { xM, yM, depthM, angle } = row
        at(path + (!isMillimetre(xM) ? '.xM' : !isMillimetre(yM) ? '.yM' : !validDimension(depthM) ? '.depthM' : '.angle'))
        if (!isMillimetre(xM) || !isMillimetre(yM) || !validDimension(depthM) ||
          !isMillimetre(angle) || angle < 0 || angle >= 360) throw new Error('Некорректная геометрия объекта.')
        at(path + '.id')
        const rowId = id(row.id)
        paths.set(rowId, path)
        at(path + '.sections')
        const items = asList(row.sections)
        if (!items.length || items.length > maxSectionsPerRow) throw new Error('Недопустимое количество секций на стороне улицы.')
        const sections = items.map((value, si) => {
          const sp = path + '.sections[' + si + ']'
          at(sp + '.lengthM')
          const section = asRecord(value)
          if (!validDimension(section.lengthM)) throw new Error('У секции неверная длина.')
          at(sp + '.removed')
          if (section.removed !== undefined && section.removed !== true) throw new Error('Некорректное состояние секции.')
          at(sp + '.depthM')
          if (section.depthM !== undefined && !validDimension(section.depthM)) throw new Error('У секции неверная глубина.')
          at(sp + '.id')
          return { ...(validDimension(section.depthM) && { depthM: section.depthM }), id: id(section.id), lengthM: section.lengthM, ...(section.removed === true ? { removed: true as const } : {}) }
        })
        at(path + '.name')
        const result: RackRow = { id: rowId, name: asText(row.name, 100), xM, yM, depthM, angle, sections }
        at(path + '.zoneIcon')
        if (row.zoneIcon !== undefined) {
          const icon = asText(row.zoneIcon, 60)
          if (!Object.hasOwn(zoneIcons, icon) || row.street || sections.length !== 1 || sections[0].removed || sections[0].depthM || angle !== 0) throw new Error('Некорректная зона.')
          result.zoneIcon = icon
        }
        if (row.zoneColor !== undefined) {
          at(path + '.zoneColor')
          if (!result.zoneIcon || !isZoneColor(row.zoneColor)) throw Error('Некорректный RGB-цвет зоны.')
          result.zoneColor = row.zoneColor.toLowerCase()
        }
        at(path + '.reverse')
        if (row.reverse === true) result.reverse = true
        else if (row.reverse !== undefined) throw new Error('Неизвестный порядок нумерации.')
        at(path + '.parity')
        if (row.parity === 'odd' || row.parity === 'even') result.parity = row.parity
        else if (row.parity !== undefined) throw new Error('Неизвестный тип нумерации.')
        at(path + '.street')
        if (row.street !== undefined) {
          const street = asRecord(row.street)
          at(path + '.street.mode')
          const { side, odd, gapM, betweenM, mode } = street
          if (mode !== undefined && mode !== 'odd' && mode !== 'even' && mode !== 'continuous') throw new Error('Неизвестный тип улицы.')
          at(path + '.street')
          if ((side !== 'left' && side !== 'right') || typeof odd !== 'boolean' || !(mode ? gapM === 0 : validDimension(gapM)) ||
            !isMillimetre(betweenM) || betweenM < 0 || betweenM > 1_000_000) throw new Error('У улицы неверные параметры.')
          result.street = { mode, id: asText(street.id, 96), name: asText(street.name, 100), side, odd, gapM: Number(gapM), betweenM }
        }
        at(path + '.sections')
        if (!validDimension(rowLength(result)) || !rowWithin(result, lengthM, widthM)) throw new Error('Объект выходит за границы этажа.')
        at(path + '.street')
        if (version === 4 && !result.street && !result.zoneIcon) throw Error('Нет описания улицы или операционной зоны.')
        return result
      })
      if (kind !== 'geometry' && layout.rows !== undefined) throw Error('Недопустимые ряды для этого типа планировки.')
      const rows = version === 3 ? migrateLegacyRows(raw, legacyIds) : raw
      const numbers = new Set<number>()
      for (const [streetId, pair] of groupStreets(rows)) {
        const [a, b] = pair
        const path = paths.get(a.id)!
        at(path + '.street.id')
        id(streetId)
        if (version === 3) legacyIds.add(streetId)
        const street = a.street!
        at(path + '.street.name')
        const number = streetNumber(street.name)
        if (!/^Улица [0-9]{1,6}$/.test(street.name) || number === undefined) throw Error('Нужен номер улицы от 0 до 999999.')
        if (numbers.has(number)) throw Error('Номер улицы ' + number + ' повторяется на этаже.')
        numbers.add(number)
        at(path + '.sections')
        if (pair.reduce((n,r) => n + r.sections.length,0) > streetLimit(street.mode ?? 'both')) throw Error('Последний номер стеллажа превышает 999.')
        at(path + '.street')
        if (a.street?.mode && pair.length === 1 && a.street.side === 'left' && a.street.odd === (a.street.mode === 'odd')) continue
        if (a.street?.mode || b?.street?.mode || pair.length !== 2 || !a.street || !b.street || a.street.side === b.street.side || a.street.odd === b.street.odd ||
          a.angle !== b.angle || a.street.name !== b.street.name || a.street.gapM !== b.street.gapM || a.street.betweenM !== b.street.betweenM) {
          throw new Error('Улица должна содержать две согласованные стороны.')
        }
        at(paths.get(b.id) + '.reverse')
        if (a.angle !== 0 && a.angle !== 90) {
          at(path + '.angle')
          throw Error('Для парных улиц допустимы только 0° и 90°.')
        }
        if (a.reverse !== b.reverse) throw Error('Направления нумерации сторон различаются.')
        at(path + '.sections')
        const excess = (a.sections.length - b.sections.length) * (a.street.odd ? 1 : -1)
        if (excess !== 0 && excess !== 1) throw Error('Число нечётных мест должно совпадать с числом чётных или быть на одно больше.')
        at(path + '.street.gapM')
        const left = a.street.side === 'left' ? a : b
        const right = left === a ? b : a
        const opposite = rowPoint(left, 0, -(left.street!.gapM + right.depthM))
        if (Math.abs(opposite.x - right.xM) > 1e-8 || Math.abs(opposite.y - right.yM) > 1e-8) {
          throw new Error('Стороны улицы должны располагаться напротив друг друга.')
        }
      }
      const conflict = rowConflicts(rows, true).values().next().value
      if (conflict) {
        at(paths.get(conflict)!)
        throw Error('Обнаружено пересечение объектов. Исправьте их положение.')
      }
      at(fp + '.name')
      return {
        id: floorId, name: asText(floor.name, 100), lengthM, widthM,
        layout: kind === 'demo' ? { kind, origin: floorOrigin } : { kind: 'geometry', origin: floorOrigin, rows },
      } satisfies Floor
    })
    at(bp + '.name')
    return { id: blockId, name: asText(block.name, 100), floors }
  })
  at('warehouse.code')
  const code = asText(source.code, 32)
  if (!/^[\w-]+$/.test(code)) throw new Error('В файле неверный код склада.')
  at('warehouse.updatedAt')
  const date = asText(source.updatedAt, 64)
  if (!Number.isFinite(Date.parse(date))) throw new Error('В файле неверная дата изменения.')
  at('warehouse.name')
  const warehouse: Warehouse = { id: warehouseId, code, name: asText(source.name, 100), updatedAt: date, blocks }
  at('warehouse.lastFloorId')
  if (source.lastFloorId !== undefined) {
    const lastFloor = asText(source.lastFloorId, 96)
    if (!warehouse.blocks.flatMap(block => block.floors).some(floor => floor.id === lastFloor)) throw new Error('В файле нарушена ссылка на последний этаж.')
    warehouse.lastFloorId = lastFloor
  }
  return warehouse
}

export function migrateWorkspace(value: unknown): Workspace {
  const source = asRecord(value)
  if (source.version !== 1 && source.version !== 2) throw new Error('Неизвестная версия данных для миграции.')
  const version = source.version
  const warehouses = asList(source.warehouses).map(warehouse => validateWarehouse(warehouse, version))
  const workspace: Workspace = { version: 3, warehouses }
  if (typeof source.activeFloorId === 'string' && warehouses.some(w => w.blocks.some(b => b.floors.some(f => f.id === source.activeFloorId)))) {
    workspace.activeFloorId = source.activeFloorId
  }
  return workspace
}
