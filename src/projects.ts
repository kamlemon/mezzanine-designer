import type { RackRow } from './geometry'

export { validDimension } from './geometry'

type Origin = { xM: number; yM: number }
export type FloorLayout = { kind: 'geometry'; origin: Origin; rows: RackRow[] } | { kind: 'demo'; origin: Origin }
export type Floor = { revision?: string; id: string; name: string; lengthM: number; widthM: number; layout: FloorLayout }
export type Block = { revision?: string; id: string; name: string; floors: Floor[] }
export type Warehouse = { revision?: string; id: string; code: string; name: string; updatedAt: string; blocks: Block[]; lastFloorId?: string }
export type ZoneTemplate = { revision?: string; id: string; name: string; icon: string; color?: string; lengthM: number; widthM: number }
export type Workspace = { library?: { folders: { revision?: string; id: string; name: string }[]; zones: ZoneTemplate[] }; version: 3; warehouses: Warehouse[]; activeFloorId?: string }

import { defaultDimensions } from './project-validation'
export { defaultDimensions, parseProjectFile, projectFile, migrateWorkspace, checkProjectSize } from './project-validation'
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

export function warehouseIds(warehouse: Warehouse) {
  return [warehouse.id, ...warehouse.blocks.flatMap(block => [block.id, ...block.floors.flatMap(floor => [
    floor.id,
    ...(floor.layout.kind === 'geometry' ? floor.layout.rows.flatMap(row => [row.id, ...(row.street && row.street.side === 'left' ? [row.street.id] : []), ...row.sections.map(section => section.id)]) : []),
  ])])]
}
