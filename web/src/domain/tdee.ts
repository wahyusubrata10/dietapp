import { ACTIVITY, type Goal, type Sex, type UserProfile } from './types'
import { magnesiumTarget } from './nutrition'

/** Kategori BMI WHO Asia-Pasifik. */
export const BMI_CLASSES = [
  { key: 'KURANG', label: 'Berat badan kurang', lower: 0, upper: 18.5 },
  { key: 'NORMAL', label: 'Normal', lower: 18.5, upper: 23 },
  { key: 'BERLEBIH', label: 'Berlebih', lower: 23, upper: 25 },
  { key: 'OBESITAS_1', label: 'Obesitas I', lower: 25, upper: 30 },
  { key: 'OBESITAS_2', label: 'Obesitas II', lower: 30, upper: Infinity },
] as const
export type BmiClass = (typeof BMI_CLASSES)[number]
export const bmiClass = (bmi: number): BmiClass => BMI_CLASSES.find((c) => bmi < c.upper) ?? BMI_CLASSES[4]

export const bmr = (sex: Sex, w: number, h: number, age: number) => 10 * w + 6.25 * h - 5 * age + (sex === 'PRIA' ? 5 : -161)
export const bmi = (w: number, h: number) => (h <= 0 ? 0 : w / ((h / 100) * (h / 100)))
export const bmiCategory = (b: number) => (b <= 0 ? '-' : bmiClass(b).label)
export const minimumCalories = (sex: Sex) => (sex === 'PRIA' ? 1500 : 1200)

export interface DailyTarget {
  bmr: number
  tdee: number
  calories: number
  proteinG: number
  carbsG: number
  fatG: number
  fiberG: number
  adjustment: number
  bmi: number
  bmiCategory: string
  weeklyChangeKg: number
  weeksToTarget: number | null
  warnings: string[]
  magnesiumMg: number
}

const roundTo10 = (v: number) => Math.round(v / 10) * 10
// Kotlin roundToInt membulatkan .5 ke atas, sama dengan Math.round untuk nilai positif.

export function macroTargets(calories: number, weightKg: number, goal: Goal) {
  const perKg = goal === 'JAGA' ? 1.2 : 1.6
  const proteinG = Math.min(weightKg * perKg, (calories * 0.3) / 4)
  const fatG = (calories * 0.28) / 9
  const carbsG = Math.max(0, (calories - proteinG * 4 - fatG * 9) / 4)
  const fiberG = Math.max(25, (calories / 1000) * 14)
  return { proteinG: Math.round(proteinG), carbsG: Math.round(carbsG), fatG: Math.round(fatG), fiberG: Math.round(fiberG) }
}

/**
 * BMR (Mifflin-St Jeor) → TDEE → target kalori aman (port TdeeCalculator Android):
 * defisit maks 500 kkal & 20% TDEE, surplus maks 300 kkal & 15%, batas bawah 1200/1500 kkal.
 */
export function calculateTarget(p: UserProfile, measuredTdee: number | null = null): DailyTarget {
  const warnings: string[] = []
  const b = bmr(p.sex, p.weightKg, p.heightCm, p.age)
  const tdee = measuredTdee ?? b * ACTIVITY[p.activityLevel].factor
  const bmiV = bmi(p.weightKg, p.heightCm)
  const floor = minimumCalories(p.sex)

  let goal = p.goal
  if (goal === 'TURUN' && bmiV >= 0.1 && bmiV <= 18.49) {
    warnings.push('BMI Anda di bawah normal, jadi target tidak dibuat defisit. Konsultasikan dengan tenaga kesehatan sebelum menurunkan berat.')
    goal = 'JAGA'
  }
  let computed: number
  if (goal === 'TURUN') {
    const raw = tdee - Math.min(500, tdee * 0.2)
    if (tdee <= floor) {
      warnings.push('Kebutuhan energi Anda sudah rendah, jadi target dibuat sama dengan TDEE. Perbanyak aktivitas fisik untuk menurunkan berat.')
      computed = tdee
    } else if (raw < floor) {
      warnings.push(`Target dinaikkan ke batas aman minimum ${floor} kkal.`)
      computed = floor
    } else computed = raw
  } else if (goal === 'JAGA') computed = tdee
  else computed = tdee + Math.min(300, tdee * 0.15)

  let calories = roundTo10(computed)
  if (p.customCalories != null) {
    const c = p.customCalories
    if (c < floor) {
      warnings.push(`Target manual ${c} kkal terlalu rendah, dipakai batas aman ${floor} kkal.`)
      calories = floor
    } else if (c > tdee + 1000) {
      warnings.push(`Target manual jauh di atas kebutuhan Anda, dibatasi ke ${roundTo10(tdee + 1000)} kkal.`)
      calories = roundTo10(tdee + 1000)
    } else calories = c
  }
  const macros = macroTargets(calories, p.weightKg, goal)
  const adjustment = calories - Math.round(tdee)
  const weeklyChange = (adjustment * 7) / 7700
  let weeksToTarget: number | null = null
  if (p.targetWeightKg != null) {
    const diff = p.targetWeightKg - p.weightKg
    if (!(weeklyChange === 0 || diff === 0 || diff * weeklyChange < 0)) weeksToTarget = Math.ceil(diff / weeklyChange)
  }
  if (bmiV >= 18.5 && p.targetWeightKg != null && bmi(p.targetWeightKg, p.heightCm) < 18.5) {
    warnings.push('Berat target membuat BMI di bawah 18,5. Pertimbangkan target yang lebih realistis.')
  }
  return {
    bmr: Math.round(b), tdee: Math.round(tdee), calories, ...macros, adjustment,
    bmi: Math.round(bmiV * 10) / 10, bmiCategory: bmiCategory(bmiV),
    weeklyChangeKg: Math.round(weeklyChange * 100) / 100, weeksToTarget, warnings,
    magnesiumMg: magnesiumTarget(p.sex, p.age),
  }
}
