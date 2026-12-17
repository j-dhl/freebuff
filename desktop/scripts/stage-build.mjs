import { mkdtempSync, mkdirSync, copyFileSync, appendFileSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

/*
 * The public Freebuff repository is a Bun workspace. electron-builder must not
 * climb into the unrelated root workspace (canvas etc.) while collecting app
 * dependencies, because this desktop app intentionally has no runtime npm deps.
 * Copy only the exact desktop launch files and admin server resources to a
 * temporary, independent npm project before installation and packaging.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const staging = mkdtempSync(path.join(tmpdir(), 'freebuff-admin-electron-'))
const desktop = path.join(staging, 'desktop')
const files = [
  'desktop/package.json',
  'desktop/main.mjs',
  'desktop/support.mjs',
  'desktop/preload.cjs',
  'desktop/setup.html',
  'desktop/setup.js',
  'desktop/setup.css',
  'desktop/test/support.test.mjs',
  'desktop/scripts/verify-runtime.cjs',
  'admin/server.mjs',
  'admin/public/index.html',
  'admin/public/app.js',
  'admin/public/style.css',
]

for (const file of files) {
  const target = path.join(staging, file)
  mkdirSync(path.dirname(target), { recursive: true })
  copyFileSync(path.join(root, file), target)
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, 'desktop=' + desktop + '\n')
}
console.log('Isolated desktop build project: ' + desktop)
