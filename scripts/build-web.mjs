// Copies only the public web app files into dist/ for Cloudflare Pages.
// Wrangler uploads every file in the folder it is given (it does not read .cfignore),
// so deploying "." would publish mobile/, backend/, supabase/, docs and the BYO-key demo.
// Usage: npm run deploy:web   (or: node scripts/build-web.mjs)
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'dist')

// Everything the public site needs. Add new public files here.
const PUBLIC_FILES = [
  'index.html',
  'privacy.html',
  'delete-account.html',
  'manifest.json',
  '_headers',
  '_redirects',
  '.well-known',
  'icons',
  'js',
]

// Never publish these, even if they end up inside a copied folder.
const EXCLUDE = new Set(['create-icons.html', '.DS_Store'])

rmSync(out, { recursive: true, force: true })
mkdirSync(out)

for (const item of PUBLIC_FILES) {
  const src = join(root, item)
  if (!existsSync(src)) {
    console.error(`Missing public file: ${item}`)
    process.exit(1)
  }
  cpSync(src, join(out, item), {
    recursive: true,
    filter: (path) => !EXCLUDE.has(path.split(/[\\/]/).pop()),
  })
}

console.log(`Web build ready in dist/ (${PUBLIC_FILES.length} entries)`)
