import { useState } from 'preact/hooks'
import { kvSet } from '../data/db'
import { API_KEY, verifyApiKey, GeminiError } from '../data/gemini'
import { saveProfile } from '../data/profile'
import { importBackup } from '../data/backup'
import { calculateTarget } from '../domain/tdee'
import { ACTIVITY, GOAL_LABEL, type ActivityLevel, type Goal, type Sex, type UserProfile } from '../domain/types'
import { Field, Segmented, toast } from './components'
import { int, navigate } from './util'

/** Langkah awal: profil → API key Gemini → (opsional) pindahkan data dari Android. */
export function Onboarding(props: { onDone: () => void }) {
  const [step, setStep] = useState(0)
  const [p, setP] = useState<UserProfile>({
    name: '', age: 30, sex: 'PRIA', heightCm: 165, weightKg: 65, activityLevel: 'SEDENTARI', goal: 'TURUN', targetWeightKg: null,
  })
  const [key, setKey] = useState('')
  const [checking, setChecking] = useState(false)
  const [importing, setImporting] = useState(false)
  const valid = p.name.trim() && p.age >= 15 && p.age <= 90 && p.heightCm >= 120 && p.heightCm <= 230 && p.weightKg >= 30 && p.weightKg <= 300
  const target = valid ? calculateTarget(p) : null
  const set = <K extends keyof UserProfile>(k: K, v: UserProfile[K]) => setP({ ...p, [k]: v })
  const num = (v: string) => Number(v.replace(',', '.'))

  async function finishKey(skip: boolean) {
    if (!skip) {
      setChecking(true)
      try {
        await verifyApiKey(key)
        await kvSet(API_KEY, key.trim())
      } catch (e) {
        toast(e instanceof GeminiError ? e.userMessage : 'Gagal memeriksa API key')
        setChecking(false)
        return
      }
      setChecking(false)
    }
    setStep(3)
  }

  async function onImport(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0]
    if (!file) return
    setImporting(true)
    try {
      const r = await importBackup(file, true)
      toast(`Dipulihkan: ${r.meals} catatan makan, ${r.weights} berat, ${r.photos} foto`)
      props.onDone()
      navigate('/beranda')
    } catch (err) {
      toast((err as Error).message || 'Gagal memulihkan cadangan')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div class="screen no-tabs">
      {step === 0 && (
        <div class="col" style={{ gap: 18, paddingTop: 24 }}>
          <div style={{ fontSize: 64 }}>🥗</div>
          <h1>Haw Diet Pro</h1>
          <p class="sub" style={{ fontSize: 16 }}>
            Foto makananmu, AI menghitung kalori &amp; gizinya. Semua data tersimpan di HP ini saja.
          </p>
          <button class="btn block" onClick={() => setStep(1)}>Mulai</button>
          <label class="btn ghost block" style={{ cursor: 'pointer' }}>
            {importing ? 'Memulihkan…' : 'Pindahkan data dari aplikasi Android (file cadangan .zip)'}
            <input type="file" accept=".zip,application/zip" hidden onChange={onImport} disabled={importing} />
          </label>
        </div>
      )}

      {step === 1 && (
        <div class="col" style={{ gap: 14 }}>
          <h1>Tentang kamu</h1>
          <p class="sub">Untuk menghitung kebutuhan kalori harianmu.</p>
          <Field label="Nama panggilan"><input class="input" value={p.name} onInput={(e) => set('name', e.currentTarget.value)} autocomplete="given-name" /></Field>
          <Field label="Jenis kelamin">
            <Segmented<Sex> options={[['PRIA', 'Pria'], ['WANITA', 'Wanita']]} value={p.sex} onChange={(v) => set('sex', v)} />
          </Field>
          <div class="grid2">
            <Field label="Usia (tahun)"><input class="input" inputMode="numeric" value={p.age} onInput={(e) => set('age', num(e.currentTarget.value) || 0)} /></Field>
            <Field label="Tinggi (cm)"><input class="input" inputMode="decimal" value={p.heightCm} onInput={(e) => set('heightCm', num(e.currentTarget.value) || 0)} /></Field>
            <Field label="Berat (kg)"><input class="input" inputMode="decimal" value={p.weightKg} onInput={(e) => set('weightKg', num(e.currentTarget.value) || 0)} /></Field>
            <Field label="Berat target (kg)"><input class="input" inputMode="decimal" placeholder="opsional" value={p.targetWeightKg ?? ''} onInput={(e) => set('targetWeightKg', e.currentTarget.value ? num(e.currentTarget.value) : null)} /></Field>
          </div>
          <Field label="Aktivitas">
            <select class="input" value={p.activityLevel} onChange={(e) => set('activityLevel', e.currentTarget.value as ActivityLevel)}>
              {Object.entries(ACTIVITY).map(([k, a]) => <option key={k} value={k}>{a.label} — {a.description}</option>)}
            </select>
          </Field>
          <Field label="Tujuan">
            <Segmented<Goal> options={(['TURUN', 'JAGA', 'NAIK'] as Goal[]).map((g) => [g, GOAL_LABEL[g].replace(' berat', '')])} value={p.goal} onChange={(v) => set('goal', v)} />
          </Field>
          {target && (
            <div class="card soft">
              <div class="sub">Target harianmu</div>
              <div style={{ fontSize: 32, fontWeight: 800 }}>{int(target.calories)} kkal</div>
              <div class="small">Protein {target.proteinG} g · Karbo {target.carbsG} g · Lemak {target.fatG} g · Serat {target.fiberG} g</div>
              {target.warnings.map((w) => <div class="small" style={{ color: 'var(--warning)', marginTop: 6 }}>{w}</div>)}
            </div>
          )}
          <button class="btn block" disabled={!valid} onClick={async () => { await saveProfile({ ...p, name: p.name.trim() }); setStep(2) }}>Lanjut</button>
        </div>
      )}

      {step === 2 && (
        <div class="col" style={{ gap: 14 }}>
          <h1>API key Gemini</h1>
          <p class="sub">
            Analisa foto memakai AI Gemini dari Google (gratis). Buat API key sekali, lalu tempel di sini.
            Key hanya disimpan di HP ini.
          </p>
          <ol class="sub" style={{ margin: 0, paddingLeft: 20 }}>
            <li>Buka <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> &amp; login Google</li>
            <li>Ketuk <b>Create API key</b>, lalu salin</li>
            <li>Tempel di bawah</li>
          </ol>
          <Field label="API key"><input class="input" value={key} onInput={(e) => setKey(e.currentTarget.value)} placeholder="AIza…" autocomplete="off" autocapitalize="off" spellcheck={false} /></Field>
          <button class="btn block" disabled={key.trim().length < 20 || checking} onClick={() => finishKey(false)}>{checking ? 'Memeriksa…' : 'Simpan & lanjut'}</button>
          <button class="link" onClick={() => finishKey(true)}>Nanti saja (bisa diisi di Pengaturan)</button>
        </div>
      )}

      {step === 3 && (
        <div class="col" style={{ gap: 16, paddingTop: 24 }}>
          <div style={{ fontSize: 64 }}>✅</div>
          <h1>Siap!</h1>
          <div class="card">
            <h3>Pasang di layar utama iPhone</h3>
            <p class="sub" style={{ margin: '6px 0 0' }}>
              Di Safari, ketuk tombol <b>Bagikan</b> (kotak dengan panah ke atas) → <b>Tambah ke Layar Utama</b>.
              Aplikasi akan terbuka penuh layar seperti app biasa dan datanya lebih aman tersimpan.
            </p>
          </div>
          <button class="btn block" onClick={() => { props.onDone(); navigate('/beranda') }}>Masuk</button>
        </div>
      )}
    </div>
  )
}
