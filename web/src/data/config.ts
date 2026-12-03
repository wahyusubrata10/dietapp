import { FoodMatcher } from '../domain/matcher'
import { allUserFoods, userFoodsVersion } from './userFoods'
import { toReference, type FoodDbFile } from '../domain/foods'
import type { InsightRules } from '../domain/scoring'
import type { FoodReference } from '../domain/types'

/** Prompt & skema Gemini (remote/gemini_prompt.json — sama dengan Android). */
export interface GeminiPromptConfig {
  version: number
  model: string
  fallbackModels?: string[]
  temperature?: number
  fastThinkingBudget?: number | null
  fastThinkingLevel?: string | null
  thinkingLevel?: string | null
  maxImageSize?: number
  jpegQuality?: number
  sendTemperature?: boolean
  maxOutputTokens?: number | null
  attemptTimeoutSeconds?: number
  totalTimeoutSeconds?: number
  autoDiscoverModels?: boolean
  systemPrompt: string
  userPrompt: string
  responseSchema: unknown
}

export interface AppConfig { version: number; tips?: string[] }

async function loadJson<T>(name: string): Promise<T> {
  const res = await fetch(`./remote/${name}`)
  if (!res.ok) throw new Error(`Gagal memuat ${name}`)
  return res.json() as Promise<T>
}

let prompt: Promise<GeminiPromptConfig> | null = null
let rules: Promise<InsightRules> | null = null
let app: Promise<AppConfig> | null = null
type FoodDb = { refs: FoodReference[]; byId: Map<string, FoodReference>; matcher: FoodMatcher; categories: Record<string, string> }
let bundled: Promise<FoodDbFile> | null = null
let foods: { version: number; db: Promise<FoodDb> } | null = null

export const geminiPrompt = () => (prompt ??= loadJson<GeminiPromptConfig>('gemini_prompt.json'))
export const insightRules = () => (rules ??= loadJson<InsightRules>('insight_rules.json'))
export const appConfig = () => (app ??= loadJson<AppConfig>('config.json'))

/** Database makanan Indonesia (3.600+ makanan) + makanan buatan sendiri + pencocok nama. */
export function foodDb(): Promise<FoodDb> {
  const version = userFoodsVersion()
  if (foods && foods.version === version) return foods.db
  bundled ??= loadJson<FoodDbFile>('food_db.json')
  const db = Promise.all([bundled, allUserFoods()]).then(([f, mine]) => {
    // Makanan buatan sendiri didahulukan agar namanya menang bila sama dengan DB bawaan.
    const refs = [
      ...mine.map((u) => toReference({ ...u, aliases: [], servingLabel: '1 porsi', source: 'USER' })),
      ...f.foods.map(toReference),
    ]
    return { refs, byId: new Map(refs.map((r) => [r.id, r])), matcher: new FoodMatcher(refs), categories: f.categories ?? {} }
  })
  foods = { version, db }
  return db
}
