import path from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'

export function adminSourcePath({ packaged, resourcesPath, appPath }) {
  return packaged
    ? path.join(resourcesPath, 'admin')
    : path.resolve(appPath, '..', 'admin')
}

export function desktopPaths(userData) {
  const storage = path.join(userData, 'storage')
  return {
    storage,
    dbPath: path.join(storage, 'admin.sqlite'),
    configPath: path.join(storage, 'desktop-secret.json'),
  }
}

export function needsSetup(dbPath) {
  return !existsSync(dbPath)
}

export function readOrCreateIngestKey(configPath) {
  mkdirSync(path.dirname(configPath), { recursive: true, mode: 0o700 })
  if (existsSync(configPath)) {
    const saved = JSON.parse(readFileSync(configPath, 'utf8'))
    if (typeof saved.ingestKey !== 'string' || !/^[a-f0-9]{64}$/.test(saved.ingestKey)) {
      throw new Error('Desktop settings are invalid; refusing to replace existing credentials.')
    }
    return saved.ingestKey
  }
  const ingestKey = randomBytes(32).toString('hex')
  writeFileSync(configPath, JSON.stringify({ version: 1, ingestKey }), {
    encoding: 'utf8', mode: 0o600, flag: 'wx',
  })
  return ingestKey
}

export function validateFirstRun(input) {
  if (!input || typeof input !== 'object') throw new Error('Missing setup details.')
  const email = String(input.email || '').trim().toLowerCase()
  const password = String(input.password || '')
  const confirmation = String(input.confirmation || '')
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Enter a valid email address.')
  }
  if (password.length < 12 || password.length > 1024) {
    throw new Error('Use a password between 12 and 1024 characters.')
  }
  if (password !== confirmation) throw new Error('Passwords do not match.')
  return { email, password }
}

export function waitForListening(server) {
  if (server.listening) return Promise.resolve(server.address().port)
  return new Promise((resolve, reject) => {
    const onError = e => { cleanup(); reject(e) }
    const onListening = () => { cleanup(); resolve(server.address().port) }
    const cleanup = () => {
      server.off('listening', onListening)
      server.off('error', onError)
    }
    server.once('listening', onListening)
    server.once('error', onError)
  })
}
