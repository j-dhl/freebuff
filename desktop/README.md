# Freebuff Admin — Electron desktop

Freebuff Admin Desktop is a native-window launcher for the standalone administrator service in admin/. It starts the local API itself, chooses an available localhost port, stores the database in Electron's user-data directory, and opens the dashboard automatically.

**No Docker, terminal, manually entered environment variables, or external hosting required after installation.**

The original public Freebuff agent source stays untouched. This app is not an exact copy of the unpublished hosted web or backend.

## Get the app

1. Open https://github.com/j-dhl/freebuff/actions/workflows/desktop-build.yml and select the latest successful run.
2. Download the operating-system-specific artifact under Artifacts.
   - macOS: arm64 DMG for Apple Silicon; x64 DMG for Intel.
   - Windows: EXE installer.
   - Linux: AppImage.
3. Open Freebuff Admin. Enter an email address and an administrator password of at least 12 characters.
4. The embedded API starts automatically and the dashboard opens. Later launches skip the wizard and use the same local database.

These are **unsigned test builds**, not notarized or signed public releases. macOS and Windows might display installation warnings. Verify you downloaded from your own GitHub repository. Public distribution will require signing, notarization and validation on real devices. Artifacts expire after 14 days.

## Run in development

From the repository root:

    cd desktop
    npm install
    npm start

To run tests:

    npm test
    node scripts/verify-runtime.cjs

To package natively on the appropriate operating system:

    npm run dist:mac
    npm run dist:win
    npm run dist:linux

The GitHub Actions workflow builds installers for all three platforms.

## Architecture

- Electron main process loads a restricted first-launch screen with context isolation, renderer sandboxing and no Node integration.
- The wizard uses a narrowly scoped IPC handler to establish the first admin account.
- A random ingestion secret is saved locally with owner-only file permissions where supported. Passwords are salted and hashed in SQLite; plaintext passwords are not persisted.
- The desktop starts the existing admin/server.mjs in Electron's Node main process, listening on 127.0.0.1 at a random port.
- The browser window navigates only to its local server. New windows and external navigations are blocked.
- Existing users sign in normally to the local admin dashboard. Only one desktop instance runs at a time.

The files are bundled through the electron-builder extraResources configuration. Production administrators can still use the separate web deployment if desired.

## Provider connection limitation

The Electron window and admin API work offline, but model inference still requires an external provider. You can add an HTTPS OpenAI-compatible model endpoint in Providers. The first desktop version does not offer secure API-key configuration in the GUI, and Freebuff's private cloud backend or Cherry Studio desktop provider settings are not automatically linked. Test model is available when a server-side key and origin are configured. Token usage displays provider-reported usage, not ChatGPT account limits.

## If the app does not open

- Check the build action and its bundled Node SQLite smoke test for your OS.
- If the wizard rejects credentials, use a valid email and a password with 12 or more characters.
- If the dashboard displays the sign-in form after restart, that is normal. Sign in with your administrator account.
- If the model test reports a missing provider origin, the app itself is running; only model connectivity is not configured yet.
- If an artifact expired, rerun the desktop build workflow.
