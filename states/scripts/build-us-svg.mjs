#!/usr/bin/env node
/**
 * build-us-svg.mjs — a schematic US locator map as an inline SVG.
 *
 *   data/us-states.svg   50 states + DC, Albers USA (Alaska/Hawaii inset),
 *                        each <path> carries id="<2-letter abbr>".
 *
 * This is a locator, not a geographic map: Albers USA repositions Alaska and
 * Hawaii so the whole country fits one compact frame. The index page colors
 * the paths by whether a state has a committee map — no tiles, no projection
 * math at runtime. Source: U.S. Census 1:500k cartographic boundary file.
 *
 * Prereqs on PATH: curl, unzip, npx (mapshaper).
 *   node scripts/build-us-svg.mjs
 */
import { mkdtemp, rm, copyFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DIR = dirname(fileURLToPath(import.meta.url));
const DATA = join(DIR, "..", "data");
const URL = "https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_us_state_500k.zip";

const work = await mkdtemp(join(tmpdir(), "us-state-"));
try {
  const zip = join(work, "us.zip");
  const svg = join(work, "us-states.svg");
  execFileSync("curl", ["-sL", "-o", zip, URL]);
  execFileSync("unzip", ["-o", "-q", zip, "-d", work]);

  // STATEFP < "60" keeps the 50 states + DC (territories are FIPS >= 60).
  execFileSync("npx", [
    "-y", "mapshaper", join(work, "cb_2025_us_state_500k.shp"),
    "-filter", 'STATEFP < "60"',
    "-simplify", "visvalingam", "12%", "keep-shapes",
    "-proj", "albersusa",
    "-o", "format=svg", "id-field=STUSPS", svg,
  ], { stdio: "ignore" });

  await copyFile(svg, join(DATA, "us-states.svg"));
  console.log("data/us-states.svg written");
} finally {
  await rm(work, { recursive: true, force: true });
}
