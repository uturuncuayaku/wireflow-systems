# Phase 0.5 Implementation Plan — Minimal Networking & Clamped TLS 1.3 Slice (Token-Efficient / HITL Edition)

> **Target Executor:** Smaller Executor Model (`Gemini Helium`)
> **Repository Root:** `c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems`
> **Active Scope:** **Phase 0.5 ONLY** (`127.0.0.1` Docker Compose port bindings + clamped `mkcert` TLS 1.3 for `wireflow-editor.localhost` and `auth.wireflow.localhost`).
> **Target Agent Budget:** **3–4 turns total** (100% offline edits + static verification; **zero** container startups by the agent).

---

## Token & Context Discipline (Mandatory for Gemini Helium)

Follow `.agents/rules/wireflow-hitl-guard.md` strictly to minimize token spend:

1. **Hard Bans (Zero Runtime / Zero Polling):**
   - Do **NOT** execute `docker compose up`, `docker exec`, `npm run dev`, `npm run dev:https`, or `npm start`.
   - Do **NOT** run the 19-file PostgreSQL `npm test` suite (Phase 0.5 modifies **zero** `.ts`, `.tsx`, or Prisma files).
   - Do **NOT** read `src/**`, `README.md`, legacy root `.md` docs, or anything inside `../Ajaia-Online-Text-Editor`.
   - Cap retries at **1 targeted fix** if a check fails; if it fails twice, stop immediately and paste the exact error.
2. **3-Turn Batching Schedule:**
   - **Turn 1 (Read + Pre-Flight in parallel):** Run the Section 2 Pre-Flight command **in parallel** with `read_file` on `.gitignore`, `docker-compose.yml`, `keycloak/wireflow-realm.json`, `package.json`, and `.env.example`.
   - **Turn 2 (Edit + Generate Certs in parallel):** Apply Steps 1, 3, 4, and 5 (`edit_file` / `write_file`) **and** run Step 2 (`mkcert` leaf cert generation) in a single batched turn.
   - **Turn 3 (Single Offline Verification + Hand Off):** Run the single combined offline command in Section 5 (<5 seconds, works even with Docker Desktop closed), then stop and print the Section 4 Human Hand-Off commands.

---

## 1. Plan Review Notes (Brief)

1. **Missing `docs/EXECUTION_PLAN.md` & Pre-Existing Lockfile Diff:**
   - `docs/EXECUTION_PLAN.md` does not exist in `wireflow-systems/` (the master plan was drafted externally); do not search for or read it.
   - `package-lock.json` currently has a pre-existing 4-line uncommitted diff on `main`. Leave it untouched.
2. **Verified Windows 11 Machine State:**
   - **`mkcert` Root CA is ALREADY installed** in Windows `CurrentUser\Root` (`Thumbprint: D880872CB18955C4EE88A606319FB5C4DBD1E35B`) with `rootCA.pem` under `mkcert -CAROOT`. No `mkcert -install` prompt is required.
   - **Zero `hosts` edits required:** Windows 11 natively resolves `wireflow-editor.localhost` and `auth.wireflow.localhost` to loopback (`::1` / `127.0.0.1`) per RFC 6761.
   - **`openssl.exe` is not on PowerShell `PATH`:** All certificate SAN assertions use Node 20's built-in `node:crypto` (`X509Certificate`).
   - **`docker compose config -q` works offline:** Compose YAML and port bindings validate locally with zero Docker daemon dependency.
3. **`NODE_EXTRA_CA_CERTS` & Windows `npm run` (`cmd.exe`) Trap:**
   - Node.js ignores the Windows OS certificate store. Without `NODE_EXTRA_CA_CERTS` pointing to `<CAROOT>\rootCA.pem`, Next.js server-side `fetch()` calls to `https://auth.wireflow.localhost:8180` fail with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. Never set `NODE_TLS_REJECT_UNAUTHORIZED=0`.
   - Because `npm run` on Windows uses `cmd.exe` (where inline `VAR="$(mkcert -CAROOT)/..."` fails), Step 5 adds a small zero-dependency `scripts/dev-https.mjs` launcher that sets `NODE_EXTRA_CA_CERTS`, clamps Node TLS via `NODE_OPTIONS=--tls-min-v1.3`, and binds `--hostname 127.0.0.1`.
4. **Container-to-Container vs. Host Ports & Phase 1 Boundary:**
   - Keycloak 26 terminates clamped TLS 1.3 natively on `127.0.0.1:8180:8443` (`KC_HTTPS_PROTOCOLS=TLSv1.3`, `KC_HOSTNAME=https://auth.wireflow.localhost:8180`, `KC_HOSTNAME_STRICT=true`, `KC_HOSTNAME_BACKCHANNEL_DYNAMIC=true`) while keeping plain HTTP `:8080` **unpublished** on the internal Docker bridge (`KC_HTTP_ENABLED=true`) for Phase 1's `KEYCLOAK_INTERNAL_URL=http://keycloak:8080/realms/wireflow`.
   - If `wireflow-postgres` already has an imported `wireflow` realm in `SCHEMA keycloak`, `--import-realm` skips updates on restart — the Human Hand-Off block in Section 4 syncs `editor-web`'s HTTPS redirect URIs idempotently via the Admin REST API when the user boots the stack.

---

## 2. Pre-Flight Check

Run once in Turn 1 (in parallel with reading the 5 target config files).

Run in standard (non-elevated) Windows PowerShell 5.1:

```powershell
Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'
$env:GIT_TERMINAL_PROMPT = '0'
$env:GIT_NO_LAZY_FETCH = '1'
git status --short --branch
$ajaiaDirty = git -C '..\Ajaia-Online-Text-Editor' status --porcelain
if ($ajaiaDirty) { throw "Sibling repo dirty: $ajaiaDirty" }
foreach ($f in @('.gitignore', 'docker-compose.yml', 'keycloak\wireflow-realm.json', 'package.json', '.env.example')) {
  if (-not (Test-Path -LiteralPath $f)) { throw "Missing required file: $f" }
}
$rootCa = Join-Path (mkcert -CAROOT).Trim() 'rootCA.pem'
if (-not (Test-Path -LiteralPath $rootCa)) { throw "STOP_GATE_1: Missing $rootCa" }
Write-Output "PREFLIGHT_OK: rootCA=$rootCa"
```

---

## 3. Numbered Atomic Steps

> **All paths below are relative to `wireflow-systems/`.** Batch Steps 1–5 together in Turn 2, then run the combined Section 5 verification once in Turn 3. (Per-step verification commands are listed below only if you need to isolate a single failure.)

---

### Step 1 — Harden `.gitignore` Against Certificate & Key Leaks

- **Plain-English Summary:** Expand `.gitignore` beyond `*.pem` so `certs/` and any `.key`/`.crt` files can never be staged or committed.
- **Exact Target File(s):** `.gitignore`
- **Exact Change Spec:**
  Replace:
  ```gitignore
  # misc
  .DS_Store
  *.pem
  ```
  with:
  ```gitignore
  # misc & local TLS material (never commit private keys or local certs)
  .DS_Store
  *.pem
  *.key
  *.crt
  /certs/
  ```
- **Verification Command:**
  ```powershell
  Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'
  git check-ignore -q certs/wireflow-editor.localhost.pem certs/wireflow-editor.localhost-key.pem certs/auth.wireflow.localhost.pem certs/auth.wireflow.localhost-key.pem
  Write-Output "ExitCode: $LASTEXITCODE"
  ```
  **Expected:** `ExitCode: 0`.

---

### Step 2 — Generate Clamped Single-SAN `mkcert` Leaf Certificates

- **Plain-English Summary:** Generate two separate single-domain certificates in `certs/` — one strictly for `DNS:wireflow-editor.localhost` and one strictly for `DNS:auth.wireflow.localhost` — excluding bare `localhost`, wildcards, and IP addresses.
- **Exact Target File(s):** `certs/wireflow-editor.localhost.pem`, `certs/wireflow-editor.localhost-key.pem`, `certs/auth.wireflow.localhost.pem`, `certs/auth.wireflow.localhost-key.pem` *(untracked local files)*
- **Exact Change Spec:**
  Run in standard (non-elevated) Windows PowerShell 5.1:
  ```powershell
  Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'
  New-Item -ItemType Directory -Path 'certs' -Force | Out-Null
  mkcert -cert-file 'certs\wireflow-editor.localhost.pem' -key-file 'certs\wireflow-editor.localhost-key.pem' wireflow-editor.localhost
  if ($LASTEXITCODE -ne 0) { throw 'mkcert failed for wireflow-editor.localhost' }
  mkcert -cert-file 'certs\auth.wireflow.localhost.pem' -key-file 'certs\auth.wireflow.localhost-key.pem' auth.wireflow.localhost
  if ($LASTEXITCODE -ne 0) { throw 'mkcert failed for auth.wireflow.localhost' }
  ```
- **Verification Command:**
  ```powershell
  Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'
  node -e "const fs = require('node:fs'), { X509Certificate } = require('node:crypto'); for (const [f, san] of [['certs/wireflow-editor.localhost.pem', 'DNS:wireflow-editor.localhost'], ['certs/auth.wireflow.localhost.pem', 'DNS:auth.wireflow.localhost']]) { const c = new X509Certificate(fs.readFileSync(f)); if (c.subjectAltName !== san) { console.error('SAN mismatch:', f, c.subjectAltName); process.exit(1); } } console.log('SAN_CLAMP_OK');"
  ```
  **Expected:** `SAN_CLAMP_OK` (exit code `0`).

---

### Step 3 — Bind All `docker-compose.yml` Ports to `127.0.0.1` & Clamp Keycloak 26 to TLS 1.3

- **Plain-English Summary:** Bind all five Compose host ports (`5432`, `8180`, `3900`, `3903`, `3001`) strictly to `127.0.0.1` and configure Keycloak 26 native TLS 1.3 (`KC_HTTPS_PROTOCOLS=TLSv1.3`) on `8180:8443` while keeping `:8080` internal-only for container backchannel calls. Defer `Mailpit` to Phase 3.
- **Exact Target File(s):** `docker-compose.yml`
- **Exact Change Spec:**
  Replace `docker-compose.yml` with:
  ```yaml
  services:
    postgres:
      image: postgres:16-alpine
      container_name: wireflow-postgres
      restart: unless-stopped
      ports:
        - "127.0.0.1:5432:5432"
      environment:
        POSTGRES_USER: ${POSTGRES_USER:-wireflow}
        POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-wireflow_dev}
        POSTGRES_DB: ${POSTGRES_DB:-wireflow}
      volumes:
        - wireflow-pg-data:/var/lib/postgresql/data
      healthcheck:
        test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER:-wireflow} -d ${POSTGRES_DB:-wireflow}"]
        interval: 5s
        timeout: 5s
        retries: 10

    keycloak:
      image: quay.io/keycloak/keycloak:26.0
      container_name: wireflow-keycloak
      restart: unless-stopped
      command: ["start-dev", "--import-realm"]
      depends_on:
        postgres:
          condition: service_healthy
      environment:
        KC_DB: postgres
        KC_DB_URL: jdbc:postgresql://postgres:5432/${POSTGRES_DB:-wireflow}
        KC_DB_USERNAME: ${POSTGRES_USER:-wireflow}
        KC_DB_PASSWORD: ${POSTGRES_PASSWORD:-wireflow_dev}
        KC_DB_SCHEMA: keycloak
        KC_BOOTSTRAP_ADMIN_USERNAME: ${KEYCLOAK_ADMIN:-admin}
        KC_BOOTSTRAP_ADMIN_PASSWORD: ${KEYCLOAK_ADMIN_PASSWORD:-wireflow_admin_dev}
        KC_HEALTH_ENABLED: "true"
        KC_HTTP_ENABLED: "true"
        KC_HTTPS_CERTIFICATE_FILE: /opt/keycloak/conf/certs/auth.wireflow.localhost.pem
        KC_HTTPS_CERTIFICATE_KEY_FILE: /opt/keycloak/conf/certs/auth.wireflow.localhost-key.pem
        KC_HTTPS_PROTOCOLS: TLSv1.3
        KC_HOSTNAME: https://auth.wireflow.localhost:${KEYCLOAK_PORT:-8180}
        KC_HOSTNAME_STRICT: "true"
        KC_HOSTNAME_BACKCHANNEL_DYNAMIC: "true"
      ports:
        - "127.0.0.1:${KEYCLOAK_PORT:-8180}:8443"
      volumes:
        - ./keycloak/wireflow-realm.json:/opt/keycloak/data/import/wireflow-realm.json:ro
        - ./certs/auth.wireflow.localhost.pem:/opt/keycloak/conf/certs/auth.wireflow.localhost.pem:ro
        - ./certs/auth.wireflow.localhost-key.pem:/opt/keycloak/conf/certs/auth.wireflow.localhost-key.pem:ro

    garage:
      image: dxflrs/garage:v2.6.0
      container_name: wireflow-garage
      restart: unless-stopped
      volumes:
        - ./garage.toml:/etc/garage.toml:ro
        - wireflow-garage-meta:/var/lib/garage/meta
        - wireflow-garage-data:/var/lib/garage/data
      ports:
        - "127.0.0.1:3900:3900" # S3 API
        - "127.0.0.1:3903:3903" # Admin API & metrics

    app:
      build:
        context: .
        dockerfile: Dockerfile
      container_name: wireflow-editor-app
      restart: unless-stopped
      ports:
        - "127.0.0.1:3001:3000"
      depends_on:
        postgres:
          condition: service_healthy
        keycloak:
          condition: service_started
        garage:
          condition: service_started
      environment:
        NODE_ENV: production
        DATABASE_URL: postgresql://wireflow:wireflow_dev@postgres:5432/wireflow?schema=editor
        APP_BASE_URL: https://wireflow-editor.localhost:3001
        KEYCLOAK_ISSUER: https://auth.wireflow.localhost:${KEYCLOAK_PORT:-8180}/realms/wireflow
        KEYCLOAK_INTERNAL_URL: http://keycloak:8080/realms/wireflow
        KEYCLOAK_CLIENT_ID: editor-web
        STORAGE_BACKEND: garage
        S3_ENDPOINT: http://garage:3900
        S3_REGION: garage
        S3_BUCKET: wireflow-editor
        S3_ACCESS_KEY: ${GARAGE_ACCESS_KEY:-wireflow_garage}
        S3_SECRET_KEY: ${GARAGE_SECRET_KEY:-wireflow_garage_dev}

  volumes:
    wireflow-pg-data:
    wireflow-garage-meta:
    wireflow-garage-data:
  ```
- **Verification Command:**
  ```powershell
  Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'
  docker compose config -q
  Write-Output "ExitCode: $LASTEXITCODE"
  ```
  **Expected:** `ExitCode: 0` (runs offline without Docker daemon).

---

### Step 4 — Update `editor-web` HTTPS Redirect & Logout Origins in `keycloak/wireflow-realm.json`

- **Plain-English Summary:** Switch `editor-web` in `keycloak/wireflow-realm.json` from `http://localhost` to `https://wireflow-editor.localhost` (`:3000` and `:3001`) so Keycloak accepts HTTPS login callbacks and post-logout redirects. Leave `nutriscan-web`, `charlie`, and SMTP untouched for Phase 3.
- **Exact Target File(s):** `keycloak/wireflow-realm.json`
- **Exact Change Spec:**
  In `keycloak/wireflow-realm.json`, replace **only** the `editor-web` client's `redirectUris`, `webOrigins`, and `attributes` fields:
  - **Before:**
    ```json
          "redirectUris": [
            "http://localhost:3000/api/auth/callback",
            "http://localhost:3001/api/auth/callback"
          ],
          "webOrigins": [
            "http://localhost:3000",
            "http://localhost:3001"
          ],
          "attributes": {
            "pkce.code.challenge.method": "S256",
            "post.logout.redirect.uris": "http://localhost:3000/*##http://localhost:3001/*"
          }
    ```
  - **After:**
    ```json
          "redirectUris": [
            "https://wireflow-editor.localhost:3000/api/auth/callback",
            "https://wireflow-editor.localhost:3001/api/auth/callback"
          ],
          "webOrigins": [
            "https://wireflow-editor.localhost:3000",
            "https://wireflow-editor.localhost:3001"
          ],
          "attributes": {
            "pkce.code.challenge.method": "S256",
            "post.logout.redirect.uris": "https://wireflow-editor.localhost:3000/*##https://wireflow-editor.localhost:3001/*"
          }
    ```
- **Verification Command:**
  ```powershell
  Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'
  node -e "const r = JSON.parse(require('node:fs').readFileSync('keycloak/wireflow-realm.json', 'utf8')); const c = r.clients.find(x => x.clientId === 'editor-web'); if ('smtpServer' in r || !c.redirectUris.includes('https://wireflow-editor.localhost:3000/api/auth/callback')) process.exit(1); console.log('REALM_JSON_OK');"
  ```
  **Expected:** `REALM_JSON_OK` (exit code `0`).

---

### Step 5 — Add Cross-Platform Clamped TLS 1.3 Dev Launcher (`scripts/dev-https.mjs`, `package.json`, `.env.example`)

- **Plain-English Summary:** Add `npm run dev:https` via `scripts/dev-https.mjs` (binding Next.js strictly to `127.0.0.1:3000`, clamping TLS 1.3 with `--tls-min-v1.3`, and injecting `mkcert`'s `rootCA.pem` into `NODE_EXTRA_CA_CERTS`) and document the HTTPS loopback defaults in `.env.example`.
- **Exact Target File(s):** `scripts/dev-https.mjs`, `package.json`, `.env.example`
- **Exact Change Spec:**
  1. Create `scripts/dev-https.mjs`:
     ```javascript
     import { execFileSync, spawn } from "node:child_process";
     import fs from "node:fs";
     import path from "node:path";

     const rootDir = process.cwd();
     const certPath = path.join(rootDir, "certs", "wireflow-editor.localhost.pem");
     const keyPath = path.join(
       rootDir,
       "certs",
       "wireflow-editor.localhost-key.pem"
     );

     if (!fs.existsSync(certPath) || !fs.existsSync(keyPath)) {
       console.error(
         "Missing clamped editor TLS certificate/key in certs/.\n" +
           "Generate them with:\n" +
           "  mkcert -cert-file certs/wireflow-editor.localhost.pem -key-file certs/wireflow-editor.localhost-key.pem wireflow-editor.localhost"
       );
       process.exit(1);
     }

     let caCertPath = process.env.NODE_EXTRA_CA_CERTS;
     if (!caCertPath) {
       const caRoot = execFileSync("mkcert", ["-CAROOT"], {
         encoding: "utf8",
       }).trim();
       caCertPath = path.join(caRoot, "rootCA.pem");
     }

     if (!fs.existsSync(caCertPath)) {
       console.error(
         `Missing mkcert rootCA.pem at ${caCertPath}. Run 'mkcert -install' first.`
       );
       process.exit(1);
     }

     const existingNodeOptions = process.env.NODE_OPTIONS ?? "";
     const nodeOptions = existingNodeOptions.includes("--tls-min-v1.3")
       ? existingNodeOptions
       : `${existingNodeOptions} --tls-min-v1.3`.trim();

     const port = process.env.PORT ?? "3000";
     const host = process.env.HOSTNAME ?? "127.0.0.1";
     const nextBin = path.join(
       rootDir,
       "node_modules",
       "next",
       "dist",
       "bin",
       "next"
     );

     const child = spawn(
       process.execPath,
       [
         nextBin,
         "dev",
         "--turbopack",
         "--hostname",
         host,
         "--port",
         port,
         "--experimental-https",
         "--experimental-https-key",
         keyPath,
         "--experimental-https-cert",
         certPath,
       ],
       {
         stdio: "inherit",
         env: {
           ...process.env,
           NODE_EXTRA_CA_CERTS: caCertPath,
           NODE_OPTIONS: nodeOptions,
           APP_BASE_URL:
             process.env.APP_BASE_URL ??
             `https://wireflow-editor.localhost:${port}`,
           KEYCLOAK_ISSUER:
             process.env.KEYCLOAK_ISSUER ??
             "https://auth.wireflow.localhost:8180/realms/wireflow",
           AUTH_COOKIE_SECURE: process.env.AUTH_COOKIE_SECURE ?? "true",
         },
       }
     );

     for (const sig of ["SIGINT", "SIGTERM"]) {
       process.on(sig, () => {
         if (!child.killed) {
           child.kill(sig);
         }
       });
     }

     child.on("exit", (code, signal) => {
       if (signal) {
         process.kill(process.pid, signal);
         return;
       }
       process.exit(code ?? 1);
     });
     ```
  2. In `package.json`, add `"dev:https": "node scripts/dev-https.mjs"` under `"scripts"` right after `"dev"` (touch zero dependencies):
     ```json
       "scripts": {
         "dev": "next dev --turbopack",
         "dev:https": "node scripts/dev-https.mjs",
         "build": "npx tsx prisma/prepare.ts && npx prisma generate && npx prisma db push && npx next build",
     ```
  3. Replace `.env.example` with:
     ```dotenv
     # Wireflow Systems — Environment variables template (Phase 0.5 HTTPS + 127.0.0.1 loopback)
     DATABASE_URL="postgresql://wireflow:wireflow_dev@127.0.0.1:5432/wireflow?schema=editor"
     APP_BASE_URL="https://wireflow-editor.localhost:3000"
     KEYCLOAK_ISSUER="https://auth.wireflow.localhost:8180/realms/wireflow"
     KEYCLOAK_CLIENT_ID="editor-web"
     AUTH_COOKIE_SECURE="true"

     # Automatically set by `npm run dev:https`. Set manually when running `RUN_KEYCLOAK_TESTS=1 npm test`:
     # PowerShell: $env:NODE_EXTRA_CA_CERTS = Join-Path (mkcert -CAROOT).Trim() 'rootCA.pem'
     # Bash:       export NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem"
     ```
- **Verification Command:**
  ```powershell
  Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'
  node --check scripts/dev-https.mjs
  Write-Output "ExitCode: $LASTEXITCODE"
  ```
  **Expected:** `ExitCode: 0`.

---

## 4. Stop & Ask Gates + Human Hand-Off Protocol (`wireflow-hitl-guard.md`)

### Stop & Ask Gates (Agent Pauses Immediately If Triggered)
1. **Gate 1 — Missing `rootCA.pem`:** If Pre-Flight reports `STOP_GATE_1`, stop immediately and ask the user to run `mkcert -install`.
2. **Gate 2 — Retry Cap (Max 1 Fix):** If any static verification command fails, apply at most **1 targeted fix**. If it fails a second time, stop immediately and report the exact error output.
3. **Gate 3 — Git Safety:** Never run `git checkout --`, `git reset`, `docker compose down -v`, or touch `../Ajaia-Online-Text-Editor`.

### Human Live Smoke Hand-Off (0 Agent Tokens — Executor Prints & Stops After Section 5 Passes)
Per `.agents/rules/wireflow-hitl-guard.md`, **Gemini Helium must NOT start containers or `npm run dev:https`**. Once Section 5 passes, print these two optional commands for the human to run in their own local terminal whenever they want to test live HTTPS SSO:

1. *Optional Human Command 1 — Start loopback Postgres + Keycloak TLS 1.3 + sync `editor-web` redirect URIs (run in Windows PowerShell 5.1 once Docker Desktop is open):*
   ```powershell
   Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'
   docker compose up -d postgres keycloak garage
   $env:NODE_EXTRA_CA_CERTS = Join-Path (mkcert -CAROOT).Trim() 'rootCA.pem'
   node -e "const base='https://auth.wireflow.localhost:8180';(async()=>{for(let i=0;i<30;i++){try{const r=await fetch(base+'/realms/wireflow/.well-known/openid-configuration');if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,2000));}const t=await(await fetch(base+'/realms/master/protocol/openid-connect/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'password',client_id:'admin-cli',username:'admin',password:'wireflow_admin_dev'})})).json();const [c]=await(await fetch(base+'/admin/realms/wireflow/clients?clientId=editor-web',{headers:{Authorization:'Bearer '+t.access_token}})).json();c.redirectUris=['https://wireflow-editor.localhost:3000/api/auth/callback','https://wireflow-editor.localhost:3001/api/auth/callback'];c.webOrigins=['https://wireflow-editor.localhost:3000','https://wireflow-editor.localhost:3001'];c.attributes={...(c.attributes||{}),'pkce.code.challenge.method':'S256','post.logout.redirect.uris':'https://wireflow-editor.localhost:3000/*##https://wireflow-editor.localhost:3001/*'};const p=await fetch(base+'/admin/realms/wireflow/clients/'+c.id,{method:'PUT',headers:{Authorization:'Bearer '+t.access_token,'Content-Type':'application/json'},body:JSON.stringify(c)});console.log('Keycloak TLS 1.3 + editor-web sync status:',p.status);})();"
   ```

2. *Optional Human Command 2 — Start clamped TLS 1.3 Next.js dev server (`https://wireflow-editor.localhost:3000`):*
   ```powershell
   Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'
   npm run dev:https
   ```

---

## 5. Phase 0.5 Done Checklist (Single Offline Verification Turn)

Gemini Helium runs this **one** fast, offline PowerShell block in **Turn 3** (zero containers started, ~3–5 seconds total):

Run in standard (non-elevated) Windows PowerShell 5.1:

```powershell
Set-Location 'c:\Users\andres-t\Documents\Antigravity_Projects\Wireflow Systems\wireflow-systems'

Write-Output '1. Validating Compose syntax, strict 127.0.0.1 ports, TLS 1.3 clamping & Phase 3 deferral...'
docker compose config -q
if ($LASTEXITCODE -ne 0) { throw 'docker compose config -q failed' }
$cfgJson = docker compose config --format json
$cfgJson | node -e "let raw='';process.stdin.on('data',d=>raw+=d);process.stdin.on('end',()=>{const cfg=JSON.parse(raw);if('mailpit' in cfg.services)process.exit(1);const ports=[];for(const [n,s] of Object.entries(cfg.services)){for(const p of(s.ports||[])){if(p.host_ip!=='127.0.0.1'){console.error('Non-loopback:',n,p);process.exit(1);}ports.push(Number(p.published));}}ports.sort((a,b)=>a-b);if(JSON.stringify(ports)!=='[3001,3900,3903,5432,8180]'){console.error('Ports:',ports);process.exit(1);}const kc=cfg.services.keycloak.environment;if(kc.KC_HTTPS_PROTOCOLS!=='TLSv1.3'||kc.KC_HOSTNAME_STRICT!=='true')process.exit(1);console.log('COMPOSE_OK:',ports.join(','));});"
if ($LASTEXITCODE -ne 0) { throw 'Compose assertion failed' }

Write-Output '2. Validating clamped single-SAN mkcert certificates, realm JSON & launcher syntax...'
node --check scripts/dev-https.mjs
if ($LASTEXITCODE -ne 0) { throw 'scripts/dev-https.mjs syntax check failed' }
node -e "const fs=require('node:fs'),{X509Certificate}=require('node:crypto');for(const [f,san] of [['certs/wireflow-editor.localhost.pem','DNS:wireflow-editor.localhost'],['certs/auth.wireflow.localhost.pem','DNS:auth.wireflow.localhost']]){const c=new X509Certificate(fs.readFileSync(f));if(c.subjectAltName!==san||!fs.existsSync(f.replace('.pem','-key.pem')))process.exit(1);}const r=JSON.parse(fs.readFileSync('keycloak/wireflow-realm.json','utf8'));const ed=r.clients.find(x=>x.clientId==='editor-web');if('smtpServer' in r||JSON.stringify(ed.redirectUris)!==JSON.stringify(['https://wireflow-editor.localhost:3000/api/auth/callback','https://wireflow-editor.localhost:3001/api/auth/callback']))process.exit(1);const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));if(pkg.scripts['dev:https']!=='node scripts/dev-https.mjs')process.exit(1);console.log('CERTS_REALM_PKG_OK');"
if ($LASTEXITCODE -ne 0) { throw 'Certs/realm/package assertion failed' }

Write-Output '3. Validating git key exclusion & Ajaia-Online-Text-Editor isolation...'
git check-ignore -q certs/wireflow-editor.localhost.pem certs/wireflow-editor.localhost-key.pem certs/auth.wireflow.localhost.pem certs/auth.wireflow.localhost-key.pem
if ($LASTEXITCODE -ne 0) { throw 'git check-ignore failed for certs/' }
$leaked = git ls-files '*.pem' '*.key' '*.crt' 'certs/*'
$unignored = git status --porcelain | Where-Object { $_ -match '\.(pem|key|crt)$|\bcerts/' }
$ajaia = git -C '..\Ajaia-Online-Text-Editor' status --porcelain
if ($leaked -or $unignored -or $ajaia) { throw "Isolation/key-guard failed: leaked=$leaked unignored=$unignored ajaia=$ajaia" }

Write-Output '4. Running TypeScript strict type-check (tsc --noEmit)...'
npx tsc --noEmit
if ($LASTEXITCODE -ne 0) { throw 'tsc --noEmit failed' }

Write-Output 'PHASE_0_5_STATIC_CHECKS_PASSED'
```

- [ ] **All 5 Compose Ports Bound Strictly to `127.0.0.1`:** `3001`, `3900`, `3903`, `5432`, `8180` (`COMPOSE_OK: 3001,3900,3903,5432,8180`).
- [ ] **Clamped Single-SAN `mkcert` Certs & TLS 1.3:** `DNS:wireflow-editor.localhost` (`--tls-min-v1.3` + `--hostname 127.0.0.1` + `NODE_EXTRA_CA_CERTS`) and `DNS:auth.wireflow.localhost` (`KC_HTTPS_PROTOCOLS=TLSv1.3`).
- [ ] **Zero Tracked Keys & Sibling Repo Untouched:** `git ls-files` and `git status --porcelain` show zero `*.pem`/`certs/` files; `../Ajaia-Online-Text-Editor` is untouched.
- [ ] **TypeScript Baseline Intact:** `npx tsc --noEmit` exits `0` (and Phase 3 `Mailpit`/SMTP remain deferred).
- [ ] **NIST SP 800-171 Rev. 3 Impact:** Advances **`SC`** (TLS 1.3 clamping, `__Host-` HTTPS cookie transport, `127.0.0.1` loopback confinement), **`IA`** (HTTPS-only OIDC redirect URIs), and **`CM`** (declarative Compose/realm baseline).
