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

## Features

- Administrator and read-only viewer roles. Passwords use per-user salted scrypt hashes.
- Eight-hour, random server-side sessions using HttpOnly SameSite=Strict cookies.
- Browser mutation origin checks, login attempt throttling, and audit entries for admin writes.
- Manage provider metadata, including an HTTPS endpoint and model ID; enable/disable entries.
- Ingest provider-reported input, output and cached input tokens attributed to an app, provider and model.
- Deduplicate usage on eventId, which must identify an individual model request.
- Dashboard with users, provider connections, usage summaries, and audit history.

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

**Cherry Studio note:** This version can label events as Cherry-compatible and register an OpenAI-compatible endpoint, but it does not contain a live Cherry Studio API integration or an inference proxy. Configure an actual provider or user-owned gateway and instrument that gateway to send usage events.

## Security limitations

This first version needs further hardening before public production deployment: secret rotation, account recovery, disable/delete operations for users, session revocation dashboard, strict provider endpoint URL validation if endpoints become executable, backup/restore, robust proxy trust settings, distributed rate limiting and a centralized secrets manager. Provider configuration stores only metadata, never API keys.

## Fidelity and upstream

The original public code is on main. Development additions are isolated to admin/ and a separate admin CI workflow, so files present in the Freebuff public snapshot are not edited. The private web app and backend were not published; byte-for-byte parity cannot be established without that source. Maintain original attribution and upstream license terms when redistributing.
