# Appearance Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give CommitteeMaps v2 the old 2012 Foundation look — teal chamber dropdown buttons, a light tiled basemap, and a roster-as-links sidebar — in plain CSS/JS.

**Architecture:** Replace the single grouped `<select>` and the House/Senate map toggle with three teal buttons ("House/Senate/Joint Committees »"), each opening an attached dropdown menu (Foundation-style nub) of that chamber's committees. Selection drives the existing `drawCommittee`/`showChamber` flow. Add a CartoDB Positron tile layer under the polygons, move the subcommittee selector below the buttons (shown only when subcommittees exist), and restyle the sidebar.

**Tech Stack:** Vanilla JS, Leaflet 1.9, plain CSS. No framework, no build step, no test runner.

**Spec:** `v2/docs/superpowers/specs/2026-12-29-appearance-redesign-design.md`

## Global Constraints

- No framework/library added for the chrome — no Foundation, jQuery, Handlebars (verbatim non-goal).
- Vanilla JS + Leaflet 1.9 via CDN; no build step.
- Dropdowns close on outside-click and Esc; opening one chamber menu closes the others.
- Must stay legible on a low-contrast monitor.
- All file paths are under `v2/`. Work on a branch (repo: `congressional-committee-maps`), not the default branch.

## Verification approach

No automated test harness exists and this is a visual/DOM change. Each task ends with a **browser verification step**: hard-reload `http://localhost:8001/` (the running static server) and confirm the stated observable result, then commit. If the server isn't running: `cd v2 && python3 -m http.server 8001`.

## Review Focus

- **Long Senate menu (~21 committees)** overflows the viewport → menu needs `max-height` + scroll. (Task 2)
- **Committee with no subcommittees** → subcommittee dropdown must stay hidden (preserve the earlier `.field[hidden]` fix). (Task 3)
- **Joint committee** → both chambers have members; default base layer is House, and the user has no toggle now, so Joint must still color districts and show a usable view. (Task 4)
- **Committee with a missing `url`** → the 🔗 committee-page link must be omitted, not rendered as a dead link. (Task 6)
- **Narrow / mobile width** → teal buttons wrap and each dropdown fits within the viewport. (Task 1)

---

### Task 1: Header shell — teal chamber buttons + attached dropdown styling

**Files:**
- Modify: `v2/index.html` (the `.controls`/header region that holds `#committee-select` + `#subcommittee-field`)
- Modify: `v2/css/style.css`

**Interfaces:**
- Produces: header DOM with three buttons `#btn-house`, `#btn-senate`, `#btn-joint` (class `fbtn`), each followed by an empty `<ul class="fdrop" id="menu-house|senate|joint" hidden>`; and a `#subcommittee-field` container moved to sit **below** the button row (keep its `hidden` attribute). The old `#committee-select` is removed.

- [ ] **Step 1: Replace the committee `<select>` markup** in `v2/index.html` with the three `fbtn` buttons and their empty `fdrop` `<ul>` menus, and move `#subcommittee-field` to a row beneath the buttons (keep `<select id="subcommittee-select">` inside it, keep `hidden`).

- [ ] **Step 2: Add CSS** in `v2/css/style.css` for `.fbtn` (solid teal, `»`), the `.fdrop` panel (white, `1px #ccc`, `max-height` + `overflow:auto`, `max-width` to fit narrow viewports) and its `:before`/`:after` nub triangles (geometry from the spec: `top:-12px/-14px`, `left:~14px`). Remove the now-unused `.chamber-toggle` and `select optgroup` rules. Add a `--teal` variable.

- [ ] **Step 3: Verify** — hard-reload; three teal "… Committees »" buttons render in the header; narrow the window and confirm they wrap. Menus are empty/closed (populated in Task 2).

- [ ] **Step 4: Commit** — `git commit -m "feat(ui): teal chamber buttons + Foundation-style dropdown shell"`

---

### Task 2: Populate chamber menus + open/close/select behavior

**Files:**
- Modify: `v2/js/app.js` (replace `populateCommitteeSelect`; adjust the committee-select change listener)

**Interfaces:**
- Consumes: `state.committees` (each `{id, name, type: 'house'|'senate'|'joint', url, subcommittees[]}`), existing `drawCommittee(committeeId)`, `populateSubcommitteeSelect(committeeId)`.
- Produces: `buildChamberMenus()` fills `#menu-house|senate|joint` from committees grouped by `type`, each item an `<a data-committee="ID">`; `openMenu(chamber)` / `closeMenus()` toggle `hidden`; clicking an item calls the committee-selected flow.

- [ ] **Step 1: Implement `buildChamberMenus()`** — group `state.committees` by `type`, append an `<li><a data-committee=…>name</a>` per committee into the matching `fdrop`. Call it where `populateCommitteeSelect()` was called during init.

- [ ] **Step 2: Wire buttons** — each `fbtn` click toggles its menu via `openMenu`/`closeMenus`; a `document` click outside any menu/button and the `Escape` key call `closeMenus()`; opening one closes the others.

- [ ] **Step 3: Wire item selection** — clicking a menu `<a>` reads `data-committee`, calls `drawCommittee(id)` and `populateSubcommitteeSelect(id)`, then `closeMenus()`. Remove the old `#committee-select` change listener.

- [ ] **Step 4: Verify** — reload; click "House Committees »" → menu lists House committees attached under the button; scroll works on the long Senate menu; pick a committee → map colors and the menu closes; clicking elsewhere / Esc closes an open menu.

- [ ] **Step 5: Commit** — `git commit -m "feat(ui): populate chamber menus and wire selection"`

---

### Task 3: Subcommittee dropdown below the buttons (conditional, ease-in)

**Files:**
- Modify: `v2/js/app.js` (`populateSubcommitteeSelect`)
- Modify: `v2/css/style.css`

**Interfaces:**
- Consumes: `#subcommittee-field` now positioned below the button row.
- Produces: the field reveals only when `committee.subcommittees.length > 0`, via `hidden`, with a CSS ease-in on reveal.

- [ ] **Step 1: Confirm/adjust `populateSubcommitteeSelect`** still sets `field.hidden = !committee.subcommittees.length` and populates options; it needs no logic change beyond the field's new location.

- [ ] **Step 2: Add a CSS reveal transition** for `#subcommittee-field` (e.g. a short `max-height`/opacity ease-in) so it slides in rather than hard-popping.

- [ ] **Step 3: Verify** — reload; pick a committee **with** subcommittees (e.g. House Appropriations) → subcommittee dropdown eases in below the buttons and nudges the map down; pick one **without** (e.g. House Rules, or a joint committee) → it stays hidden.

- [ ] **Step 4: Commit** — `git commit -m "feat(ui): subcommittee dropdown below buttons, reveal only when present"`

---

### Task 4: Remove the House/Senate map toggle; chamber follows committee

**Files:**
- Modify: `v2/js/app.js` (remove `addChamberToggle`, the `chamberToggle` global and its `.sync` calls; keep `showChamber`)
- Modify: `v2/css/style.css` (remove any leftover `.chamber-toggle` rules if not already gone in Task 1)

**Interfaces:**
- Consumes: `showChamber(chamber)` (keep), `drawCommittee` auto-switch logic (`hasStates && !hasDistricts → senate`, else `house`).
- Produces: no map toggle control; `showChamber` is called only from `drawCommittee`; default view on load is House.

- [ ] **Step 1: Delete** `addChamberToggle()`, the `chamberToggle` variable, the `addChamberToggle()` call in init, and the `chamberToggle.sync(...)` line inside `showChamber`. Keep the initial `showChamber("house")`.

- [ ] **Step 2: Verify** — reload; no toggle control on the map. Pick a **House** committee → districts color; pick a **Senate** committee → states color; pick a **Joint** committee → districts color and the view is usable.

- [ ] **Step 3: Commit** — `git commit -m "refactor(ui): drop map toggle, chamber follows committee"`

---

### Task 5: Light CartoDB Positron basemap

**Files:**
- Modify: `v2/js/app.js` (the map-setup block in `init`; the `faintDistrict`/`faintState` styles)

**Interfaces:**
- Consumes: the Leaflet `map` created in `init`.
- Produces: a Positron `L.tileLayer` added beneath the polygons; faint styles adjusted so unselected polygons read over the tiles.

- [ ] **Step 1: Add the tile layer** in `init` before the geojson layers: `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png` (attribution "© OpenStreetMap, © CARTO"). Restore `maxZoom` to a sensible tiled value (e.g. 11).

- [ ] **Step 2: Tune faint styles** — set `faintDistrict`/`faintState` so unselected outlines are subtle but legible over tiles (water shows through the clipped district gaps). Keep selected/colored styles.

- [ ] **Step 3: Verify** — reload; light streets/water tiles show under the map; the Chesapeake/Great Lakes read as real water through the district gaps; colored committee seats remain clear; outlines visible on a low-contrast screen.

- [ ] **Step 4: Commit** — `git commit -m "feat(ui): light CartoDB Positron basemap"`

---

### Task 6: Sidebar restyle — committee name + link icon + roster-as-links

**Files:**
- Modify: `v2/js/app.js` (`renderCommitteeList`)
- Modify: `v2/css/style.css`

**Interfaces:**
- Consumes: `renderCommitteeList(committeeId, resolved)`, `committeeName(id)` → `{name, url}`, existing member-detail behavior (`renderDetail`).
- Produces: sidebar header = committee name + a 🔗 link to `url` (omitted when `url` is falsy); roster = blue `<a>` per member with role in gray; clicking a member triggers the existing detail view.

- [ ] **Step 1: Update `renderCommitteeList`** to render the committee name with a trailing 🔗 anchor to `url` **only when `url` exists**, then the roster as `<a>` member links (name blue, role gray) that invoke the existing detail behavior on click.

- [ ] **Step 2: Add sidebar CSS** — committee name, `.cm-link` icon, roster link/role styling (match the mockup: blue links, gray roles).

- [ ] **Step 3: Verify** — reload; pick a committee → sidebar shows the name + 🔗 (and the link opens the committee page); members are blue links with gray roles; clicking a member shows their detail. Pick a committee whose `url` is empty → no 🔗 rendered.

- [ ] **Step 4: Commit** — `git commit -m "feat(ui): sidebar with committee link icon and roster-as-links"`
