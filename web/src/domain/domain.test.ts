import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toReference, type FoodDbFile } from './foods'
import { FoodMatcher, levenshtein } from './matcher'
import { applyReference, dayStatus, fillMagnesium, magnesiumForItem, magnesiumTarget, rescale } from './nutrition'
import { MealScorer, type InsightRules } from './scoring'
import { bmiCategory, bmr, calculateTarget } from './tdee'
import { nutrients, type FoodItem, type UserProfile } from './types'

const remote = (f: string) => JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'remote', f), 'utf8'))
const db = remote('food_db.json') as FoodDbFile
const refs = db.foods.map(toReference)
const matcher = new FoodMatcher(refs)
const idOf = (name: string, method?: string) => matcher.match(name, method)?.reference.id ?? null

// Kasus sama dengan FoodMatcherTest Android: hasil web harus identik.
describe('pencocokan database makanan', () => {
  it('cocok persis lewat alias', () => {
    expect(idOf('NASI')).toBe('nasi_putih')
    expect(idOf('Rendang Sapi')).toBe('rendang_daging')
    expect(idOf('fried chicken')).toBe('ayam_goreng_tepung')
  })
  it('metode masak membantu memilih varian', () => {
    expect(idOf('Ayam', 'bakar')).toBe('ayam_bakar')
    expect(idOf('Ikan', 'goreng')).toBe('ikan_goreng')
  })
  it('kemiripan token & ejaan lain', () => {
    expect(idOf('Gado-gado')).toBe('gado_gado')
    expect(idOf('Ayam goreng tepung renyah')).toBe('ayam_goreng_tepung')
    expect(idOf('Telur dadar padang tebal')).toBe('telur_dadar')
    expect(idOf('Ayam suir bumbu Bali')).toBe('ayam_suwir_bumbu_bali')
    expect(idOf('Telor balado')).toBe('telur_balado')
    expect(idOf('Sambel ijo')).toBe('sambal_ijo')
    expect(idOf('pete')).toBe('petai')
    expect(idOf('Hotto Purto')).toBe('hotto_purto')
    expect(idOf('Ultra Milk Coklat')).toBe('ultra_milk_cokelat')
    expect(idOf('Cumi balado')).toBe('cumi_balado')
    expect(idOf('tempe gorng')).toBe('tempe_goreng')
  })
  it('pencarian manual mengutamakan awalan', () => {
    const r = matcher.search('soto')
    expect(r.length).toBeGreaterThan(0)
    expect(r[0].name.toLowerCase().startsWith('soto')).toBe(true)
  })
  it('hanya sama di kata umum bukan padanan', () => {
    const ref = (id: string, name: string, aliases: string[] = []) =>
      toReference({ id, name, aliases, category: 'hidangan', kcal: 100, protein: 0, carbs: 0, fat: 0, fiber: 0, servingG: 100, source: 'TES' } as FoodDbFile['foods'][number])
    const small = new FoodMatcher([ref('es_campur', 'Es campur', ['sop buah']), ref('tempe_goreng', 'Tempe goreng')])
    expect(small.match('Sop kikil')).toBeNull()
    expect(small.match('Tahu goreng')).toBeNull()
    expect(small.match('Tempe goreng crispy')?.reference.id).toBe('tempe_goreng')
    expect(small.search('sop kikil').some((r) => r.id === 'es_campur')).toBe(true)
  })
  it('bahan dan menu tambahan v7 dikenali', () => {
    expect(idOf('Sop kikil')).toBe('sop_kikil')
    expect(idOf('Susu sapi')).toBe('susu_sapi_full_cream')
    expect(idOf('Ikan nila')).toBe('ikan_nila_mentah')
    expect(idOf('Dada ayam')).toBe('dada_ayam_rebus')
    expect(idOf('Makaroni')).toBe('makaroni_matang')
    expect(idOf('Kedelai')).toBe('kedelai_kering')
    expect(idOf('Sambal goreng krecek')).toBe('sambal_goreng_krecek')
  })
  it('pencarian nama panjang tetap menampilkan makanan dasarnya', () => {
    expect(matcher.search('seblak warung bu ani').some((r) => r.id.startsWith('seblak'))).toBe(true)
  })
  it('levenshtein', () => {
    expect(levenshtein('tempe', 'tempeh')).toBe(1)
    expect(levenshtein('abc', '')).toBe(3)
  })
})

const profile = (p: Partial<UserProfile> = {}): UserProfile => ({
  name: 'Uji', age: 30, sex: 'PRIA', heightCm: 170, weightKg: 75, activityLevel: 'SEDANG', goal: 'JAGA', ...p,
})

describe('target harian', () => {
  it('BMR Mifflin-St Jeor', () => {
    expect(bmr('PRIA', 75, 170, 30)).toBeCloseTo(1667.5)
    expect(bmr('WANITA', 55, 158, 25)).toBeCloseTo(1251.5)
  })
  it('TDEE & pembulatan sama dengan Android', () => {
    const t = calculateTarget(profile())
    expect(t.bmr).toBe(1668)
    expect(t.tdee).toBe(2585)
    expect(t.calories).toBe(2580)
    expect(t.magnesiumMg).toBe(360)
  })
  it('defisit maks 500 kkal, surplus maks 300', () => {
    expect(calculateTarget(profile({ goal: 'TURUN' })).calories).toBe(2080)
    const up = calculateTarget(profile({ goal: 'NAIK' }))
    expect(up.adjustment).toBeGreaterThan(0)
    expect(up.adjustment).toBeLessThanOrEqual(305)
  })
  it('target manual terlalu rendah dinaikkan', () => {
    const t = calculateTarget(profile({ customCalories: 900 }))
    expect(t.calories).toBe(1500)
    expect(t.warnings.length).toBeGreaterThan(0)
  })
  it('kategori BMI Asia', () => {
    expect(bmiCategory(22)).toBe('Normal')
    expect(bmiCategory(24)).toBe('Berlebih')
    expect(bmiCategory(27)).toBe('Obesitas I')
    expect(bmiCategory(17)).toBe('Berat badan kurang')
  })
})

describe('gizi & magnesium', () => {
  const tempe = refs.find((r) => r.name === 'Tempe goreng')!
  it('elemen dari DB memakai magnesium DB', () => {
    const item: FoodItem = { name: 'Tempe goreng', grams: 50, nutrients: nutrients({ calories: 110, magnesium: 9 }), source: 'AI' }
    const applied = applyReference(item, tempe)
    expect(applied.source).toBe('DB')
    expect(applied.nutrients.magnesium).toBeCloseTo(tempe.per100g.magnesium / 2)
    expect(applied.aiCalories).toBe(110)
    expect(rescale(applied, 100, tempe).nutrients.magnesium).toBeCloseTo(tempe.per100g.magnesium)
  })
  it('perkiraan magnesium tanpa DB', () => {
    const teh: FoodItem = { name: 'Teh botol', grams: 350, nutrients: nutrients({ calories: 140 }), source: 'KEMASAN', category: 'kemasan' }
    expect(magnesiumForItem(teh, null)).toBeLessThan(30)
    const minyak: FoodItem = { name: 'Minyak', grams: 10, nutrients: nutrients({ calories: 90 }), source: 'AI', category: 'minyak_lemak' }
    expect(magnesiumForItem(minyak, null)).toBe(0)
    const ada: FoodItem = { ...teh, nutrients: nutrients({ magnesium: 12 }) }
    expect(fillMagnesium(ada, null).nutrients.magnesium).toBe(12)
  })
  it('AKG magnesium', () => {
    expect(magnesiumTarget('PRIA', 30)).toBe(360)
    expect(magnesiumTarget('WANITA', 25)).toBe(330)
  })
  it('status hari ±10%', () => {
    expect(dayStatus(0, 2000)).toBe('KOSONG')
    expect(dayStatus(2300, 2000)).toBe('LEBIH')
    expect(dayStatus(1700, 2000)).toBe('KURANG')
    expect(dayStatus(2100, 2000)).toBe('SESUAI')
  })
})

describe('penilaian makanan', () => {
  const scorer = new MealScorer(remote('insight_rules.json') as InsightRules)
  const item = (name: string, kcal: number, p: number, c: number, f: number, category?: string): FoodItem => ({
    name, grams: 100, nutrients: nutrients({ calories: kcal, protein: p, carbs: c, fat: f }), source: 'AI', category,
  })
  it('piring seimbang mendapat nilai baik', () => {
    const r = scorer.analyze(
      [item('Nasi merah', 160, 3, 34, 1, 'karbo'), item('Ayam bakar', 200, 28, 2, 9, 'lauk_hewani'), item('Sayur bening bayam', 40, 3, 6, 1, 'sayur')],
      'MAKAN_SIANG', 2000,
    )
    expect(['A', 'B']).toContain(r.grade)
  })
  it('gorengan & minuman manis menurunkan nilai', () => {
    const r = scorer.analyze(
      [item('Mie goreng', 450, 9, 60, 18, 'hidangan'), item('Bakwan goreng', 280, 4, 30, 16, 'gorengan'), item('Es teh manis', 120, 0, 30, 0, 'minuman')],
      'MAKAN_SIANG', 2000,
    )
    expect(r.score).toBeLessThan(70)
    expect(r.suggestions.length).toBeGreaterThan(0)
  })
})
