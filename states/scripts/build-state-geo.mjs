#!/usr/bin/env node
/**
 * build-state-geo.mjs <abbr> <fips> — Census SLDL/SLDU -> TopoJSON for any state.
 *
 * Writes states/<abbr>/data/districts.topo.json (lower) and
 * districts-senate.topo.json (upper). Each feature is tagged
 * DISTRICT = "<ABBR>" + the OpenStates-style code (leading zeros stripped,
 * letter suffix kept) so the keys line up with the member data. 1:500k
 * cartographic boundaries, simplified ~50% with mapshaper.
 *
 * Prereqs on PATH: curl, unzip, ogr2ogr (GDAL), npx (mapshaper).
 *   node scripts/build-state-geo.mjs md 24
 */
import { readFile, writeFile, mkdtemp, rm, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const [ABBR_IN, FIPS] = process.argv.slice(2);
if (!ABBR_IN || !FIPS) {
  console.error("usage: build-state-geo.mjs <abbr> <fips>");
  process.exit(1);
}
const STATE = ABBR_IN.toLowerCase();
const ABBR = ABBR_IN.toUpperCase();

const DIR = dirname(fileURLToPath(import.meta.url));      // states/scripts
const DATA = join(DIR, "..", STATE, "data");

// Strip leading zeros (all-zero codes are skipped upstream) and uppercase, so
// the key matches OpenStates: "01A"->"1A", "013"->"13", and Alaska's zero-
// padded letter senate codes "0A"->"A".
const normCode = (s) => String(s).replace(/^0+/, "").toUpperCase();

// States whose districts are NAMED (MA, VT): key on a canonical form of the
// Census NAMELSAD so it matches OpenStates' names. Must mirror canon() in
// build-state-data.py.
const NAMED = new Set(["ma", "vt"]); // NH is named too but uses build-nh-geo.mjs (GRANIT)
const canon = (name) =>
  name.toLowerCase()
    .replace(/\b(district|and|state|house|senate|senatorial|representative|floterial)\b/g, " ")
    .replace(/\b0+(\d)/g, "$1")
    .replace(/[^a-z0-9]+/g, "");

const CHAMBERS = {
  house: { code: "sldl", field: "SLDLST", out: "districts.topo.json" },
  senate: { code: "sldu", field: "SLDUST", out: "districts-senate.topo.json" },
};

// States whose geometry crosses the antimeridian (Alaska's Aleutians): shift
// the far-side positive longitudes to continuous negatives (+173 -> -187) so a
// polygon doesn't draw a band across the whole map.
const UNWRAP = new Set(["ak"]);
const unwrap = (coords) =>
  typeof coords[0] === "number"
    ? [coords[0] > 0 ? coords[0] - 360 : coords[0], coords[1]]
    : coords.map(unwrap);

async function buildChamber(name, { code, field, out }) {
  const url = `https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_${FIPS}_${code}_500k.zip`;
  const shp = `cb_2025_${FIPS}_${code}_500k.shp`;
  const work = await mkdtemp(join(tmpdir(), `${STATE}-${code}-`));
  try {
    const zip = join(work, "d.zip");
    const rawgj = join(work, "raw.geojson");
    const keyed = join(work, "keyed.geojson");

    execFileSync("curl", ["-sL", "-o", zip, url]);
    execFileSync("unzip", ["-o", "-q", zip, "-d", work]);
    execFileSync("ogr2ogr", ["-f", "GeoJSON", "-t_srs", "EPSG:4326", rawgj, join(work, shp)]);

    const raw = JSON.parse(await readFile(rawgj, "utf8"));
    const features = [];
    let skipped = 0;
    for (const f of raw.features) {
      let key;
      if (NAMED.has(STATE)) {
        key = canon(f.properties.NAMELSAD || "");
        if (!key) { skipped++; continue; }
      } else {
        const cd = f.properties[field];
        if (!cd || /^0+$/.test(String(cd))) { skipped++; continue; }
        key = normCode(cd);
      }
      if (UNWRAP.has(STATE) && f.geometry) f.geometry.coordinates = unwrap(f.geometry.coordinates);
      features.push({
        type: "Feature",
        properties: { DISTRICT: ABBR + key, STATE: ABBR },
        geometry: f.geometry,
      });
    }
    await writeFile(keyed, JSON.stringify({ type: "FeatureCollection", features }));

    execFileSync("npx", [
      "-y", "mapshaper", keyed,
      "-simplify", "visvalingam", "50%", "keep-shapes",
      "-o", "format=topojson", "precision=0.000001", join(DATA, out),
    ], { stdio: "ignore" });

    console.log(`${ABBR} ${out}  ${features.length} ${name} districts` +
      (skipped ? ` (${skipped} unassigned skipped)` : ""));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// Unicameral states (Nebraska): one Census file (SLDU) is the single chamber.
// Write it as the house topo (the app's default layer) and leave an empty
// senate topo so the app's fetch still succeeds.
const UNICAMERAL = { ne: { code: "sldu", field: "SLDUST" } };
const EMPTY_TOPO = JSON.stringify({
  type: "Topology",
  objects: { districts: { type: "GeometryCollection", geometries: [] } },
  arcs: [],
});

await mkdir(DATA, { recursive: true });
if (UNICAMERAL[STATE]) {
  const u = UNICAMERAL[STATE];
  await buildChamber("legislature", { code: u.code, field: u.field, out: "districts.topo.json" });
  await writeFile(join(DATA, "districts-senate.topo.json"), EMPTY_TOPO);
  console.log(`${ABBR} districts-senate.topo.json  (empty — unicameral)`);
} else {
  for (const [name, cfg] of Object.entries(CHAMBERS)) await buildChamber(name, cfg);
}
