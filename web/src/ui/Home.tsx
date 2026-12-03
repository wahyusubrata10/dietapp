import { useEffect, useState } from 'preact/hooks'
import { allPending, kvGet, mealsBetween, allExercises } from '../data/db'
import { API_KEY } from '../data/gemini'
import { getProfile, getTarget } from '../data/profile'
import { processQueue } from '../data/analyze'
import { dayStatus, DAY_STATUS_SYMBOL, MAGNESIUM_DEFAULT_TARGET, SODIUM_LIMIT_MG, SUGAR_LIMIT_G } from '../domain/nutrition'
import { MEAL_EMOJI, MEAL_LABEL, MEAL_TYPES, mealTotal, sumN, type Meal, type MealType } from '../domain/types'
import { Bar, Grade, Photo, Ring, toast } from './components'
import { dayOf, dayStart, epochDay, fmtFull, fmtTime, fmtWeekday, int, navigate, useLive } from './util'

const MEAL_SHARE: Record<MealType, number> = { SARAPAN: 0.25, MAKAN_SIANG: 0.35, MAKAN_MALAM: 0.3, CAMILAN: 0.1 }

/** Hari yang sedang dilihat di Beranda (diingat saat pindah layar). */
let selectedDay = epochDay()
export const homeSelectedDay = () => selectedDay

export function Home() {
  const [day, setDay] = useState(selectedDay)
  useEffect(() => { selectedDay = day }, [day])
  const today = epochDay()

  const data = useLive(async () => {
    const [profile, target, pending, key, exercises] = await Promise.all([getProfile(), getTarget(), allPending(), kvGet<string>(API_KEY), allExercises()])
    const from = today - 6
    const week = await mealsBetween(dayStart(from), dayStart(today + 1))
    const meals = day >= from ? week.filter((m) => dayOf(m.eatenAt) === day) : await mealsBetween(dayStart(day), dayStart(day + 1))
    return { profile, target, pending, hasKey: !!key, meals: meals.sort((a, b) => a.eatenAt - b.eatenAt), week, exercises }
  }, [day])

  // Antrian foto diproses saat Beranda dibuka & saat kembali online.
  useEffect(() => {
    const run = () => processQueue().then((n) => n > 0 && toast(`${n} foto dari antrian selesai dianalisa`))
    run()
    addEventListener('online', run)
    return () => removeEventListener('online', run)
  }, [])

  if (!data) return <div class="screen"><div class="skeleton" style={{ height: 80 }} /><div class="skeleton" style={{ height: 320 }} /></div>
  const { profile, target, meals, week, pending, hasKey, exercises } = data
  const total = sumN(meals.map(mealTotal))
  const burned = exercises.filter((e) => e.epochDay === day).reduce((a, e) => a + e.calories, 0)
  const budget = (target?.calories ?? 2000) + burned
  const remaining = budget - total.calories
  const over = remaining < 0
  const hour = new Date().getHours()
  const greeting = hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 19 ? 'Selamat sore' : 'Selamat malam'

  return (
    <div class="screen">
      <div class="row between">
        <div class="grow">
          <div class="sub" style={{ color: 'var(--primary)', fontWeight: 700 }}>{fmtFull(day)} · {greeting}</div>
          <h1>Halo, {profile?.name.split(' ')[0] ?? ''} 👋</h1>
        </div>
      </div>

      {/* Strip 7 hari */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6 }}>
        {Array.from({ length: 7 }, (_, i) => today - 6 + i).map((d) => {
          const kc = week.filter((m) => dayOf(m.eatenAt) === d).reduce((a, m) => a + mealTotal(m).calories, 0)
          const st = dayStatus(kc, target?.calories ?? null)
          const sel = d === day
          return (
            <button key={d} onClick={() => setDay(d)} aria-label={`${fmtFull(d)}, ${int(kc)} kkal`} aria-pressed={sel}
              style={{
                border: '1px solid var(--line)', borderRadius: 16, padding: '8px 0', minHeight: 64,
                background: sel ? 'var(--primary)' : 'var(--card)', color: sel ? 'var(--primary-ink)' : 'var(--ink)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, cursor: 'pointer',
              }}>
              <span style={{ fontSize: 11, opacity: 0.8 }}>{fmtWeekday(d)}</span>
              <b style={{ fontSize: 17 }}>{new Date(dayStart(d)).getDate()}</b>
              <span style={{ fontSize: 10, opacity: 0.85 }}>{DAY_STATUS_SYMBOL[st] || '·'}</span>
            </button>
          )
        })}
      </div>

      {!hasKey && (
        <div class="card warn tap" onClick={() => navigate('/pengaturan')}>
          <b>Isi API key Gemini</b>
          <div class="sub">Analisa foto butuh API key gratis dari Google AI Studio. Ketuk untuk mengisi.</div>
        </div>
      )}
      {pending.length > 0 && (
        <div class="card">
          <b>{pending.length} foto menunggu dianalisa</b>
          <div class="sub">{pending[0].lastError ?? 'Akan diproses otomatis saat online.'}</div>
          <button class="btn small ghost" style={{ marginTop: 8 }} onClick={() => processQueue().then((n) => toast(n ? `${n} foto selesai` : 'Belum berhasil, dicoba lagi nanti'))}>Coba sekarang</button>
        </div>
      )}

      {/* Hero kalori */}
      <div class="hero">
        <div class="row between">
          <b>Sisa kalori {day === today ? 'hari ini' : ''}</b>
          <span class="chip" style={{ background: 'rgba(255,255,255,0.16)', color: '#fff' }}>
            {total.calories > 0 ? `${Math.round((total.calories / budget) * 100)}% terpakai` : 'Mulai catat'}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', margin: '12px 0' }}>
          <Ring value={total.calories / budget} size={196} stroke={16} color="#fff" track="rgba(255,255,255,0.18)" overColor="#ffd27a">
            <div style={{ fontSize: 44, fontWeight: 800, lineHeight: 1 }}>{int(Math.abs(remaining))}</div>
            <div class="sub">{over ? 'kkal di atas jatah' : 'kkal tersisa'}</div>
          </Ring>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', textAlign: 'center' }}>
          <div><div class="sub">Masuk</div><b style={{ fontSize: 20 }}>{int(total.calories)}</b></div>
          <div><div class="sub">Olahraga</div><b style={{ fontSize: 20 }}>{burned ? `+${int(burned)}` : '0'}</b></div>
          <div><div class="sub">Jatah</div><b style={{ fontSize: 20 }}>{int(budget)}</b></div>
        </div>
        {target && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 16 }}>
            {([['Protein', total.protein, target.proteinG, '#ff9c8f'], ['Karbo', total.carbs, target.carbsG, '#ffd27a'], ['Lemak', total.fat, target.fatG, '#a9c4ff'], ['Serat', total.fiber, target.fiberG, '#5fe0a8']] as const).map(([label, v, t, c]) => (
              <div key={label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <Ring value={v / t} size={52} stroke={5} color={c} track="rgba(255,255,255,0.18)">
                  <span style={{ fontSize: 11, fontWeight: 800 }}>{Math.min(999, Math.round((v / t) * 100))}%</span>
                </Ring>
                <span style={{ fontSize: 12, marginTop: 4 }}>{label}</span>
                <span class="sub" style={{ fontSize: 11 }}>{Math.round(v)}/{t} g</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div class="grid2">
        <button class="btn" onClick={() => navigate(`/foto?day=${day}`)}>📷 Foto makanan</button>
        <button class="btn ghost" onClick={() => navigate(`/makan/baru?day=${day}`)}>✏️ Isi manual</button>
      </div>

      {meals.length === 0 && day === today && week.length === 0 && (
        <div class="card soft">
          <b>Foto makanan pertamamu</b>
          <div class="sub">Arahkan kamera ke piring. Kalori &amp; gizinya dihitung otomatis, dan kamu tetap bisa mengoreksinya.</div>
        </div>
      )}

      <h2 style={{ marginTop: 6 }}>{day === today ? 'Makanan hari ini' : `Makanan ${fmtFull(day)}`}</h2>
      {MEAL_TYPES.map((type) => {
        const list = meals.filter((m) => m.mealType === type)
        const kc = list.reduce((a, m) => a + mealTotal(m).calories, 0)
        const suggested = target ? Math.round(target.calories * MEAL_SHARE[type]) : null
        return (
          <div class="card" key={type}>
            <div class="row between">
              <div class="row">
                <span style={{ fontSize: 22 }}>{MEAL_EMOJI[type]}</span>
                <div>
                  <b>{MEAL_LABEL[type]}</b>
                  <div class="small">{list.length ? `${int(kc)} kkal${suggested ? ` dari ±${int(suggested)}` : ''}` : suggested ? `Saran ±${int(suggested)} kkal` : 'Belum dicatat'}</div>
                </div>
              </div>
              <button class="link" aria-label={`Tambah ${MEAL_LABEL[type]}`} onClick={() => navigate(`/foto?day=${day}&type=${type}`)}>+ Tambah</button>
            </div>
            {list.map((m) => <MealRow key={m.id} meal={m} />)}
          </div>
        )
      })}

      {meals.length > 0 && (
        <div class="card">
          <div class="grid2" style={{ gap: 18 }}>
            <Limit label="🍬 Gula" value={total.sugar} limit={SUGAR_LIMIT_G} unit="g" />
            <Limit label="🧂 Natrium" value={total.sodium} limit={SODIUM_LIMIT_MG} unit="mg" />
          </div>
          <div style={{ marginTop: 14 }}>
            <div class="row between">
              <span class="sub">🥬 Magnesium</span>
              <span><b style={{ color: 'var(--fiber)', fontSize: 18 }}>{int(total.magnesium)}</b> <span class="small">/ {target?.magnesiumMg ?? MAGNESIUM_DEFAULT_TARGET} mg</span></span>
            </div>
            <Bar value={total.magnesium / (target?.magnesiumMg ?? MAGNESIUM_DEFAULT_TARGET)} color={total.magnesium >= (target?.magnesiumMg ?? MAGNESIUM_DEFAULT_TARGET) ? 'var(--success)' : 'var(--fiber)'} />
            <div class="small" style={{ marginTop: 4 }}>
              {total.magnesium >= (target?.magnesiumMg ?? MAGNESIUM_DEFAULT_TARGET) ? '✓ Kebutuhan magnesium hari ini terpenuhi' : 'Sumber magnesium: tempe, kacang, bayam/kangkung, alpukat, pisang, nasi merah'}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Limit(props: { label: string; value: number; limit: number; unit: string }) {
  const r = props.value / props.limit
  const color = r > 0.75 ? 'var(--warning)' : 'var(--success)'
  return (
    <div>
      <div class="sub">{props.label}</div>
      <div><b style={{ color, fontSize: 18 }}>{int(props.value)}</b> <span class="small">/ {int(props.limit)} {props.unit}</span></div>
      <Bar value={r} color={color} />
    </div>
  )
}

export function MealRow(props: { meal: Meal; showTime?: boolean }) {
  const m = props.meal
  const t = mealTotal(m)
  return (
    <div class="meal-row" onClick={() => navigate(`/makan/${m.id}`)} role="button" aria-label={`${m.menuName}, ${int(t.calories)} kkal`}>
      <div style={{ position: 'relative' }}>
        <Photo id={m.photoId} />
        <span style={{ position: 'absolute', right: -4, bottom: -4 }}><Grade grade={m.grade} size={22} /></span>
      </div>
      <div class="grow">
        <div class="ellipsis" style={{ fontWeight: 700 }}>{m.menuName}</div>
        <div class="small ellipsis">{fmtTime(m.eatenAt)} · P {Math.round(t.protein)} · K {Math.round(t.carbs)} · L {Math.round(t.fat)} g</div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <b style={{ fontSize: 18 }}>{int(t.calories)}</b>
        <div class="small">kkal</div>
      </div>
    </div>
  )
}
