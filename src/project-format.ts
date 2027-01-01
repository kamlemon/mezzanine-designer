import type { Warehouse } from './projects'

export const maxProjectBytes = 32 * 1024 * 1024

export function serializeProject(warehouse: Warehouse) {
  return JSON.stringify({ version: 4, warehouse }, (key, value) => key === 'revision' ? undefined : value)
}

export function projectByteLength(warehouse: Warehouse) {
  return new Blob([serializeProject(warehouse)]).size
}

export function checkProjectSize(bytes: number) {
  if (bytes > maxProjectBytes) throw Error('Файл проекта превышает 32 МиБ. Обмен таким файлом невозможен.')
}

/** Older clients could save more than the export limit. Never trap that data:
 * permit size-reducing edits so a user can reduce an oversized stored project. */
export function checkProjectEditSize(beforeBytes: number, afterBytes: number) {
  if (afterBytes >= beforeBytes) checkProjectSize(afterBytes)
}
