// Menyalin remote config (database makanan, prompt AI, aturan penilaian) dari /remote ke public/remote,
// sumber yang sama dengan aplikasi Android.
import { cpSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const target = join(root, 'web', 'public', 'remote')
mkdirSync(target, { recursive: true })
for (const f of ['food_db.json', 'gemini_prompt.json', 'insight_rules.json', 'config.json']) {
  cpSync(join(root, 'remote', f), join(target, f))
}
console.log('remote config disalin ke', target)
