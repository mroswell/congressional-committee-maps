#!/usr/bin/env node
/**
 * build-wv-geo.mjs — WV House of Delegates districts as TopoJSON.
 *
 *   data/districts.topo.json  100 single-member lower-chamber districts,
 *                             each tagged DISTRICT = "WV" + district number
 *                             (matches members.json districts).
 *
 * Source: U.S. Census 1:500k cartographic boundary file for WV lower-chamber
 * state legislative districts (SLDL), simplified ~50% with mapshaper — the
 * same recipe as the federal build-geo.mjs.
 *
 * Prereqs on PATH: curl, unzip, ogr2ogr (GDAL), npx (mapshaper).
 *   node scripts/build-wv-geo.mjs
 */
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DIR = dirname(fileURLToPath(import.meta.url));
const DATA = join(DIR, "..", "data");
const CENSUS_URL =
  "https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_54_sldl_500k.zip";
const SHP = "cb_2025_54_sldl_500k.shp";

const work = await mkdtemp(join(tmpdir(), "wv-geo-"));
try {
  const zip = join(work, "d.zip");
  const rawgj = join(work, "raw.geojson");
  const keyed = join(work, "keyed.geojson");

  execFileSync("curl", ["-sL", "-o", zip, CENSUS_URL]);
  execFileSync("unzip", ["-o", "-q", zip, "-d", work]);
  execFileSync("ogr2ogr", ["-f", "GeoJSON", "-t_srs", "EPSG:4326", rawgj, join(work, SHP)]);

  const raw = JSON.parse(await readFile(rawgj, "utf8"));
  const features = [];
  let skipped = 0;
  for (const f of raw.features) {
    const cd = parseInt(f.properties.SLDLST, 10);
    if (Number.isNaN(cd)) { skipped++; continue; } // non-numeric (unassigned) areas
    features.push({
      type: "Feature",
      properties: { DISTRICT: "WV" + cd, STATE: "WV" },
      geometry: f.geometry,
    });
  }
  await writeFile(keyed, JSON.stringify({ type: "FeatureCollection", features }));

  execFileSync("npx", [
    "-y", "mapshaper", keyed,
    "-simplify", "visvalingam", "50%", "keep-shapes",
    "-o", "format=topojson", "precision=0.000001",
    join(DATA, "districts.topo.json"),
  ], { stdio: "ignore" });

  console.log(`districts.topo.json  ${features.length} WV House districts` +
    (skipped ? ` (${skipped} non-numeric skipped)` : ""));
} finally {
  await rm(work, { recursive: true, force: true });
}
