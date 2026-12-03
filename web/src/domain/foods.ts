import { nutrients, type FoodReference } from './types'

/** Satu baris food_db.json (nilai per 100 g). */
export interface FoodDbItem {
  id: string
  name: string
  aliases?: string[]
  category: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  sugar?: number | null
  sodium?: number | null
  magnesium?: number | null
  servingG?: number
  servingLabel?: string | null
  source?: string
}

export interface FoodDbFile { version: number; categories?: Record<string, string>; foods: FoodDbItem[] }

export function toReference(f: FoodDbItem): FoodReference {
  return {
    id: f.id,
    name: f.name,
    aliases: f.aliases ?? [],
    category: f.category,
    per100g: nutrients({
      calories: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, fiber: f.fiber ?? 0,
      sugar: f.sugar ?? 0, sodium: f.sodium ?? 0, magnesium: f.magnesium ?? 0,
    }),
    defaultServingG: f.servingG ?? 100,
    servingLabel: f.servingLabel ?? null,
    source: f.source ?? 'POPULER',
    hasSugarSodium: f.sugar != null && f.sodium != null,
    hasMagnesium: f.magnesium != null,
  }
}
