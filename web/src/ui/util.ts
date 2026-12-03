import { useEffect, useState } from 'preact/hooks'
import { onChange } from '../data/db'

const DAY_MS = 86_400_000

/** Hari lokal sejak 1970-01-01 (sama dengan LocalDate.toEpochDay di Android). */
export function epochDay(d: Date = new Date()): number {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS)
}
/** Awal hari lokal (ms) untuk epochDay. */
export function dayStart(day: number): number {
  const d = new Date(day * DAY_MS)
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime()
}
export const dayOf = (ms: number) => epochDay(new Date(ms))

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('id-ID', opts)
const dayMonthF = fmt({ day: 'numeric', month: 'short' })
const fullF = fmt({ weekday: 'long', day: 'numeric', month: 'long' })
const weekdayF = fmt({ weekday: 'short' })
const monthF = fmt({ month: 'long', year: 'numeric' })

export const fmtDayMonth = (day: number) => dayMonthF.format(new Date(dayStart(day)))
export const fmtFull = (day: number) => fullF.format(new Date(dayStart(day)))
export const fmtWeekday = (day: number) => weekdayF.format(new Date(dayStart(day))).replace('.', '')
export const fmtMonth = (d: Date) => monthF.format(d)
export const fmtTime = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`
}

const intF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })
const oneF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })
export const int = (v: number) => intF.format(Math.round(v))
export const one = (v: number) => oneF.format(Math.round(v * 10) / 10)
export const kcal = (v: number) => `${int(v)} kkal`
export const kg = (v: number) => `${one(v)} kg`

/** Membaca ulang data setiap kali IndexedDB berubah (layar selalu sinkron). */
export function useLive<T>(load: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [value, setValue] = useState<T>()
  useEffect(() => {
    let alive = true
    const run = () => load().then((v) => alive && setValue(v))
    run()
    const off = onChange(run)
    return () => {
      alive = false
      off()
    }
  }, deps)
  return value
}

/** Navigasi berbasis hash (#/beranda, #/makan/12, …) agar jalan di GitHub Pages tanpa server. */
export function navigate(path: string) {
  location.hash = path
}
export function useRoute(): string {
  const [route, setRoute] = useState(location.hash.slice(1) || '/beranda')
  useEffect(() => {
    const on = () => {
      setRoute(location.hash.slice(1) || '/beranda')
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return route
}

export const GRADE_COLOR: Record<string, string> = { A: '#16a34a', B: '#65a30d', C: '#ca8a04', D: '#ea7317', E: '#dc4a2f' }
