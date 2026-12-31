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
| Arizona | **Multi** — 2 per district | Single |
| Idaho | **Multi** — 2 per district (seats A/B) | Single |
| Maryland ✅ | **Multi** — up to 3 per district (sub-districts A/B/C) | Single |
| New Hampshire | **Multi** — 1–11 per district (+ floterial districts) | Single |
| New Jersey | **Multi** — 2 per district (Assembly) | Single |
| North Dakota | **Multi** — 2 per district | Single |
| South Dakota | **Multi** — 2 per district (a few single-member sub-districts) | Single |
| Vermont | **Multi** — 1–2 per district | **Multi** — 1–3 per district |
| Washington | **Multi** — 2 per district (posts 1 & 2) | Single |
| West Virginia ✅ | Single | **Multi** — 2 per district (staggered) |

New Hampshire's House is the hardest in the country (400 members, variable
magnitudes, plus "floterial" districts that overlap other districts).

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
| **Delaware** | Single | Single | ✔ ← next |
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
| **Pennsylvania** | Single | Single | ✔ ← maybe next |
| Rhode Island | Single | Single | ✔ |
| South Carolina | Single | Single | ✔ |
| South Dakota | Multi (2) | Single | |
| Tennessee | Single | Single | ✔ |
| Texas | Single | Single | ✔ |
| Utah | Single | Single | ✔ |
| Vermont | Multi (1–2) | Multi (1–3) | |
| **Virginia** | Single | Single | ✔ ← maybe next |
| Washington | Multi (2) | Single | |
| West Virginia | Single | Multi (2) | — (built) |
| Wisconsin | Single | Single | ✔ |
| Wyoming | Single | Single | ✔ |

✅ = committee map built. ✔ = both chambers single-member (easy build).

Sources: [NCSL — Nested and Multi-Member State Legislative Districts](https://www.ncsl.org/redistricting-and-census/nested-and-multi-member-state-legislative-districts),
[Ballotpedia — State legislative chambers that use multi-member districts](https://ballotpedia.org/wiki/index.php/State_legislative_chambers_that_use_multi-member_districts).
