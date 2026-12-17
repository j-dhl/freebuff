# Freebuff Admin (independent control plane)

An additive administrator service for the public Freebuff fork. The original Freebuff CLI, SDK, agent definitions and runtime stay unchanged. The branch starts from upstream public snapshot e62a32f01868cb6b2f89df158776f68e4e8251e0.

This is an initial functional administrator application, **not** a byte-for-byte recreation of the unpublished Freebuff hosted web or backend. It does not connect to Freebuff's private database, access private threads, or bypass hosted session admission.

## Start locally

Requires Node.js 22.13+ (the built-in node:sqlite implementation may print an experimental warning). No npm install required.

~~~sh
cd admin
ADMIN_EMAIL=you@example.com \
ADMIN_PASSWORD='replace-with-a-unique-password-at-least-12-chars' \
ADMIN_INGEST_KEY='replace-with-a-random-24-plus-character-secret' \
node server.mjs
~~~

Visit http://127.0.0.1:4173. The first launch creates the admin account. Later launches retain SQLite data at admin/data/admin.sqlite (ignored by Git). Keep that file and all secrets private. Run tests with node --test admin/test.mjs.

For remote deployments, put the application behind an HTTPS reverse proxy and access controls, set ADMIN_HOST=0.0.0.0, ADMIN_COOKIE_SECURE=1, ADMIN_ORIGIN=https://your-admin-domain.example and ADMIN_DB_PATH to a persistent private volume. Do not deploy this first version openly without backups, monitoring, session administration and distributed rate limiting.

## Start with Docker (local-only)

Docker provides a repeatable local service without installing Node.js separately:

~~~sh
cd admin
cp .env.example .env
# Edit .env: replace ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_INGEST_KEY
# with your own values. Keep .env private.
docker compose --env-file .env up --build -d
node check-connection.mjs  # optional if Node.js is installed
~~~

Open **http://127.0.0.1:4173** on the computer running Docker. The Docker Compose port mapping intentionally binds to localhost, not the public internet. To inspect errors use `docker compose logs admin`; to shut down use `docker compose down` (the named database volume persists). Running the health checker without Node.js is optional: `curl http://127.0.0.1:4173/api/health` should return `{"status":"ok"}`.

**No public domain is deployed by this code change.** To access from another device you must deploy the service to a host with a secured HTTPS reverse proxy, persistent storage and firewall controls. GitHub Pages cannot run this Node.js API.

## Connection troubleshooting

**GitHub is source hosting, not application hosting.** Opening the repository or a GitHub Pages link does not start the Node.js API. Run `node server.mjs` on the computer where you intend to use the dashboard and visit `http://127.0.0.1:4173`. For access from another computer, deploy behind HTTPS and set an appropriate host, origin, secure-cookie policy and firewall. Never publish the development server directly to the internet.

- If the browser reports *connection refused*, the server process is not running, did not start, or the wrong host/port was used. Check that Node 22.13+ is installed and the mandatory `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_INGEST_KEY` variables are set.
- If the dashboard says *Sign-in required*, that means the admin API is responding; sign in with your configured credentials.
- If *Test model* says the origin is not configured, approve the origin via `ADMIN_PROVIDER_ALLOWED_ORIGINS` and restart the service.
- If *Test model* reports 401/403 upstream, supply the correct server-only key for the endpoint and verify its model ID.
- A Cherry Studio desktop application is not automatically an HTTP API; use an actual OpenAI-compatible endpoint or a gateway configured to expose one.

## Live model connection probe

The Providers tab includes **Test model**. It makes a real model request and may consume billable tokens. Connection tests are available to administrators only. The provider URL must be HTTPS, its exact origin must be explicitly allowlisted, and the API key (if required) lives in a server environment variable, never in SQLite or frontend code.

Example (use your real provider URL, key and model):

~~~sh
export ADMIN_PROVIDER_ALLOWED_ORIGINS='https://gateway.example.com'
export ADMIN_PROVIDER_KEYS_JSON='{"https://gateway.example.com":"replace-with-your-provider-key"}'
node server.mjs
~~~

Add `https://gateway.example.com/v1` as a provider in the dashboard. The server will POST a short non-streaming prompt to `https://gateway.example.com/v1/chat/completions`. It rejects redirects, times out after 12 seconds, limits upstream responses to 64 KiB, and never sends the key to an origin not explicitly allowed. If the provider reports usage, the test records its input, output and cached input tokens under app `admin-connection-test`; otherwise usage is unreported instead of guessed. For multiple endpoints, supply a JSON object with one key per exact HTTPS origin. If no token is required for an approved endpoint, omit it from the JSON map.

This probe tests **provider connectivity only**. It is not yet the Freebuff agent runtime, an inference proxy for all mini-apps, or a deployment of the private Freebuff web app.

## Features

- Administrator and read-only viewer roles. Passwords use per-user salted scrypt hashes.
- Eight-hour, random server-side sessions using HttpOnly SameSite=Strict cookies.
- Browser mutation origin checks, login attempt throttling, and audit entries for admin writes.
- Manage provider metadata, including an HTTPS endpoint and model ID; enable/disable entries.
- Ingest provider-reported input, output and cached input tokens attributed to an app, provider and model.
- Deduplicate usage on eventId, which must identify an individual model request.
- Dashboard with users, provider connections, usage summaries, and audit history.
- Explicit HTTPS-allowlisted model connection probes with token reporting when available.

## Endpoints

| Method | Path | Access |
| --- | --- | --- |
| POST | /api/login | Credentials |
| POST | /api/logout | Session |
| GET | /api/session | Session |
| GET | /api/providers | Viewer/admin |
| POST | /api/providers | Admin |
| PATCH | /api/providers/:id | Admin |
| GET | /api/usage?days=30 | Viewer/admin |
| POST | /api/usage/ingest | x-ingest-key |
| POST | /api/providers/:id/test | Admin |
| GET | /api/users | Admin |
| POST | /api/users | Admin |
| GET | /api/audit | Admin |
| GET | /api/health | Public |

## Usage ingestion example

Send an event from each trusted mini-app backend after a successful provider response:

~~~sh
curl -X POST http://127.0.0.1:4173/api/usage/ingest \
  -H 'content-type: application/json' \
  -H "x-ingest-key: $ADMIN_INGEST_KEY" \
  -d '{"eventId":"model-request-001","app":"anzgo","provider":"cherry-compatible","model":"coder","inputTokens":1200,"outputTokens":400,"cachedInputTokens":100}'
~~~

Use values actually reported by your chosen provider. Cached input tokens are a subset of input tokens, not extra input tokens. The admin service neither estimates tokens from chat length nor deducts them from ChatGPT message/weekly limits.

**Cherry Studio note:** You can test a Cherry-compatible OpenAI API endpoint or custom gateway using the provider probe. This is not an automatic connection to Cherry Studio's desktop application, nor is it a general inference proxy. Instrument each trusted mini-app gateway to report its own real usage events.

## Security limitations

This first version needs further hardening before public production deployment: secret rotation, account recovery, disable/delete operations for users, session revocation dashboard, further outbound-connection isolation, backup/restore, robust proxy trust settings, distributed rate limiting and a centralized secrets manager. Provider configuration stores only metadata, never API keys.

## Fidelity and upstream

The original public code is on main. Development additions are isolated to admin/ and a separate admin CI workflow, so files present in the Freebuff public snapshot are not edited. The private web app and backend were not published; byte-for-byte parity cannot be established without that source. Maintain original attribution and upstream license terms when redistributing.
