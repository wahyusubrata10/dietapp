import { normalize } from '../domain/text'
import type { Nutrients } from '../domain/types'
import { kvGet, kvSet } from './db'

/** Makanan buatan pengguna, format sama dengan `userFoods` di cadangan Android (nilai per 100 g). */
export interface UserFood {
  id: string
  name: string
  category: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber: number
  servingG: number
}

const KEY = 'userFoods'
let version = 0
/** Berubah setiap kali daftar makanan buatan pengguna berubah (untuk menyegarkan pencocok). */
export const userFoodsVersion = () => version

export const allUserFoods = async (): Promise<UserFood[]> => (await kvGet<UserFood[]>(KEY)) ?? []

async function save(list: UserFood[]) {
  await kvSet(KEY, list)
  version++
}

/** Simpan dari isian manual: nilai porsi → per 100 g. */
export async function addUserFood(name: string, portion: Nutrients, grams: number): Promise<UserFood> {
  const per = 100 / grams
  const r1 = (v: number) => Math.round(v * per * 10) / 10
  const food: UserFood = {
    id: `user_${normalize(name).replace(/ /g, '_')}_${Date.now().toString(36)}`,
    name: name.trim(), category: 'hidangan',
    kcal: r1(portion.calories), protein: r1(portion.protein), carbs: r1(portion.carbs), fat: r1(portion.fat), fiber: r1(portion.fiber),
    servingG: grams,
  }
  const list = await allUserFoods()
  // Nama sama → ganti dengan nilai terbaru.
  await save([...list.filter((f) => normalize(f.name) !== normalize(food.name)), food])
  return food
}

export async function deleteUserFood(id: string) {
  await save((await allUserFoods()).filter((f) => f.id !== id))
}

/** Gabungkan dari cadangan (id sama dilewati). */
export async function mergeUserFoods(incoming: UserFood[]) {
  if (!incoming.length) return 0
  const list = await allUserFoods()
  const ids = new Set(list.map((f) => f.id))
  const add = incoming.filter((f) => f && f.id && f.name && !ids.has(f.id))
  if (add.length) await save([...list, ...add])
  return add.length
}
