#!/usr/bin/env node
/**
 * build-geo.mjs — build the map geometry the site reads.
 *
 *   data/districts.topo.json   119th-Congress House districts as TopoJSON,
 *                              each tagged with a DISTRICT key ("IA4") that
 *                              matches the member data.
 *   data/states.geojson        state polygons for the Senate view.
 *
 * Districts are derived from the U.S. Census 1:500k cartographic boundary file
 * (faithful shorelines — coastal water and the Great Lakes are already clipped),
 * then simplified ~50% with mapshaper. That keeps street-level boundary accuracy
 * — the Census 5m/20m generalizations displace district lines by whole blocks —
 * while shipping at ~1.1 MB gzipped as TopoJSON (shared borders stored once),
 * lighter than the old site's ~1.38 MB district map.
 *
 * Prerequisites on PATH: curl, unzip, ogr2ogr (GDAL), npx (for mapshaper).
 * Run (e.g. when a new Congress reapportions):
 *   node scripts/build-geo.mjs
 */

import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DIR = dirname(fileURLToPath(import.meta.url));
const DATA = join(DIR, "..", "data");

// Census 1:500k cartographic boundary file, 119th Congress. For a new Congress,
// bump the GENZ year and the cd### number (and CD###FP in the loop below).
const CENSUS_URL =
  "https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_us_cd119_500k.zip";
const SHP_NAME = "cb_2025_us_cd119_500k.shp";
const CD_FIELD = "CD119FP";

const FIPS_TO_ABBREV = {
  "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO",
  "09": "CT", "10": "DE", "11": "DC", "12": "FL", "13": "GA", "15": "HI",
  "16": "ID", "17": "IL", "18": "IN", "19": "IA", "20": "KS", "21": "KY",
  "22": "LA", "23": "ME", "24": "MD", "25": "MA", "26": "MI", "27": "MN",
  "28": "MS", "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH",
  "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND", "39": "OH",
  "40": "OK", "41": "OR", "42": "PA", "44": "RI", "45": "SC", "46": "SD",
  "47": "TN", "48": "TX", "49": "UT", "50": "VT", "51": "VA", "53": "WA",
  "54": "WV", "55": "WI", "56": "WY", "72": "PR", "78": "VI", "66": "GU",
  "60": "AS", "69": "MP",
};

async function buildDistricts() {
  const work = await mkdtemp(join(tmpdir(), "cd-geo-"));
  try {
    const zip = join(work, "cd.zip");
    const rawgj = join(work, "raw.geojson");
    const keyed = join(work, "keyed.geojson");

    // 1. download + unzip the Census cartographic boundary shapefile
    execFileSync("curl", ["-sL", "-o", zip, CENSUS_URL]);
    execFileSync("unzip", ["-o", "-q", zip, "-d", work]);

    // 2. shapefile -> GeoJSON, reprojected to WGS84 for Leaflet
    execFileSync("ogr2ogr", [
      "-f", "GeoJSON", "-t_srs", "EPSG:4326", rawgj, join(work, SHP_NAME),
    ]);

    // 3. translate Census attributes to the app's DISTRICT key, drop the rest.
    //    "00" at-large and "98" delegate both map to district 0, matching the
    //    integer district (0 = at-large) in members.json.
    const raw = JSON.parse(await readFile(rawgj, "utf8"));
    const features = [];
    let skipped = 0;
    for (const f of raw.features) {
      const abbrev = FIPS_TO_ABBREV[f.properties.STATEFP];
      if (!abbrev) { skipped++; continue; }
      let cd = parseInt(f.properties[CD_FIELD], 10);
      if (cd === 98 || Number.isNaN(cd)) cd = 0;
      features.push({
        type: "Feature",
        properties: { DISTRICT: abbrev + cd, STATE: abbrev },
        geometry: f.geometry,
      });
    }
    await writeFile(keyed, JSON.stringify({ type: "FeatureCollection", features }));

    // 4. topology-aware simplify (~50%) and emit compact TopoJSON
    execFileSync("npx", [
      "-y", "mapshaper", keyed,
      "-simplify", "visvalingam", "50%", "keep-shapes",
      "-o", "format=topojson", "precision=0.000001",
      join(DATA, "districts.topo.json"),
    ], { stdio: "ignore" });

    console.log(
      `districts.topo.json  ${features.length} districts` +
        (skipped ? ` (${skipped} features skipped: unknown FIPS)` : "")
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function buildStates() {
  // The legacy maps/statemap.js is a JS var assignment wrapping valid JSON.
  const js = await readFile(join(DIR, "..", "..", "maps", "statemap.js"), "utf8");
  const json = js.slice(js.indexOf("{"), js.lastIndexOf("}") + 1);
  const fc = JSON.parse(json);
  // Keep only what the app needs: STATE (abbrev) + name.
  fc.features = fc.features.map((f) => ({
    type: "Feature",
    properties: { STATE: f.properties.STATE, name: f.properties.name },
    geometry: f.geometry,
  }));
  await writeFile(join(DATA, "states.geojson"), JSON.stringify(fc));
  console.log(`states.geojson     ${fc.features.length} states`);
}

await buildDistricts();
await buildStates();
