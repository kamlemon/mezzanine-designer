import type { RackRow, Section } from './geometry'
import type { Block, Floor, Warehouse } from './projects'
import { newId } from './projects'

// A floor and all its rows, sections and placed zones are one atomic document.
// Revisions are local to IndexedDB. An imported backup starts a new lineage.
export function touch(warehouse: Warehouse, block?: Block, floor?: Floor) {
  const revision = newId()
  warehouse.updatedAt = new Date().toISOString()
  warehouse.revision = revision
  if (block) block.revision = revision
  if (floor) floor.revision = revision
}

export function initializeRevisions(w: Warehouse) {
  w.revision ??= newId()
  for (const b of w.blocks) {
    b.revision ??= newId()
    for (const f of b.floors) f.revision ??= newId()
  }
}

export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

export class ConcurrentEdit extends Error {
  constructor(public latest: Floor | Block | Warehouse) {
    super('Данные изменились в другой вкладке.')
  }
}

export function checkVersion(original: Floor | Block | Warehouse, latest: Floor | Block | Warehouse) {
  // Check content too for a tab running a pre-revision client.
  if (!same(original, latest)) throw new ConcurrentEdit(latest)
}

function mergeFields<T extends object>(before: T, local: T, current: T): T {
  const merged = { ...current }
  for (const key of new Set([...Object.keys(before), ...Object.keys(local)]) as Set<keyof T>) {
    if (same(before[key], local[key])) continue
    if (!same(before[key], current[key]) && !same(local[key], current[key])) {
      throw Error('Одно поле изменено с обеих сторон. Загрузите актуальную версию и внесите правку вручную.')
    }
    if (Object.hasOwn(local, key)) merged[key] = local[key]
    else delete merged[key]
  }
  return merged
}

// Apply a local delta by identity, never by position in a potentially reordered array.
function replay<T extends { id: string }>(base: T[], local: T[], current: T[], merge: (a:T,b:T,c:T)=>T): T[] {
  const original = new Map(base.map(v=>[v.id,v]))
  const edits = new Map(local.map(v=>[v.id,v]))
  const result: T[] = []
  for (const item of current) {
    const old = original.get(item.id)
    const changed = edits.get(item.id)
    edits.delete(item.id)
    if (!old) {
      if (changed) throw Error('Повторяется идентификатор нового объекта.')
      result.push(item)
    } else if (!changed) {
      if (!same(old,item)) throw Error('Удаляемый объект уже изменён. Проверьте актуальную версию.')
    } else result.push(same(old,changed) ? item : merge(old,changed,item))
  }
  for (const item of edits.values()) {
    const old = original.get(item.id)
    if (!old) result.push(item)
    else if (!same(old,item)) throw Error('Объект удалён в другой вкладке. Его нельзя восстановить поверх новой версии.')
  }
  return result
}

export function replayRows(base: RackRow[], local: RackRow[], current: RackRow[]) {
  return replay(base, local, current, (a,b,c) => {
    const {sections: initial, street: oldStreet, ...old} = a
    const {sections: edits, street: newStreet, ...wanted} = b
    const {sections: latest, street, ...now} = c
    const row: RackRow = { ...mergeFields(old, wanted, now), sections: replay<Section>(initial, edits, latest, mergeFields) }
    if (street && oldStreet && newStreet) row.street = mergeFields(oldStreet,newStreet,street)
    return row
  })
}
