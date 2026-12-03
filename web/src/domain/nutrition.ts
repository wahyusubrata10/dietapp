import { scaleN, type FoodItem, type FoodReference, type Nutrients, type Sex } from './types'

export const round1 = (v: number) => Math.round(v * 10) / 10

/** Batas Gula-Garam (Permenkes No. 30/2013). */
export const SUGAR_LIMIT_G = 50
export const SODIUM_LIMIT_MG = 2000

/** Gizi untuk [grams] gram dari referensi per 100 g. */
export const fromReference = (ref: FoodReference, grams: number): Nutrients => scaleN(ref.per100g, Math.max(grams, 0) / 100)

/** Bila DB belum punya data gula/natrium/magnesium, pakai angka [fallback] (estimasi AI). */
function withMicronutrients(fromDb: Nutrients, ref: FoodReference, fallback: Nutrients): Nutrients {
  const ss = ref.hasSugarSodium ? fromDb : { ...fromDb, sugar: fallback.sugar, sodium: fallback.sodium }
  return ref.hasMagnesium ? ss : { ...ss, magnesium: fallback.magnesium }
}

/** Ubah gram: sumber DB dihitung dari referensi, selain itu diskalakan proporsional. */
export function rescale(item: FoodItem, newGrams: number, ref: FoodReference | null): FoodItem {
  const grams = Math.max(newGrams, 0)
  const scaled = item.grams > 0 ? scaleN(item.nutrients, grams / item.grams) : item.nutrients
  const n = ref && item.source === 'DB' ? withMicronutrients(fromReference(ref, grams), ref, scaled) : scaled
  return { ...item, grams, nutrients: n }
}

/** Menerapkan referensi DB ke elemen (gram tetap, angka gizi diganti DB). */
export function applyReference(item: FoodItem, ref: FoodReference): FoodItem {
  return {
    ...item,
    nutrients: withMicronutrients(fromReference(ref, item.grams), ref, item.nutrients),
    source: 'DB',
    foodRefId: ref.id,
    category: ref.category,
    aiCalories: item.aiCalories ?? (item.source === 'AI' ? item.nutrients.calories : null),
  }
}

// ── Magnesium (AKG 2019 + perkiraan) ────────────────────────────────────────

export const MAGNESIUM_DEFAULT_TARGET = 350

export function magnesiumTarget(sex: Sex, age: number): number {
  if (sex === 'PRIA') return age < 19 ? 270 : age < 65 ? 360 : 350
  return age < 19 ? 230 : age < 30 ? 330 : age < 65 ? 340 : 320
}

const MG_CATEGORY_BASE: Record<string, number> = {
  karbo: 15, hidangan: 22, gorengan: 25, lauk_nabati: 40, camilan: 25, lauk_hewani: 25, sayur: 22,
  kuah: 12, buah: 15, sambal_saus: 20, minyak_lemak: 1, susu_olahan: 12, minuman: 5,
}

export function estimateMagnesiumPer100g(category: string | null | undefined, kcal: number, fiber: number, protein: number): number {
  if (category === 'minyak_lemak') return protein < 1 ? 0 : 2
  const base = category != null && category in MG_CATEGORY_BASE ? MG_CATEGORY_BASE[category] : 3 + 0.03 * Math.max(kcal, 0)
  return Math.min(base + 5 * Math.max(fiber, 0) + 0.5 * Math.max(protein, 0), 120)
}

export function magnesiumForItem(item: FoodItem, ref: FoodReference | null): number {
  if (item.grams <= 0) return 0
  if (ref && ref.hasMagnesium) return round1((ref.per100g.magnesium * item.grams) / 100)
  const f = 100 / item.grams
  const n = item.nutrients
  const per100 = estimateMagnesiumPer100g(item.category ?? ref?.category, n.calories * f, n.fiber * f, n.protein * f)
  return round1((per100 * item.grams) / 100)
}

export const fillMagnesium = (item: FoodItem, ref: FoodReference | null): FoodItem =>
  item.nutrients.magnesium > 0 ? item : { ...item, nutrients: { ...item.nutrients, magnesium: magnesiumForItem(item, ref) } }

// ── Status hari ─────────────────────────────────────────────────────────────

export type DayStatus = 'KOSONG' | 'KURANG' | 'SESUAI' | 'LEBIH'
export const DAY_STATUS_LABEL: Record<DayStatus, string> = { KOSONG: 'Tidak ada catatan', KURANG: 'Kurang', SESUAI: 'Sesuai', LEBIH: 'Lebih' }
export const DAY_STATUS_SYMBOL: Record<DayStatus, string> = { KOSONG: '', KURANG: '↓', SESUAI: '✓', LEBIH: '△' }

export function dayStatus(calories: number | null, budget: number | null): DayStatus {
  if (calories == null || calories <= 0) return 'KOSONG'
  if (budget == null || budget <= 0) return 'SESUAI'
  if (calories > budget * 1.1) return 'LEBIH'
  if (calories < budget * 0.9) return 'KURANG'
  return 'SESUAI'
}

/** Penanda angka yang tidak wajar (kemungkinan salah baca AI). */
export function implausible(item: FoodItem): string | null {
  if (item.grams > 1500) return 'Berat > 1,5 kg'
  if (item.nutrients.calories > 2500) return 'Kalori sangat tinggi'
  if (item.grams > 0 && item.nutrients.calories / item.grams > 9.5) return 'Kalori per gram tidak wajar'
  return null
}
