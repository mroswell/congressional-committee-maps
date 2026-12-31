# Legislator Photos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each legislator's official headshot at the top of the member detail card, hotlinked with a committed local backup and a silhouette fallback.

**Architecture:** A build script vendors every current member's 225×275 headshot into `data/photos/` as backups. The detail card renders an `<img>` whose `src` is the hotlinked mirror URL; on load error it falls back to the local backup, then to an inline silhouette — tracked via a dataset flag so the fallback never loops.

**Tech Stack:** Vanilla JS, Node (build script), Leaflet. No framework, no test runner.

**Spec:** `v2/docs/superpowers/specs/2026-12-29-legislator-photos-design.md`

## Global Constraints

- Photo source (both hotlink and backup download): `https://raw.githubusercontent.com/unitedstates/images/gh-pages/congress/225x275/<bioguide>.jpg`.
- Detail card only — not in the roster or hover box.
- No new runtime dependency; the backups are the resilience.
- Paths under `v2/`. Work continues on branch `v2-appearance-redesign`.

## Verification approach

No test harness (static site). Each task ends with CLI/browser observation (headless screenshots via `/tmp/shot.mjs`), then a commit.

## Review Focus

- **Member with no photo anywhere** (mirror 404 and no local file) → inline silhouette shows, not a broken-image icon. (Task 2)
- **Hotlink unreachable at runtime** → `onerror` swaps to the local backup; if that also fails, silhouette — and the handler must not loop back to the hotlink. (Task 2)
- **`build-photos.mjs` hits a 404 for one member** → it skips and reports that member, does not crash the whole run. (Task 1)
- **Re-running `build-photos.mjs`** → already-downloaded files are skipped (idempotent). (Task 1)

---

### Task 1: `build-photos.mjs` — vendor the backup headshots

**Files:**
- Create: `v2/scripts/build-photos.mjs`
- Creates: `v2/data/photos/<bioguide>.jpg` (committed)

**Interfaces:**
- Consumes: `data/members.json` (object keyed by bioguide).
- Produces: `data/photos/<bioguide>.jpg` for every member whose photo exists on the mirror; prints a summary (`downloaded N, skipped existing M, missing [bioguides]`).

- [ ] **Step 1: Implement `build-photos.mjs`** — for each bioguide in `members.json`: skip if `data/photos/<bioguide>.jpg` already exists; else fetch the mirror URL; on HTTP 200 write the file, on 404 record as missing and continue; throttle (sequential or small concurrency). Print the summary. Must not throw on a single 404.

- [ ] **Step 2: Run it** — `node scripts/build-photos.mjs`. Expected: it completes without crashing, writes files into `data/photos/`, and prints a summary listing any missing bioguides.

- [ ] **Step 3: Verify idempotency** — run it again. Expected: every existing file is skipped (downloaded 0, skipped = count).

- [ ] **Step 4: Commit** — `data/photos/` + the script. `git commit -m "feat(photos): vendor legislator headshots as backups"`

---

### Task 2: Detail card photo with fallback cascade

**Files:**
- Modify: `v2/js/app.js` (`detailCard`)
- Modify: `v2/css/style.css`

**Interfaces:**
- Consumes: `detailCard(member)` (member has `.bioguide`, `.full`), the mirror URL (Global Constraints), the local backup path `data/photos/<bioguide>.jpg`.
- Produces: an `<img class="headshot">` at the top of the card whose `onerror` steps hotlink → local → silhouette once each.

- [ ] **Step 1: Add the photo to `detailCard`** — render `<img class="headshot" alt="" src="<mirror>/<bioguide>.jpg" data-stage="hotlink" onerror="…">` at the top of the card. The `onerror` advances a stage: `hotlink`→ set src to `data/photos/<bioguide>.jpg` (stage `local`); `local`→ set src to the inline silhouette data-URI (stage `done`) and stop (clear `onerror`) so it cannot loop. Define the silhouette once (a gray SVG data-URI constant).

- [ ] **Step 2: Add CSS** — `.headshot` ~96–110px wide, fixed aspect, rounded corners, floated/placed top-left of the detail card with the name/role beside it; a neutral background so the gap before load isn't jarring.

- [ ] **Step 3: Verify (hotlink)** — headless screenshot: click a member → headshot renders at the top-left of the card.

- [ ] **Step 4: Verify (fallbacks)** — screenshot with the hotlink forced to fail (point the mirror base at a bad host via the card, or select a member known to 404) → confirm it shows the local backup, and a member with no photo anywhere shows the silhouette (no broken-image icon, no request loop).

- [ ] **Step 5: Commit** — `js/app.js` + `css/style.css`. `git commit -m "feat(photos): headshot in member detail card with local+silhouette fallback"`
