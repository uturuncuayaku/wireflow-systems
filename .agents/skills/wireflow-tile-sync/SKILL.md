---
name: wireflow-tile-sync
description: >-
  Syncs the Wireflow Systems tile, timeline tabs, glossary, schema deep-dive,
  and deck in Glass website after feature, infra, auth, storage, or test
  milestones in wireflow-systems.
---

# Wireflow Systems Tile Sync

Whenever you complete a meaningful change in `/home/andres/Documents/wireflow-systems` (new Compose service, Prisma model/migration, auth/OIDC route, Garage/S3 storage route, NutriScan360 integration, TLS/Mailpit setup, or test milestone), synchronize the **Wireflow Systems** tile in `/home/andres/Documents/Glass website/index.html` so the portfolio stays an accurate live record.

---

## 1. Target Locations in `Glass website`

- **Tile & Inner Tabs:** `/home/andres/Documents/Glass website/index.html` inside `[data-component="deck-tile"][data-tab="wireflow"]`:
  - `.wireflow-inner-tabs` (`[data-wireflow-tab="overview"]`, `step-1`, `step-2`, ..., `sdlc-log`)
  - `Overview & Timeline` panel (`[data-wireflow-panel="overview"]`) → **Evolutionary Timeline** `<ul>`
  - Numbered report panels (`[data-wireflow-panel="step-N"]`) → easy-to-follow report + **Definitions & Glossary** (`<dl class="bio-specs">`)
  - `SDLC Log` panel (`[data-wireflow-panel="sdlc-log"]`) → ongoing git-style written changelog (newest first) in SDLC terms (no code snippets, citing exact file names, fixes, and reasons)
- **Schema Deep-Dive Tile:** `[data-component="deck-tile"][data-tab="wireflow-schema"]` (update whenever `prisma/schema.prisma` adds or modifies models/indexes/relations).
- **Architecture Deck (when topology/stack changes):** `/home/andres/Documents/Glass website/decks/wireflow.html`.
- **Docker / Postgres Marbles (when infra changes):** `#dockerAppSection` and `#postgresAppSection` in `/home/andres/Documents/Glass website/index.html` (keep general technology focus—history, use cases, basic/advanced examples).

---

## 2. Update Checklist

1. **Decide whether to update an existing stage or append a new numbered stage (`06 · ...`):**
   - If the work extends an existing stage, update that panel's report, test counts, and glossary.
   - If the work introduces a new milestone, add a new `.wireflow-tab-btn` (`data-wireflow-tab="step-N"`), a new `.wireflow-tab-panel` (`data-wireflow-panel="step-N"`), and a matching bullet in **Evolutionary Timeline**.
2. **Keep every report accessible:**
   - Every numbered stage must have a plain-English **Report Summary**, concrete bullets citing verified file paths/test counts, and a **Definitions & Glossary** `<dl class="bio-specs">` defining any new technical terms.
3. **Never fabricate metrics:**
   - Only state test counts, file counts, and behavior directly observed from `npx tsc --noEmit` and `npm test` in `wireflow-systems`.
4. **Targeted reads on `index.html`:**
   - Always locate lines with `grep -n` and read narrow ranges (`StartLine`/`EndLine`) rather than reading all 2,600+ lines of `index.html`.
5. **Verify before committing:**
   - Run `python3 scripts/verify-marble.py` in `/home/andres/Documents/Glass website` to confirm `0` duplicate HTML `id`s, valid JSON-LD, and matching `data-wireflow-tab`/`data-wireflow-panel` pairs.
