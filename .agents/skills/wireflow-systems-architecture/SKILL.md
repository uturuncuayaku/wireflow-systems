---
name: wireflow-systems-architecture
description: >-
  Repo-specific architecture, Docker Compose topology, PostgreSQL/Prisma schema
  upgrades, OIDC/PKCE + jose session security, MinIO HMAC presigning, and
  parallel Vitest worker-schema testing specification for Wireflow Systems
  (uturuncuayaku/wireflow-systems). Use whenever extending, refactoring, or
  testing services, routes, or schemas in this repository.
---

# Wireflow Systems — Enterprise Architecture Skill

**Repository:** `uturuncuayaku/wireflow-systems` (Private)  
**Launching Point:** Expanded from Ajaia Online Text Editor into a self-hosted enterprise identity and application ecosystem (hosting **Ajaia Text Editor** and planned **NutriScan360**).

---

## 1. Core Stack & Versions (`package.json`)

- **Framework & UI:** Next.js `16.4.6` (App Router + Turbopack), React `19.3.0`, Tiptap `3.34.0`, Tailwind CSS `4.3.3`
- **Database & ORM:** PostgreSQL `16-alpine` + Prisma `6.19.3` (`@prisma/client`)
- **Auth & Crypto:** `jose` `6.3.1` (`RS256` JWT verification, `A256GCM` JWE session/PKCE cookies) + Node `node:crypto` (`S256` PKCE, `SHA-256`, `HMAC-SHA256`, `timingSafeEqual`)
- **Object Storage:** Self-hosted `minio/minio` + `minio/mc` (`wireflow-ajaia` bucket) with zero AWS SDK dependencies
- **Testing & Tooling:** TypeScript `5`, Vitest `5.1.0`, ESLint `9`

---

## 2. Single-Stack Docker Compose Topology (`docker-compose.yml`)

All services run inside one self-contained Docker Compose network without external cloud dependencies:

| Service | Image | Ports | Role & Health Gate |
| :--- | :--- | :--- | :--- |
| `postgres` | `postgres:16-alpine` | `5432:5432` | Primary DB (`wireflow`); volume `wireflow-pg-data`; healthcheck `pg_isready -U wireflow -d wireflow` |
| `minio` | `minio/minio:latest` | `9000`, `9001` | S3-compatible object store; volume `wireflow-minio-data`; healthcheck `/minio/health/live` |
| `minio-init` | `minio/mc:latest` | — | One-shot init creating `wireflow-ajaia` bucket (`service_healthy` on `minio`) |
| `app` | Local `Dockerfile` | `3001:3000` | Next.js + Prisma app; `DATABASE_URL` (`?schema=ajaia`), `STORAGE_BACKEND=minio`, `MINIO_ENDPOINT=http://minio:9000` |

- **Dev DB URL:** `postgresql://wireflow:wireflow_dev@localhost:5432/wireflow?schema=ajaia`
- **Test DB URL:** `postgresql://wireflow:wireflow_dev@localhost:5432/wireflow_test?schema=public` (isolated from dev data)

---

## 3. Prisma Schema & Schema Upgrades (`prisma/schema.prisma`)

1. **`User` (`keycloakSub? @unique`):**
   - Links returning OIDC logins deterministically via `keycloakSub` (Keycloak's permanent `sub` claim).
   - Remains optional (`String?`) so local seed users (`prisma/seed.ts`) and legacy email rows can exist before first SSO login, and `provisionOrLinkKeycloakUser()` only links by email when `emailVerified === true`.
2. **`Document` & `Share`:**
   - `Share` enforces `@@unique([documentId, userId])` and `onDelete: Cascade` on `Document`, guaranteeing one canonical permission (`viewer`/`editor` or `VIEWER`/`EDITOR`) per collaborator.
3. **`AssetRef` (MinIO Object Metadata + Cascading Deletes):**
   - Tracks `documentId`, `s3Key @unique`, `sha256` (64-char lowercase hex), and `sizeBytes`.
   - `onDelete: Cascade` ensures deleting a `Document` automatically cleans up its `AssetRef` rows.
4. **`ConsumedPkceAttempt` (Database-Level OAuth Replay Guard):**
   - Stores `keyHash @unique` (`SHA-256` of `pkce:<state>:<challenge>:<code>`) and `expiresAt` (`@@index([expiresAt])`).
   - Atomic `create()` catches Prisma `P2002` unique-constraint errors so concurrent or replayed OAuth callbacks cannot both succeed.
5. **Idempotent Seeding (`prisma/seed.ts` & `prisma/prepare.ts`):**
   - `seed.ts` uses `upsert` with deterministic IDs (`user-alice`, `doc-alice-welcome`, etc.) and never runs destructive `deleteMany()`.
   - `prepare.ts` preserves existing `.env` `DATABASE_URL` values and defaults to PostgreSQL (`schema=ajaia`).

---

## 4. Module Boundaries (`src/lib/` & `src/app/api/`)

### Identity, PKCE & Sessions
- `src/lib/oidc-pkce.ts` — `generateCodeVerifier()`, `deriveS256CodeChallenge()`, `verifyCodeChallenge()`, `normalizeKeycloakRoles()`
- `src/lib/keycloak-claims.ts` — Defensive `normalizeKeycloakRoles(claims, clientId)` merging `realm_access` + `resource_access`
- `src/lib/jose-session.ts` — `verifyBearerToken()` (`RS256` / `iss` / `aud` / `exp` via `jose`)
- `src/lib/session-cookie.ts` — `sealSessionToken()` / `unsealSessionToken()` (`A256GCM` JWE), `buildHostSessionCookieHeader()`, `buildExpiredHostCookieHeader()`, `parseSetCookieAttributes()`
- `src/lib/pkce-callback.ts` — `sealPkceCookieValue()`, `unsealPkceCookieValue()`, `createPkceCallbackHandler()`
- `src/lib/prisma-pkce-replay-store.ts` — `createPrismaPkceReplayStore()` (`ConsumedPkceAttempt` + `P2002`)
- `src/lib/keycloak-token-exchange.ts` — `exchangeAuthorizationCodeForTokens()` with `AbortController` timeout (`504`/`502`/`400`)
- `src/lib/pkce-token-callback.ts` — `createFullPkceCallbackHandler()` orchestrating PKCE, replay, token exchange, and cookie cleanup
- `src/lib/provision-keycloak-user.ts` — `provisionOrLinkKeycloakUser()` (`matched_sub` | `linked_email` | `created` | conflict guards)
- `src/lib/session-route.ts`, `src/app/api/auth/session/route.ts`, `src/app/api/auth/handlers.ts` — App Router `GET`/`POST` session & lifecycle handlers

### Authorization & MinIO Storage
- `src/lib/document-authz.ts` — `authorizeDocumentAction()` (`OWNER`, `wireflow-admin`, `EDITOR`, `VIEWER`), `updateDocumentTitle()`, `deleteDocumentWithAssets()`
- `src/lib/asset-ref-service.ts` — `createDocumentAssetRef()` (`ajaia/docs/<documentId>/` prefix, `1..10 MiB`), `verifyAssetIntegrityForCaller()` (constant-time `SHA-256`)
- `src/lib/presigned-asset-urls.ts` — `createPresignedUploadUrl()` (`PUT`, `"edit"`), `createPresignedDownloadUrl()` (`GET`, `"read"`)
- `src/lib/local-minio-presign.ts` — `createHmacPresignToken()`, `verifyHmacPresignToken()`, `createLocalMinioSigner()` (`/api/storage/upload` & `/api/storage/download`)

---

## 5. Security Invariants

1. **`__Host-` Cookie Rules:** Both `__Host-wireflow_session` and `__Host-wireflow_pkce` require `Path=/`, `HttpOnly`, `SameSite=Lax`, `Secure` (over HTTPS/TLS 1.3), and **no `Domain` attribute**—even on `Max-Age=0` deletion headers.
2. **No Session Cookie on Error:** Failed PKCE, replay, or Keycloak token-exchange responses (`400`/`401`/`502`/`504`) must always clear `__Host-wireflow_pkce` and never emit `__Host-wireflow_session`.
3. **App Router Route Discipline:** Keep testable factory functions in `src/lib/` and export only HTTP methods (`GET`, `POST`, etc.) from `src/app/api/**/route.ts` so `next build` passes cleanly.

---

## 6. Parallel PostgreSQL Vitest Architecture

- **`vitest.config.mjs`:** `environment: "node"`, `fileParallelism: true`, `maxWorkers: 8`, `globalSetup: ["./src/tests/global-setup.ts"]`.
- **`src/tests/global-setup.ts`:** Runs `prisma db push --skip-generate` once per slot (`vitest_worker_1..8`) in `wireflow_test` before tests start, and drops all validated `vitest_worker_\d+` schemas on teardown.
- **`src/tests/helpers/worker-db.ts`:** Maps numeric `VITEST_WORKER_ID` directly (`(id - 1) % schemas.length`) so concurrent workers never collide, and truncates `"ConsumedPkceAttempt"`, `"Share"`, `"AssetRef"`, `"Document"`, `"User"` via `TRUNCATE ... RESTART IDENTITY CASCADE` in `afterEach`.
- **Verification Gate:** Run `npx tsc --noEmit && npm test` (and `docker compose config -q` when editing Compose) before every commit.
