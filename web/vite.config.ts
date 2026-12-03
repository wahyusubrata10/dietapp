import { defineConfig } from 'vitest/config'
import preact from '@preact/preset-vite'

// Nomor versi web: diisi workflow (nomor run), lokal memakai waktu build.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
const VERSION = env.WEB_VERSION || `dev-${Date.now().toString(36)}`

// base relatif agar bisa di-host di subfolder (GitHub Pages: /dietapp/).
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  plugins: [
    preact(),
    {
      // version.json dibandingkan aplikasi yang sedang terbuka untuk memunculkan banner update.
      name: 'version-file',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: VERSION }) })
      },
    },
  ],
  build: { target: 'es2020', sourcemap: false },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
