import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { getPhoto } from '../data/db'
import { GRADE_COLOR } from './util'

/** Cincin progres (SVG). [value] 0..1+, warna berubah jadi [overColor] bila lewat 1. */
export function Ring(props: { value: number; size?: number; stroke?: number; color: string; track: string; overColor?: string; children?: ComponentChildren }) {
  const { size = 180, stroke = 14, color, track, overColor } = props
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(props.value, 1))
  const over = props.value > 1
  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} stroke-width={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={over && overColor ? overColor : color} stroke-width={stroke}
          stroke-linecap="round" stroke-dasharray={c} stroke-dashoffset={c * (1 - v)}
          style={{ transition: 'stroke-dashoffset 0.9s cubic-bezier(0.2,0.9,0.25,1)' }}
        />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        {props.children}
      </div>
    </div>
  )
}

export function Bar(props: { value: number; color: string; height?: number }) {
  return (
    <div class="bar" style={{ height: props.height ?? 6 }} role="progressbar" aria-valuenow={Math.round(props.value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${Math.max(0, Math.min(props.value, 1)) * 100}%`, background: props.color }} />
    </div>
  )
}

export function Grade(props: { grade?: string | null; size?: number }) {
  if (!props.grade) return null
  const s = props.size ?? 28
  return <span class="grade" style={{ background: GRADE_COLOR[props.grade], width: s, height: s }} aria-label={`Skor gizi ${props.grade}`}>{props.grade}</span>
}

/** Foto dari IndexedDB (object URL dibuat & dilepas otomatis). */
export function Photo(props: { id?: string | null; class?: string; alt?: string; style?: Record<string, string | number> }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let u: string | null = null
    let alive = true
    if (props.id) getPhoto(props.id).then((b) => {
      if (b && alive) {
        u = URL.createObjectURL(b)
        setUrl(u)
      }
    })
    else setUrl(null)
    return () => {
      alive = false
      if (u) URL.revokeObjectURL(u)
    }
  }, [props.id])
  if (!url) return <div class={props.class ?? 'thumb'} style={props.style} aria-hidden="true">🍽️</div>
  return <img src={url} class={props.class ?? 'thumb'} alt={props.alt ?? 'Foto makanan'} style={props.style} />
}

export function Sheet(props: { onClose: () => void; children: ComponentChildren; label?: string }) {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  return (
    <div class="overlay" onClick={props.onClose} role="dialog" aria-modal="true" aria-label={props.label}>
      <div class="sheet" onClick={(e) => e.stopPropagation()}>
        <div class="handle" />
        {props.children}
      </div>
    </div>
  )
}

// ── Notifikasi singkat (dengan tombol Urungkan opsional) ────────────────────
type ToastMsg = { text: string; action?: { label: string; run: () => void } }
let pushToast: (t: ToastMsg) => void = () => {}
export const toast = (text: string, action?: ToastMsg['action']) => pushToast({ text, action })

export function ToastHost() {
  const [msg, setMsg] = useState<ToastMsg | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    pushToast = (t) => {
      clearTimeout(timer)
      setMsg(t)
      timer = setTimeout(() => setMsg(null), t.action ? 8000 : 3500)
    }
    return () => clearTimeout(timer)
  }, [])
  if (!msg) return null
  return (
    <div class="toast" role="status">
      <span>{msg.text}</span>
      {msg.action && <button onClick={() => { msg.action!.run(); setMsg(null) }}>{msg.action.label}</button>}
    </div>
  )
}

export function Field(props: { label: string; children: ComponentChildren }) {
  return (
    <div class="field">
      <label>{props.label}</label>
      {props.children}
    </div>
  )
}

export function Segmented<T extends string>(props: { options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div class="seg" role="tablist">
      {props.options.map(([v, label]) => (
        <button key={v} role="tab" aria-selected={props.value === v} class={props.value === v ? 'on' : ''} onClick={() => props.onChange(v)}>{label}</button>
      ))}
    </div>
  )
}

/** Grafik batang sederhana (SVG) dengan garis target opsional. */
export function BarChart(props: { values: number[]; labels: string[]; target?: number; color: string; height?: number; format?: (v: number) => string }) {
  const h = props.height ?? 150
  const max = Math.max(...props.values, props.target ?? 0, 1) * 1.1
  const n = props.values.length
  const w = 100 / Math.max(n, 1)
  const desc = props.values.length ? `Grafik ${n} data, tertinggi ${props.format?.(Math.max(...props.values)) ?? Math.round(Math.max(...props.values))}` : 'Grafik kosong'
  return (
    <div role="img" aria-label={desc}>
      <svg viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" width="100%" height={h}>
        {props.values.map((v, i) => {
          const bh = (v / max) * (h - 4)
          return <rect key={i} x={i * w + w * 0.18} y={h - bh} width={w * 0.64} height={bh} rx={1.2} fill={props.color} opacity={v > 0 ? 1 : 0.25} />
        })}
        {props.target != null && (
          <line x1="0" x2="100" y1={h - (props.target / max) * (h - 4)} y2={h - (props.target / max) * (h - 4)} stroke="var(--ink-sub)" stroke-width="0.6" stroke-dasharray="2 2" vector-effect="non-scaling-stroke" />
        )}
      </svg>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${n}, 1fr)`, fontSize: 10, color: 'var(--ink-sub)', textAlign: 'center' }}>
        {props.labels.map((l, i) => <span key={i}>{n > 14 && i % Math.ceil(n / 7) !== 0 ? '' : l}</span>)}
      </div>
    </div>
  )
}

/** Grafik garis sederhana (SVG) untuk berat badan. */
export function LineChart(props: { points: { x: number; y: number }[]; color: string; height?: number; refLine?: number }) {
  const h = props.height ?? 160
  if (props.points.length < 2) return <div class="empty small">Butuh minimal 2 catatan untuk grafik.</div>
  const xs = props.points.map((p) => p.x)
  const ys = props.points.map((p) => p.y).concat(props.refLine != null ? [props.refLine] : [])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys) - 0.5, maxY = Math.max(...ys) + 0.5
  const px = (x: number) => ((x - minX) / Math.max(maxX - minX, 1)) * 96 + 2
  const py = (y: number) => h - 6 - ((y - minY) / Math.max(maxY - minY, 0.1)) * (h - 12)
  const d = props.points.map((p, i) => `${i ? 'L' : 'M'}${px(p.x)},${py(p.y)}`).join(' ')
  return (
    <svg viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" width="100%" height={h} role="img" aria-label={`Grafik berat ${props.points.length} catatan`}>
      {props.refLine != null && <line x1="0" x2="100" y1={py(props.refLine)} y2={py(props.refLine)} stroke="var(--ink-sub)" stroke-dasharray="2 2" stroke-width="0.6" vector-effect="non-scaling-stroke" />}
      <path d={d} fill="none" stroke={props.color} stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
      {props.points.map((p, i) => <circle key={i} cx={px(p.x)} cy={py(p.y)} r="1.4" fill={props.color} />)}
    </svg>
  )
}
