import { applyReference, fillMagnesium } from '../domain/nutrition'
import { MealScorer } from '../domain/scoring'
import { MEAL_LABEL, nutrients, type FoodItem, type Meal, type MealType } from '../domain/types'
import { foodDb, geminiPrompt, insightRules } from './config'
import { addPending, allPending, getPhoto, removePending, saveMeal, updatePending } from './db'
import { blobToBase64 } from './image'
import { cleanJson, generate, GeminiError } from './gemini'
import { getTarget } from './profile'

interface GeminiElement {
  nama?: string
  estimasi_gram?: number
  kalori?: number
  protein_g?: number
  karbo_g?: number
  lemak_g?: number
  serat_g?: number
  gula_g?: number
  natrium_mg?: number
  magnesium_mg?: number | null
  metode_masak?: string | null
}
interface GeminiFoodResult {
  adalah_makanan?: boolean
  nama_menu?: string
  confidence?: number
  elemen?: GeminiElement[]
  catatan?: string | null
}

export type Draft = Omit<Meal, 'id'> & { id?: number }

const pad = (n: number) => String(n).padStart(2, '0')

/** Nilai gizi & label penilaian dihitung ulang dari elemen (dipakai juga setelah diedit). */
export async function evaluate<T extends Pick<Meal, 'items' | 'mealType'>>(meal: T): Promise<T & Pick<Meal, 'grade' | 'assessments' | 'suggestions'>> {
  if (meal.items.length === 0) return { ...meal, grade: null, assessments: [], suggestions: [] }
  const target = await getTarget()
  const r = new MealScorer(await insightRules()).analyze(meal.items, meal.mealType, target?.calories ?? null)
  return { ...meal, grade: r.grade, assessments: r.labels, suggestions: r.suggestions }
}

/**
 * Alur inti foto → hasil (port MealAnalyzer Android): kirim foto ke Gemini, petakan elemen,
 * cocokkan ke database makanan lokal (gram × nilai per 100 g), isi magnesium, lalu beri penilaian.
 * [onStage]: 0 baca foto, 1 AI mengenali, 2 cocokkan DB, 3 nilai gizi.
 */
export async function analyzePhoto(photo: Blob, mealType: MealType, eatenAt: number, hint: string | null, onStage: (s: number) => void = () => {}): Promise<Draft> {
  onStage(0)
  const cfg = await geminiPrompt()
  const base64 = await blobToBase64(photo)
  const d = new Date(eatenAt)
  const userPrompt = cfg.userPrompt
    .replace('{meal_type}', MEAL_LABEL[mealType])
    .replace('{time}', `${pad(d.getHours())}.${pad(d.getMinutes())}`)
    .replace('{user_hint}', hint?.trim() ? `Catatan pengguna: ${hint.trim()}` : '')
    .replace('{reference_names}', '')
  onStage(1)
  const text = await generate(cfg.systemPrompt, [{ inlineData: { mimeType: 'image/jpeg', data: base64 } }, { text: userPrompt }], cfg.responseSchema)
  let result: GeminiFoodResult
  try {
    result = JSON.parse(cleanJson(text)) as GeminiFoodResult
  } catch {
    throw new GeminiError('BAD_RESPONSE', 'JSON hasil')
  }
  if (result.adalah_makanan === false) throw new GeminiError('NOT_FOOD', 'bukan makanan')

  onStage(2)
  const { matcher } = await foodDb()
  const items: FoodItem[] = (result.elemen ?? [])
    .filter((e) => (e.nama ?? '').trim() && (e.estimasi_gram ?? 0) > 0)
    .map((e) => {
      const ai = nutrients({
        calories: e.kalori ?? 0, protein: e.protein_g ?? 0, carbs: e.karbo_g ?? 0, fat: e.lemak_g ?? 0, fiber: e.serat_g ?? 0,
        sugar: Math.max(e.gula_g ?? 0, 0), sodium: Math.max(e.natrium_mg ?? 0, 0), magnesium: Math.max(e.magnesium_mg ?? 0, 0),
      })
      const name = e.nama!.trim()
      const item: FoodItem = {
        name: name.charAt(0).toUpperCase() + name.slice(1),
        grams: e.estimasi_gram!,
        nutrients: ai,
        cookingMethod: e.metode_masak?.trim().toLowerCase() || null,
        source: 'AI',
        aiCalories: ai.calories,
      }
      const match = matcher.match(item.name, item.cookingMethod)
      // Produk kemasan: angka AI bisa dari label gizi di foto, jadi tidak ditimpa DB.
      const resolved = !match ? item
        : match.reference.source === 'KEMASAN' ? { ...item, foodRefId: match.reference.id, category: match.reference.category }
        : applyReference(item, match.reference)
      return e.magnesium_mg == null ? fillMagnesium(resolved, match?.reference ?? null) : resolved
    })

  onStage(3)
  const now = Date.now()
  return evaluate({
    eatenAt,
    mealType,
    menuName: result.nama_menu?.trim() || 'Makanan',
    photoId: null,
    confidence: Math.min(Math.max(result.confidence ?? 0, 0), 1),
    items,
    grade: null,
    assessments: [],
    aiNotes: result.catatan?.trim() || null,
    suggestions: [],
    userNote: hint?.trim() || null,
    favorite: false,
    createdAt: now,
    updatedAt: now,
  })
}

/** Simpan foto ke antrian untuk dianalisa nanti (tanpa internet / kuota habis). */
export const queueForLater = (photoId: string, mealType: MealType, eatenAt: number, hint: string | null, error?: string) =>
  addPending({ photoId, mealType, eatenAt, hint, attempts: 0, lastError: error ?? null, createdAt: Date.now() })

let processing = false

/**
 * Memproses antrian saat aplikasi dibuka / kembali online. iOS tidak menjalankan web app di latar
 * belakang, jadi antrian hanya jalan selama aplikasi terbuka.
 */
export async function processQueue(): Promise<number> {
  if (processing || !navigator.onLine) return 0
  processing = true
  let done = 0
  try {
    for (const p of await allPending()) {
      const photo = await getPhoto(p.photoId)
      if (!photo) {
        await removePending(p.id)
        continue
      }
      try {
        const draft = await analyzePhoto(photo, p.mealType as MealType, p.eatenAt, p.hint ?? null)
        await saveMeal({ ...draft, photoId: p.photoId })
        await removePending(p.id)
        done++
      } catch (e) {
        const err = e instanceof GeminiError ? e : null
        await updatePending({ ...p, attempts: p.attempts + 1, lastError: err?.userMessage ?? String(e) })
        // Kuota habis / tanpa internet: berhenti dulu, sisanya dicoba lain kali.
        if (!err || err.retryLater || err.kind === 'MISSING_KEY' || err.kind === 'INVALID_KEY') break
      }
    }
  } finally {
    processing = false
  }
  return done
}
