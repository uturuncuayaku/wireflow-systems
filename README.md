# Wireflow Systems

Self-contained, single-orchestration enterprise identity and application ecosystem hosting the **Wireflow Text Editor** (collaborative rich-text workspace) and planned **NutriScan360** web app. Runs entirely on local Docker Compose infrastructure with **no AWS cloud services**.

---

## Architecture Overview

- **Orchestration:** Single-stack `docker-compose.yml` network (`postgres`, `keycloak`, `garage`, `app`) — with **Mailpit** SMTP capture and **mkcert** TLS 1.3 clamping planned for the local HTTPS/email backbone.
- **Web Application:** Next.js `16.4.6` (App Router + Turbopack), React `19.3.0`, TypeScript `5`, Tailwind CSS `4.3.3`, Tiptap `3.34.0`.
- **Database:** PostgreSQL `16-alpine` (`wireflow-postgres`) + Prisma `6.19.3`.
  - Host connection: `postgresql://wireflow:wireflow_dev@localhost:5432/wireflow?schema=editor`
  - In-container connection: `postgresql://wireflow:wireflow_dev@postgres:5432/wireflow?schema=editor`
- **Object Storage:** Self-hosted **Garage** (`dxflrs/garage:v2.6.0` on `:3900` S3 API / `:3903` admin API, configured via `garage.toml`). Lightweight single Rust binary with zero `@aws-sdk` cloud dependencies.
- **Testing:** Vitest `5.1.0` with a pre-pushed worker-schema pool in a dedicated `wireflow_test` database.

---

## Completed State

### 1. PostgreSQL & Prisma Schema (`prisma/schema.prisma`)

- Uses `provider = "postgresql"` with schema isolation (`?schema=editor`).
- **Models:**
  - `User` — optional unique `keycloakSub` for deterministic SSO linking alongside unique `email`.
  - `Document` — collaborative rich-text document owned by `User`.
  - `Share` (`VIEWER` / `EDITOR`) — enforces `@@unique([documentId, userId])` and `onDelete: Cascade` on `Document`.
  - `AssetRef` — Garage S3 object metadata (`s3Key @unique`, 64-char `sha256`, `sizeBytes`) with `onDelete: Cascade` on `Document`.
  - `ConsumedPkceAttempt` — database-level OAuth replay guard (`keyHash @unique`, indexed `expiresAt`).
- **Idempotent Seeding (`prisma/seed.ts`):** Uses `upsert` with deterministic IDs (no destructive `deleteMany()` wipes).

### 2. Keycloak OIDC/PKCE & Encrypted Session Security

- **PKCE (`S256`) & `jose` JWTs:** `src/lib/oidc-pkce.ts`, `src/lib/keycloak-claims.ts`, and `src/lib/jose-session.ts` handle `code_verifier`/`code_challenge` generation, constant-time verification, defensive `realm_access`/`resource_access` role normalization, and `RS256` JWT verification.
- **Encrypted `__Host-` Cookies:** `src/lib/session-cookie.ts` seals session claims with `jose` `EncryptJWT` (`alg: "dir"`, `enc: "A256GCM"`) using the `__Host-wireflow_session` prefix (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`) and clears `__Host-wireflow_pkce` / session cookies with matching `__Host-` attributes (`Max-Age=0`).
- **Replay Guard, Timeouts & User Linking:**
  - `src/lib/prisma-pkce-replay-store.ts` backs one-time callback consumption with `ConsumedPkceAttempt` (atomic insert catching Prisma `P2002`).
  - `src/lib/keycloak-token-exchange.ts` enforces `AbortController` timeouts (`504`/`502`/`400`) on `/protocol/openid-connect/token`.
  - `src/lib/provision-keycloak-user.ts` idempotently provisions users and links `keycloakSub` onto existing accounts **only** when `email_verified` is `true`, guarding against `SUB_MISMATCH` and `EMAIL_CONFLICT`.

### 3. Document RBAC & Self-Contained Garage S3 Storage

- **Document Authorization (`src/lib/document-authz.ts`):** Enforces `OWNER`, `wireflow-admin` override, `EDITOR`, and `VIEWER` permissions for `read`, `edit`, `delete`, and `share`, with cascading `AssetRef` deletion.
- **Asset Integrity & Local Presigning:** `src/lib/asset-ref-service.ts`, `src/lib/presigned-asset-urls.ts`, and `src/lib/local-garage-presign.ts` enforce `editor/docs/<documentId>/` key scoping, constant-time `SHA-256` digest checks, and HMAC-SHA256 signed capability URLs for `/api/storage/upload` (`PUT`) and `/api/storage/download` (`GET`) backed by Garage.

### 4. Parallel Isolated Vitest Suite

- `src/tests/global-setup.ts` runs `prisma db push --skip-generate` once per slot (`vitest_worker_1..8`) in `wireflow_test` before tests start and drops all test schemas in teardown.
- `vitest.config.mjs` caps `maxWorkers: 8` with direct numeric `VITEST_WORKER_ID` mapping (`src/tests/helpers/worker-db.ts`) so concurrent workers never collide.
- Per-test `afterEach` runs `TRUNCATE ... RESTART IDENTITY CASCADE` inside the worker's own schema.
- **Latest verified run:** `npx tsc --noEmit` exits `0`; `npm test` passes **18 test files (63 tests passed)** with **1 live Keycloak smoke test skipped** (`RUN_KEYCLOAK_TESTS=1` to enable).

---

## Local Development

```bash
# 1. Start PostgreSQL and Keycloak (and Garage when ready)
docker compose up -d postgres keycloak

# 2. Install dependencies & configure Prisma
npm install --legacy-peer-deps
npx prisma generate
npx prisma db push
npx tsx prisma/seed.ts

# Create the keycloak schema once in wireflow-postgres
docker exec wireflow-postgres psql -U wireflow -d wireflow -c "CREATE SCHEMA IF NOT EXISTS keycloak;"

# Create the dedicated test database once (for Vitest)
docker exec wireflow-postgres psql -U wireflow -d postgres -c "CREATE DATABASE wireflow_test;"

# 4. Type-check & run tests
npx tsc --noEmit
npm test

# 5. Start the Next.js dev server
npm run dev
```

To run the live Keycloak OIDC discovery smoke test when Keycloak is running:

```bash
RUN_KEYCLOAK_TESTS=1 KEYCLOAK_ISSUER="http://localhost:8180/realms/wireflow" npm test
```

---

## Repository Structure

```text
wireflow-systems/
├── .agents/skills/
│   ├── error-logger/SKILL.md
│   └── wireflow-systems-architecture/SKILL.md
├── docker-compose.yml                  # postgres, keycloak, garage, app
├── garage.toml                         # Single-node Garage S3 config
├── keycloak/
│   └── wireflow-realm.json             # Auto-imported wireflow realm (editor-web, nutriscan-web)
├── prisma/
│   ├── prepare.ts                      # .env + PostgreSQL provider guard
│   ├── schema.prisma                   # User, Document, Share, AssetRef, ConsumedPkceAttempt
│   └── seed.ts                         # Idempotent upsert seeding
├── src/
│   ├── app/api/
│   │   ├── auth/                       # session/route.ts, handlers.ts
│   │   ├── documents/                  # CRUD, share, upload routes
│   │   └── users/
│   ├── lib/                            # PKCE, jose, cookies, replay guard, RBAC, Garage S3 presign
│   └── tests/                          # global-setup.ts, helpers/, 19 Vitest suites
└── vitest.config.mjs                   # 8-worker schema pool config
```

---

## Next Milestones

- Add **Mailpit** (`:1025` SMTP / `:8025` UI) and **mkcert** TLS 1.3 clamping services to `docker-compose.yml`.
- Wire App Router endpoints for `/api/auth/login`, `/api/auth/callback`, `/api/auth/logout`, `/api/storage/upload`, and `/api/storage/download` to the tested `src/lib/` modules.
- Integrate **NutriScan360** as the second web app in the Wireflow Systems SSO ecosystem.
