# State Legislative Committee Maps — WV House MVP (design)

**Date:** 2026-12-29
**Status:** Proposed — first slice of the `/states/` project

## Intent / why

Resurrect Margie's 2014–15 `legislative-committee-maps` (legislativecommittees.org) as a
self-contained `/states/` section of CommitteeMaps — rebuilt on the v2 architecture
(vendored data, no runtime API, TopoJSON) that survives, instead of the OpenStates
*API* dependency that killed the original. First slice: a working **West Virginia House
of Delegates** committee map (single-member districts since 2022) plus the re-runnable
**refresh** pipeline, so later states are "add data + rebuild."

## Goals (this slice)

- A local WV House committee map that reuses the v2 app: chamber/committee picker, the
  district map colored by party (blend+depth coloring already in v2), member detail with
  photo, roster. Served locally only.
- **Vendored data** from the OpenStates `people` repo (`data/wv/committees/*.yml` +
  `data/wv/legislature/*.yml`), joined on `ocd-person` id, built into the same JSON
  shapes the v2 app already reads (`committees.json`, `members.json`, `membership.json`).
- A **build script** that re-fetches + rebuilds — this is the "get updates as needed"
  mechanism (re-run over the next 6 weeks as sessions reorganize).
- **Districts:** Census WV lower-chamber (SLDL, state FIPS 54) cartographic boundaries →
  simplify (mapshaper) → **TopoJSON**, keyed to the House district number so it matches
  the legislators' `roles.district`.

## Non-goals (later slices)

- WV **Senate** (2 members/district — needs the blend fill or dots). Later.
- The other 49 states, the **state selector**, and the landing page. Later.
- **Not published:** lives at repo-root `states/`, outside the `v2/` folder the live site
  deploys — so it never appears on committeemaps.com until we deliberately move it.
- No runtime API; no framework.

## Constraints

- Vanilla JS + Leaflet, reuse the v2 code as the base. No framework, no build step for
  the *site*.
- `states/` at the repo root (not inside `v2/`).
- Build scripts may use `curl`/`gh` (fetch YAML), `ogr2ogr`+`mapshaper` (geo, as in v2),
  and a YAML parser (js-yaml or python3/pyyaml — builder's call).

## Approaches considered

- **A — copy the v2 app as the base, swap in WV data + districts (chosen).** Maximum
  reuse; the UI, coloring, photos, TopoJSON loader already work.
- **B — build fresh.** Rejected: redoes what v2 already does.
- **C — revive the old `legislative-committee-maps` code.** Rejected: it's OpenStates-API
  driven — the exact failure we're designing away from. (We mine it for ideas only.)

## Decisions (from our conversation + recon)

- Data source: **openstates/people** YAML, vendored locally; join committee members
  (`person_id`) → legislator files; chamber from `roles.type` (`lower`=House), district
  from `roles.district`, party from `party[0].name`.
- Photos: hotlink the legislator `image:` URL, with vendored backups (as federal).
- Districts: Census **SLDL 500k** for WV → mapshaper simplify → TopoJSON.
- Coloring: the v2 blend+depth `partyColor` (for single-member House it's just the party
  color; sets up Senate later).

## Left to the builder

- YAML parsing tool (js-yaml vs python3/pyyaml).
- Exact district-key match (Census `SLDLST` ↔ OpenStates district string, e.g. `'4'`).
- Folder shape inside `states/` (a WV-specific `states/wv/` for the MVP vs. a
  state-parameterized app) — keep it simple for one state; generalize when we add the
  second.
- State legislators often lack social handles — the member panel shows only what exists.
