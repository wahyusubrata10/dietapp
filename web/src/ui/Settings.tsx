import { useEffect, useState } from 'preact/hooks'
import { exportBackup, importBackup } from '../data/backup'
import { kvDelete, kvGet, kvSet, requestPersistence } from '../data/db'
import { ANALYSIS_MODE, API_KEY, GeminiError, verifyApiKey } from '../data/gemini'
import { getProfile, saveProfile } from '../data/profile'
import { allUserFoods, deleteUserFood } from '../data/userFoods'
import { calculateTarget } from '../domain/tdee'
import { ACTIVITY, GOAL_LABEL, type ActivityLevel, type Goal, type Sex, type UserProfile } from '../domain/types'
import { Field, Segmented, toast } from './components'
import { int, navigate, useLive } from './util'

export function Settings() {
  const data = useLive(async () => ({
    profile: await getProfile(),
    key: await kvGet<string>(API_KEY),
    mode: (await kvGet<string>(ANALYSIS_MODE)) ?? 'TELITI',
  }))
  const [persisted, setPersisted] = useState<boolean | null>(null)
  useEffect(() => { navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null)) }, [])
  if (!data) return <div class="screen"><div class="skeleton" style={{ height: 400 }} /></div>
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

  return (
    <div class="screen">
      <h1>Lainnya</h1>
      <div class="grid2">
        <button class="card tap" style={{ textAlign: 'left' }} onClick={() => navigate('/berat')}><div style={{ fontSize: 24 }}>⚖️</div><b>Berat &amp; BMI</b></button>
        <button class="card tap" style={{ textAlign: 'left' }} onClick={() => navigate('/riwayat')}><div style={{ fontSize: 24 }}>📅</div><b>Riwayat</b></button>
      </div>
      {data.profile && <ProfileCard profile={data.profile} />}
      <ApiKeyCard current={data.key ?? ''} />
      <div class="card col">
        <h3>Mode analisa foto</h3>
        <Segmented options={[['TELITI', 'Teliti'], ['CEPAT', 'Cepat']]} value={data.mode} onChange={(v) => kvSet(ANALYSIS_MODE, v)} />
        <div class="small">Teliti: lebih akurat, ±10–30 detik. Cepat: lebih singkat, sedikit kurang teliti.</div>
      </div>
      <MyFoodsCard />
      <BackupCard />
      <div class="card col">
        <h3>Aplikasi di iPhone</h3>
        {standalone ? <div class="sub">✓ Terpasang di layar utama.</div> : (
          <div class="sub">Di Safari ketuk <b>Bagikan</b> → <b>Tambah ke Layar Utama</b> agar terbuka penuh layar &amp; data lebih aman.</div>
        )}
        <div class="small">
          Penyimpanan permanen: {persisted ? 'aktif ✓' : 'belum'}{' '}
          {!persisted && <button class="link" onClick={async () => setPersisted(await requestPersistence())}>Aktifkan</button>}
        </div>
        <div class="small">Semua data tersimpan di perangkat ini. Rutin buat cadangan agar aman bila HP diganti.</div>
        <div class="small">Versi web {__APP_VERSION__}</div>
      </div>
    </div>
  )
}

function ProfileCard(props: { profile: UserProfile }) {
  const [p, setP] = useState(props.profile)
  const [open, setOpen] = useState(false)
  const t = calculateTarget(p)
  const set = <K extends keyof UserProfile>(k: K, v: UserProfile[K]) => setP({ ...p, [k]: v })
  const num = (v: string) => Number(v.replace(',', '.')) || 0
  if (!open) {
    return (
      <div class="card tap" onClick={() => setOpen(true)}>
        <div class="row between"><b>Profil &amp; target</b><span class="link">Ubah</span></div>
        <div class="sub">{props.profile.name} · {props.profile.age} th · {props.profile.heightCm} cm · {props.profile.weightKg} kg</div>
        <div class="sub">Target {int(calculateTarget(props.profile).calories)} kkal/hari · {GOAL_LABEL[props.profile.goal]}</div>
      </div>
    )
  }
  return (
    <div class="card col">
      <h3>Profil &amp; target</h3>
      <Field label="Nama"><input class="input" value={p.name} onInput={(e) => set('name', e.currentTarget.value)} /></Field>
      <Segmented<Sex> options={[['PRIA', 'Pria'], ['WANITA', 'Wanita']]} value={p.sex} onChange={(v) => set('sex', v)} />
      <div class="grid2">
        <Field label="Usia"><input class="input" inputMode="numeric" value={p.age} onInput={(e) => set('age', num(e.currentTarget.value))} /></Field>
        <Field label="Tinggi (cm)"><input class="input" inputMode="decimal" value={p.heightCm} onInput={(e) => set('heightCm', num(e.currentTarget.value))} /></Field>
        <Field label="Berat (kg)"><input class="input" inputMode="decimal" value={p.weightKg} onInput={(e) => set('weightKg', num(e.currentTarget.value))} /></Field>
        <Field label="Target berat (kg)"><input class="input" inputMode="decimal" value={p.targetWeightKg ?? ''} onInput={(e) => set('targetWeightKg', e.currentTarget.value ? num(e.currentTarget.value) : null)} /></Field>
      </div>
      <Field label="Aktivitas">
        <select class="input" value={p.activityLevel} onChange={(e) => set('activityLevel', e.currentTarget.value as ActivityLevel)}>
          {Object.entries(ACTIVITY).map(([k, a]) => <option key={k} value={k}>{a.label}</option>)}
        </select>
      </Field>
      <Segmented<Goal> options={(['TURUN', 'JAGA', 'NAIK'] as Goal[]).map((g) => [g, GOAL_LABEL[g].replace(' berat', '')])} value={p.goal} onChange={(v) => set('goal', v)} />
      <Field label="Target kalori manual (opsional)"><input class="input" inputMode="numeric" placeholder={`otomatis: ${t.calories}`} value={p.customCalories ?? ''} onInput={(e) => set('customCalories', e.currentTarget.value ? num(e.currentTarget.value) : null)} /></Field>
      <div class="card soft"><b>{int(t.calories)} kkal/hari</b><div class="small">BMR {int(t.bmr)} · TDEE {int(t.tdee)} · Magnesium {t.magnesiumMg} mg</div>{t.warnings.map((w) => <div class="small" style={{ color: 'var(--warning)' }}>{w}</div>)}</div>
      <button class="btn block" onClick={async () => { await saveProfile(p); setOpen(false); toast('Profil disimpan ✓') }}>Simpan</button>
    </div>
  )
}

function ApiKeyCard(props: { current: string }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try {
      await verifyApiKey(key)
      await kvSet(API_KEY, key.trim())
      setKey('')
      toast('API key tersimpan ✓')
    } catch (e) {
      toast(e instanceof GeminiError ? e.userMessage : 'Gagal memeriksa API key')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="card col">
      <h3>API key Gemini</h3>
      <div class="sub">{props.current ? `Tersimpan: ${props.current.slice(0, 6)}••••${props.current.slice(-4)}` : 'Belum diisi — analisa foto belum bisa dipakai.'}</div>
      <div class="small">Buat gratis di <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>. Key hanya disimpan di HP ini.</div>
      <input class="input" placeholder="Tempel API key baru" value={key} onInput={(e) => setKey(e.currentTarget.value)} autocomplete="off" autocapitalize="off" spellcheck={false} />
      <button class="btn block" disabled={key.trim().length < 20 || busy} onClick={save}>{busy ? 'Memeriksa…' : 'Simpan key'}</button>
      {props.current && <button class="link" style={{ color: 'var(--danger)' }} onClick={() => confirm('Hapus API key dari HP ini?') && kvDelete(API_KEY)}>Hapus key</button>}
    </div>
  )
}

function BackupCard() {
  const [busy, setBusy] = useState(false)
  async function doExport() {
    setBusy(true)
    try {
      const blob = await exportBackup()
      const name = `haw-diet-backup-${new Date().toISOString().slice(0, 10)}.zip`
      const file = new File([blob], name, { type: 'application/zip' })
      // iOS: lembar Bagikan → "Simpan ke File" / Google Drive / WhatsApp.
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Cadangan Haw Diet Pro' }).catch(() => {})
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
      }
    } catch (e) {
      toast((e as Error).message || 'Gagal membuat cadangan')
    } finally {
      setBusy(false)
    }
  }
  async function doImport(e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const replace = confirm('Ganti semua data di HP ini dengan isi cadangan?\n\nOK = ganti semua · Batal = gabungkan (catatan yang sama dilewati)')
    setBusy(true)
    try {
      const r = await importBackup(file, replace)
      toast(`Dipulihkan: ${r.meals} catatan makan, ${r.weights} berat, ${r.photos} foto`)
    } catch (err) {
      toast((err as Error).message || 'Gagal memulihkan cadangan')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="card col">
      <h3>Cadangan data</h3>
      <div class="sub">Format sama dengan aplikasi Android: bisa dipindah dua arah (Android ↔ iPhone).</div>
      <button class="btn block" disabled={busy} onClick={doExport}>{busy ? 'Memproses…' : 'Buat cadangan (.zip)'}</button>
      <label class="btn ghost block" style={{ cursor: 'pointer' }}>
        Pulihkan dari cadangan
        <input type="file" accept=".zip,application/zip" hidden onChange={doImport} disabled={busy} />
      </label>
    </div>
  )
}

function MyFoodsCard() {
  const [open, setOpen] = useState(false)
  const foods = useLive(allUserFoods)
  if (!foods || foods.length === 0) return null
  return (
    <div class="card col">
      <div class="row between"><h3>⭐ Makanan saya ({foods.length})</h3><button class="link" onClick={() => setOpen(!open)}>{open ? 'Tutup' : 'Lihat'}</button></div>
      <div class="small">Dari isian manual. Muncul di pencarian “Tambah makanan” dan dipakai saat mencocokkan hasil foto.</div>
      {open && foods.map((f) => (
        <div key={f.id} class="row between">
          <div class="grow"><div class="ellipsis"><b>{f.name}</b></div><div class="small">{int(f.kcal)} kkal / 100 g · porsi {int(f.servingG)} g</div></div>
          <button class="link" style={{ color: 'var(--danger)' }} aria-label={`Hapus ${f.name}`} onClick={() => confirm(`Hapus “${f.name}” dari Makanan saya?`) && deleteUserFood(f.id)}>Hapus</button>
        </div>
      ))}
    </div>
  )
}
