import { useEffect, useState } from 'preact/hooks'

const CHECK_EVERY_MS = 30 * 60 * 1000

/** Banner "versi baru tersedia": membandingkan version.json di server dengan versi yang sedang berjalan. */
export function UpdateBanner() {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (!import.meta.env.PROD) return
    let stopped = false
    const check = async () => {
      if (stopped || !navigator.onLine) return
      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
        if (!res.ok) return
        const { version } = (await res.json()) as { version?: string }
        if (version && version !== __APP_VERSION__) setAvailable(true)
      } catch {
        // offline / server sibuk: coba lagi di pengecekan berikutnya
      }
    }
    // iOS sering melanjutkan aplikasi dari memori, jadi cek juga saat aplikasi kembali dibuka.
    const onVisible = () => document.visibilityState === 'visible' && check()
    check()
    const timer = setInterval(check, CHECK_EVERY_MS)
    document.addEventListener('visibilitychange', onVisible)
    addEventListener('online', check)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      removeEventListener('online', check)
    }
  }, [])
  if (!available) return null
  return (
    <div class="update-banner" role="status">
      <span>✨ Versi baru tersedia</span>
      <button onClick={() => location.reload()}>Muat ulang</button>
    </div>
  )
}
