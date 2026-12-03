import { useState } from 'preact/hooks'
import { mealsBetween } from '../data/db'
import { getTarget } from '../data/profile'
import { dayStatus, DAY_STATUS_LABEL, DAY_STATUS_SYMBOL, type DayStatus } from '../domain/nutrition'
import { mealTotal } from '../domain/types'
import { MealRow } from './Home'
import { dayOf, dayStart, epochDay, fmtFull, fmtMonth, int, useLive } from './util'

const STATUS_STYLE: Record<DayStatus, { bg: string; fg: string }> = {
  KOSONG: { bg: 'var(--card-high)', fg: 'var(--ink-sub)' },
  KURANG: { bg: 'var(--info)', fg: '#fff' },
  SESUAI: { bg: 'var(--primary)', fg: 'var(--primary-ink)' },
  LEBIH: { bg: 'var(--warning)', fg: '#fff' },
}

export function History() {
  const today = epochDay()
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [sel, setSel] = useState(today)
  const data = useLive(async () => {
    const start = month.getTime()
    const end = new Date(month.getFullYear(), month.getMonth() + 1, 1).getTime()
    return { meals: await mealsBetween(start, end), target: await getTarget() }
  }, [month.getTime()])

  const first = epochDay(month)
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const lead = (month.getDay() + 6) % 7 // Senin = kolom pertama
  const byDay = new Map<number, number>()
  for (const m of data?.meals ?? []) byDay.set(dayOf(m.eatenAt), (byDay.get(dayOf(m.eatenAt)) ?? 0) + mealTotal(m).calories)
  const target = data?.target?.calories ?? null
  const logged = [...byDay.values()]
  const onTarget = [...byDay.entries()].filter(([, k]) => dayStatus(k, target) === 'SESUAI').length
  const dayMeals = (data?.meals ?? []).filter((m) => dayOf(m.eatenAt) === sel).sort((a, b) => a.eatenAt - b.eatenAt)
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))

  return (
    <div class="screen">
      <h1>Riwayat</h1>
      <div class="card">
        <div class="row between">
          <button class="link" onClick={() => shift(-1)} aria-label="Bulan sebelumnya">‹</button>
          <b>{fmtMonth(month)}</b>
          <button class="link" onClick={() => shift(1)} aria-label="Bulan berikutnya" disabled={month.getMonth() === new Date().getMonth() && month.getFullYear() === new Date().getFullYear()}>›</button>
        </div>
        <div class="cal" style={{ marginTop: 8 }}>
          {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => <div class="dow" key={d}>{d}</div>)}
          {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: daysInMonth }, (_, i) => first + i).map((d) => {
            const k = byDay.get(d) ?? null
            const st = d > today ? 'KOSONG' : dayStatus(k, target)
            const s = STATUS_STYLE[st]
            return (
              <button key={d} class={`${d === sel ? 'sel' : ''} ${d === today ? 'today' : ''}`} style={{ background: s.bg, color: s.fg }}
                onClick={() => setSel(d)} aria-label={`Tanggal ${new Date(dayStart(d)).getDate()}${k ? `, ${int(k)} kkal, ${DAY_STATUS_LABEL[st]}` : ''}`}>
                {new Date(dayStart(d)).getDate()}
                {k ? <span class="k">{DAY_STATUS_SYMBOL[st]}{int(k)}</span> : null}
              </button>
            )
          })}
        </div>
        <div class="row" style={{ flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
          {(['SESUAI', 'KURANG', 'LEBIH'] as DayStatus[]).map((s) => (
            <span key={s} class="small row" style={{ gap: 4 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: STATUS_STYLE[s].bg, display: 'inline-block' }} />{DAY_STATUS_SYMBOL[s]} {DAY_STATUS_LABEL[s]}</span>
          ))}
        </div>
      </div>
      <div class="grid2">
        <div class="card"><div class="sub">Rata-rata</div><b style={{ fontSize: 22 }}>{logged.length ? int(logged.reduce((a, b) => a + b, 0) / logged.length) : '-'}</b> <span class="small">kkal/hari</span></div>
        <div class="card"><div class="sub">Hari sesuai target</div><b style={{ fontSize: 22 }}>{onTarget}/{logged.length}</b></div>
      </div>
      <h2>{fmtFull(sel)}</h2>
      <div class="card">
        {dayMeals.length ? dayMeals.map((m) => <MealRow key={m.id} meal={m} />) : <div class="empty"><div class="icon">🍽️</div>Tidak ada catatan di hari ini.</div>}
      </div>
    </div>
  )
}
