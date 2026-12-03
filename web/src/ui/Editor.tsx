import { useEffect, useMemo, useState } from 'preact/hooks'
import { evaluate, type Draft } from '../data/analyze'
import { foodDb } from '../data/config'
import { addUserFood } from '../data/userFoods'
import { deleteMeal, deletePhoto, getMeal, saveMeal } from '../data/db'
import { applyReference, fillMagnesium, fromReference, implausible, MAGNESIUM_DEFAULT_TARGET, rescale, SODIUM_LIMIT_MG, SUGAR_LIMIT_G } from '../domain/nutrition'
import { MEAL_LABEL, MEAL_TYPES, macroSplit, mealTotal, nutrients, SOURCE_LABEL, type FoodItem, type FoodReference, type MealType } from '../domain/types'
import { Bar, Field, Grade, Photo, Segmented, Sheet, toast } from './components'
import { eatenAtFor } from './Capture'
import { epochDay, fmtFull, dayOf, int, navigate, one } from './util'

let draft: Draft | null = null
/** Hasil analisa yang menunggu diperiksa pengguna sebelum disimpan. */
export const setDraft = (d: Draft) => { draft = d }

const PORTIONS: [number, string][] = [[0.5, '½'], [0.75, '¾'], [1, '1'], [1.5, '1½'], [2, '2']]

export function Editor(props: { id: string; params: URLSearchParams }) {
  const isNew = props.id === 'baru'
  const [meal, setMeal] = useState<Draft | null>(null)
  const [portion, setPortion] = useState(1)
  const [editing, setEditing] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (isNew) {
      if (draft) {
        setMeal(draft)
        draft = null
      } else {
        const day = Number(props.params.get('day') ?? epochDay())
        const type = (props.params.get('type') as MealType) || 'CAMILAN'
        const now = Date.now()
        setMeal({
          eatenAt: eatenAtFor(day, type), mealType: type, menuName: '', photoId: null, confidence: null, items: [],
          grade: null, assessments: [], aiNotes: null, suggestions: [], userNote: null, favorite: false, createdAt: now, updatedAt: now,
        })
        setAdding(true)
      }
    } else getMeal(Number(props.id)).then((m) => (m ? setMeal(m) : navigate('/beranda')))
  }, [props.id])

  // Nilai gizi (A–E) & saran diperbarui setiap elemen/waktu makan berubah.
  const itemsKey = meal ? JSON.stringify(meal.items) + meal.mealType : ''
  useEffect(() => {
    if (!meal) return
    let alive = true
    evaluate(meal).then((e) => alive && setMeal((cur) => (cur ? { ...cur, grade: e.grade, assessments: e.assessments, suggestions: e.suggestions } : cur)))
    return () => { alive = false }
  }, [itemsKey])

  const total = useMemo(() => (meal ? mealTotal(meal) : null), [meal])
  if (!meal || !total) return <div class="screen no-tabs"><div class="skeleton" style={{ height: 300 }} /></div>

  const update = (items: FoodItem[]) => setMeal({ ...meal, items })
  const split = macroSplit(total)

  async function setPortionFactor(f: number) {
    const ratio = f / portion
    const { byId } = await foodDb()
    update(meal!.items.map((i) => rescale(i, i.grams * ratio, i.source === 'DB' && i.foodRefId ? byId.get(i.foodRefId) ?? null : null)))
    setPortion(f)
  }

  async function save() {
    if (!meal!.items.length) return toast('Tambahkan minimal satu makanan')
    setSaving(true)
    try {
      const evaluated = await evaluate({ ...meal!, menuName: meal!.menuName.trim() || meal!.items[0].name })
      await saveMeal(evaluated)
      toast(isNew ? 'Tersimpan ✓' : 'Perubahan disimpan ✓')
      navigate('/beranda')
    } catch (e) {
      const full = (e as DOMException).name === 'QuotaExceededError'
      toast(full ? 'Memori HP penuh. Hapus foto/aplikasi lain lalu coba lagi.' : 'Gagal menyimpan, coba lagi')
      setSaving(false)
    }
  }

  async function remove() {
    if (isNew) {
      if (meal!.photoId) await deletePhoto(meal!.photoId)
      navigate('/beranda')
      return
    }
    if (!confirm('Hapus catatan ini?')) return
    const removed = await deleteMeal(meal!.id!, true)
    navigate('/beranda')
    let undone = false
    toast('Catatan dihapus', { label: 'Urungkan', run: () => { undone = true; if (removed) saveMeal({ ...removed, id: undefined }) } })
    // Foto baru benar-benar dihapus setelah kesempatan Urungkan lewat.
    setTimeout(() => { if (!undone && removed?.photoId) deletePhoto(removed.photoId) }, 9000)
  }

  const time = new Date(meal.eatenAt)
  const timeStr = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`

  return (
    <div class="screen no-tabs">
      <div class="row between">
        <button class="link" onClick={() => (isNew ? remove() : history.back())}>← {isNew ? 'Batal' : 'Kembali'}</button>
        <b>{isNew ? 'Periksa hasil' : 'Detail makanan'}</b>
        <span style={{ width: 60 }} />
      </div>

      {meal.photoId && <Photo id={meal.photoId} class="" style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover', borderRadius: 24 }} />}

      <div class="card col">
        <Field label="Nama menu"><input class="input" value={meal.menuName} placeholder="mis. Nasi pecel" onInput={(e) => setMeal({ ...meal, menuName: e.currentTarget.value })} /></Field>
        <Segmented<MealType> options={MEAL_TYPES.map((t) => [t, MEAL_LABEL[t].replace('Makan ', '')])} value={meal.mealType} onChange={(t) => setMeal({ ...meal, mealType: t })} />
        <div class="row">
          <span class="sub grow">{fmtFull(dayOf(meal.eatenAt))}</span>
          <input class="input" type="time" style={{ width: 130 }} value={timeStr} onChange={(e) => {
            const [h, m] = e.currentTarget.value.split(':').map(Number)
            const d = new Date(meal.eatenAt)
            d.setHours(h, m)
            setMeal({ ...meal, eatenAt: d.getTime() })
          }} />
        </div>
      </div>

      {/* Ringkasan gizi */}
      <div class="card">
        <div class="row between">
          <div>
            <div style={{ fontSize: 36, fontWeight: 800, lineHeight: 1 }}>{int(total.calories)}</div>
            <div class="sub">kkal</div>
          </div>
          <Grade grade={meal.grade} size={40} />
        </div>
        <div class="grid2" style={{ marginTop: 12 }}>
          {([['Protein', total.protein, split.proteinPct, 'var(--protein)'], ['Karbo', total.carbs, split.carbsPct, 'var(--carbs)'], ['Lemak', total.fat, split.fatPct, 'var(--fat)'], ['Serat', total.fiber, null, 'var(--fiber)']] as const).map(([l, v, pct, c]) => (
            <div key={l}>
              <div class="row between"><span class="sub">{l}</span><b>{one(v)} g</b></div>
              <Bar value={pct != null ? pct / 100 : v / 30} color={c} />
            </div>
          ))}
        </div>
        <div class="grid2" style={{ marginTop: 12 }}>
          <div><span class="small">🍬 Gula</span> <b>{one(total.sugar)} g</b> <span class="small">({Math.round((total.sugar / SUGAR_LIMIT_G) * 100)}% batas)</span></div>
          <div><span class="small">🧂 Natrium</span> <b>{int(total.sodium)} mg</b> <span class="small">({Math.round((total.sodium / SODIUM_LIMIT_MG) * 100)}%)</span></div>
          <div><span class="small">🥬 Magnesium</span> <b>{int(total.magnesium)} mg</b> <span class="small">({Math.round((total.magnesium / MAGNESIUM_DEFAULT_TARGET) * 100)}% kebutuhan)</span></div>
        </div>
      </div>

      {(meal.assessments.length > 0 || meal.aiNotes) && (
        <div class="card col">
          <div class="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {meal.assessments.map((a) => <span key={a} class={`chip ${['Seimbang', 'Kaya serat', 'Protein baik'].includes(a) ? 'good' : 'warn'}`}>{a}</span>)}
          </div>
          {meal.suggestions.map((s) => <div key={s} class="sub">💡 {s}</div>)}
          {meal.aiNotes && <div class="sub">🤖 {meal.aiNotes}</div>}
        </div>
      )}

      <div class="card">
        <div class="row between"><span class="sub">Porsi yang dimakan</span></div>
        <Segmented<string> options={PORTIONS.map(([f, l]) => [String(f), l])} value={String(portion)} onChange={(v) => setPortionFactor(Number(v))} />
      </div>

      <h2>Elemen ({meal.items.length})</h2>
      {meal.items.map((item, idx) => {
        const warn = implausible(item)
        return (
          <div class="card tap" key={idx} onClick={() => setEditing(idx)} role="button">
            <div class="row between">
              <div class="grow">
                <div class="ellipsis" style={{ fontWeight: 700 }}>{item.name}</div>
                <div class="small">{int(item.grams)} g · P {one(item.nutrients.protein)} · K {one(item.nutrients.carbs)} · L {one(item.nutrients.fat)} · Mg {int(item.nutrients.magnesium)} mg</div>
                <div class="row" style={{ gap: 6, marginTop: 4 }}>
                  <span class="chip">{SOURCE_LABEL[item.source]}</span>
                  {warn && <span class="chip warn">△ {warn}</span>}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}><b style={{ fontSize: 20 }}>{int(item.nutrients.calories)}</b><div class="small">kkal</div></div>
            </div>
          </div>
        )
      })}
      <button class="btn ghost block" onClick={() => setAdding(true)}>+ Tambah elemen</button>

      <button class="btn block" onClick={save} disabled={saving}>{saving ? 'Menyimpan…' : isNew ? 'Simpan' : 'Simpan perubahan'}</button>
      {!isNew && <button class="btn danger block" onClick={remove}>Hapus catatan</button>}

      {editing !== null && meal.items[editing] && (
        <ItemSheet
          item={meal.items[editing]}
          onClose={() => setEditing(null)}
          onDelete={() => { update(meal.items.filter((_, i) => i !== editing)); setEditing(null) }}
          onSave={(it) => { update(meal.items.map((x, i) => (i === editing ? it : x))); setEditing(null) }}
        />
      )}
      {adding && <AddSheet onClose={() => setAdding(false)} onAdd={(it) => { setMeal({ ...meal, items: [...meal.items, it], menuName: meal.menuName || it.name }); setAdding(false) }} />}
    </div>
  )
}

/** Ubah nama/gram satu elemen; nama baru dicocokkan lagi ke database. */
function ItemSheet(props: { item: FoodItem; onClose: () => void; onDelete: () => void; onSave: (i: FoodItem) => void }) {
  const [name, setName] = useState(props.item.name)
  const [grams, setGrams] = useState(String(Math.round(props.item.grams)))
  async function save() {
    const { matcher, byId } = await foodDb()
    let it = props.item
    if (name.trim() && name.trim() !== it.name) {
      const renamed = { ...it, name: name.trim() }
      const m = matcher.match(renamed.name, renamed.cookingMethod)
      it = m ? applyReference(renamed, m.reference) : it.source === 'DB' ? { ...renamed, source: 'MANUAL', foodRefId: null } : renamed
    }
    const g = Number(grams.replace(',', '.'))
    const ref = it.source === 'DB' && it.foodRefId ? byId.get(it.foodRefId) ?? null : null
    props.onSave(g > 0 ? rescale(it, g, ref) : it)
  }
  return (
    <Sheet onClose={props.onClose} label="Ubah elemen">
      <div class="col">
        <h2>Ubah elemen</h2>
        <Field label="Nama"><input class="input" value={name} onInput={(e) => setName(e.currentTarget.value)} /></Field>
        <Field label="Berat (gram)"><input class="input" inputMode="decimal" value={grams} onInput={(e) => setGrams(e.currentTarget.value)} /></Field>
        <div class="row" style={{ gap: 6 }}>
          {[0.5, 0.75, 1.25, 1.5].map((f) => (
            <button key={f} class="btn small ghost" onClick={() => setGrams(String(Math.round(props.item.grams * f)))}>×{String(f).replace('.', ',')}</button>
          ))}
        </div>
        <button class="btn block" onClick={save}>Simpan</button>
        <button class="btn danger block" onClick={props.onDelete}>Hapus elemen</button>
      </div>
    </Sheet>
  )
}

/** Tambah dari database makanan Indonesia, atau isi manual. */
function AddSheet(props: { onClose: () => void; onAdd: (i: FoodItem) => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<FoodReference[]>([])
  const [picked, setPicked] = useState<FoodReference | null>(null)
  const [grams, setGrams] = useState('')
  const [manual, setManual] = useState(false)
  const [m, setM] = useState({ name: '', grams: '100', kcal: '', protein: '', carbs: '', fat: '' })
  const [remember, setRemember] = useState(true)
  const openManual = () => { setM((x) => ({ ...x, name: x.name || q.trim() })); setManual(true) }

  useEffect(() => {
    let alive = true
    const t = setTimeout(() => foodDb().then(({ matcher }) => alive && setResults(q.trim() ? matcher.search(q, 30) : [])), 120)
    return () => { alive = false; clearTimeout(t) }
  }, [q])

  const num = (v: string) => Number(v.replace(',', '.')) || 0
  if (picked) {
    const g = num(grams) || picked.defaultServingG
    const n = fromReference(picked, g)
    return (
      <Sheet onClose={props.onClose} label="Tambah makanan">
        <div class="col">
          <h2>{picked.name}</h2>
          <div class="sub">{picked.servingLabel ? `${picked.servingLabel} ≈ ${int(picked.defaultServingG)} g` : `Porsi umum ${int(picked.defaultServingG)} g`}</div>
          <Field label="Berat (gram)"><input class="input" inputMode="decimal" value={grams} placeholder={String(picked.defaultServingG)} onInput={(e) => setGrams(e.currentTarget.value)} /></Field>
          <div class="card"><b>{int(n.calories)} kkal</b> <span class="small">· P {one(n.protein)} · K {one(n.carbs)} · L {one(n.fat)} g · Mg {int(n.magnesium)} mg</span></div>
          <button class="btn block" onClick={() => props.onAdd(fillMagnesium({ name: picked.name, grams: g, nutrients: n, source: 'DB', foodRefId: picked.id, category: picked.category }, picked))}>Tambahkan</button>
          <button class="link" onClick={() => setPicked(null)}>← Pilih makanan lain</button>
        </div>
      </Sheet>
    )
  }
  if (manual) {
    const valid = m.name.trim() && num(m.grams) > 0 && m.kcal !== ''
    return (
      <Sheet onClose={props.onClose} label="Isi manual">
        <div class="col">
          <h2>Isi manual</h2>
          <p class="sub" style={{ margin: 0 }}>Isi nilai untuk porsi yang dimakan. Lihat label gizi kemasan bila ada.</p>
          <Field label="Nama"><input class="input" value={m.name} onInput={(e) => setM({ ...m, name: e.currentTarget.value })} /></Field>
          <div class="grid2">
            <Field label="Berat (g)"><input class="input" inputMode="decimal" value={m.grams} onInput={(e) => setM({ ...m, grams: e.currentTarget.value })} /></Field>
            <Field label="Kalori (kkal)"><input class="input" inputMode="decimal" value={m.kcal} onInput={(e) => setM({ ...m, kcal: e.currentTarget.value })} /></Field>
            <Field label="Protein (g)"><input class="input" inputMode="decimal" value={m.protein} onInput={(e) => setM({ ...m, protein: e.currentTarget.value })} /></Field>
            <Field label="Karbo (g)"><input class="input" inputMode="decimal" value={m.carbs} onInput={(e) => setM({ ...m, carbs: e.currentTarget.value })} /></Field>
            <Field label="Lemak (g)"><input class="input" inputMode="decimal" value={m.fat} onInput={(e) => setM({ ...m, fat: e.currentTarget.value })} /></Field>
          </div>
          <label class="row small" style={{ gap: 8 }}>
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.currentTarget.checked)} style={{ width: 20, height: 20 }} />
            Simpan ke “Makanan saya” agar bisa dicari lagi
          </label>
          <button class="btn block" disabled={!valid} onClick={async () => {
            const n = nutrients({ calories: num(m.kcal), protein: num(m.protein), carbs: num(m.carbs), fat: num(m.fat) })
            const saved = remember ? await addUserFood(m.name, n, num(m.grams)) : null
            props.onAdd(fillMagnesium({ name: m.name.trim(), grams: num(m.grams), source: 'MANUAL', nutrients: n, foodRefId: saved?.id ?? null }, null))
          }}>Tambahkan</button>
          <button class="link" onClick={() => setManual(false)}>← Cari di database</button>
        </div>
      </Sheet>
    )
  }
  return (
    <Sheet onClose={props.onClose} label="Cari makanan">
      <div class="col">
        <h2>Tambah makanan</h2>
        <input class="input" autoFocus placeholder="Cari: nasi uduk, tempe, soto…" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
        <div style={{ maxHeight: '50dvh', overflow: 'auto' }}>
          {results.map((r) => (
            <div key={r.id} class="meal-row" onClick={() => { setPicked(r); setGrams(String(r.defaultServingG)) }} role="button">
              <div class="grow">
                <div class="ellipsis" style={{ fontWeight: 600 }}>{r.name}</div>
                <div class="small">{r.source === 'USER' ? '⭐ Makanan saya · ' : ''}{int(r.per100g.calories)} kkal / 100 g</div>
              </div>
              <span class="link">+</span>
            </div>
          ))}
          {q.trim() && results.length === 0 && <div class="empty small">Belum ada di database. Isi manual sekali, lalu simpan ke “Makanan saya” agar lain kali tinggal dicari.</div>}
        </div>
        <button class={`btn block ${q.trim() && results.length === 0 ? '' : 'ghost'}`} onClick={openManual}>✏️ Isi manual{q.trim() && results.length === 0 ? ` “${q.trim()}”` : ''}</button>
      </div>
    </Sheet>
  )
}
