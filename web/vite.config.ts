import { defineConfig } from 'vitest/config'
import preact from '@preact/preset-vite'

// base relatif agar bisa di-host di subfolder (GitHub Pages: /dietapp/).
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: { target: 'es2020', sourcemap: false },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
