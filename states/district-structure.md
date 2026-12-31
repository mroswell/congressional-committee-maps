# State legislative district structure (all 50 states)

A reference for picking which states to build committee maps for next. What
matters for the map build is whether **multiple legislators share one district
polygon**:

- **Single-member** — one legislator per district geography. Simplest build:
  color each district by its one member (like the WV House of Delegates).
- **Multi-member** — several legislators share one district polygon, so the
  fill has to *deepen* with how many of them sit on the selected committee
  (the logic built for the WV Senate, 2 per district, and the MD House, up to
  3 per district). More work, but already solved.

**Bottom line:** 40 states are single-member in *both* chambers — the easy
builds. Only 10 states have a multi-member chamber. Nebraska is unicameral
(one nonpartisan chamber, single-member).

## The 10 states with a multi-member chamber

| State | Lower chamber | Upper chamber |
|-------|---------------|---------------|
| Arizona ✅ | **Multi** — 2 per district | Single |
| Idaho ✅ | **Multi** — 2 per district (seats A/B → strip to share one polygon) | Single |
| Maryland ✅ | **Multi** — up to 3 per district (sub-districts A/B/C) | Single |
| New Hampshire | **Multi** — 1–11 per district (+ floterial districts) | Single |
| New Jersey ✅ | **Multi** — 2 per district (Assembly) | Single |
| North Dakota ✅ | **Multi** — 2 per district | Single |
| South Dakota ✅ | **Multi** — 2 per district (a few single-member sub-districts) | Single |
| Vermont | **Multi** — 1–2 per district | **Multi** — 1–3 per district |
| Washington ✅ | **Multi** — 2 per district (posts 1 & 2) | Single |
| West Virginia ✅ | Single | **Multi** — 2 per district (staggered) |

New Hampshire's House is the hardest in the country (400 members, variable
magnitudes, plus "floterial" districts that overlap other districts).

## Build progress — 44 of 50 live

Live at committeemaps.com/states/: all single-member states + the 2-per-district
multi-member states (AZ, ID, NJ, ND, SD, WA — "Tier A"). Idaho needed a
seat-letter strip (10A/10B → district 10); the generic alignment gate caught it.

**Remaining 6, by tier:**
- **Tier B — non-contiguous fit:** Alaska, Hawaii. Bounds-fit breaks (HI islands
  spread; AK Aleutians cross the antimeridian; AK Senate uses letter districts).
  Needs a per-state `fit` config (center/zoom/bounds).
- **Tier C — named districts (crosswalk):** Massachusetts (districts like
  "3rd Essex" don't match numeric Census codes). Needs a Census `NAMELSAD` →
  OpenStates-name crosswalk. Vermont likely needs this too.
- **Tier D — special models:** Nebraska (unicameral + nonpartisan → single-chamber,
  no party colors); Vermont (multi-member *both* chambers + named districts);
  New Hampshire (floterial/overlapping districts — the "one district per point"
  model can't show overlaps; hardest, maybe out of scope).

Reusable pieces to build once: a `fit` config knob (unlocks AK/HI), a crosswalk
step (unlocks MA/VT), a unicameral+nonpartisan mode (NE), and a floterial
decision (NH).

## All 50 states

Lower = House / Assembly / House of Delegates; Upper = Senate. "Both single" =
a straightforward build.

| State | Lower | Upper | Both single-member? |
|-------|-------|-------|:---:|
| Alabama | Single | Single | ✔ |
| Alaska | Single | Single | ✔ |
| Arizona | Multi (2) | Single | |
| Arkansas | Single | Single | ✔ |
| California | Single | Single | ✔ |
| Colorado | Single | Single | ✔ |
| Connecticut | Single | Single | ✔ |
| Delaware ✅ | Single | Single | ✔ (built) |
| Florida | Single | Single | ✔ |
| Georgia | Single | Single | ✔ |
| Hawaii | Single | Single | ✔ |
| Idaho | Multi (2) | Single | |
| Illinois | Single | Single | ✔ |
| Indiana | Single | Single | ✔ |
| Iowa | Single | Single | ✔ |
| Kansas | Single | Single | ✔ |
| Kentucky | Single | Single | ✔ |
| Louisiana | Single | Single | ✔ |
| Maine | Single | Single | ✔ |
| Maryland | Multi (≤3) | Single | — (built) |
| Massachusetts | Single | Single | ✔ |
| Michigan | Single | Single | ✔ |
| Minnesota | Single | Single | ✔ |
| Mississippi | Single | Single | ✔ |
| Missouri | Single | Single | ✔ |
| Montana | Single | Single | ✔ |
| Nebraska | — (unicameral) | Single | ✔ (one chamber) |
| Nevada | Single | Single | ✔ |
| New Hampshire | Multi (1–11) | Single | |
| New Jersey | Multi (2) | Single | |
| New Mexico | Single | Single | ✔ |
| New York | Single | Single | ✔ |
| North Carolina | Single | Single | ✔ |
| North Dakota | Multi (2) | Single | |
| Ohio | Single | Single | ✔ |
| Oklahoma | Single | Single | ✔ |
| Oregon | Single | Single | ✔ |
| Pennsylvania ✅ | Single | Single | ✔ (built) |
| Rhode Island | Single | Single | ✔ |
| South Carolina | Single | Single | ✔ |
| South Dakota | Multi (2) | Single | |
| Tennessee | Single | Single | ✔ |
| Texas | Single | Single | ✔ |
| Utah | Single | Single | ✔ |
| Vermont | Multi (1–2) | Multi (1–3) | |
| Virginia ✅ | Single | Single | ✔ (built) |
| Washington | Multi (2) | Single | |
| West Virginia | Single | Multi (2) | — (built) |
| Wisconsin | Single | Single | ✔ |
| Wyoming | Single | Single | ✔ |

✅ = committee map built. ✔ = both chambers single-member (easy build).

Sources: [NCSL — Nested and Multi-Member State Legislative Districts](https://www.ncsl.org/redistricting-and-census/nested-and-multi-member-state-legislative-districts),
[Ballotpedia — State legislative chambers that use multi-member districts](https://ballotpedia.org/wiki/index.php/State_legislative_chambers_that_use_multi-member_districts).
