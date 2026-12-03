import { useState } from 'preact/hooks'
import { mealsBetween } from '../data/db'
import { getTarget } from '../data/profile'
import { dayStatus, MAGNESIUM_DEFAULT_TARGET, SODIUM_LIMIT_MG, SUGAR_LIMIT_G } from '../domain/nutrition'
import { addN, macroSplit, mealTotal, scaleN, ZERO, type Nutrients } from '../domain/types'
import { Bar, BarChart, Segmented } from './components'
import { dayOf, dayStart, epochDay, fmtDayMonth, GRADE_COLOR, int, one, useLive } from './util'

export function Analytics() {
  const [period, setPeriod] = useState<'7' | '30'>('7')
  const days = Number(period)
  const today = epochDay()
  const data = useLive(async () => {
    const from = today - days + 1
    return { meals: await mealsBetween(dayStart(from), dayStart(today + 1)), target: await getTarget(), from }
  }, [period])
  if (!data) return <div class="screen"><div class="skeleton" style={{ height: 400 }} /></div>

  const { meals, target, from } = data
  const perDay: Nutrients[] = Array.from({ length: days }, () => ZERO)
  for (const m of meals) {
    const i = dayOf(m.eatenAt) - from
    if (i >= 0 && i < days) perDay[i] = addN(perDay[i], mealTotal(m))
  }
  const loggedIdx = perDay.map((n, i) => (n.calories > 0 ? i : -1)).filter((i) => i >= 0)
  const logged = loggedIdx.length
  const sum = loggedIdx.reduce((a, i) => addN(a, perDay[i]), ZERO)
  const avg = logged ? scaleN(sum, 1 / logged) : ZERO
  const split = macroSplit(avg)
  const onTarget = loggedIdx.filter((i) => dayStatus(perDay[i].calories, target?.calories ?? null) === 'SESUAI').length
  const mgTarget = target?.magnesiumMg ?? MAGNESIUM_DEFAULT_TARGET
  const labels = perDay.map((_, i) => (days <= 7 ? fmtDayMonth(from + i).split(' ')[0] : String(new Date(dayStart(from + i)).getDate())))

  const menuCount = new Map<string, number>()
  for (const m of meals) menuCount.set(m.menuName, (menuCount.get(m.menuName) ?? 0) + 1)
  const topMenus = [...menuCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  const grades = ['A', 'B', 'C', 'D', 'E'].map((g) => [g, meals.filter((m) => m.grade === g).length] as const)

  return (
    <div class="screen">
      <h1>Analisa</h1>
      <Segmented<'7' | '30'> options={[['7', '7 hari'], ['30', '30 hari']]} value={period} onChange={setPeriod} />
      {logged === 0 ? (
        <div class="card empty"><div class="icon">📊</div>Belum ada catatan di periode ini. Catat makananmu untuk melihat analisanya.</div>
      ) : (
        <>
          <div class="grid2">
            <div class="card"><div class="sub">Rata-rata</div><b style={{ fontSize: 24 }}>{int(avg.calories)}</b> <span class="small">kkal/hari</span><div class="small">target {target ? int(target.calories) : '-'}</div></div>
            <div class="card"><div class="sub">Tercatat</div><b style={{ fontSize: 24 }}>{logged}/{days}</b> <span class="small">hari</span><div class="small">{onTarget} hari sesuai target</div></div>
          </div>

          <div class="card col">
            <h3>Kalori harian</h3>
            <BarChart values={perDay.map((n) => n.calories)} labels={labels} target={target?.calories} color="var(--primary)" format={int} />
          </div>

          <div class="card col">
            <h3>Makro rata-rata</h3>
            {([['Protein', avg.protein, target?.proteinG, split.proteinPct, 'var(--protein)'], ['Karbo', avg.carbs, target?.carbsG, split.carbsPct, 'var(--carbs)'], ['Lemak', avg.fat, target?.fatG, split.fatPct, 'var(--fat)'], ['Serat', avg.fiber, target?.fiberG, null, 'var(--fiber)']] as const).map(([l, v, t, pct, c]) => (
              <div key={l}>
                <div class="row between"><span>{l}</span><span><b>{int(v)} g</b> <span class="small">{t ? `/ ${t} g` : ''}{pct != null ? ` · ${Math.round(pct)}% energi` : ''}</span></span></div>
                <Bar value={t ? v / t : 0} color={c} />
              </div>
            ))}
          </div>

          <div class="card col">
            <h3>🥬 Magnesium</h3>
            <div class="sub">Kebutuhanmu ±{mgTarget} mg/hari (AKG 2019). Sumber terbaik: tempe, kacang, sayur hijau, alpukat, pisang, nasi merah.</div>
            <div class="grid2">
              <div><div class="small">Rata-rata</div><b style={{ fontSize: 20 }}>{int(avg.magnesium)} mg</b> <span class="small">({Math.round((avg.magnesium / mgTarget) * 100)}%)</span></div>
              <div><div class="small">Hari tercukupi</div><b style={{ fontSize: 20 }}>{loggedIdx.filter((i) => perDay[i].magnesium >= mgTarget * 0.9).length}/{logged}</b></div>
            </div>
            <BarChart values={perDay.map((n) => n.magnesium)} labels={labels} target={mgTarget} color="var(--fiber)" format={int} height={120} />
          </div>

          <div class="card col">
            <h3>Gula &amp; garam</h3>
            <div class="sub">Batas harian Kemenkes: gula 50 g · natrium 2.000 mg (±5 g garam).</div>
            <div class="grid2">
              <div><div class="small">Gula rata-rata</div><b style={{ fontSize: 20 }}>{one(avg.sugar)} g</b><div class="small">{loggedIdx.filter((i) => perDay[i].sugar > SUGAR_LIMIT_G).length} hari lewat batas</div></div>
              <div><div class="small">Natrium rata-rata</div><b style={{ fontSize: 20 }}>{int(avg.sodium)} mg</b><div class="small">{loggedIdx.filter((i) => perDay[i].sodium > SODIUM_LIMIT_MG).length} hari lewat batas</div></div>
            </div>
          </div>

          <div class="card col">
            <h3>Skor gizi per makan</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, textAlign: 'center' }}>
              {grades.map(([g, n]) => (
                <div key={g}><div class="grade" style={{ background: GRADE_COLOR[g], margin: '0 auto' }}>{g}</div><b>{n}</b></div>
              ))}
            </div>
          </div>

          {topMenus.length > 0 && (
            <div class="card col">
              <h3>Menu tersering</h3>
              {topMenus.map(([name, n]) => <div key={name} class="row between"><span class="ellipsis grow">{name}</span><b>{n}×</b></div>)}
            </div>
          )}
        </>
      )}
    </div>
  )
}
