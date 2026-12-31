# Congressional Committee Maps — v2

A refreshed, dependency-light rebuild of committeemaps. Pick a House, Senate,
or Joint committee (and optionally a subcommittee); the map colors each
member's seat by party. Hover for a quick look; click for full detail
(office, phone, website, contact form, socials, OpenSecrets).

## Stack

- Plain modern JavaScript + [Leaflet](https://leafletjs.com) 1.9 (CDN). No
  jQuery / Backbone / Foundation / bower / build step for the site itself.
- All data is **local** under `data/` — the site never calls a third-party API
  at runtime. (Runtime API dependencies are what repeatedly broke the old
  versions as Sunlight and then ProPublica shut down.)

## Data

Everything is pre-joined on the `bioguide` ID from
[@unitedstates/congress-legislators](https://github.com/unitedstates/congress-legislators)
(the canonical source the dead APIs themselves used) and the U.S. Census
Bureau's 119th-Congress cartographic boundaries.

| File | What it is |
| --- | --- |
| `data/committees.json` | Committee + subcommittee hierarchy (menus) |
| `data/membership.json` | Rosters keyed by committee/subcommittee id |
| `data/members.json` | Per-member detail + socials, keyed by bioguide |
| `data/districts.topo.json` | 119th House districts (TopoJSON), tagged `DISTRICT` = `IA4` |
| `data/states.geojson` | State polygons (Senate view) |

District geometry is derived from the Census **1:500k** cartographic boundary
file (its coastlines already clip the Great Lakes and coastal bays), simplified
~50% with [mapshaper](https://github.com/mbloch/mapshaper) and shipped as
TopoJSON (~1.1 MB gzipped). We deliberately avoid the Census 5m/20m files: their
generalization displaces district lines by whole blocks, which would misassign
real homes.

### Refreshing the data

Committee assignments change over a Congress. To refresh:

```bash
node scripts/build-data.mjs          # re-fetch + re-join committees/members
```

To update district boundaries (only needed when a new Congress is seated or a
state is redistricted), rebuild the geometry:

```bash
node scripts/build-geo.mjs   # downloads the Census 500k file, converts,
                             # simplifies, and writes data/districts.topo.json
```

This step needs `curl`, `unzip`, `ogr2ogr` (GDAL), and `npx` (mapshaper) on your
PATH. For a new Congress, bump the GENZ year and `cd###` references at the top of
`scripts/build-geo.mjs`.

If upstream ever reorganizes its files (the social-media data was split into a
separate file at one point), fix it in `scripts/build-data.mjs` — the only
place that knows about upstream's shape. The site keeps working.

## Running locally

Any static server, e.g.:

```bash
python3 -m http.server 8000
# open http://localhost:8000/
```

## Notes / known limits

- All 441 House seats have a polygon, including the six non-voting delegations
  (DC, PR, VI, GU, AS, MP) — the Pacific territories just sit off the default
  map view until you pan to them.
- Deploys to `committeemaps.com` via GitHub Pages (see `CNAME`).
