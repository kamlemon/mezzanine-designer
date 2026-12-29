import { seedWorkspace } from './projects'
import type { Workspace } from './projects'

let connection: Promise<IDBDatabase> | undefined
const storeName = 'workspace'
const key = 'catalog'
const changes = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('mezzanine-workspace-v1') : undefined

function openDatabase() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('mezzanine-designer', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName).add(seedWorkspace(), key)
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); connection = undefined }
      resolve(db)
    }
    request.onerror = () => reject(new Error('Не удалось открыть хранилище проектов.'))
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
        if (current?.version !== 1) throw new Error('Версия хранилища проектов не поддерживается.')
        result = change ? change(current) : current
        if (change) store.put(result, key)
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
