import { initializeRevisions } from './concurrency'
import { migrateWorkspace, seedWorkspace } from './projects'
import type { Workspace } from './projects'

let connection: Promise<IDBDatabase> | undefined
const storeName = 'workspace'
const key = 'catalog'
const changes = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('mezzanine-workspace-v3') : undefined

function openDatabase() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    let migrationError: Error | undefined
    const request = indexedDB.open('mezzanine-designer', 3)
    request.onupgradeneeded = event => {
      if (event.oldVersion === 0) {
        const seeded = seedWorkspace()
        seeded.warehouses.forEach(initializeRevisions)
        request.result.createObjectStore(storeName).add(seeded, key)
        return
      }
      const transaction = request.transaction!
      const store = transaction.objectStore(storeName)
      const read = store.get(key)
      read.onsuccess = () => {
        try {
          const migrated = migrateWorkspace(read.result)
          migrated.warehouses.forEach(initializeRevisions)
          store.put(migrated, key)
        } catch {
          migrationError = new Error('Не удалось обновить хранилище. Исходные данные сохранены.')
          transaction.abort()
        }
      }
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); connection = undefined }
      resolve(db)
    }
    request.onerror = () => reject(migrationError ?? new Error('Не удалось открыть хранилище проектов.'))
    request.onblocked = () => reject(new Error('Закройте другие вкладки приложения и попробуйте снова.'))
  }).catch((error: unknown) => { connection = undefined; throw error })
  return connection
}

export type WorkspaceChange = (current: Workspace) => Workspace

async function runTransaction(change?: WorkspaceChange): Promise<Workspace> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, change ? 'readwrite' : 'readonly')
    const store = transaction.objectStore(storeName)
    const request = store.get(key)
    let result: Workspace
    let failure: unknown
    request.onsuccess = () => {
      try {
        const current = request.result as Workspace | undefined
        if (current?.version !== 3) throw new Error('Версия хранилища проектов не поддерживается.')
        result = change ? change(current) : current
        if (change) {
          result.warehouses.forEach(initializeRevisions)
          store.put(result, key)
        }
      } catch (error) {
        failure = error
        transaction.abort()
      }
    }
    transaction.onabort = () => reject(failure ?? new Error('Не удалось сохранить проекты. Проверьте доступное место и настройки браузера.'))
    transaction.oncomplete = () => {
      resolve(result)
      if (change) changes?.postMessage(null)
    }
  })
}

export const readWorkspace = () => runTransaction()
export const updateWorkspace = (change: WorkspaceChange) => runTransaction(change)

export function subscribeWorkspace(listener: () => void) {
  changes?.addEventListener('message', listener)
  return () => changes?.removeEventListener('message', listener)
}
