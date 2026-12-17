import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import {
  adminSourcePath,
  desktopPaths,
  needsSetup,
  readOrCreateIngestKey,
  validateFirstRun,
  waitForListening,
} from '../support.mjs'

test('unpackaged path resolves to the existing admin server', () => {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const root = adminSourcePath({ packaged: false, appPath: path.resolve(here, '..'), resourcesPath: '/unused' })
  assert.ok(existsSync(path.join(root, 'server.mjs')))
  assert.ok(existsSync(path.join(root, 'public', 'index.html')))
})

test('packaged path resolves to Electron resources', () => {
  assert.equal(adminSourcePath({packaged:true,resourcesPath:'/opt/app/resources',appPath:'/ignored'}),
    path.join('/opt/app/resources','admin'))
})

test('setup secrets persist, stay private, and are not silently overwritten', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'freebuff-desktop-'))
  try {
    const paths = desktopPaths(dir)
    assert.equal(needsSetup(paths.dbPath), true)
    const first = readOrCreateIngestKey(paths.configPath)
    assert.match(first, /^[a-f0-9]{64}$/)
    assert.equal(readOrCreateIngestKey(paths.configPath), first)
    assert.equal(JSON.parse(readFileSync(paths.configPath, 'utf8')).ingestKey, first)
    if (process.platform !== 'win32') {
      assert.equal(statSync(paths.configPath).mode & 0o077, 0)
    }
    writeFileSync(paths.dbPath, 'not a real sqlite db')
    assert.equal(needsSetup(paths.dbPath), false)
    writeFileSync(paths.configPath, '{"ingestKey":"broken"}')
    assert.throws(() => readOrCreateIngestKey(paths.configPath), /invalid/)
  } finally {
    rmSync(dir, {recursive:true, force:true})
  }
})

test('first-run account validation', () => {
  assert.deepEqual(validateFirstRun({
    email: '  ADMIN@Example.com  ',
    password: 'a-strong-password',
    confirmation: 'a-strong-password',
  }), {email:'admin@example.com',password:'a-strong-password'})
  assert.throws(() => validateFirstRun({email:'bad',password:'a-strong-password',confirmation:'a-strong-password'}), /email/)
  assert.throws(() => validateFirstRun({email:'test@example.com',password:'short',confirmation:'short'}), /12/)
  assert.throws(() => validateFirstRun({email:'test@example.com',password:'a-strong-password',confirmation:'mismatch'}), /match/)
})

test('server discovery uses the real ephemeral listening port', async () => {
  const server = createServer()
  const listening = waitForListening(server)
  server.listen(0, '127.0.0.1')
  const port = await listening
  assert.ok(port > 0)
  assert.equal(port, server.address().port)
  await new Promise(resolve => server.close(resolve))
})
