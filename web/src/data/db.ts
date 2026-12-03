import type { Exercise, Meal, WeightEntry } from '../domain/types'

/**
 * Penyimpanan lokal di perangkat (IndexedDB). Semua data — catatan, foto, berat, profil, API key —
 * hanya ada di HP ini; tidak ada server.
 */
const DB_NAME = 'haw-diet'
const VERSION = 1

export interface PendingAnalysis {
  id: number
  photoId: string
  mealType: string
  eatenAt: number
  hint?: string | null
  attempts: number
  lastError?: string | null
  createdAt: number
}

type StoreName = 'meals' | 'photos' | 'weights' | 'exercises' | 'pending' | 'kv'

let dbPromise: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('meals')) db.createObjectStore('meals', { keyPath: 'id', autoIncrement: true }).createIndex('eatenAt', 'eatenAt')
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos')
      if (!db.objectStoreNames.contains('weights')) db.createObjectStore('weights', { keyPath: 'id', autoIncrement: true }).createIndex('epochDay', 'epochDay')
      if (!db.objectStoreNames.contains('exercises')) db.createObjectStore('exercises', { keyPath: 'id', autoIncrement: true }).createIndex('epochDay', 'epochDay')
      if (!db.objectStoreNames.contains('pending')) db.createObjectStore('pending', { keyPath: 'id', autoIncrement: true })
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function store(name: StoreName, mode: IDBTransactionMode = 'readonly') {
  return (await open()).transaction(name, mode).objectStore(name)
}

// Pemberitahuan perubahan agar layar yang terbuka ikut memperbarui diri.
const listeners = new Set<() => void>()
export function onChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const changed = () => listeners.forEach((l) => l())

// ── Catatan makan ───────────────────────────────────────────────────────────
export async function allMeals(): Promise<Meal[]> {
  return wrap((await store('meals')).index('eatenAt').getAll()) as Promise<Meal[]>
}
export async function mealsBetween(start: number, end: number): Promise<Meal[]> {
  return wrap((await store('meals')).index('eatenAt').getAll(IDBKeyRange.bound(start, end, false, true))) as Promise<Meal[]>
}
export async function getMeal(id: number): Promise<Meal | undefined> {
  return wrap((await store('meals')).get(id)) as Promise<Meal | undefined>
}
export async function saveMeal(meal: Omit<Meal, 'id'> & { id?: number }): Promise<number> {
  const now = Date.now()
  const record: Record<string, unknown> = { ...meal, updatedAt: now, createdAt: meal.createdAt || now }
  if (!record.id) delete record.id
  const id = (await wrap((await store('meals', 'readwrite')).put(record))) as number
  changed()
  return id
}
export async function deleteMeal(id: number, keepPhoto = false): Promise<Meal | undefined> {
  const meal = await getMeal(id)
  await wrap((await store('meals', 'readwrite')).delete(id))
  if (meal?.photoId && !keepPhoto) await deletePhoto(meal.photoId)
  changed()
  return meal
}

// ── Foto ────────────────────────────────────────────────────────────────────
export async function putPhoto(blob: Blob, id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`): Promise<string> {
  await wrap((await store('photos', 'readwrite')).put(blob, id))
  return id
}
export async function getPhoto(id: string): Promise<Blob | undefined> {
  return wrap((await store('photos')).get(id)) as Promise<Blob | undefined>
}
export async function deletePhoto(id: string) {
  await wrap((await store('photos', 'readwrite')).delete(id))
}

// ── Berat & olahraga ────────────────────────────────────────────────────────
export async function allWeights(): Promise<WeightEntry[]> {
  return wrap((await store('weights')).index('epochDay').getAll()) as Promise<WeightEntry[]>
}
/** Satu catatan per hari: menimpa catatan di hari yang sama. */
export async function logWeight(epochDay: number, weightKg: number, note?: string | null) {
  const existing = (await allWeights()).find((w) => w.epochDay === epochDay)
  const rec: Record<string, unknown> = { epochDay, weightKg, note: note ?? null }
  if (existing) rec.id = existing.id
  await wrap((await store('weights', 'readwrite')).put(rec))
  changed()
}
export async function deleteWeight(id: number) {
  await wrap((await store('weights', 'readwrite')).delete(id))
  changed()
}
export async function allExercises(): Promise<Exercise[]> {
  return wrap((await store('exercises')).index('epochDay').getAll()) as Promise<Exercise[]>
}
export async function saveExercise(e: Omit<Exercise, 'id'> & { id?: number }) {
  const rec: Record<string, unknown> = { ...e }
  if (!rec.id) delete rec.id
  await wrap((await store('exercises', 'readwrite')).put(rec))
  changed()
}
export async function deleteExercise(id: number) {
  await wrap((await store('exercises', 'readwrite')).delete(id))
  changed()
}

// ── Antrian analisa (tanpa internet / AI sibuk) ─────────────────────────────
export async function allPending(): Promise<PendingAnalysis[]> {
  return wrap((await store('pending')).getAll()) as Promise<PendingAnalysis[]>
}
export async function addPending(p: Omit<PendingAnalysis, 'id'>): Promise<number> {
  const id = (await wrap((await store('pending', 'readwrite')).add(p))) as number
  changed()
  return id
}
export async function updatePending(p: PendingAnalysis) {
  await wrap((await store('pending', 'readwrite')).put(p))
  changed()
}
export async function removePending(id: number) {
  await wrap((await store('pending', 'readwrite')).delete(id))
  changed()
}

// ── Nilai sederhana (profil, pengaturan, API key) ───────────────────────────
export async function kvGet<T>(key: string): Promise<T | undefined> {
  return wrap((await store('kv')).get(key)) as Promise<T | undefined>
}
export async function kvSet<T>(key: string, value: T) {
  await wrap((await store('kv', 'readwrite')).put(value, key))
  changed()
}
export async function kvDelete(key: string) {
  await wrap((await store('kv', 'readwrite')).delete(key))
  changed()
}

/** Menghapus semua catatan (dipakai saat memulihkan cadangan "ganti semua"). */
export async function clearRecords() {
  const db = await open()
  const tx = db.transaction(['meals', 'photos', 'weights', 'exercises', 'pending'], 'readwrite')
  for (const n of ['meals', 'photos', 'weights', 'exercises', 'pending'] as const) tx.objectStore(n).clear()
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  changed()
}

/** Minta browser tidak menghapus data saat penyimpanan menipis (penting di iOS). */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}
