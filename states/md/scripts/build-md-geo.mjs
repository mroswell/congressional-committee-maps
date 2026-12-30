#!/usr/bin/env node
/**
 * build-md-geo.mjs — Maryland legislative districts as TopoJSON.
 *
 *   data/districts.topo.json         House of Delegates districts (SLDL)
 *   data/districts-senate.topo.json  47 Senate districts (SLDU)
 *
 * Maryland quirk: a legislative district elects 1 senator and 3 delegates, but
 * the delegate (lower) geography is subdivided in many districts — Census SLDL
 * carries whole districts ("13") where delegates run at-large and subdistricts
 * ("1A","2B") where they don't. We tag each feature DISTRICT = "MD" + the
 * OpenStates-style code (leading zeros stripped, letter suffix kept) so the
 * keys line up with the member data. Source: U.S. Census 1:500k cartographic
 * boundary files, simplified ~50% with mapshaper — same recipe as WV.
 *
 * Prereqs on PATH: curl, unzip, ogr2ogr (GDAL), npx (mapshaper).
 *   node scripts/build-md-geo.mjs
 */
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DIR = dirname(fileURLToPath(import.meta.url));
const DATA = join(DIR, "..", "data");
const FIPS = "24"; // Maryland

// Normalize a Census district code to the OpenStates style: strip leading
// zeros from the number, keep any letter suffix uppercased. "01A"->"1A",
// "013"->"13", "47"->"47".
const normCode = (s) => {
  const m = String(s).match(/^0*(\d+)([A-Za-z]*)$/);
  return m ? m[1] + m[2].toUpperCase() : String(s);
};

// chamber → { Census layer code, district-code field, output file }
const CHAMBERS = {
  house: { code: "sldl", field: "SLDLST", out: "districts.topo.json" },
  senate: { code: "sldu", field: "SLDUST", out: "districts-senate.topo.json" },
};

async function buildChamber(name, { code, field, out }) {
  const url = `https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_${FIPS}_${code}_500k.zip`;
  const shp = `cb_2025_${FIPS}_${code}_500k.shp`;
  const work = await mkdtemp(join(tmpdir(), `md-${code}-`));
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
      const code = f.properties[field];
      if (!code || /^0+$/.test(String(code))) { skipped++; continue; } // ZZ/unassigned
      features.push({
        type: "Feature",
        properties: { DISTRICT: "MD" + normCode(code), STATE: "MD" },
        geometry: f.geometry,
      });
    }
    await writeFile(keyed, JSON.stringify({ type: "FeatureCollection", features }));

    execFileSync("npx", [
      "-y", "mapshaper", keyed,
      "-simplify", "visvalingam", "50%", "keep-shapes",
      "-o", "format=topojson", "precision=0.000001", join(DATA, out),
    ], { stdio: "ignore" });

    console.log(`${out}  ${features.length} MD ${name} districts` +
      (skipped ? ` (${skipped} unassigned skipped)` : ""));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

for (const [name, cfg] of Object.entries(CHAMBERS)) await buildChamber(name, cfg);
