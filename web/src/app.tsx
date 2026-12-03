import { useEffect, useState } from 'preact/hooks'
import { requestPersistence } from './data/db'
import { getProfile } from './data/profile'
import { Analytics } from './ui/Analytics'
import { Capture } from './ui/Capture'
import { ToastHost } from './ui/components'
import { Editor } from './ui/Editor'
import { History } from './ui/History'
import { Home } from './ui/Home'
import { Onboarding } from './ui/Onboarding'
import { Settings } from './ui/Settings'
import { UpdateBanner } from './ui/UpdateBanner'
import { Weight } from './ui/Weight'
import { navigate, useRoute } from './ui/util'

const ICON = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  cal: 'M7 2v3M17 2v3M3.5 9h17M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  cam: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
}
const Icon = (p: { d: string; w?: number }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={p.w ?? 2} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={p.d} /></svg>
)

const TABS: [string, string, string][] = [
  ['/beranda', 'Beranda', ICON.home],
  ['/riwayat', 'Riwayat', ICON.cal],
  ['/foto', 'Foto', ICON.cam],
  ['/analisa', 'Analisa', ICON.chart],
  ['/pengaturan', 'Lainnya', ICON.more],
]

export function App() {
  const [ready, setReady] = useState<boolean | null>(null)
  const full = useRoute()
  const [path, query = ''] = full.split('?')
  const params = new URLSearchParams(query)

  useEffect(() => { getProfile().then((p) => setReady(!!p)) }, [])
  useEffect(() => { if (ready) requestPersistence() }, [ready])

  if (ready === null) return null
  if (!ready) return <><Onboarding onDone={() => { setReady(true); navigate('/beranda') }} /><UpdateBanner /><ToastHost /></>

  let screen
  let tabs = true
  if (path === '/riwayat') screen = <History />
  else if (path === '/analisa') screen = <Analytics />
  else if (path === '/berat') screen = <Weight />
  else if (path === '/pengaturan') screen = <Settings />
  else if (path === '/foto') { screen = <Capture key={full} params={params} />; tabs = false }
  else if (path.startsWith('/makan/')) { screen = <Editor key={full} id={path.slice(7)} params={params} />; tabs = false }
  else screen = <Home />

  const active = path === '/berat' ? '/pengaturan' : path
  return (
    <>
      <main>{screen}</main>
      {tabs && (
        <div class="tabs">
          <nav aria-label="Navigasi utama">
            {TABS.map(([to, label, d]) => to === '/foto' ? (
              <a key={to} href={`#${to}`} aria-label="Foto makanan"><span class="fab"><Icon d={d} /></span></a>
            ) : (
              <a key={to} href={`#${to}`} class={active === to ? 'on' : ''} aria-current={active === to ? 'page' : undefined}><Icon d={d} />{label}</a>
            ))}
          </nav>
        </div>
      )}
      <UpdateBanner />
      <ToastHost />
    </>
  )
}
