# WV House Committee Map (first `/states/` slice) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working, local West Virginia House of Delegates committee map built on the v2 app, fed by vendored OpenStates data and a re-runnable refresh pipeline.

**Architecture:** Copy the v2 app into `states/wv/`. A Node build script vendors the OpenStates `people` YAML for WV (committees + legislators), joins on `ocd-person` id, and emits the same `committees.json / members.json / membership.json` shapes v2 reads — with `DISTRICT` keys like `WV4`. A second script turns Census WV lower-chamber districts into simplified TopoJSON. The app loads those and colors the House district map.

**Tech Stack:** Vanilla JS + Leaflet (reused from v2), Node build scripts (`js-yaml`, `ogr2ogr`, `mapshaper`). No framework, no runtime API, no test runner.

**Spec:** `docs/superpowers/specs/2026-12-29-states-wv-house-mvp-design.md`

## Global Constraints

- Lives at **repo-root `states/wv/`** — outside the published `v2/` folder (stays off committeemaps.com).
- Data is **vendored** (OpenStates `people` YAML, committed); no runtime API.
- Member key = the `ocd-person` id (reused as the v2 `bioguide` key). `DISTRICT` key = `"WV" + <house district number>`.
- Reuse the v2 app and its blend+depth `partyColor`; no framework.
- Geometry recipe matches v2: Census 500k → key → `mapshaper -simplify visvalingam 50% keep-shapes` → TopoJSON.

## Verification approach

No test harness (static site). Each task ends with CLI/browser observation (headless `/tmp/shot.mjs`), then a commit.

## Review Focus

- **Committee `person_id` not present in the legislator files** (retired/left mid-session) → build skips that member, does not crash. (Task 2)
- **Legislator with several roles** (old terms, or both chambers) → build picks the *current* role (no `end_date`) for chamber+district. (Task 2)
- **District-key mismatch** — Census `SLDLST` (e.g. `"004"`) vs OpenStates district (`"4"`) → normalize both to `WV4` so the join colors the map. (Task 3)
- **Committee with no House members selected** (Senate-only/interim committee) → House map colors nothing, no crash. (Task 4)
- **Legislator with no `image`** → silhouette fallback (as federal). (Task 4)

---

### Task 1: Scaffold `states/wv/` from the v2 app

**Files:**
- Create: `states/wv/index.html`, `states/wv/css/style.css`, `states/wv/js/app.js` (copied from `v2/`)

**Interfaces:**
- Produces: the v2 app under `states/wv/` (same functions: `init`, `drawCommittee`, `renderCommitteeList`, `detailCard`, `partyColor`, `fetchDistrictsTopo`, `buildChamberMenus`), expecting `data/committees.json`, `data/members.json`, `data/membership.json`, `data/districts.topo.json`.

- [ ] **Step 1: Copy** `v2/index.html`, `v2/css/style.css`, `v2/js/app.js` into `states/wv/` (keep the `topojson-client` script tag). Do **not** copy `v2/data/`.
- [ ] **Step 2: Retitle** — set the `<title>` and `<h1>` to "West Virginia — Committee Maps". Update the footer data-source line to OpenStates.
- [ ] **Step 3: Verify** — `cd states/wv && python3 -m http.server 8002`; load it: the header/title render; the data fetches 404 (expected until Tasks 2–3). No syntax error (`node --check js/app.js`).
- [ ] **Step 4: Commit** — `git commit -m "feat(states): scaffold WV app from v2"`

---

### Task 2: Vendor + build WV committees / members / membership

**Files:**
- Create: `states/wv/scripts/build-wv-data.mjs`, `states/wv/scripts/package.json` (dep: `js-yaml`)
- Produces: `states/wv/data/committees.json`, `members.json`, `membership.json`; vendors raw YAML under `states/wv/data/_openstates-wv/`

**Interfaces:**
- Produces: `members.json` = `{ <person_id>: { bioguide, first, last, full, party, state:"WV", district, chamber, image, office, phone, email, url } }`; `committees.json` = `[{ id, name, type, url, subcommittees:[] }]`; `membership.json` = `{ <committeeId>: [{ bioguide, role, roleTitle, side }] }`.

- [ ] **Step 1: Fetch source (idempotent)** — sparse-clone `openstates/people` `data/wv` into `states/wv/data/_openstates-wv/` (shallow + sparse; pull if it exists).
- [ ] **Step 2: Build `members.json`** — parse each `legislature/*.yml`; key by `id`; map `party[0].name` → `R`/`D`/`I`; pick the **current role** (the role with no `end_date`) for `chamber` (`lower`→`house`, `upper`→`senate`) and `district`; carry `image`, office `address`→`office`, office `voice`→`phone`, `email`, first `links[].url`→`url`. Skip people with no current role.
- [ ] **Step 3: Build `committees.json` + `membership.json`** — parse each `committees/*.yml`; `type` = `house` if any member is a current `lower`, `senate` if any `upper`, `joint` if both; membership entry per member with `role`, a `roleTitle` for chair/vice-chair/ranking, and `side`. Skip committee members whose `person_id` isn't in `members.json`.
- [ ] **Step 4: Verify** — `node scripts/build-wv-data.mjs`; then check: `members.json` has Amy Grady as `senate`/district `4`/party `R`/with an `image`; at least one `house`-type committee exists and its membership lists resolvable members; ~100+ legislators total.
- [ ] **Step 5: Commit** — data + scripts. `git commit -m "feat(states): vendor + build WV committees/members from OpenStates"`

---

### Task 3: Build WV House district TopoJSON

**Files:**
- Create: `states/wv/scripts/build-wv-geo.mjs`
- Produces: `states/wv/data/districts.topo.json`

**Interfaces:**
- Produces: TopoJSON of WV lower-chamber districts, each feature `properties.DISTRICT = "WV" + <int district>`, matching `members.json` districts.

- [ ] **Step 1: Download + convert** — fetch the Census lower-chamber file `https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_54_sldl_500k.zip` (bump the GENZ year if it 404s); `ogr2ogr -t_srs EPSG:4326` → GeoJSON.
- [ ] **Step 2: Key + simplify** — set `DISTRICT = "WV" + String(parseInt(SLDLST, 10))` (strips leading zeros so `"004"`→`WV4`); run `mapshaper -simplify visvalingam 50% keep-shapes -o format=topojson precision=0.000001` → `districts.topo.json`.
- [ ] **Step 3: Verify** — the file has ~100 features; keys look like `WV1`…`WV100`; the set of `DISTRICT`s intersects the House districts in `members.json` (no all-mismatch).
- [ ] **Step 4: Commit** — `git commit -m "feat(states): WV House districts as TopoJSON"`

---

### Task 4: Wire the WV app (House-only) + verify

**Files:**
- Modify: `states/wv/js/app.js`, `states/wv/index.html`

**Interfaces:**
- Consumes: Task 2 data files + Task 3 `districts.topo.json`.

- [ ] **Step 1: Load WV data** — point the fetches at the WV `data/` files; load `districts.topo.json` as the district layer; drop the `states.geojson`/Senate-state layer (House MVP has no state view).
- [ ] **Step 2: House-only picker** — populate the committee picker with WV committees that have House members (`type` house/joint); selecting one calls `drawCommittee`, coloring the House districts by each district's member(s). Simplify the three-chamber pills to the House set for now.
- [ ] **Step 3: Member photo source** — in `detailCard`, use the member's `image` URL as the headshot `src` (keep the silhouette `onerror` fallback; drop the federal `PHOTO_BASE`).
- [ ] **Step 4: Verify (browser)** — headless screenshot: pick a WV House committee → House districts color (blend/party); click a member → detail shows name, party, district, office, phone, and photo. Pick a committee with no House members → map clears, no crash.
- [ ] **Step 5: Commit** — `git commit -m "feat(states): wire WV House map to its data + districts"`
