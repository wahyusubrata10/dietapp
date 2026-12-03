import { useEffect, useRef, useState } from 'preact/hooks'
import { analyzePhoto, queueForLater } from '../data/analyze'
import { geminiPrompt } from '../data/config'
import { deletePhoto, putPhoto } from '../data/db'
import { GeminiError } from '../data/gemini'
import { compressImage } from '../data/image'
import { MEAL_LABEL, MEAL_TYPES, mealTypeFromHour, parseMealType, type MealType } from '../domain/types'
import { Segmented, toast } from './components'
import { setDraft } from './Editor'
import { dayStart, epochDay, navigate } from './util'

const STAGES = ['Menyiapkan foto', 'AI mengenali menu & tiap elemen di piring', 'Mencocokkan dengan database gizi', 'Menghitung skor gizi']
const DEFAULT_HOUR: Record<MealType, [number, number]> = { SARAPAN: [7, 30], MAKAN_SIANG: [12, 30], MAKAN_MALAM: [19, 0], CAMILAN: [16, 0] }

/** Waktu makan: sekarang bila hari ini, selain itu jam lazim waktu makan tersebut di hari yang dipilih. */
export function eatenAtFor(day: number, type: MealType): number {
  if (day === epochDay()) return Date.now()
  const d = new Date(dayStart(day))
  const [h, m] = DEFAULT_HOUR[type]
  d.setHours(h, m, 0, 0)
  return d.getTime()
}

export function Capture(props: { params: URLSearchParams }) {
  const day = Number(props.params.get('day') ?? epochDay())
  const [type, setType] = useState<MealType>(props.params.get('type') ? parseMealType(props.params.get('type')) : mealTypeFromHour(new Date().getHours()))
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [stage, setStage] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const photo = useRef<{ blob: Blob; id: string } | null>(null)
  const saved = useRef(false)

  // Foto yang tidak jadi dipakai dihapus saat keluar layar.
  useEffect(() => () => {
    if (photo.current && !saved.current) deletePhoto(photo.current.id)
    if (preview) URL.revokeObjectURL(preview)
  }, [])

  async function onPick(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0]
    ;(e.target as HTMLInputElement).value = ''
    if (!file) return
    setError(null)
    setStage(0)
    try {
      const cfg = await geminiPrompt()
      const blob = await compressImage(file, cfg.maxImageSize ?? 1024, (cfg.jpegQuality ?? 80) / 100)
      if (photo.current && !saved.current) await deletePhoto(photo.current.id)
      photo.current = { blob, id: await putPhoto(blob) }
      setPreview(URL.createObjectURL(blob))
      await analyze()
    } catch (err) {
      setStage(null)
      setError((err as Error).message || 'Foto tidak bisa dibaca')
    }
  }

  async function analyze() {
    const p = photo.current
    if (!p) return
    const eatenAt = eatenAtFor(day, type)
    setError(null)
    try {
      const draft = await analyzePhoto(p.blob, type, eatenAt, note || null, setStage)
      saved.current = true
      setDraft({ ...draft, photoId: p.id })
      navigate('/makan/baru')
    } catch (e) {
      setStage(null)
      const err = e instanceof GeminiError ? e : new GeminiError('OTHER', (e as Error).message)
      if (err.retryLater) {
        saved.current = true
        await queueForLater(p.id, type, eatenAt, note || null, err.userMessage)
        toast(err.userMessage)
        navigate('/beranda')
      } else setError(err.userMessage)
    }
  }

  const busy = stage !== null
  return (
    <div class="screen no-tabs">
      <div class="row between">
        <button class="link" onClick={() => history.back()} aria-label="Kembali">← Kembali</button>
        <b>Foto makanan</b>
        <span style={{ width: 60 }} />
      </div>

      {preview ? (
        <img src={preview} alt="Foto makanan" style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover', borderRadius: 24 }} />
      ) : (
        <div class="card" style={{ aspectRatio: '4/3', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 56 }}>📷</span>
          <span class="sub">Ambil foto piring dari atas, dengan cahaya cukup</span>
        </div>
      )}

      {busy ? (
        <div class="card col" aria-live="polite">
          <div class="row"><div class="spinner" /><b>Menganalisa…</b></div>
          {STAGES.map((s, i) => (
            <div key={s} class="row" style={{ opacity: i <= (stage ?? 0) ? 1 : 0.4 }}>
              <span>{i < (stage ?? 0) ? '✅' : i === stage ? '⏳' : '○'}</span><span class="sub">{s}</span>
            </div>
          ))}
        </div>
      ) : (
        <>
          <Segmented<MealType> options={MEAL_TYPES.map((t) => [t, MEAL_LABEL[t].replace('Makan ', '')])} value={type} onChange={setType} />
          <input class="input" placeholder="Catatan untuk AI (opsional), mis. “nasi setengah”, “tanpa gula”" value={note} onInput={(e) => setNote(e.currentTarget.value)} />
          {error && <div class="card warn"><b>{error}</b></div>}
          <label class="btn block" style={{ cursor: 'pointer' }}>
            📷 {preview ? 'Foto ulang' : 'Buka kamera'}
            <input type="file" accept="image/*" capture="environment" hidden onChange={onPick} />
          </label>
          <label class="btn ghost block" style={{ cursor: 'pointer' }}>
            🖼️ Pilih dari galeri
            <input type="file" accept="image/*" hidden onChange={onPick} />
          </label>
          {preview && error && <button class="btn ghost block" onClick={analyze}>Coba analisa lagi</button>}
          <button class="link" onClick={() => navigate(`/makan/baru?day=${day}&type=${type}`)}>Isi manual tanpa foto</button>
        </>
      )}
    </div>
  )
}
