import { normalize } from './text'
import { macroSplit, sumN, type FoodItem, type Grade, type MealType } from './types'

/** Bentuk insight_rules.json (bagian yang dipakai penilaian per foto). */
export interface ScoringRule {
  id: string
  metric: string
  op: string
  value: number
  points: number
  minCalories?: number | null
  mealTypes?: string[]
  label: string
  suggestion?: string | null
}
export interface InsightRules {
  version: number
  vegetableCategories: string[]
  vegetableKeywords: string[]
  friedKeywords: string[]
  santanKeywords: string[]
  sweetDrinkKeywords: string[]
  mealScoring: {
    base: number
    balancedLabel: string
    maxSuggestions: number
    grades: { grade: string; min: number }[]
    rules: ScoringRule[]
  }
}

export function evaluateOp(actual: number, op: string, expected: number): boolean {
  switch (op) {
    case '>': return actual > expected
    case '>=': return actual >= expected
    case '<': return actual < expected
    case '<=': return actual <= expected
    case '==': return actual === expected
    case '!=': return actual !== expected
    default: return false
  }
}

export interface MealAnalysis { score: number; grade: Grade; labels: string[]; suggestions: string[] }

/** Penilaian per foto: skor 0–100 → grade A–E, label & saran (port MealScorer + FoodClassifier). */
export class MealScorer {
  private veg: string[]
  private fried: string[]
  private santan: string[]
  private sweet: string[]

  constructor(private rules: InsightRules) {
    this.veg = rules.vegetableKeywords.map(normalize)
    this.fried = rules.friedKeywords.map(normalize)
    this.santan = rules.santanKeywords.map(normalize)
    this.sweet = rules.sweetDrinkKeywords.map(normalize)
  }

  private text = (i: FoodItem) => normalize(`${i.name} ${i.cookingMethod ?? ''}`)
  private containsAny(text: string, kw: string[]) {
    const padded = ` ${text} `
    return kw.some((k) => k.length > 0 && padded.includes(` ${k} `))
  }
  isVegetable = (i: FoodItem) => this.rules.vegetableCategories.includes(i.category ?? '') || this.containsAny(this.text(i), this.veg)
  isFried = (i: FoodItem) => i.category === 'gorengan' || this.containsAny(this.text(i), this.fried)
  isSantan = (i: FoodItem) => this.containsAny(this.text(i), this.santan)
  isSweetDrink = (i: FoodItem) => {
    if (this.containsAny(this.text(i), this.sweet)) return i.nutrients.calories >= 20
    return i.category === 'minuman' && i.nutrients.calories >= 40
  }

  metrics(items: FoodItem[], dailyTarget: number | null): Record<string, number> {
    const t = sumN(items.map((i) => i.nutrients))
    const s = macroSplit(t)
    return {
      calories: t.calories, proteinG: t.protein, carbsG: t.carbs, fatG: t.fat, fiberG: t.fiber,
      sugarG: t.sugar, sodiumMg: t.sodium, proteinPct: s.proteinPct, carbsPct: s.carbsPct, fatPct: s.fatPct,
      vegGrams: items.filter(this.isVegetable).reduce((a, i) => a + i.grams, 0),
      friedCount: items.filter(this.isFried).length,
      santanCount: items.filter(this.isSantan).length,
      sweetDrinkCount: items.filter(this.isSweetDrink).length,
      itemCount: items.length,
      targetShare: dailyTarget && dailyTarget > 0 ? (t.calories / dailyTarget) * 100 : 0,
    }
  }

  analyze(items: FoodItem[], mealType: MealType, dailyTarget: number | null): MealAnalysis {
    const cfg = this.rules.mealScoring
    const m = this.metrics(items, dailyTarget)
    let score = cfg.base
    const negatives: [string, string | null | undefined][] = []
    const positives: string[] = []
    for (const r of cfg.rules) {
      if (r.mealTypes && r.mealTypes.length > 0 && !r.mealTypes.includes(mealType)) continue
      if (r.minCalories != null && m.calories < r.minCalories) continue
      const actual = m[r.metric]
      if (actual === undefined || !evaluateOp(actual, r.op, r.value)) continue
      score += r.points
      if (r.points < 0) negatives.push([r.label, r.suggestion])
      else positives.push(r.label)
    }
    const finalScore = Math.round(Math.min(Math.max(score, 0), 100))
    const g = [...cfg.grades].sort((a, b) => b.min - a.min).find((x) => finalScore >= x.min)
    const grade = (['A', 'B', 'C', 'D', 'E'].includes(g?.grade ?? '') ? g!.grade : 'E') as Grade
    const labels = negatives.length === 0 ? [cfg.balancedLabel, ...positives] : [...negatives.map((n) => n[0]), ...positives]
    const suggestions = [...new Set(negatives.map((n) => n[1]).filter((s): s is string => !!s))].slice(0, cfg.maxSuggestions)
    return { score: finalScore, grade, labels: [...new Set(labels)], suggestions }
  }
}
