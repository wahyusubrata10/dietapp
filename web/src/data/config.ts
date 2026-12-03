import { FoodMatcher } from '../domain/matcher'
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
let foods: Promise<{ refs: FoodReference[]; byId: Map<string, FoodReference>; matcher: FoodMatcher; categories: Record<string, string> }> | null = null

export const geminiPrompt = () => (prompt ??= loadJson<GeminiPromptConfig>('gemini_prompt.json'))
export const insightRules = () => (rules ??= loadJson<InsightRules>('insight_rules.json'))
export const appConfig = () => (app ??= loadJson<AppConfig>('config.json'))

/** Database makanan Indonesia (3.500+ makanan) + pencocok nama, dimuat sekali. */
export function foodDb() {
  return (foods ??= loadJson<FoodDbFile>('food_db.json').then((f) => {
    const refs = f.foods.map(toReference)
    return { refs, byId: new Map(refs.map((r) => [r.id, r])), matcher: new FoodMatcher(refs), categories: f.categories ?? {} }
  }))
}
