#!/usr/bin/env node
/**
 * build-nh-geo.mjs — New Hampshire districts as TopoJSON (special case).
 *
 *   data/districts.topo.json           164 base House districts
 *   data/districts-floterial.topo.json  39 floterial House districts (overlays)
 *   data/districts-senate.topo.json     24 Senate districts
 *
 * NH's House uses "floterial" districts: extra seats elected by a district that
 * overlays several base districts. The Census never models them as polygons, so
 * we pull all three layers from NH GRANIT's ArcGIS REST service (which does).
 * Each feature is tagged DISTRICT = "NH" + canon(county + number), matching the
 * OpenStates names (canon mirrors build-state-data.py). The app shows the base
 * and floterial House layers one at a time via a Base/Floterial toggle.
 *
 * Prereqs on PATH: curl, npx (mapshaper).
 *   node scripts/build-nh-geo.mjs
 */
import { readFile, writeFile, mkdtemp, rm, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DIR = dirname(fileURLToPath(import.meta.url));
const DATA = join(DIR, "..", "nh", "data");
const REST = "https://nhgeodata.unh.edu/nhgeodata/rest/services/APB/ElectoralDistricts/MapServer";

const COUNTY = {
  BE: "Belknap", CA: "Carroll", CH: "Cheshire", CO: "Coos", GR: "Grafton",
  HI: "Hillsborough", ME: "Merrimack", RO: "Rockingham", ST: "Strafford", SU: "Sullivan",
};
// Must mirror canon() in build-state-data.py.
const canon = (name) =>
  name.toLowerCase()
    .replace(/\b(district|and|state|house|senate|senatorial|representative|floterial)\b/g, " ")
    .replace(/\b0+(\d)/g, "$1")
    .replace(/[^a-z0-9]+/g, "");
// "BE8" -> canon("Belknap 8") -> "belknap8"; senate codes are plain numbers.
const key = (code) => {
  const m = String(code).trim().match(/^([A-Za-z]+)\s*(\d+)$/);
  return m ? "NH" + canon(`${COUNTY[m[1].toUpperCase()] || m[1]} ${m[2]}`) : "NH" + canon(String(code));
};

async function buildLayer(layerId, field, out, label) {
  const url = `${REST}/${layerId}/query?where=1%3D1&outFields=${field}&returnGeometry=true&outSR=4326&f=geojson`;
  const work = await mkdtemp(join(tmpdir(), `nh-${layerId}-`));
  try {
    const raw = join(work, "raw.geojson");
    const keyed = join(work, "keyed.geojson");
    execFileSync("curl", ["-sL", "--max-time", "90", "-o", raw, url]);
    const gj = JSON.parse(await readFile(raw, "utf8"));
    const features = [];
    let skipped = 0;
    for (const f of gj.features) {
      const code = f.properties[field];
      if (code == null || String(code).trim() === "") { skipped++; continue; }
      features.push({
        type: "Feature",
        properties: { DISTRICT: key(code), STATE: "NH" },
        geometry: f.geometry,
      });
    }
    await writeFile(keyed, JSON.stringify({ type: "FeatureCollection", features }));
    execFileSync("npx", [
      "-y", "mapshaper", keyed,
      "-simplify", "visvalingam", "50%", "keep-shapes",
      "-o", "format=topojson", "precision=0.000001", join(DATA, out),
    ], { stdio: "ignore" });
    console.log(`${out}  ${features.length} ${label}` + (skipped ? ` (${skipped} blank skipped)` : ""));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

await mkdir(DATA, { recursive: true });
await buildLayer(8, "BaseHse22", "districts.topo.json", "base House districts");
await buildLayer(9, "FloatHse22", "districts-floterial.topo.json", "floterial House districts");
await buildLayer(10, "Senate2022", "districts-senate.topo.json", "Senate districts");
