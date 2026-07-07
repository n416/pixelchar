// IndexedDB による永続化 (画像dataURLは大きいので localStorage ではなくこちらを使う)
import type { ActionAnim, Character } from '../types'

const DB_NAME = 'pixelchar'
const DB_VERSION = 1

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('characters')) {
        db.createObjectStore('characters', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('animations')) {
        const store = db.createObjectStore('animations', { keyPath: 'id' })
        store.createIndex('characterId', 'characterId')
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function getAllCharacters(): Promise<Character[]> {
  const db = await openDb()
  const chars = await reqResult(
    db.transaction('characters').objectStore('characters').getAll() as IDBRequest<Character[]>,
  )
  db.close()
  return chars.sort((a, b) => b.createdAt - a.createdAt)
}

export async function putCharacter(c: Character): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('characters', 'readwrite')
  tx.objectStore('characters').put(c)
  await txDone(tx)
  db.close()
}

export async function deleteCharacter(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['characters', 'animations'], 'readwrite')
  tx.objectStore('characters').delete(id)
  // 紐づくアニメーションも削除
  const index = tx.objectStore('animations').index('characterId')
  const keys = await reqResult(index.getAllKeys(id))
  for (const key of keys) tx.objectStore('animations').delete(key)
  await txDone(tx)
  db.close()
}

export async function getAnimations(characterId: string): Promise<ActionAnim[]> {
  const db = await openDb()
  const anims = await reqResult(
    db
      .transaction('animations')
      .objectStore('animations')
      .index('characterId')
      .getAll(characterId) as IDBRequest<ActionAnim[]>,
  )
  db.close()
  return anims.sort((a, b) => a.createdAt - b.createdAt)
}

export async function putAnimation(a: ActionAnim): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('animations', 'readwrite')
  tx.objectStore('animations').put(a)
  await txDone(tx)
  db.close()
}

export async function deleteAnimation(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('animations', 'readwrite')
  tx.objectStore('animations').delete(id)
  await txDone(tx)
  db.close()
}
