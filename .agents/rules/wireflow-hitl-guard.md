---
trigger: always_on
description: Human-in-the-loop (HITL) execution guardrails for wireflow-systems. Enforces narrow verification and forbids booting the full Docker Compose stack, full dev servers, or browser walkthroughs unless explicitly requested by the user.
---

# Wireflow Systems — Human-in-the-Loop (HITL) Guard

When working interactively with a human in the loop on `wireflow-systems`, **do not attempt to run the entire application** to verify a localized change.

## Hard Bans (Unless Explicitly Requested in the Current Turn)
- **Do NOT run full-stack startup:** Never execute `docker compose up` (all services), `npm run dev`, `npm run dev:https`, or `npm start` without explicit permission.
- **Do NOT start background daemons or browser checks:** Never spin up headless browsers, poll localhost ports in a loop, or try to interactively click through Keycloak/app UI flows.
- **Do NOT run unrelated repos:** Leave `Ajaia-Online-Text-Editor` (`feat/postgres-auth`) completely untouched.

## Allowed Narrow Verification (Fast & Bounded)
1. **Static checks first:**
   - `npx tsc --noEmit`
   - `npx eslint <changed-files>`
   - `docker compose config --quiet` *(validates YAML syntax/ports without starting containers)*
2. **Targeted tests only:**
   - `npx vitest run <specific-test-file>` (e.g., never run the entire suite if you only touched one helper).
3. **Single-service check (only if strictly required):**
   - Ask first before starting any single container (e.g., `postgres` or `garage`).

## Stop & Hand Off Protocol
- Cap retries to **1 targeted fix** after a failure; if it fails again, stop immediately and report the exact error output.
- When a step needs the live stack running (e.g., `mkcert -install`, Windows `hosts` edit, clicking through Keycloak login, or checking HTTPS `__Host-` cookies in a real browser), **stop and print the exact 1–3 commands for the human to run**, along with what output to paste back.
