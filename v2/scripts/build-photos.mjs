#!/usr/bin/env node
/**
 * build-photos.mjs — vendor each current member's official headshot into
 * data/photos/<bioguide>.jpg as a local backup for the hotlinked card photos.
 *
 * Source: the @unitedstates/images mirror (same project as our member data),
 * 225x275 size, keyed by bioguide. Idempotent: existing files are skipped.
 * A single missing photo (404) is reported, not fatal.
 *
 *   node scripts/build-photos.mjs
 */
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DIR = dirname(fileURLToPath(import.meta.url));
const DATA = join(DIR, "..", "data");
const PHOTOS = join(DATA, "photos");
const BASE =
  "https://raw.githubusercontent.com/unitedstates/images/gh-pages/congress/225x275";

const exists = (p) => access(p).then(() => true, () => false);

const members = JSON.parse(await readFile(join(DATA, "members.json"), "utf8"));
await mkdir(PHOTOS, { recursive: true });

const bioguides = Object.keys(members);
let downloaded = 0, skipped = 0;
const missing = [];

for (const bg of bioguides) {
  const dest = join(PHOTOS, `${bg}.jpg`);
  if (await exists(dest)) { skipped++; continue; }
  try {
    const res = await fetch(`${BASE}/${bg}.jpg`);
    if (res.status === 200) {
      await writeFile(dest, Buffer.from(await res.arrayBuffer()));
      downloaded++;
    } else {
      missing.push(bg);
    }
  } catch {
    missing.push(bg); // network hiccup: treat as missing, don't crash the run
  }
}

console.log(
  `photos: downloaded ${downloaded}, skipped existing ${skipped}` +
    (missing.length ? `, missing ${missing.length}: ${missing.join(", ")}` : "")
);
