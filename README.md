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

- **PKCE (`S256`) & `jose` JWTs:** `src/lib/oidc-pkce.ts`, `src/lib/keycloak-claims.ts`, `src/lib/keycloak-oidc-verify.ts`, and `src/lib/jose-session.ts` handle `code_verifier`/`code_challenge` generation, constant-time verification, `nonce` binding, defensive `realm_access`/`resource_access` role normalization (client-scoped), and `RS256` JWT verification.
- **Encrypted `__Host-` Cookies:** `src/lib/session-cookie.ts` seals session claims with `jose` `EncryptJWT` (`alg: "dir"`, `enc: "A256GCM"`) using the `__Host-wireflow_session` prefix (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`) and clears `__Host-wireflow_pkce` / session cookies with matching `__Host-` attributes (`Max-Age=0`).
- **Replay Guard, Timeouts & User Linking:**
  - `src/lib/prisma-pkce-replay-store.ts` backs one-time callback consumption with `ConsumedPkceAttempt` (atomic insert catching Prisma `P2002`).
  - `src/lib/keycloak-token-exchange.ts` enforces `AbortController` timeouts (`504`/`502`/`400`) on `/protocol/openid-connect/token`.
  - `src/lib/provision-keycloak-user.ts` idempotently provisions users and links `keycloakSub` onto existing accounts **only** when `email_verified` is `true`, guarding against `SUB_MISMATCH` and `EMAIL_CONFLICT`.
- **Live Keycloak App Router SSO Wiring (`9a67f4c`):**
  - `src/lib/auth-runtime.ts` centralizes runtime OIDC config, cookie parsing, and Keycloak JWKS loading.
  - `src/lib/integrated-oauth-callback.ts` orchestrates PKCE validation, replay consumption, token exchange, ID token verification, user provisioning/linking, and cookie cleanup.
  - `src/app/api/auth/login/route.ts` starts Authorization Code + PKCE (`S256`) with `state`, `nonce`, and sealed `__Host-wireflow_pkce`.
  - `src/app/api/auth/callback/route.ts` completes SSO login and redirects to `/` while setting `__Host-wireflow_session` and expiring `__Host-wireflow_pkce`.
  - `src/app/api/auth/logout/route.ts` expires `__Host-wireflow_session` and performs RP-initiated logout (`GET` redirect to Keycloak logout; `POST` JSON clearing).
  - `src/app/api/auth/session/route.ts` reads/mints session cookies via `createSessionRouteHandlers` *(note: unauthenticated `POST` should be gated/removed before production)*.
  - `src/components/WireflowNavBar.tsx` and `src/context/UserContext.tsx` show Keycloak sign-in/sign-out state and hide the demo persona switcher when authenticated.
  - `prisma/seed.ts` and `src/lib/seedHelper.ts` unify seeded accounts under `@wireflow.local`.

### 3. Document RBAC & Self-Contained Garage S3 Storage

- **Document Authorization (`src/lib/document-authz.ts`):** Enforces `OWNER`, `wireflow-admin` override, `EDITOR`, and `VIEWER` permissions for `read`, `edit`, `delete`, and `share`, with cascading `AssetRef` deletion. *(Not yet enforced by the live `/api/documents/**` App Router handlers, which still accept `userId` params.)*
- **Asset Integrity & Local Presigning:** `src/lib/asset-ref-service.ts`, `src/lib/presigned-asset-urls.ts`, and `src/lib/local-garage-presign.ts` enforce `editor/docs/<documentId>/` key scoping, constant-time `SHA-256` digest checks, and HMAC-SHA256 signed capability URLs for `/api/storage/upload` (`PUT`) and `/api/storage/download` (`GET`) backed by Garage. *(Storage App Router endpoints not yet added.)*

### 4. Compliance Mapping & Portfolio Sync

- **NIST SP 800-171 Rev. 3 (`docs/NIST_800_171_REV3.md`):** Living mapping across all 17 control families, initial Organization-Defined Parameters (ODPs), and top 3 recommended next controls (`AuditEvent`, local TLS 1.3, MFA/brute-force).
- **Repo-Scoped Skills (`.agents/skills/`):** Includes `error-logger`, `wireflow-systems-architecture`, and `wireflow-tile-sync` (moved into repo on `2026-12-21`).

### 5. Parallel Isolated Vitest Suite

- `src/tests/global-setup.ts` runs `prisma db push --skip-generate` once per slot (`vitest_worker_1..8`) in `wireflow_test` before tests start and drops all test schemas in teardown.
- `vitest.config.mjs` caps `maxWorkers: 8` with direct numeric `VITEST_WORKER_ID` mapping (`src/tests/helpers/worker-db.ts`) so concurrent workers never collide.
- Per-test `afterEach` runs `TRUNCATE ... RESTART IDENTITY CASCADE` inside the worker's own schema.
- **Test files present:** **19** `*.test.ts` files in `src/tests/` (including `keycloak-nonce-and-roles.test.ts` and `integrated-oauth-callback.test.ts`).
- **Last Omarchy Linux verified run (prior to adding `9a67f4c`–`681609f`):** `npx tsc --noEmit` exited `0`; `npm test` passed **18 test files (63 tests passed)** with **1 live Keycloak smoke test skipped** (`RUN_KEYCLOAK_TESTS=1` to enable). Re-run after Docker/PostgreSQL is set up on Windows to verify the current `19`-file suite.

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
│   ├── wireflow-systems-architecture/SKILL.md
│   └── wireflow-tile-sync/SKILL.md
├── docs/
│   └── NIST_800_171_REV3.md            # 17 control families + ODPs mapping
├── docker-compose.yml                  # postgres, keycloak, garage, app
├── garage.toml                         # Single-node Garage S3 config
├── keycloak/
│   └── wireflow-realm.json             # Auto-imported wireflow realm (editor-web, nutriscan-web)
├── prisma/
│   ├── prepare.ts                      # .env + PostgreSQL provider guard
│   ├── schema.prisma                   # User, Document, Share, AssetRef, ConsumedPkceAttempt
│   └── seed.ts                         # Idempotent upsert seeding (@wireflow.local)
├── src/
│   ├── app/api/
│   │   ├── auth/                       # login, callback, logout, session, handlers.ts
│   │   ├── documents/                  # CRUD, share, upload routes (session guard pending)
│   │   └── users/
│   ├── lib/                            # auth-runtime, integrated-oauth-callback, PKCE, jose, cookies, replay guard, RBAC, Garage S3 presign
│   └── tests/                          # global-setup.ts, helpers/, 19 Vitest suites
└── vitest.config.mjs                   # 8-worker schema pool config
```

> **Note on Legacy Baseline Docs:** `PLAN.md`, `ARCHITECTURE.md`, `USAGE.md`, `DEPLOYMENT.md`, `TECH_STACK.md`, `SUBMISSION.md`, `ASSIGNMENT.md`, `AI_WORKFLOW.md`, `WALKTHROUGH_SCRIPT.md`, and `VIDEO_URL.txt` remain from the initial `Ajaia-Online-Text-Editor` v1.0.0 baseline (referencing SQLite, `alice@ajaia.com`, and the simulated persona switcher only). Treat this `README.md`, `docs/NIST_800_171_REV3.md`, and `.agents/skills/wireflow-systems-architecture/SKILL.md` as authoritative for the current architecture.

---

## Next Milestones

- Enforce authenticated session checks (and `authorizeDocumentAction()`) inside `/api/documents/**` and `/api/users`, and gate or remove unauthenticated `POST /api/auth/session` before production.
- Add App Router endpoints for `/api/storage/upload` and `/api/storage/download` wired to `src/lib/local-garage-presign.ts` and `src/lib/presigned-asset-urls.ts`.
- Add **Mailpit** (`:1025` SMTP / `:8025` UI) and **mkcert** TLS 1.3 clamping services to `docker-compose.yml` (see `README.mkcert.md` on `Ajaia-Online-Text-Editor` `feat/postgres-auth` for the clamped SAN pattern).
- Add `AuditEvent` logging (`AU`), MFA/brute-force protection in Keycloak (`IA`), and HTTP security headers (`CSP`, `HSTS`).
- Pass `id_token_hint` on RP-initiated Keycloak logout (`src/app/api/auth/logout/route.ts`) to avoid interactive logout confirmation prompts.
- Integrate **NutriScan360** as the second web app in the Wireflow Systems SSO ecosystem.
- Decide whether to port guest-first document migration / isolated `/demo` patterns from `Ajaia-Online-Text-Editor` (`feat/postgres-auth`).
