/** Model data — sama dengan aplikasi Android (domain/model). */

export interface Nutrients {
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber: number
  /** Gula (g). */
  sugar: number
  /** Natrium (mg). */
  sodium: number
  /** Magnesium (mg). */
  magnesium: number
}

export const ZERO: Nutrients = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, magnesium: 0 }

export const nutrients = (p: Partial<Nutrients> = {}): Nutrients => ({ ...ZERO, ...p })

export function addN(a: Nutrients, b: Nutrients): Nutrients {
  return {
    calories: a.calories + b.calories, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat,
    fiber: a.fiber + b.fiber, sugar: a.sugar + b.sugar, sodium: a.sodium + b.sodium, magnesium: a.magnesium + b.magnesium,
  }
}

export function scaleN(a: Nutrients, f: number): Nutrients {
  return {
    calories: a.calories * f, protein: a.protein * f, carbs: a.carbs * f, fat: a.fat * f,
    fiber: a.fiber * f, sugar: a.sugar * f, sodium: a.sodium * f, magnesium: a.magnesium * f,
  }
}

export const sumN = (list: Nutrients[]): Nutrients => list.reduce(addN, ZERO)

/** Persentase energi tiap makro (protein & karbo 4 kkal/g, lemak 9 kkal/g). */
export function macroSplit(n: Nutrients) {
  const p = n.protein * 4, c = n.carbs * 4, f = n.fat * 9
  const t = p + c + f
  if (t <= 0) return { proteinPct: 0, carbsPct: 0, fatPct: 0 }
  return { proteinPct: (p / t) * 100, carbsPct: (c / t) * 100, fatPct: (f / t) * 100 }
}

export type MealType = 'SARAPAN' | 'MAKAN_SIANG' | 'MAKAN_MALAM' | 'CAMILAN'
export const MEAL_TYPES: MealType[] = ['SARAPAN', 'MAKAN_SIANG', 'MAKAN_MALAM', 'CAMILAN']
export const MEAL_LABEL: Record<MealType, string> = { SARAPAN: 'Sarapan', MAKAN_SIANG: 'Makan Siang', MAKAN_MALAM: 'Makan Malam', CAMILAN: 'Camilan' }
export const MEAL_EMOJI: Record<MealType, string> = { SARAPAN: '🌅', MAKAN_SIANG: '☀️', MAKAN_MALAM: '🌙', CAMILAN: '🍪' }

/** Tebakan waktu makan dari jam (0–23). */
export function mealTypeFromHour(h: number): MealType {
  if (h >= 4 && h <= 9) return 'SARAPAN'
  if (h === 10) return 'CAMILAN'
  if (h >= 11 && h <= 14) return 'MAKAN_SIANG'
  if (h >= 15 && h <= 16) return 'CAMILAN'
  if (h >= 17 && h <= 20) return 'MAKAN_MALAM'
  return 'CAMILAN'
}

export const parseMealType = (v?: string | null): MealType => (MEAL_TYPES as string[]).includes(v ?? '') ? (v as MealType) : 'CAMILAN'

export type NutritionSource = 'AI' | 'DB' | 'MANUAL' | 'KEMASAN'
export const SOURCE_LABEL: Record<NutritionSource, string> = { AI: 'AI', DB: 'DB lokal', MANUAL: 'Manual', KEMASAN: 'Label kemasan' }

export type Sex = 'PRIA' | 'WANITA'
export type Goal = 'TURUN' | 'JAGA' | 'NAIK'
export const GOAL_LABEL: Record<Goal, string> = { TURUN: 'Turunkan berat', JAGA: 'Jaga berat', NAIK: 'Naikkan berat' }

export type ActivityLevel = 'SEDENTARI' | 'RINGAN' | 'SEDANG' | 'AKTIF' | 'SANGAT_AKTIF'
export const ACTIVITY: Record<ActivityLevel, { label: string; description: string; factor: number }> = {
  SEDENTARI: { label: 'Jarang bergerak', description: 'Kerja duduk, hampir tidak olahraga', factor: 1.2 },
  RINGAN: { label: 'Ringan', description: 'Olahraga ringan 1–3x/minggu', factor: 1.375 },
  SEDANG: { label: 'Sedang', description: 'Olahraga 3–5x/minggu', factor: 1.55 },
  AKTIF: { label: 'Aktif', description: 'Olahraga berat 6–7x/minggu', factor: 1.725 },
  SANGAT_AKTIF: { label: 'Sangat aktif', description: 'Kerja fisik berat + latihan harian', factor: 1.9 },
}

export type Grade = 'A' | 'B' | 'C' | 'D' | 'E'

export interface FoodReference {
  id: string
  name: string
  aliases: string[]
  category: string
  per100g: Nutrients
  defaultServingG: number
  servingLabel?: string | null
  source: string
  hasSugarSodium: boolean
  hasMagnesium: boolean
}

export interface FoodItem {
  name: string
  grams: number
  nutrients: Nutrients
  cookingMethod?: string | null
  source: NutritionSource
  foodRefId?: string | null
  category?: string | null
  /** Kalori asli dari AI (untuk perbandingan). */
  aiCalories?: number | null
}

export interface Meal {
  id: number
  eatenAt: number
  mealType: MealType
  menuName: string
  /** Kunci foto di IndexedDB (null = tanpa foto). */
  photoId?: string | null
  confidence?: number | null
  items: FoodItem[]
  grade?: Grade | null
  assessments: string[]
  aiNotes?: string | null
  suggestions: string[]
  userNote?: string | null
  favorite: boolean
  createdAt: number
  updatedAt: number
}

export const mealTotal = (m: Pick<Meal, 'items'>): Nutrients => sumN(m.items.map((i) => i.nutrients))

export interface UserProfile {
  name: string
  age: number
  sex: Sex
  heightCm: number
  weightKg: number
  activityLevel: ActivityLevel
  goal: Goal
  targetWeightKg?: number | null
  customCalories?: number | null
}

export interface WeightEntry {
  id: number
  /** Hari sejak 1970-01-01 (sama dengan Android). */
  epochDay: number
  weightKg: number
  note?: string | null
}

export interface Exercise {
  id: number
  epochDay: number
  performedAt: number
  activityId?: string | null
  name: string
  durationMin: number
  calories: number
  source: string
  note?: string | null
}
