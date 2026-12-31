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

## Build progress — ALL 50 states live 🎉 (complete)

Live at committeemaps.com/states/:
- **Single-member** states (the bulk).
- **Tier A** 2-per-district multi-member: AZ, ID, NJ, ND, SD, WA (Idaho needed a
  seat-letter strip, 10A/10B → district 10).
- **Tier B** non-contiguous: AK, HI — a per-state `fit` config (center/zoom/
  minZoom) hand-frames them; Alaska's Aleutians are unwrapped past the
  antimeridian and its letter Senate codes (0A–0T) align.
- **Tier C** named districts: MA, VT — a canonical crosswalk (drop filler words
  like "State House District", then compare alphanumerics only) matches Census
  NAMELSAD to OpenStates names; the readable name is kept in `member.districtName`
  for display, the canon used as the key. Vermont is also multi-member in both
  chambers, so the deepening applies there too.

**Nebraska** and **New Hampshire** are done. NH was the hard one: its House "floterial" districts (overlay seats on top of base districts) have no Census geometry, so build-nh-geo.mjs pulls base/floterial/senate from NH GRANIT's ArcGIS REST service, and the app shows base vs floterial one layer at a time via a Base/Floterial toggle (the joint House/Senate toggle generalized into a house/senate/floterial "group" system). All 400 reps map.


Reusable pieces built along the way: a `fit` config knob (AK/HI), the
named-district crosswalk (MA/VT/NH), antimeridian unwrap + zero-padded-letter
normCode (AK), a unicameral+nonpartisan mode (`unicameral` + `fillColor`, NE),
and the map-"group" generalization (house/senate/floterial) behind the
Base/Floterial and joint House/Senate toggles (NH). **All 50 states are live.**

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
