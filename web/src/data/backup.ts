import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { fillMagnesium } from '../domain/nutrition'
import { parseMealType, type FoodItem, type Grade, type Meal, type NutritionSource, type UserProfile } from '../domain/types'
import { foodDb } from './config'
import { allExercises, allMeals, allWeights, clearRecords, getPhoto, putPhoto, saveExercise, saveMeal, logWeight } from './db'
import { getProfile, saveProfile } from './profile'
import { allUserFoods, mergeUserFoods, type UserFood } from './userFoods'

/**
 * Format cadangan sama persis dengan aplikasi Android (ZIP: backup.json + photos/), sehingga data
 * bisa dipindah dua arah: Android → iPhone dan iPhone → Android.
 */
interface BackupItem {
  name: string; grams: number; calories: number; protein: number; carbs: number; fat: number; fiber: number
  sugar?: number; sodium?: number; magnesium?: number; cookingMethod?: string | null; source?: string
  foodRefId?: string | null; category?: string | null; aiCalories?: number | null
}
interface BackupMeal {
  eatenAt: number; mealType: string; menuName: string; photo?: string | null; confidence?: number | null
  grade?: string | null; assessments?: string[]; aiNotes?: string | null; suggestions?: string[]
  userNote?: string | null; favorite?: boolean; items?: BackupItem[]
}
interface BackupFile {
  format?: number; app?: string; appVersionCode?: number; exportedAt?: number
  profile?: UserProfile | null
  meals?: BackupMeal[]
  weights?: { epochDay: number; weightKg: number; note?: string | null }[]
  exercises?: { epochDay: number; performedAt: number; activityId?: string | null; name: string; durationMin: number; calories: number; source?: string; note?: string | null }[]
  userFoods?: UserFood[]
}

export interface ImportResult { meals: number; weights: number; photos: number; exercises: number }

const SOURCES: NutritionSource[] = ['AI', 'DB', 'MANUAL', 'KEMASAN']

/** Cari backup.json & foto di mana pun dalam ZIP, termasuk ZIP di dalam ZIP (unduhan Drive dsb.). */
function scan(files: Record<string, Uint8Array>, out: { json?: string; photos: Map<string, Uint8Array> }, depth = 0) {
  for (const [path, data] of Object.entries(files)) {
    const base = path.split('/').pop() ?? ''
    if (base === 'backup.json' && !out.json) out.json = strFromU8(data)
    else if ((path.startsWith('photos/') || path.includes('/photos/')) && base) out.photos.set(base, data)
    else if (base.toLowerCase().endsWith('.zip') && depth < 2) {
      try { scan(unzipSync(data), out, depth + 1) } catch { /* bukan ZIP valid: lewati */ }
    }
  }
}

export async function importBackup(file: Blob, replaceAll: boolean): Promise<ImportResult> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    throw new Error('File bukan ZIP cadangan Haw Diet Pro.')
  }
  const found: { json?: string; photos: Map<string, Uint8Array> } = { photos: new Map() }
  scan(files, found)
  if (!found.json) throw new Error('backup.json tidak ditemukan di dalam ZIP.')
  let data: BackupFile
  try {
    data = JSON.parse(found.json) as BackupFile
  } catch {
    throw new Error('backup.json rusak.')
  }

  if (replaceAll) await clearRecords()
  const existing = replaceAll ? new Set<string>() : new Set((await allMeals()).map((m) => `${m.eatenAt}|${m.menuName}`))
  const { matcher, byId } = await foodDb()
  let mealCount = 0
  let photoCount = 0
  for (const bm of data.meals ?? []) {
    if (existing.has(`${bm.eatenAt}|${bm.menuName}`)) continue
    let photoId: string | null = null
    const photo = bm.photo ? found.photos.get(bm.photo) : undefined
    if (photo) {
      photoId = await putPhoto(new Blob([photo as BlobPart], { type: 'image/jpeg' }))
      photoCount++
    }
    const items: FoodItem[] = (bm.items ?? []).map((i) => {
      const item: FoodItem = {
        name: i.name, grams: i.grams,
        nutrients: {
          calories: i.calories, protein: i.protein, carbs: i.carbs, fat: i.fat, fiber: i.fiber,
          sugar: i.sugar ?? 0, sodium: i.sodium ?? 0, magnesium: i.magnesium ?? 0,
        },
        cookingMethod: i.cookingMethod ?? null,
        source: (SOURCES as string[]).includes(i.source ?? '') ? (i.source as NutritionSource) : 'AI',
        foodRefId: i.foodRefId ?? null,
        category: i.category ?? null,
        aiCalories: i.aiCalories ?? null,
      }
      // Cadangan dari versi sebelum fitur magnesium: diisi dari database makanan.
      const ref = (item.foodRefId && byId.get(item.foodRefId)) || matcher.match(item.name, item.cookingMethod)?.reference || null
      return fillMagnesium(item, ref)
    })
    const now = Date.now()
    await saveMeal({
      eatenAt: bm.eatenAt, mealType: parseMealType(bm.mealType), menuName: bm.menuName, photoId,
      confidence: bm.confidence ?? null, items, grade: (bm.grade as Grade) ?? null,
      assessments: bm.assessments ?? [], aiNotes: bm.aiNotes ?? null, suggestions: bm.suggestions ?? [],
      userNote: bm.userNote ?? null, favorite: !!bm.favorite, createdAt: now, updatedAt: now,
    })
    mealCount++
  }
  for (const w of data.weights ?? []) await logWeight(w.epochDay, w.weightKg, w.note)
  for (const e of data.exercises ?? []) {
    await saveExercise({
      epochDay: e.epochDay, performedAt: e.performedAt, activityId: e.activityId ?? null, name: e.name,
      durationMin: e.durationMin, calories: e.calories, source: e.source ?? 'MANUAL', note: e.note ?? null,
    })
  }
  await mergeUserFoods(data.userFoods ?? [])
  if (data.profile && (replaceAll || !(await getProfile()))) await saveProfile(data.profile)
  return { meals: mealCount, weights: data.weights?.length ?? 0, photos: photoCount, exercises: data.exercises?.length ?? 0 }
}

/** Ekspor ZIP berformat Android (bisa dipulihkan di aplikasi Android maupun di sini). */
export async function exportBackup(): Promise<Blob> {
  const meals = await allMeals()
  const files: Record<string, Uint8Array> = {}
  const out: BackupMeal[] = []
  for (const m of meals as Meal[]) {
    let photoName: string | null = null
    if (m.photoId) {
      const blob = await getPhoto(m.photoId)
      if (blob) {
        photoName = `${m.photoId}.jpg`
        files[`photos/${photoName}`] = new Uint8Array(await blob.arrayBuffer())
      }
    }
    out.push({
      eatenAt: m.eatenAt, mealType: m.mealType, menuName: m.menuName, photo: photoName, confidence: m.confidence ?? null,
      grade: m.grade ?? null, assessments: m.assessments, aiNotes: m.aiNotes ?? null, suggestions: m.suggestions,
      userNote: m.userNote ?? null, favorite: m.favorite,
      items: m.items.map((i) => ({
        name: i.name, grams: i.grams, calories: i.nutrients.calories, protein: i.nutrients.protein, carbs: i.nutrients.carbs,
        fat: i.nutrients.fat, fiber: i.nutrients.fiber, sugar: i.nutrients.sugar, sodium: i.nutrients.sodium,
        magnesium: i.nutrients.magnesium, cookingMethod: i.cookingMethod ?? null, source: i.source,
        foodRefId: i.foodRefId ?? null, category: i.category ?? null, aiCalories: i.aiCalories ?? null,
      })),
    })
  }
  const backup: BackupFile & { barcodeProducts: never[] } = {
    format: 3, app: 'Haw Diet Pro', appVersionCode: 0, exportedAt: Date.now(),
    profile: (await getProfile()) ?? null,
    meals: out,
    weights: (await allWeights()).map((w) => ({ epochDay: w.epochDay, weightKg: w.weightKg, note: w.note ?? null })),
    exercises: (await allExercises()).map((e) => ({
      epochDay: e.epochDay, performedAt: e.performedAt, activityId: e.activityId ?? null, name: e.name,
      durationMin: e.durationMin, calories: e.calories, source: e.source, note: e.note ?? null,
    })),
    userFoods: await allUserFoods(),
    barcodeProducts: [],
  }
  files['backup.json'] = strToU8(JSON.stringify(backup))
  // Foto JPEG sudah terkompresi: simpan tanpa kompresi ulang agar cepat.
  return new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' })
}
