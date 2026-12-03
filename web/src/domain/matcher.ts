import { normalize, tokens } from './text'
import type { FoodReference } from './types'

/**
 * Mencocokkan nama elemen dari AI ke database nutrisi lokal (port FoodMatcher Android).
 * Urutan: cocok persis (nama/alias) → nama + metode masak → kemiripan token → toleransi salah ketik.
 */
export const DEFAULT_MIN_SCORE = 0.66

const STOPWORDS = new Set([
  'dan', 'dengan', 'pakai', 'porsi', 'potong', 'sepotong', 'buah', 'biji', 'irisan',
  'sedikit', 'setengah', 'satu', 'dua', 'isi', 'ala', 'khas', 'yang', 'berisi', 'bumbu', 'masak',
])

/**
 * Kata kepala hidangan / cara masak. Bila satu-satunya kata yang sama hanya kata-kata ini,
 * nama dianggap berbeda ("sop kikil" ≠ "sop buah", "tahu goreng" ≠ "tempe goreng").
 */
const GENERIC = new Set([
  'nasi', 'sup', 'roti', 'susu', 'kue', 'sayur', 'es', 'jus', 'mie', 'bubur', 'kopi', 'teh', 'sambal', 'saus',
  'minuman', 'sate', 'ikan', 'goreng', 'bakar', 'rebus', 'kukus', 'panggang', 'kering', 'manis', 'asam', 'pedas', 'kuah', 'santan',
  'oseng', 'balado', 'krim', 'segar', 'matang', 'mentah', 'tepung', 'crispy', 'original', 'campur', 'spesial',
])

const SYNONYMS: Record<string, string> = {
  suir: 'suwir', sisit: 'suwir', cabe: 'cabai', lombok: 'cabai', ijo: 'hijau', sambel: 'sambal', telor: 'telur',
  tempeh: 'tempe', toge: 'tauge', taoge: 'tauge', pete: 'petai', jering: 'jengkol', mi: 'mie', mee: 'mie',
  baso: 'bakso', sop: 'sup', soup: 'sup', krupuk: 'kerupuk', kripik: 'keripik', coklat: 'cokelat',
  kwetiaw: 'kwetiau', kwetiauw: 'kwetiau', somay: 'siomay', gurami: 'gurame', rica2: 'rica', kare: 'kari',
  gule: 'gulai', terung: 'terong', tumis: 'oseng', ketela: 'singkong',
}

const PHRASES: [string, string][] = [
  ['nasgor', 'nasi goreng'], ['mie goreng instan', 'mie instan goreng'], ['empek empek', 'pempek'],
  ['rica rica', 'rica'], ['cap cay', 'capcay'], ['oseng oseng', 'oseng'], ['ubi kayu', 'singkong'],
]

export function canonical(text: string): string {
  let t = ' ' + normalize(text) + ' '
  for (const [from, to] of PHRASES) t = t.split(` ${from} `).join(` ${to} `)
  return t.trim().split(' ').filter((s) => s.length > 0).map((w) => SYNONYMS[w] ?? w).join(' ')
}

export const meaningfulTokens = (text: string): Set<string> =>
  new Set(tokens(text).filter((t) => !STOPWORDS.has(t) && t.length > 1))

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  let curr = new Array<number>(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[b.length]
}

interface Key { text: string; tokens: Set<string>; ref: FoodReference }
export interface Match { reference: FoodReference; score: number }

export class FoodMatcher {
  private keys: Key[] = []
  private exact = new Map<string, FoodReference>()

  constructor(refs: FoodReference[]) {
    for (const ref of refs) {
      const names = [...new Set([ref.name, ...ref.aliases].map(canonical).filter((n) => n.length > 0))]
      for (const n of names) {
        this.keys.push({ text: n, tokens: meaningfulTokens(n), ref })
        if (!this.exact.has(n)) this.exact.set(n, ref)
      }
    }
  }

  match(name: string, cookingMethod?: string | null, minScore = DEFAULT_MIN_SCORE): Match | null {
    const normalized = canonical(name)
    if (!normalized) return null
    const exact = this.exact.get(normalized)
    if (exact) return { reference: exact, score: 1 }

    const method = cookingMethod ? canonical(cookingMethod) : ''
    if (method && !normalized.includes(method)) {
      const withMethod = this.exact.get(`${normalized} ${method}`)
      if (withMethod) return { reference: withMethod, score: 0.95 }
    }
    const queryTokens = new Set([...meaningfulTokens(normalized), ...(method ? meaningfulTokens(method) : [])])
    if (queryTokens.size === 0) return null

    let best: Match | null = null
    for (const key of this.keys) {
      const score = this.similarity(normalized, queryTokens, key, true)
      if (score >= minScore && (!best || score > best.score || (score === best.score && key.text.length < best.reference.name.length))) {
        best = { reference: key.ref, score }
      }
    }
    return best
  }

  /** Pencarian untuk input manual, diurutkan dari paling relevan. */
  search(query: string, limit = 30): FoodReference[] {
    const q = canonical(query)
    if (!q) return []
    const qTokens = meaningfulTokens(q)
    const scored = new Map<string, [FoodReference, number]>()
    for (const key of this.keys) {
      const s = key.text === q ? 1 : key.text.startsWith(q) ? 0.9 : key.text.includes(q) ? 0.8
        // Semua kata makanan ini ada di ketikan ("seblak warung bu ani" → Seblak).
        : key.tokens.size > 0 && [...key.tokens].every((t) => qTokens.has(t)) ? Math.max(0.6, this.similarity(q, qTokens, key, false) * 0.75)
        : this.similarity(q, qTokens, key, false) * 0.75
      if (s >= 0.4) {
        const prev = scored.get(key.ref.id)
        if (!prev || s > prev[1]) scored.set(key.ref.id, [key.ref, s])
      }
    }
    return [...scored.values()]
      .sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name))
      .slice(0, limit)
      .map((x) => x[0])
  }

  /** strict (pencocokan hasil AI): tolak padanan yang hanya sama di kata umum. Pencarian manual tetap longgar. */
  private similarity(normalized: string, queryTokens: Set<string>, key: Key, strict: boolean): number {
    if (key.tokens.size === 0) return 0
    let common = 0
    let specificCommon = false
    for (const t of queryTokens) {
      if (!key.tokens.has(t)) continue
      common++
      if (!GENERIC.has(t)) specificCommon = true
    }
    let missingSpecific = false
    for (const t of queryTokens) if (!GENERIC.has(t) && !key.tokens.has(t)) missingSpecific = true
    const dice = strict && common > 0 && !specificCommon && missingSpecific ? 0 : (2 * common) / (queryTokens.size + key.tokens.size)
    const longest = Math.max(normalized.length, key.text.length)
    let typo = 0
    if (Math.min(normalized.length, key.text.length) >= 5 && Math.abs(normalized.length - key.text.length) <= longest * 0.12) {
      typo = 1 - levenshtein(normalized, key.text) / longest
    }
    return Math.max(dice, typo >= 0.88 ? typo : 0)
  }
}
