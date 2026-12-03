import { geminiPrompt, type GeminiPromptConfig } from './config'
import { kvGet } from './db'

const BASE = 'https://generativelanguage.googleapis.com/v1beta'

export type GeminiErrorKind = 'MISSING_KEY' | 'INVALID_KEY' | 'RATE_LIMITED' | 'MODEL_NOT_FOUND' | 'UNSUPPORTED_THINKING'
  | 'SERVER' | 'TIMEOUT' | 'NETWORK' | 'BLOCKED' | 'NOT_FOOD' | 'BAD_RESPONSE' | 'OTHER'

export class GeminiError extends Error {
  constructor(public kind: GeminiErrorKind, message: string, public retryAfterSeconds?: number) {
    super(message)
  }
  /** Pesan untuk pengguna (Bahasa Indonesia). */
  get userMessage(): string {
    switch (this.kind) {
      case 'MISSING_KEY': return 'API key Gemini belum diisi. Buka Pengaturan untuk mengisinya.'
      case 'INVALID_KEY': return 'API key Gemini ditolak. Periksa kembali di Pengaturan.'
      case 'RATE_LIMITED': return 'Kuota gratis Gemini sedang habis. Foto disimpan di antrian dan dicoba lagi nanti.'
      case 'TIMEOUT': return 'AI terlalu lama menjawab. Foto disimpan di antrian.'
      case 'NETWORK': return 'Tidak ada internet. Foto disimpan di antrian dan dianalisa saat online.'
      case 'BLOCKED': return 'Foto ditolak filter keamanan AI. Coba foto lain.'
      case 'NOT_FOOD': return 'Sepertinya ini bukan foto makanan/minuman.'
      case 'SERVER': return 'Server AI sedang bermasalah. Foto disimpan di antrian.'
      default: return `Analisa gagal: ${this.message}`
    }
  }
  /** Boleh dicoba lagi nanti (masuk antrian). */
  get retryLater(): boolean {
    return ['RATE_LIMITED', 'TIMEOUT', 'NETWORK', 'SERVER', 'MODEL_NOT_FOUND'].includes(this.kind)
  }
  get canFallback(): boolean {
    return !['MISSING_KEY', 'INVALID_KEY', 'BLOCKED'].includes(this.kind)
  }
}

export const API_KEY = 'apiKey'
export const ANALYSIS_MODE = 'analysisMode' // 'TELITI' | 'CEPAT'

/** Urutan model: utama → cadangan; bila daftar model aktif diketahui, model yang sudah mati dibuang (port ModelChain). */
export function buildChain(primary: string, fallbacks: string[], available: Set<string> | null, allowLite: boolean, max = 5): string[] {
  const isLite = (m: string) => m.toLowerCase().includes('lite')
  const preferred = [primary, ...fallbacks]
  let chosen: string[]
  if (!available) chosen = preferred
  else {
    const alive = preferred.filter((m) => available.has(m) || m.endsWith('-latest'))
    const auto = [...available]
      .map((id) => {
        const m = /^gemini-(\d+(?:\.\d+)?)-flash(-lite)?$/.exec(id)
        return m ? { id, ver: parseFloat(m[1]), lite: !!m[2] } : null
      })
      .filter((x): x is { id: string; ver: number; lite: boolean } => !!x)
      .sort((a, b) => Number(a.lite) - Number(b.lite) || b.ver - a.ver)
      .map((x) => x.id)
    chosen = [...alive, ...auto]
  }
  chosen = [...new Set(chosen)]
  let ordered: string[]
  if (allowLite) ordered = chosen.slice(0, max)
  else {
    const lite = chosen.filter(isLite)
    const full = chosen.filter((m) => !isLite(m))
    ordered = [...full.slice(0, max - Math.min(2, lite.length)), ...lite.slice(0, 2)]
  }
  return ordered.length ? ordered : [primary]
}

const COOLDOWN_KEY = 'gemini.cooldown'
function cooldowns(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(COOLDOWN_KEY) ?? '{}') } catch { return {} }
}
function setCooldown(model: string, ms: number) {
  try {
    const c = cooldowns()
    c[model] = Date.now() + ms
    localStorage.setItem(COOLDOWN_KEY, JSON.stringify(c))
  } catch { /* penyimpanan tidak tersedia: abaikan */ }
}

const MODELS_KEY = 'gemini.models'
async function availableModels(key: string): Promise<Set<string> | null> {
  try {
    const cached = JSON.parse(localStorage.getItem(MODELS_KEY) ?? 'null') as { at: number; ids: string[] } | null
    if (cached && Date.now() - cached.at < 6 * 3600_000) return new Set(cached.ids)
  } catch { /* abaikan cache rusak */ }
  try {
    const res = await fetchWithTimeout(`${BASE}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } }, 6000)
    if (!res.ok) return null
    const data = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] }
    const ids = (data.models ?? []).filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.replace(/^models\//, ''))
    if (!ids.length) return null
    try { localStorage.setItem(MODELS_KEY, JSON.stringify({ at: Date.now(), ids })) } catch { /* abaikan */ }
    return new Set(ids)
  } catch {
    return null
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new GeminiError('TIMEOUT', 'batas waktu')
    throw new GeminiError('NETWORK', 'tidak ada koneksi')
  } finally {
    clearTimeout(timer)
  }
}

async function mapHttpError(res: Response, model: string): Promise<GeminiError> {
  const body = await res.text().catch(() => '')
  let message = ''
  let retry: number | undefined
  try {
    const e = JSON.parse(body).error as { message?: string; details?: { retryDelay?: string }[] }
    message = e?.message ?? ''
    const d = e?.details?.find((x) => x.retryDelay)?.retryDelay
    if (d) retry = Math.ceil(parseFloat(d))
  } catch { /* bukan JSON */ }
  const code = res.status
  if (code === 429) return new GeminiError('RATE_LIMITED', 'kuota habis', retry)
  if (code === 404) return new GeminiError('MODEL_NOT_FOUND', model)
  if (code === 400 && /thinking/i.test(message)) return new GeminiError('UNSUPPORTED_THINKING', message)
  if (code === 401 || code === 403) return new GeminiError('INVALID_KEY', message.slice(0, 80) || `HTTP ${code}`)
  if (code === 400 && (/API key/i.test(message) || body.includes('API_KEY_INVALID'))) return new GeminiError('INVALID_KEY', message.slice(0, 80))
  if (code >= 500) return new GeminiError('SERVER', `HTTP ${code}`)
  return new GeminiError('OTHER', message.slice(0, 120) || `HTTP ${code}`)
}

async function callModel(model: string, key: string, body: unknown, timeoutMs: number): Promise<string> {
  const res = await fetchWithTimeout(`${BASE}/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  }, timeoutMs)
  if (!res.ok) throw await mapHttpError(res, model)
  const data = (await res.json()) as {
    promptFeedback?: { blockReason?: string }
    candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[]
  }
  if (data.promptFeedback?.blockReason) throw new GeminiError('BLOCKED', data.promptFeedback.blockReason)
  const c = data.candidates?.[0]
  if (!c) throw new GeminiError('BAD_RESPONSE', 'tanpa kandidat')
  if (c.finishReason === 'SAFETY' || c.finishReason === 'PROHIBITED_CONTENT') throw new GeminiError('BLOCKED', c.finishReason)
  const text = (c.content?.parts ?? []).map((p) => p.text ?? '').join('')
  if (!text.trim()) throw new GeminiError('BAD_RESPONSE', `teks kosong (${c.finishReason ?? '-'})`)
  return text
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function callWithRetry(model: string, key: string, body: unknown, timeoutMs: number): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callModel(model, key, body, timeoutMs)
    } catch (e) {
      const err = e as GeminiError
      const canRetry = attempt < 1 && (err.kind === 'RATE_LIMITED' || err.kind === 'SERVER')
      if (!canRetry || (err.retryAfterSeconds ?? 0) > 10) throw err
      await sleep((err.retryAfterSeconds ?? 1) * 1000)
    }
  }
}

/** generateContent dengan rantai model (utama → cadangan) & output JSON terstruktur. */
export async function generate(systemPrompt: string, parts: unknown[], schema: unknown): Promise<string> {
  const key = (await kvGet<string>(API_KEY))?.trim()
  if (!key) throw new GeminiError('MISSING_KEY', 'API key kosong')
  const cfg: GeminiPromptConfig = await geminiPrompt()
  const fast = (await kvGet<string>(ANALYSIS_MODE)) === 'CEPAT'
  const thinking = fast && (cfg.fastThinkingBudget != null || cfg.fastThinkingLevel != null)
    ? { thinkingBudget: cfg.fastThinkingBudget ?? undefined, thinkingLevel: cfg.fastThinkingLevel ?? undefined }
    : !fast && cfg.thinkingLevel ? { thinkingLevel: cfg.thinkingLevel } : null
  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    responseSchema: schema,
  }
  if (cfg.sendTemperature) generationConfig.temperature = cfg.temperature ?? 0.2
  if (cfg.maxOutputTokens) generationConfig.maxOutputTokens = cfg.maxOutputTokens
  const base = { systemInstruction: { parts: [{ text: systemPrompt }] }, contents: [{ role: 'user', parts }] }
  const withThinking = { ...base, generationConfig: thinking ? { ...generationConfig, thinkingConfig: thinking } : generationConfig }
  const withoutThinking = { ...base, generationConfig }

  const available = cfg.autoDiscoverModels !== false ? await availableModels(key) : null
  const chain = buildChain(cfg.model, cfg.fallbackModels ?? [], available, fast)
  const cd = cooldowns()
  const now = Date.now()
  const ready = chain.filter((m) => (cd[m] ?? 0) <= now)
  const models = ready.length ? ready : [...chain].sort((a, b) => (cd[a] ?? 0) - (cd[b] ?? 0))

  const deadline = Date.now() + (cfg.totalTimeoutSeconds ?? 100) * 1000
  const attemptMs = (cfg.attemptTimeoutSeconds ?? 45) * 1000
  let lastError: GeminiError | null = null
  for (const model of models) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    try {
      try {
        return await callWithRetry(model, key, withThinking, Math.min(attemptMs, remaining))
      } catch (e) {
        if ((e as GeminiError).kind !== 'UNSUPPORTED_THINKING') throw e
        return await callWithRetry(model, key, withoutThinking, Math.min(attemptMs, remaining))
      }
    } catch (e) {
      const err = e instanceof GeminiError ? e : new GeminiError('OTHER', String(e))
      if (err.kind === 'RATE_LIMITED') setCooldown(model, Math.max((err.retryAfterSeconds ?? 0) * 1000, 20 * 60_000))
      if (err.kind === 'MODEL_NOT_FOUND') setCooldown(model, 6 * 3600_000)
      if (!err.canFallback) throw err
      if (!lastError || err.kind !== 'MODEL_NOT_FOUND') lastError = err
    }
  }
  throw lastError ?? new GeminiError('TIMEOUT', 'batas waktu total')
}

/** Cek cepat API key (dipakai di onboarding/pengaturan). */
export async function verifyApiKey(key: string): Promise<void> {
  const res = await fetchWithTimeout(`${BASE}/models?pageSize=1`, { headers: { 'x-goog-api-key': key.trim() } }, 20000)
  if (!res.ok) throw await mapHttpError(res, '-')
}

export const cleanJson = (text: string) => text.trim().replace(/^```json/, '').replace(/^```/, '').replace(/```$/, '').trim()
