import { app, BrowserWindow, ipcMain, dialog, session } from 'electron'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import {
  adminSourcePath,
  desktopPaths,
  needsSetup,
  readOrCreateIngestKey,
  validateFirstRun,
  waitForListening,
} from './support.mjs'

let window = null
let localServer = null
let database = null
let appOrigin = null
let starting = false

const desktopDir = path.dirname(fileURLToPath(import.meta.url))
const setupUrl = pathToFileURL(path.join(desktopDir, 'setup.html')).href

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (window) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
  })

  app.whenReady().then(launch).catch(error => {
    dialog.showErrorBox('Freebuff Admin could not launch', String(error?.message || error))
    app.quit()
  })

  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', () => {
    try { localServer?.close() } catch {}
    try { database?.close() } catch {}
  })
}

async function launch() {
  const paths = desktopPaths(app.getPath('userData'))
  const adminRoot = adminSourcePath({
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
  })

  if (!existsSync(path.join(adminRoot, 'server.mjs')) ||
      !existsSync(path.join(adminRoot, 'public', 'index.html'))) {
    throw new Error('Bundled admin server is missing. Reinstall the desktop application.')
  }

  // The desktop always binds to an unpredictable localhost port, never a public network.
  process.env.ADMIN_DB_PATH = paths.dbPath
  process.env.ADMIN_HOST = '127.0.0.1'
  process.env.ADMIN_PORT = '0'
  process.env.ADMIN_COOKIE_SECURE = '0'
  process.env.ADMIN_INGEST_KEY = readOrCreateIngestKey(paths.configPath)

  const desktopSession = session.fromPartition('persist:freebuff-admin-desktop')
  desktopSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  desktopSession.setPermissionCheckHandler(() => false)

  window = new BrowserWindow({
    width: 1220,
    height: 790,
    minWidth: 780,
    minHeight: 560,
    title: 'Freebuff Admin',
    backgroundColor: '#0b1020',
    show: false,
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      preload: path.join(desktopDir, 'preload.cjs'),
      partition: 'persist:freebuff-admin-desktop',
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  })

  window.once('ready-to-show', () => window?.show())
  window.on('closed', () => { window = null })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-attach-webview', event => event.preventDefault())
  window.webContents.on('will-navigate', (event, navigationUrl) => {
    // The only permitted navigation is within our locally hosted admin UI.
    // The first-run setup is loaded as a local file and never follows links.
    if (!appOrigin || !navigationUrl.startsWith(appOrigin + '/')) {
      event.preventDefault()
    }
  })

  async function startLocalAdmin(credentials) {
    if (starting || localServer) throw new Error('Administrator service is already starting.')
    starting = true
    try {
      if (credentials) {
        process.env.ADMIN_EMAIL = credentials.email
        process.env.ADMIN_PASSWORD = credentials.password
      }
      const module = await import(pathToFileURL(path.join(adminRoot, 'server.mjs')).href)
      const started = module.startServer()
      localServer = started.server
      database = started.db

      const port = await waitForListening(localServer)
      appOrigin = 'http://127.0.0.1:' + port
      process.env.ADMIN_ORIGIN = appOrigin

      const response = await fetch(appOrigin + '/api/health', {
        signal: AbortSignal.timeout(4000),
      })
      if (!response.ok || (await response.json()).status !== 'ok') {
        throw new Error('The bundled administrator API did not become healthy.')
      }
      await window.loadURL(appOrigin + '/')
    } catch (error) {
      try { localServer?.close() } catch {}
      try { database?.close() } catch {}
      localServer = null
      database = null
      appOrigin = null
      throw error
    } finally {
      delete process.env.ADMIN_EMAIL
      delete process.env.ADMIN_PASSWORD
      starting = false
    }
  }

  ipcMain.handle('freebuff:initialize', async (event, input) => {
    if (event.sender !== window?.webContents ||
        event.sender.getURL() !== setupUrl ||
        !needsSetup(paths.dbPath)) {
      return { ok: false, error: 'First-run setup is no longer available.' }
    }
    try {
      const credentials = validateFirstRun(input)
      await startLocalAdmin(credentials)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  if (needsSetup(paths.dbPath)) {
    await window.loadFile(path.join(desktopDir, 'setup.html'))
  } else {
    await startLocalAdmin()
  }
}
