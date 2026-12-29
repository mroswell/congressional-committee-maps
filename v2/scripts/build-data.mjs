#!/usr/bin/env node
/**
 * build-data.mjs — refresh the vendored committee/member data.
 *
 * Fetches the four @unitedstates/congress-legislators bulk files, joins them
 * on bioguide ID, and writes three clean files the site reads directly:
 *
 *   data/committees.json   committee + subcommittee hierarchy (for the menus)
 *   data/membership.json   rosters keyed by committee/subcommittee id
 *   data/members.json      per-member detail + socials, keyed by bioguide
 *
 * No API key. No rate limits. Re-run whenever you want to refresh:
 *   node scripts/build-data.mjs
 *
 * If upstream ever reorganizes (as the socials file once did), this is the one
 * place to fix it — the site itself never talks to a third party.
 */

import { writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const BASE = "https://unitedstates.github.io/congress-legislators";
const SRC = {
  committees: `${BASE}/committees-current.json`,
  membership: `${BASE}/committee-membership-current.json`,
  legislators: `${BASE}/legislators-current.json`,
  social: `${BASE}/legislators-social-media.json`,
};

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

// "Democrat"/"Republican"/"Independent" -> single-letter code used for coloring
const PARTY = { Democrat: "D", Republican: "R", Independent: "I" };

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

async function main() {
  console.log("Fetching upstream data…");
  const [committeesRaw, membershipRaw, legislatorsRaw, socialRaw] =
    await Promise.all([
      getJSON(SRC.committees),
      getJSON(SRC.membership),
      getJSON(SRC.legislators),
      getJSON(SRC.social),
    ]);

  // ---- committees.json : hierarchy for the dropdowns -----------------------
  const committees = committeesRaw
    .filter((c) => c.thomas_id)
    .map((c) => ({
      id: c.thomas_id,
      name: c.name,
      type: c.type, // "house" | "senate" | "joint"
      url: c.url || null,
      subcommittees: (c.subcommittees || [])
        .map((s) => ({ id: c.thomas_id + s.thomas_id, name: s.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // ---- membership.json : rosters keyed by committee / subcommittee id ------
  // Upstream keys parents as "HSAG" and subcommittees as "HSAG03" already.
  const membership = {};
  for (const [id, roster] of Object.entries(membershipRaw)) {
    membership[id] = roster.map((m) => ({
      bioguide: m.bioguide,
      rank: m.rank,
      title: m.title || null, // "Chair" / "Ranking Member" / etc.
      side: m.party, // "majority" | "minority"
    }));
  }

  // ---- socials lookup (joined on bioguide) ---------------------------------
  const socialBy = {};
  for (const s of socialRaw) {
    const id = s.id?.bioguide;
    if (id) socialBy[id] = s.social || {};
  }

  // ---- members.json : everything the detail panel needs, by bioguide -------
  const members = {};
  for (const p of legislatorsRaw) {
    const id = p.id?.bioguide;
    if (!id) continue;
    const term = p.terms[p.terms.length - 1]; // most recent term
    const soc = socialBy[id] || {};
    members[id] = {
      bioguide: id,
      first: p.name.first,
      last: p.name.last,
      full: p.name.official_full || `${p.name.first} ${p.name.last}`,
      party: PARTY[term.party] || term.party?.[0] || "?",
      state: term.state,
      // House: integer district (0 = at-large). Senate: null.
      district: term.type === "rep" ? term.district ?? 0 : null,
      chamber: term.type === "sen" ? "senate" : "house",
      office: term.office || null,
      phone: term.phone || null,
      url: term.url || null,
      contact_form: term.contact_form || null,
      twitter: soc.twitter || null,
      facebook: soc.facebook || null,
      youtube: soc.youtube || null,
      youtube_id: soc.youtube_id || null,
      instagram: soc.instagram || null,
      opensecrets: p.id?.opensecrets || null,
      wikipedia: p.id?.wikipedia || null,
    };
  }

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(
    join(DATA_DIR, "committees.json"),
    JSON.stringify(committees)
  );
  await writeFile(
    join(DATA_DIR, "membership.json"),
    JSON.stringify(membership)
  );
  await writeFile(join(DATA_DIR, "members.json"), JSON.stringify(members));

  const subs = committees.reduce((n, c) => n + c.subcommittees.length, 0);
  console.log(
    `Wrote:\n` +
      `  committees.json  ${committees.length} committees (+${subs} subcommittees)\n` +
      `  membership.json  ${Object.keys(membership).length} rosters\n` +
      `  members.json     ${Object.keys(members).length} members`
  );
}

main().catch((err) => {
  console.error("build-data failed:", err.message);
  process.exit(1);
});
