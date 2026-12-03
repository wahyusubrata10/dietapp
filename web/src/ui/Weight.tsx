import { useState } from 'preact/hooks'
import { allWeights, deleteWeight, logWeight } from '../data/db'
import { getProfile, saveProfile } from '../data/profile'
import { BMI_CLASSES, bmi, bmiClass } from '../domain/tdee'
import { Field, LineChart, Sheet, toast } from './components'
import { epochDay, fmtDayMonth, kg, one, useLive } from './util'

const BMI_COLOR: Record<string, string> = { KURANG: 'var(--info)', NORMAL: 'var(--success)', BERLEBIH: 'var(--warning)', OBESITAS_1: 'var(--accent)', OBESITAS_2: 'var(--danger)' }

export function Weight() {
  const [adding, setAdding] = useState(false)
  const data = useLive(async () => ({ weights: await allWeights(), profile: await getProfile() }))
  if (!data) return <div class="screen"><div class="skeleton" style={{ height: 300 }} /></div>
  const { weights, profile } = data
  const latest = weights[weights.length - 1]
  const first = weights[0]
  const current = latest?.weightKg ?? profile?.weightKg ?? 0
  const h = profile?.heightCm ?? 0
  const b = h ? bmi(current, h) : 0
  const cls = bmiClass(b)
  const m2 = (h / 100) ** 2
  const healthyMin = Math.ceil(18.5 * m2 * 10) / 10
  const healthyMax = Math.floor(22.99 * m2 * 10) / 10
  const toHealthy = current > healthyMax ? healthyMax - current : current < healthyMin ? healthyMin - current : 0
  const frac = (v: number) => Math.min(Math.max((v - 15) / 20, 0), 1)

  return (
    <div class="screen">
      <div class="row between"><h1>Berat badan</h1><button class="btn small" onClick={() => setAdding(true)}>+ Catat</button></div>
      <div class="grid2">
        <div class="card"><div class="sub">Terakhir</div><b style={{ fontSize: 24 }}>{latest ? kg(latest.weightKg) : '-'}</b><div class="small">{latest ? fmtDayMonth(latest.epochDay) : 'belum ada catatan'}</div></div>
        <div class="card"><div class="sub">Perubahan</div><b style={{ fontSize: 24 }}>{latest && first && latest !== first ? `${latest.weightKg - first.weightKg > 0 ? '+' : ''}${one(latest.weightKg - first.weightKg)} kg` : '-'}</b><div class="small">{first ? `sejak ${fmtDayMonth(first.epochDay)}` : ''}</div></div>
      </div>

      {h > 0 && current > 0 && (
        <div class="card col">
          <div class="sub">BMI</div>
          <div class="row"><b style={{ fontSize: 32 }}>{one(b)}</b><span class="chip" style={{ color: BMI_COLOR[cls.key], background: 'var(--card-high)' }}>{cls.label}</span></div>
          <div style={{ position: 'relative', height: 22 }} role="img" aria-label={`Skala BMI, sekarang ${one(b)} ${cls.label}`}>
            <div style={{ position: 'absolute', top: 6, left: 0, right: 0, height: 10, display: 'flex', gap: 2 }}>
              {BMI_CLASSES.map((c) => <div key={c.key} style={{ flex: frac(Math.min(c.upper, 35)) - frac(c.lower), background: BMI_COLOR[c.key], opacity: 0.75, borderRadius: 5 }} />)}
            </div>
            <div style={{ position: 'absolute', top: 1, left: `calc(${frac(b) * 100}% - 10px)`, width: 20, height: 20, borderRadius: 10, background: 'var(--ink)', border: '3px solid var(--card)' }} />
          </div>
          <div class="small">Skala WHO Asia-Pasifik: normal 18,5–22,9.</div>
          <div class="grid2">
            <div><div class="small">Berat normal untukmu</div><b>{one(healthyMin)}–{one(healthyMax)} kg</b></div>
            <div><div class="small">Menuju normal</div><b>{toHealthy === 0 ? 'Sudah ✓' : `${toHealthy > 0 ? '+' : '−'}${one(Math.abs(toHealthy))} kg`}</b></div>
          </div>
          {profile?.targetWeightKg && <div class="small">Berat target {kg(profile.targetWeightKg)} = BMI {one(bmi(profile.targetWeightKg, h))} ({bmiClass(bmi(profile.targetWeightKg, h)).label})</div>}
        </div>
      )}

      <div class="card col">
        <h3>Grafik berat</h3>
        <LineChart points={weights.map((w) => ({ x: w.epochDay, y: w.weightKg }))} color="var(--primary)" refLine={profile?.targetWeightKg ?? undefined} />
      </div>

      {weights.length > 0 && (
        <div class="card">
          <h3>Riwayat timbangan</h3>
          {[...weights].reverse().map((w) => (
            <div key={w.id} class="meal-row" style={{ cursor: 'default' }}>
              <div class="grow"><b>{kg(w.weightKg)}</b><div class="small">{fmtDayMonth(w.epochDay)}</div></div>
              <button class="link" style={{ color: 'var(--danger)' }} aria-label={`Hapus ${kg(w.weightKg)}`} onClick={() => deleteWeight(w.id)}>Hapus</button>
            </div>
          ))}
        </div>
      )}

      {adding && <AddWeight initial={current} onClose={() => setAdding(false)} />}
    </div>
  )
}

function AddWeight(props: { initial: number; onClose: () => void }) {
  const [v, setV] = useState(props.initial ? String(props.initial).replace('.', ',') : '')
  const n = Number(v.replace(',', '.'))
  const valid = n >= 25 && n <= 300
  async function save() {
    await logWeight(epochDay(), n)
    // Berat terbaru dipakai untuk menghitung ulang kebutuhan kalori.
    const p = await getProfile()
    if (p) await saveProfile({ ...p, weightKg: n })
    toast('Berat tercatat ✓')
    props.onClose()
  }
  return (
    <Sheet onClose={props.onClose} label="Catat berat">
      <div class="col">
        <h2>Berat hari ini</h2>
        <Field label="Berat (kg)"><input class="input" inputMode="decimal" autoFocus value={v} onInput={(e) => setV(e.currentTarget.value)} /></Field>
        <button class="btn block" disabled={!valid} onClick={save}>Simpan</button>
      </div>
    </Sheet>
  )
}
