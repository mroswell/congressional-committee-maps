/* State Committee Maps — shared app (vanilla JS + Leaflet).
 *
 * One app for every state under states/<abbr>/. Each state's index.html sets
 * window.STATE_CONFIG (name, lowerTitle, upperTitle, zoomBoost) and loads its
 * own data/ files; this script is state-agnostic (it keys districts by
 * member.state + member.district).
 *
 * Flow: pick a committee -> color each member's district by party -> hover
 * shows a quick box, click shows full detail. A district with several members
 * (multi-member chambers) deepens with the count. Joint committees get a
 * House/Senate toggle. All data is local — no third-party API at runtime.
 */

// Per-state config set inline by each state's index.html before this script
// loads: { name, lowerTitle, upperTitle, zoomBoost }. Defaults keep a bare
// page working.
const CFG = window.STATE_CONFIG || {};
const LOWER_TITLE = CFG.lowerTitle || "State Representative";
const UPPER_TITLE = CFG.upperTitle || "State Senator";
const ZOOM_BOOST = CFG.zoomBoost || 0;
// Optional explicit initial view for odd-shaped states whose auto-fit looks bad
// (non-contiguous: Hawaii's spread, Alaska's Aleutians cross the antimeridian):
//   fit: { center: [lat, lng], zoom: N, minZoom: N }
const FIT = CFG.fit || null;
// Nebraska: unicameral (one chamber) + officially nonpartisan. fillColor paints
// every district one colour (no party), unicameral relabels the single pill.
const FILL_COLOR = CFG.fillColor || null;
const UNICAMERAL = CFG.unicameral || false;
// New Hampshire: the House has "floterial" districts (extra seats on a geography
// that overlays several base districts). They ship as a separate layer, shown
// one at a time with the base layer via a Base/Floterial toggle.
const HAS_FLOTERIAL = CFG.floterial || false;

const COLORS = { D: "#1a56db", R: "#d32f2f", I: "#00b0a7", mixed: "#84207c" };

const state = {
  committees: [],
  membership: {},
  members: {},
  districtMembers: {}, // DISTRICT key ("IA4") -> [member]
  stateMembers: {}, // STATE abbrev ("WA") -> [member]
};

let map, houseLayer, senateLayer, floterialLayer, info, chamberToggle;
const FLOTERIAL_KEYS = new Set(); // NH: district keys that are floterial (overlay) seats
let activeBase = "light"; // which basemap is showing; drives fill opacity

/* ---------- styling helpers ---------------------------------------------- */

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(rgb) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(rgb[0])}${c(rgb[1])}${c(rgb[2])}`;
}

// Blend the members' party colors (averaged — so two of a party read as that
// party), then deepen by how many share the seat: 2 R's darker than 1, a split
// reads purple, a lean tints toward the majority. Works for 1..n members, so a
// single fill can carry a multi-member district (e.g. 2 senators per state).
function partyColor(members) {
  // Nonpartisan states (Nebraska) paint every seat one colour; otherwise blend
  // the members' party colours.
  const rgbs = FILL_COLOR
    ? members.map(() => hexToRgb(FILL_COLOR))
    : members.map((m) => hexToRgb(COLORS[m.party] || "#6b7280"));
  const avg = [0, 1, 2].map((k) => rgbs.reduce((s, c) => s + c[k], 0) / rgbs.length);
  const depth = Math.min(members.length, 4);
  const factor = 1 - 0.2 * (depth - 1); // 1→1.0  2→0.80  3→0.60  4+→0.40
  return rgbToHex(avg.map((v) => v * factor));
}

// Unselected districts: semi-opaque white (reads clean on either basemap,
// still lets the street map hint through).
const faintDistrict = { fillColor: "#fff", fillOpacity: 0.45, weight: 1, color: "#8d949d", opacity: 1 };
const faintState = { fillColor: "#fff", fillOpacity: 0.4, weight: 1, color: "#8d949d", opacity: 1 };

function coloredStyle(members) {
  const multi = members.length >= 2;
  // Fill opacity depends on the basemap's character:
  //  - "streets": a light, detailed map -> translucent so it reads through.
  //  - "dark": a dark or satellite map -> near-opaque so colors stand out.
  //  - "light" (default): a near-white canvas -> fairly opaque, not faded.
  let fillOpacity;
  if (activeBase === "streets") fillOpacity = multi ? 0.85 : 0.62;
  else if (activeBase === "dark") fillOpacity = multi ? 1.0 : 0.92;
  else fillOpacity = multi ? 0.92 : 0.82;
  return {
    fillColor: partyColor(members),
    fillOpacity,
    weight: 1,
    color: "#fff",
    opacity: 1,
  };
}

function styleDistrict(feature) {
  const m = state.districtMembers[feature.properties.DISTRICT];
  return m ? coloredStyle(m) : faintDistrict;
}
// Thicken a member's district outline while their name/photo is hovered in the
// sidebar. Only works when their group is the one currently on the map.
function districtFeatureLayer(group, key) {
  const layer = groupLayer(group);
  if (!layer) return null;
  let hit = null;
  layer.eachLayer((l) => {
    if (l.feature && l.feature.properties.DISTRICT === key) hit = l;
  });
  return hit;
}
function highlightMemberDistrict(bioguide, on) {
  const m = state.members[bioguide];
  if (!m || memberGroup(m) !== state.shownChamber) return;
  const feat = districtFeatureLayer(memberGroup(m), m.state + m.district);
  if (!feat) return;
  if (on) {
    feat.setStyle({ weight: 4, color: "#1b1b1f" });
    if (feat.bringToFront) feat.bringToFront();
  } else {
    feat.setStyle(styleDistrict(feat.feature));
  }
}

function styleState(feature) {
  const m = state.stateMembers[feature.properties.STATE];
  return m ? coloredStyle(m) : faintState;
}

/* ---------- the main action: draw a committee ---------------------------- */

function membersFor(feature) {
  return state.districtMembers[feature.properties.DISTRICT];
}

// Show the district geography for one chamber, hide the other.
// A member's map "group": senate, floterial (NH overlay seats), or house (base).
function memberGroup(m) {
  if (m.chamber === "senate") return "senate";
  if (FLOTERIAL_KEYS.has(m.state + m.district)) return "floterial";
  return "house";
}
function groupLayer(group) {
  return ({ senate: senateLayer, floterial: floterialLayer, house: houseLayer })[group] || houseLayer;
}

// Show one group's layer at a time (the others are removed), so overlapping
// geographies — joint house/senate, NH base/floterial — never stack.
function showChamber(group) {
  const on = groupLayer(group);
  for (const lyr of [houseLayer, senateLayer, floterialLayer]) {
    if (lyr && lyr !== on && map.hasLayer(lyr)) map.removeLayer(lyr);
  }
  if (on && !map.hasLayer(on)) on.addTo(map);
  return on;
}

// Color one group's districts by the current committee's members of that group
// (a district can hold several members -> the fill deepens).
function bucketAndShow(group) {
  state.shownChamber = group;
  state.districtMembers = {};
  for (const entry of state.membership[state.currentCommittee] || []) {
    const m = state.members[entry.bioguide];
    if (m && memberGroup(m) === group) {
      (state.districtMembers[m.state + m.district] ||= [])
        .push({ ...m, roleTitle: entry.roleTitle, side: entry.side });
    }
  }
  showChamber(group).setStyle(styleDistrict);
  syncChamberToggles(group);
  syncUrl();
}

// Keep the map + sidebar toggles showing which group the map is displaying.
function syncChamberToggles(group) {
  if (chamberToggle) chamberToggle.setActive(group);
  document.querySelectorAll(".sidebar-toggle button[data-ch]").forEach((b) =>
    b.classList.toggle("active", b.dataset.ch === group));
}

// The map geographies a committee covers — limited to those its TYPE implies, so
// a stray cross-chamber member (e.g. OpenStates linking the wrong "Patrick Long",
// a House rep, onto NH's Senate Judiciary) doesn't add a confusing toggle. A
// Senate committee shows only senate; a House committee shows base (+ floterial
// for NH); a joint committee shows both chambers.
const GROUP_ORDER = ["house", "floterial", "senate"];
const ALLOWED_GROUPS = {
  joint: ["house", "floterial", "senate"], house: ["house", "floterial"], senate: ["senate"],
};
function committeeGroups(members, type) {
  const present = new Set(members.map(memberGroup));
  const allowed = ALLOWED_GROUPS[type] || GROUP_ORDER;
  return GROUP_ORDER.filter((g) => present.has(g) && allowed.includes(g));
}
// Toggle buttons for a committee that spans two geographies; none otherwise.
// House reads "Base" when floterial seats are also present.
function toggleButtons(groups) {
  if (groups.length < 2) return [];
  const label = { house: groups.includes("floterial") ? "Base" : "House", floterial: "Floterial", senate: "Senate" };
  return groups.map((g) => ({ group: g, label: label[g] }));
}
const committeeType = (id) => (state.committees.find((c) => c.id === id) || {}).type;

/* ---------- permalinks ---------------------------------------------------- */

const slugify = (s) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// The chambers a committee draws members from (house/senate — joint has both).
function committeeChambers(committeeId) {
  const set = new Set();
  for (const entry of state.membership[committeeId] || []) {
    const m = state.members[entry.bioguide];
    if (m && m.chamber) set.add(m.chamber);
  }
  return set;
}

// Reflect the current selection in a shareable URL:
//   ?type=<house|senate|joint>&committee=<name-slug>[&map=<house|senate>]
// `type` names the pill (house, senate, or joint & interim); `map` is only
// added for joint committees, to remember which chamber's map is showing.
// Resolve a committee OR subcommittee id to its top-level committee + the sub.
function committeeAndSub(id) {
  for (const c of state.committees) {
    if (c.id === id) return { c, sub: null };
    const sub = (c.subcommittees || []).find((s) => s.id === id);
    if (sub) return { c, sub };
  }
  return { c: null, sub: null };
}

function syncUrl() {
  const { c, sub } = committeeAndSub(state.currentCommittee);
  if (!c) {
    history.replaceState(null, "", location.pathname);
    return;
  }
  const p = new URLSearchParams();
  p.set("type", c.type);
  p.set("committee", slugify(c.name));
  if (sub) p.set("sub", slugify(sub.name));
  const members = (state.membership[c.id] || []).map((e) => state.members[e.bioguide]).filter(Boolean);
  if (committeeGroups(members, c.type).length > 1) p.set("map", state.shownChamber);
  history.replaceState(null, "", "?" + p.toString());
}

// Select the committee named by the current URL, if any. Returns true if it
// matched and was drawn.
function restoreFromUrl() {
  const p = new URLSearchParams(location.search);
  const type = p.get("type");
  const slug = p.get("committee");
  if (!type || !slug) return false;
  const c = state.committees.find(
    (x) => x.type === type && slugify(x.name) === slug
  );
  if (!c) return false;
  selectCommittee(c.id);
  const subSlug = p.get("sub");
  if (subSlug) {
    const sub = (c.subcommittees || []).find((s) => slugify(s.name) === subSlug);
    if (sub) {
      const sel = document.getElementById("subcommittee-select");
      if (sel) sel.value = sub.id;
      drawCommittee(sub.id);
    }
  }
  const mapCh = p.get("map");
  if (["house", "senate", "floterial"].includes(mapCh)) bucketAndShow(mapCh);
  const mid = p.get("member");
  if (mid) openMember(mid);
  return true;
}

// Open a specific member's detail card and outline their district — used by the
// ?member= deep link from the legislator lookup.
function openMember(bioguide) {
  const m = state.members[bioguide];
  if (!m) return;
  const group = memberGroup(m);
  if (state.shownChamber !== group) bucketAndShow(group);
  const entry = (state.membership[state.currentCommittee] || []).find((e) => e.bioguide === bioguide) || {};
  renderDetail([{ ...m, rank: entry.rank, roleTitle: entry.roleTitle, side: entry.side }]);
  highlightMemberDistrict(bioguide, true);
  const card = document.querySelector(`.detail-card[data-bioguide="${bioguide}"]`);
  if (card && card.scrollIntoView) card.scrollIntoView({ block: "nearest" });
}

function drawCommittee(committeeId) {
  state.currentCommittee = committeeId;
  const committee = state.committees.find((c) => c.id === committeeId);

  // Resolve the full roster for the sidebar.
  const resolved = [];
  for (const entry of state.membership[committeeId] || []) {
    const m = state.members[entry.bioguide];
    if (!m) continue;
    resolved.push({ ...m, rank: entry.rank, roleTitle: entry.roleTitle, side: entry.side });
  }
  setActivePill(committee ? committee.type : null);
  // The geographies this committee covers (per its type); default to the first.
  const groups = committeeGroups(resolved, committee ? committee.type : "house");
  bucketAndShow(groups[0] || "house");
  if (chamberToggle) chamberToggle.setGroups(toggleButtons(groups));
  renderCommitteeList(committeeId, resolved);
}

/* ---------- sidebar rendering -------------------------------------------- */

// [singular, plural] roster-group label per party code.
const PARTY_NAME = {
  D: ["Democrat", "Democrats"], R: ["Republican", "Republicans"],
  I: ["Independent", "Independents"], L: ["Libertarian", "Libertarians"],
  G: ["Green", "Greens"], P: ["Progressive", "Progressives"],
  N: ["Nonpartisan", "Nonpartisan"],
};
const partyLabel = (code, n) => (PARTY_NAME[code] || [code, code])[n === 1 ? 0 : 1];
const CHAMBER_LABEL = { house: "House", senate: "Senate" };

// Order among the pinned leaders: Chair, then Ranking Member, then Vice Chair,
// then any other titled role; ties broken by committee rank.
function titleRank(title) {
  const t = (title || "").toLowerCase();
  if (t.includes("chair") && !t.includes("vice") && !t.includes("ranking")) return 0;
  if (t.includes("ranking")) return 1;
  if (t.includes("vice")) return 2;
  return 3;
}

function committeeName(id) {
  for (const c of state.committees) {
    if (c.id === id) return { name: c.name, url: c.url };
    const sub = c.subcommittees.find((s) => s.id === id);
    if (sub) return { name: `${c.name} — ${sub.name}`, url: c.url };
  }
  return { name: id, url: null };
}

function renderCommitteeList(committeeId, members) {
  const { name, url } = committeeName(committeeId);
  const el = document.getElementById("committee-list");

  const li = (m) => {
    const where = `${m.state}-${m.districtName || m.district || "AL"}`;
    const party = m.party && m.party !== "N" ? ` (${m.party})` : ""; // nonpartisan (N) shows no party
    const role = m.roleTitle ? ` · ${m.roleTitle}` : "";
    return `<li data-district="${m.state}${m.district || ""}">
      <a href="#" class="member" data-bioguide="${m.bioguide}">${m.full}${party}</a>
      <span class="role">${where}${role}</span>
    </li>`;
  };
  const byLast = (a, b) => (a.last || a.full).localeCompare(b.last || b.full);

  const partyRank = (m) => (m.roleTitle ? titleRank(m.roleTitle) : 100);

  // Group members by party: the majority party (the chair's side) first, then
  // the rest by size. EVERY party gets its own labelled group — Democrats,
  // Republicans, Independents, and any third party — with leaders (chair, vice
  // chair, ranking member) floating to the top of their group. (A mixed minority
  // used to be mislabelled by its first member's party, hiding independents.)
  const partyGroups = (list) => {
    const counts = {};
    list.forEach((m) => { counts[m.party] = (counts[m.party] || 0) + 1; });
    const maj = (list.find((m) => m.side === "majority") || {}).party;
    const order = Object.keys(counts).sort((a, b) =>
      (b === maj) - (a === maj) || counts[b] - counts[a] || a.localeCompare(b));
    return order.map((p) => {
      const g = list.filter((m) => m.party === p).sort((a, b) => partyRank(a) - partyRank(b) || byLast(a, b));
      return `<li class="roster-group">${partyLabel(p, g.length)} (${g.length})</li>` + g.map(li).join("");
    }).join("");
  };

  // Subtle link icon to the committee's official page — only when we have a URL.
  const pageLink = url
    ? ` <a class="cx-link" href="${url}" target="_blank" rel="noopener" title="Committee page" aria-label="Committee page">🔗</a>`
    : "";

  // Committees spanning two geographies (joint House/Senate, or NH House =
  // base + floterial) break the roster out by group with a map toggle here in
  // the panel; single-geography committees just group by party.
  const tg = toggleButtons(committeeGroups(members, committeeType(committeeId)));
  const groupSection = (group, label) => {
    const cm = members.filter((m) => memberGroup(m) === group);
    return cm.length ? `<li class="roster-chamber">${label} (${cm.length})</li>` + partyGroups(cm) : "";
  };
  const rosterBody = tg.length > 1
    ? tg.map((g) => groupSection(g.group, g.label)).join("")
    : partyGroups(members);

  const toggleHtml = tg.length > 1
    ? `<div class="map-chamber">
         <span class="map-chamber-label">Map</span>
         <div class="chamber-toggle sidebar-toggle" role="group" aria-label="Map layer">
           ${tg.map((g) => `<button type="button" data-ch="${g.group}">${g.label}</button>`).join("")}
         </div>
       </div>`
    : "";

  el.innerHTML = `
    <h2 class="cx-name">${name}${pageLink}</h2>
    <p class="cx-count">${members.length} members</p>
    ${toggleHtml}
    <ul class="roster">${rosterBody}</ul>`;

  el.querySelectorAll(".sidebar-toggle button[data-ch]").forEach((b) =>
    b.addEventListener("click", () => bucketAndShow(b.dataset.ch)));
  syncChamberToggles(state.shownChamber);

  el.querySelectorAll("a.member[data-bioguide]").forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const m = members.find((x) => x.bioguide === a.dataset.bioguide);
      // Clicking a member whose geography isn't the one on the map flips to it
      // (joint House/Senate, or NH base/floterial) so their district shows.
      if (m && memberGroup(m) !== state.shownChamber) bucketAndShow(memberGroup(m));
      renderDetail([m]);
    });
    a.addEventListener("mouseenter", () => highlightMemberDistrict(a.dataset.bioguide, true));
    a.addEventListener("mouseleave", () => highlightMemberDistrict(a.dataset.bioguide, false));
  });
}

function renderDetail(members) {
  const el = document.getElementById("member-detail");
  if (!members || !members.length) {
    el.innerHTML = `<p class="hint">Hover a colored area for a quick look, or click for full detail.</p>`;
    return;
  }
  el.innerHTML = members.map(detailCard).join("");
  // Hovering a member's card (name or photo) highlights their district too.
  el.querySelectorAll(".detail-card[data-bioguide]").forEach((c) => {
    c.addEventListener("mouseenter", () => highlightMemberDistrict(c.dataset.bioguide, true));
    c.addEventListener("mouseleave", () => highlightMemberDistrict(c.dataset.bioguide, false));
  });
}

// Headshot placeholder when a legislator's photo URL is missing or fails.
const SILHOUETTE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='225' height='275' viewBox='0 0 225 275'%3E%3Crect width='225' height='275' fill='%23e8eaed'/%3E%3Ccircle cx='112' cy='108' r='48' fill='%23b7bcc4'/%3E%3Cpath d='M40 250c0-46 33-74 72-74s72 28 72 74z' fill='%23b7bcc4'/%3E%3C/svg%3E";

// If a legislator's hotlinked photo fails to load, fall back to the silhouette
// (state legislators have no vendored backup set). Never loops.
function photoFallback(img) {
  img.onerror = null;
  img.src = SILHOUETTE;
}

// Brand SVG icons for the social line — inline, no external icon library.
const SOCIAL_ICONS = {
  x: '<svg viewBox="0 0 24 24" width="16" height="16" fill="#000" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" width="16" height="16" fill="#1877F2" aria-hidden="true"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24" width="16" height="16" fill="#FF0000" aria-hidden="true"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" width="16" height="16" fill="#E4405F" aria-hidden="true"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg>',
};
function socialLink(href, label, icon) {
  return `<a class="soc" href="${href}" target="_blank" rel="noopener" aria-label="${label}" title="${label}">${icon}</a>`;
}

function detailCard(m) {
  const where = m.chamber === "house"
    ? `${LOWER_TITLE} · District ${m.districtName || m.district}`
    : `${UPPER_TITLE} · District ${m.districtName || m.district}`;
  const role = m.roleTitle ? ` · ${m.roleTitle}` : "";

  // Line 1 — profile links (socials are unavailable for state legislators).
  const official = [];
  if (m.url) official.push(`<a href="${m.url}" target="_blank" rel="noopener">Legislature page</a>`);
  if (m.ballotpedia) official.push(`<a href="${m.ballotpedia}" target="_blank" rel="noopener">Ballotpedia</a>`);
  if (m.votesmart) official.push(`<a href="${m.votesmart}" target="_blank" rel="noopener">VoteSmart</a>`);
  if (m.wikipedia) official.push(`<a href="${m.wikipedia}" target="_blank" rel="noopener">Wikipedia</a>`);

  // Line 2 — socials (brand-colored SVG icons).
  const social = [];
  if (m.twitter) social.push(socialLink(`https://x.com/${m.twitter}`, "X", SOCIAL_ICONS.x));
  if (m.facebook) social.push(socialLink(`https://facebook.com/${m.facebook}`, "Facebook", SOCIAL_ICONS.facebook));
  if (m.youtube) social.push(socialLink(`https://youtube.com/${m.youtube}`, "YouTube", SOCIAL_ICONS.youtube));
  if (m.instagram) social.push(socialLink(`https://instagram.com/${m.instagram}`, "Instagram", SOCIAL_ICONS.instagram));

  const rows = [];
  if (m.office) rows.push(`<div>${m.office}</div>`);
  if (m.phone) rows.push(`<div>${m.phone}</div>`);

  return `
    <div class="detail-card" data-bioguide="${m.bioguide}">
      <div class="detail-head">
        <img class="headshot" alt="" src="${m.image || SILHOUETTE}" onerror="photoFallback(this)">
        <div>
          <p class="detail-name"><span class="party-pill ${m.party}">${m.party}</span> ${m.full}</p>
          <p class="detail-sub">${where}${role}</p>
        </div>
      </div>
      ${rows.length ? `<div class="detail-rows">${rows.join("")}</div>` : ""}
      ${official.length ? `<div class="detail-official">${official.join(" · ")}</div>` : ""}
      ${social.length ? `<div class="detail-social">${social.join("")}</div>` : ""}
    </div>`;
}

/* ---------- map interaction ---------------------------------------------- */

// Bold the sidebar rows for a district key while that district is map-hovered.
function hoverRows(districtKey, on) {
  document.querySelectorAll(`#committee-list li[data-district="${districtKey}"]`)
    .forEach((li) => li.classList.toggle("row-hover", on));
}

function onEachFeature(feature, layer) {
  layer.on({
    mouseover: (e) => {
      const members = membersFor(feature);
      if (!members) return;
      e.target.setStyle({ weight: 2.5, color: "#444" });
      e.target.bringToFront();
      info.update(members);
      hoverRows(feature.properties.DISTRICT, true);
    },
    mouseout: (e) => {
      const base = feature.properties.DISTRICT ? styleDistrict : styleState;
      e.target.setStyle(base(feature));
      info.update();
      hoverRows(feature.properties.DISTRICT, false);
    },
    click: () => {
      const members = membersFor(feature);
      if (members) renderDetail(members);
    },
  });
}

function buildInfoControl() {
  const ctl = L.control({ position: "topright" });
  ctl.onAdd = function () {
    this._div = L.DomUtil.create("div", "info");
    this.update();
    return this._div;
  };
  ctl.update = function (members) {
    if (!members) {
      this._div.innerHTML = "";
      return;
    }
    this._div.innerHTML = '<div class="info-box">' + members
      .map((m) => {
        const where = `${m.state}-${m.districtName || m.district || "AL"}`;
        const role = m.roleTitle ? `, ${m.roleTitle}` : "";
        return `<div><span class="nm">${m.full}</span> (${m.party}-${where})${role}</div>`;
      })
      .join("") + "</div>";
  };
  return ctl;
}

// House/Senate map toggle (top-left). A joint committee has members in both
// chambers but each chamber lives on its own geography, so we let the user
// flip which half of the committee the map colors. Hidden for single-chamber
// committees, where there's only one geography to show.
function buildChamberToggle() {
  const ctl = L.control({ position: "topleft" });
  ctl._groups = [];
  ctl.onAdd = function () {
    this._div = L.DomUtil.create("div", "chamber-toggle");
    L.DomEvent.disableClickPropagation(this._div);
    this._render();
    return this._div;
  };
  ctl._render = function () {
    if (!this._div) return;
    this._div.innerHTML = this._groups
      .map((g) => `<button type="button" data-ch="${g.group}">${g.label}</button>`).join("");
    this._div.querySelectorAll("button").forEach((b) =>
      b.addEventListener("click", () => bucketAndShow(b.dataset.ch)));
    this._div.style.display = this._groups.length > 1 ? "" : "none";
  };
  ctl.setGroups = function (groups) { this._groups = groups; this._render(); };
  ctl.setActive = function (group) {
    if (!this._div) return;
    this._div.querySelectorAll("button").forEach((b) =>
      b.classList.toggle("active", b.dataset.ch === group));
  };
  return ctl;
}

// A small gear in the header opening a Settings panel. Local (localStorage)
// settings only — currently the default basemap, remembered across visits.
// Every state (abbr -> name) for the menu submenu + Settings state pickers.
// Territories (PR, DC, ...) can be added here under their own optgroup later.
const US_STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas",
  KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts",
  MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico",
  NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma",
  OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};
const DEFAULT_MENU_STATES = ["MD", "DE", "NJ", "PA"];

// The four states shown in the menu's "State Legislative Maps" submenu.
function getMenuStates() {
  try {
    const s = JSON.parse(localStorage.getItem("cm.menuStates"));
    if (Array.isArray(s) && s.length === 4 && s.every((a) => US_STATES[a])) return s;
  } catch (e) { /* fall through to default */ }
  return DEFAULT_MENU_STATES.slice();
}

// Squared equirectangular distance — fine for ranking nearness, no sqrt needed.
function geoDist(la1, lo1, la2, lo2) {
  const dlat = la1 - la2;
  const dlon = (lo1 - lo2) * Math.cos(((la1 + la2) / 2) * Math.PI / 180);
  return dlat * dlat + dlon * dlon;
}

// First visit only (no saved choice): pick the four nearest states by IP
// geolocation and seed the menu. Silent fallback to the defaults on any failure
// (non-US, blocked request, offline). Saved once, so later visits don't re-ask.
async function seedMenuStatesByLocation() {
  if (localStorage.getItem("cm.menuStates")) return;
  try {
    const [centroids, loc] = await Promise.all([
      fetch("/state-centroids.json").then((r) => r.json()),
      fetch("https://ipapi.co/json/").then((r) => r.json()),
    ]);
    if (loc.country_code !== "US" || loc.latitude == null) return;
    const near = Object.keys(centroids)
      .filter((a) => US_STATES[a])
      .map((a) => [a, geoDist(loc.latitude, loc.longitude, centroids[a][0], centroids[a][1])])
      .sort((x, y) => x[1] - y[1]).slice(0, 4).map((x) => x[0]);
    if (near.length !== 4) return;
    localStorage.setItem("cm.menuStates", JSON.stringify(near));
    renderNavSub();
    document.querySelectorAll(".settings-state").forEach((sel, i) => { if (near[i]) sel.value = near[i]; });
  } catch (e) { /* keep defaults */ }
}

// Hamburger menu (header, far left; shown on desktop too) for moving between the
// federal Congressional app and the state apps. Absolute paths work from every
// page since the site is served at the domain root.
function buildNav() {
  const header = document.querySelector("header");
  if (!header) return;
  const nav = document.createElement("div");
  nav.className = "nav";
  nav.innerHTML =
    '<button type="button" class="nav-btn" aria-haspopup="true" aria-expanded="false" aria-label="Menu" title="Menu">' +
      '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M4 7h16M4 12h16M4 17h16"/></svg>' +
    '</button>' +
    '<nav class="nav-menu" hidden>' +
      '<a href="/" class="nav-item nav-head">Congressional Committee Maps</a>' +
      '<a href="/states/" class="nav-item nav-head">State Legislative Maps</a>' +
      '<div class="nav-sub"></div>' +
      '<a href="/lookup/" class="nav-item nav-head nav-foot">Find your legislators</a>' +
    '</nav>';
  header.insertBefore(nav, header.firstChild);
  const btn = nav.querySelector(".nav-btn");
  const menu = nav.querySelector(".nav-menu");
  const setOpen = (open) => { menu.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
  btn.addEventListener("click", (e) => { e.stopPropagation(); setOpen(menu.hidden); });
  menu.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", () => setOpen(false));
  // Open on hover too (desktop); a short close delay bridges the button->menu gap.
  let navTimer;
  nav.addEventListener("mouseenter", () => { clearTimeout(navTimer); setOpen(true); });
  nav.addEventListener("mouseleave", () => { navTimer = setTimeout(() => setOpen(false), 180); });
  renderNavSub();
}

// (Re)build the three-state submenu from the saved/default menu states.
function renderNavSub() {
  const sub = document.querySelector(".nav-sub");
  if (!sub) return;
  sub.innerHTML = getMenuStates().map((a) =>
    `<a href="/states/${a.toLowerCase()}/" class="nav-item nav-state">${US_STATES[a]}</a>`).join("") +
    '<a href="/states/" class="nav-item nav-all">All states &rarr;</a>';
}

function buildSettings(baseLayers) {
  const header = document.querySelector("header");
  if (!header) return;
  const saved = localStorage.getItem("cm.basemap") || "Light";
  const showPicker = localStorage.getItem("cm.showPicker") !== "0"; // on by default
  const menuSel = getMenuStates();
  const stateOptions = (sel) => Object.keys(US_STATES).map((a) =>
    `<option value="${a}"${a === sel ? " selected" : ""}>${US_STATES[a]}</option>`).join("");
  const wrap = document.createElement("div");
  wrap.className = "settings";
  wrap.innerHTML =
    '<button type="button" class="settings-btn" aria-haspopup="true" aria-expanded="false" aria-label="Settings" title="Settings">' +
      '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87a.49.49 0 0 0 .12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.39.3.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.03-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/></svg>' +
    '</button>' +
    '<div class="settings-panel" hidden>' +
      '<div class="settings-col">' +
        '<div class="settings-label">States in menu</div>' +
        `<select class="settings-state" data-slot="0">${stateOptions(menuSel[0])}</select>` +
        `<select class="settings-state" data-slot="1">${stateOptions(menuSel[1])}</select>` +
        `<select class="settings-state" data-slot="2">${stateOptions(menuSel[2])}</select>` +
        `<select class="settings-state" data-slot="3">${stateOptions(menuSel[3])}</select>` +
      '</div>' +
      '<div class="settings-col">' +
        '<div class="settings-label">Default basemap</div>' +
        Object.keys(baseLayers).map((n) =>
          `<label class="settings-opt"><input type="radio" name="cm-base" value="${n}"${n === saved ? " checked" : ""}> ${n}</label>`).join("") +
        '<div class="settings-sep"></div>' +
        `<label class="settings-opt"><input type="checkbox" name="cm-picker"${showPicker ? " checked" : ""}> Show basemap picker</label>` +
      '</div>' +
    "</div>";
  header.appendChild(wrap);
  const btn = wrap.querySelector(".settings-btn");
  const panel = wrap.querySelector(".settings-panel");
  const setOpen = (open) => { panel.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
  btn.addEventListener("click", (e) => { e.stopPropagation(); setOpen(panel.hidden); });
  panel.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", () => setOpen(false));
  wrap.querySelectorAll('input[name="cm-base"]').forEach((r) =>
    r.addEventListener("change", () => {
      localStorage.setItem("cm.basemap", r.value); // persist the default
      for (const [n, lyr] of Object.entries(baseLayers)) {        // apply it live
        if (n === r.value && !map.hasLayer(lyr)) lyr.addTo(map);
        else if (n !== r.value && map.hasLayer(lyr)) map.removeLayer(lyr);
      }
      map.fire("baselayerchange", { name: r.value, layer: baseLayers[r.value] });
    }));
  wrap.querySelector('input[name="cm-picker"]').addEventListener("change", (e) => {
    localStorage.setItem("cm.showPicker", e.target.checked ? "1" : "0");
    setPickerVisible(e.target.checked); // show/hide the on-map picker live
  });
  const stateSels = wrap.querySelectorAll(".settings-state");
  stateSels.forEach((sel) => sel.addEventListener("change", () => {
    localStorage.setItem("cm.menuStates", JSON.stringify(Array.from(stateSels).map((s) => s.value)));
    renderNavSub(); // update the menu submenu live
  }));
}

// Show or hide the on-map basemap picker (the Leaflet layers control).
function setPickerVisible(on) {
  const ctl = document.querySelector(".leaflet-control-layers");
  if (ctl) ctl.style.display = on ? "" : "none";
}

/* ---------- dropdowns ----------------------------------------------------- */

// Fill each chamber's dropdown menu (#menu-house|senate|joint) with its
// committees, as <li><a data-committee="ID">name</a>. Behavior (open/close,
// selection) is wired in init.
function buildChamberMenus() {
  for (const type of CHAMBERS) {
    const menu = document.getElementById(`menu-${type}`);
    menu.innerHTML = "";
    const committees = state.committees.filter((c) => c.type === type);
    for (const c of committees) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = "#";
      a.dataset.committee = c.id;
      a.textContent = c.name;
      li.appendChild(a);
      menu.appendChild(li);
    }
    // Hide the whole pill when a chamber has no committees (e.g. Virginia has
    // no joint committees in the data) so there's no empty dropdown to open.
    const pill = document.getElementById(`btn-${type}`).closest(".chamber");
    if (pill) pill.hidden = committees.length === 0;
  }
}

const CHAMBERS = ["house", "senate", "joint"];

// Darken the pill whose chamber owns the currently-shown committee.
function setActivePill(type) {
  for (const t of CHAMBERS) {
    const b = document.getElementById(`btn-${t}`);
    if (b) b.classList.toggle("active", t === type);
  }
}

function closeMenus() {
  for (const type of CHAMBERS) {
    document.getElementById(`menu-${type}`).hidden = true;
    document.getElementById(`btn-${type}`).setAttribute("aria-expanded", "false");
  }
}

// Open one chamber's menu (closing the others). Deterministic — used by hover.
function showMenu(type) {
  closeMenus();
  document.getElementById(`menu-${type}`).hidden = false;
  document.getElementById(`btn-${type}`).setAttribute("aria-expanded", "true");
}

// Toggle one chamber's menu; opening it closes the others. Used by click (so a
// tap on touch devices, which have no hover, opens and closes).
function openMenu(type) {
  const wasOpen = !document.getElementById(`menu-${type}`).hidden;
  if (wasOpen) closeMenus();
  else showMenu(type);
}

// Wire the chamber buttons: click toggles their menu; a menu item selects a
// committee; outside-click and Esc close any open menu.
function wireChamberMenus() {
  let hoverTimer;
  for (const type of CHAMBERS) {
    const btn = document.getElementById(`btn-${type}`);
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openMenu(type);
    });
    // Open on hover (like the old Foundation is_hover dropdowns). A shared
    // timer keeps the menu open while the pointer crosses the small gap from
    // the button to the panel, and when moving between chamber buttons.
    const chamberEl = btn.closest(".chamber");
    chamberEl.addEventListener("mouseenter", () => {
      clearTimeout(hoverTimer);
      showMenu(type);
    });
    chamberEl.addEventListener("mouseleave", () => {
      hoverTimer = setTimeout(closeMenus, 160);
    });
    document.getElementById(`menu-${type}`).addEventListener("click", (e) => {
      const a = e.target.closest("a[data-committee]");
      if (!a) return;
      e.preventDefault();
      selectCommittee(a.dataset.committee);
      closeMenus();
    });
  }
  document.addEventListener("click", closeMenus);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenus();
  });
}

// Select a committee: clear detail, refresh subcommittees, draw its map (which
// also updates the permalink). Shared by menu clicks and URL restore.
function selectCommittee(id) {
  state.currentCommittee = id;
  renderDetail(null);
  populateSubcommitteeSelect(id);
  drawCommittee(id);
}

function populateSubcommitteeSelect(committeeId) {
  const field = document.getElementById("subcommittee-field");
  const sel = document.getElementById("subcommittee-select");
  const committee = state.committees.find((c) => c.id === committeeId);
  sel.innerHTML = `<option value="">Whole committee</option>`;
  if (committee && committee.subcommittees.length) {
    for (const s of committee.subcommittees) {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = s.name;
      sel.appendChild(opt);
    }
    field.hidden = false;
  } else {
    field.hidden = true;
  }
}

/* ---------- bootstrap ----------------------------------------------------- */

// District geometry ships as TopoJSON (compact — shared borders stored once).
// Decode a file to a GeoJSON FeatureCollection that L.geoJSON can draw.
async function fetchTopo(file) {
  const topo = await fetch(file).then((r) => r.json());
  const obj = topo.objects[Object.keys(topo.objects)[0]];
  return topojson.feature(topo, obj);
}

async function init() {
  const base = "data/";
  const [committees, membership, members, houseGeo, senateGeo, floterialGeo] = await Promise.all([
    fetch(base + "committees.json").then((r) => r.json()),
    fetch(base + "membership.json").then((r) => r.json()),
    fetch(base + "members.json").then((r) => r.json()),
    fetchTopo(base + "districts.topo.json"), // lower chamber (House / base)
    fetchTopo(base + "districts-senate.topo.json"), // upper chamber (Senate)
    HAS_FLOTERIAL ? fetchTopo(base + "districts-floterial.topo.json") : null, // NH overlay seats
  ]);
  state.committees = committees;
  state.membership = membership;
  state.members = members;

  map = L.map("map", { minZoom: (FIT && FIT.minZoom) || 6, maxZoom: 16 });

  // Basemaps (data-driven, all free + no API key). `fill` tells coloredStyle how
  // opaque the district fill should be: light canvas -> fairly opaque; streets/
  // topo (light, detailed) -> translucent; dark/satellite -> near-opaque.
  const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
  const USGS = "https://basemap.nationalmap.gov/arcgis/rest/services";
  const BASEMAPS = {
    Light:                 { fill: "light",   url: `${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, options: { maxZoom: 16, attribution: "Tiles &copy; Esri" } },
    "Streets (Esri)":      { fill: "streets", url: `${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}`, options: { maxZoom: 19, attribution: "Tiles &copy; Esri" } },
    "Streets (OSM)":       { fill: "streets", url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", options: { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" } },
    "Topographic (Esri)":  { fill: "streets", url: `${ESRI}/World_Topo_Map/MapServer/tile/{z}/{y}/{x}`, options: { maxZoom: 19, attribution: "Tiles &copy; Esri" } },
    "Topographic (USGS)":  { fill: "streets", url: `${USGS}/USGSTopo/MapServer/tile/{z}/{y}/{x}`, options: { maxZoom: 16, attribution: "USGS The National Map" } },
    Satellite:             { fill: "dark",    url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, options: { maxZoom: 19, attribution: "Imagery &copy; Esri" } },
  };
  const baseLayers = {};
  for (const [n, b] of Object.entries(BASEMAPS)) baseLayers[n] = L.tileLayer(b.url, b.options);
  const saved = localStorage.getItem("cm.basemap");
  const startBase = baseLayers[saved] ? saved : "Light"; // saved default or Light
  baseLayers[startBase].addTo(map);
  activeBase = (BASEMAPS[startBase] || {}).fill || "light";
  // Fill opacity depends on the basemap, so re-style the shown districts when it
  // changes (from either the on-map picker or the Settings default).
  map.on("baselayerchange", (e) => {
    activeBase = (BASEMAPS[e.name] || {}).fill || "light";
    if (state.shownChamber) showChamber(state.shownChamber).setStyle(styleDistrict);
  });
  buildNav();
  buildSettings(baseLayers);
  seedMenuStatesByLocation();
  // Shared "Report a data issue" widget (injects its own footer link + modal).
  const reportScript = document.createElement("script");
  reportScript.src = "/js/report.js";
  document.body.appendChild(reportScript);

  houseLayer = L.geoJSON(houseGeo, { style: faintDistrict, onEachFeature }).addTo(map); // default
  senateLayer = L.geoJSON(senateGeo, { style: faintDistrict, onEachFeature }); // shown for Senate committees
  if (floterialGeo) {
    floterialLayer = L.geoJSON(floterialGeo, { style: faintDistrict, onEachFeature });
    floterialLayer.eachLayer((l) => FLOTERIAL_KEYS.add(l.feature.properties.DISTRICT));
  }
  const stateBounds = houseLayer.getBounds();
  // Fit the whole state in one shot with no animation, so nothing snaps back.
  // ZOOM_BOOST (config) nudges tighter than the exact fit for compact states.
  // A FIT override (config) frames odd-shaped states by hand instead.
  const fitState = () => {
    if (FIT) { map.setView(FIT.center, FIT.zoom, { animate: false }); return; }
    const z = map.getBoundsZoom(stateBounds, false, L.point(6, 6));
    map.setView(stateBounds.getCenter(), Math.min(z + ZOOM_BOOST, map.getMaxZoom()), { animate: false });
  };
  fitState();
  setTimeout(() => { map.invalidateSize(); fitState(); }, 150);

  info = buildInfoControl();
  info.addTo(map);

  // On-map basemap picker, added after the info box so it sits just below the
  // hover-legislator readout (top-right). Live switching only; the persisted
  // default lives in Settings.
  const layersCtl = L.control.layers(baseLayers, null,
    { position: "topright", collapsed: false }).addTo(map);
  const lcTitle = L.DomUtil.create("div", "layers-title");
  lcTitle.textContent = "Basemaps";
  const lc = layersCtl.getContainer();
  lc.insertBefore(lcTitle, lc.firstChild);
  if (localStorage.getItem("cm.showPicker") === "0") lc.style.display = "none"; // hidden per Settings

  chamberToggle = buildChamberToggle();
  chamberToggle.addTo(map);

  buildChamberMenus();
  wireChamberMenus();
  // Unicameral (Nebraska): its one chamber rides the House layer/pill — relabel
  // it plainly, since there's no second chamber to distinguish from.
  if (UNICAMERAL) {
    const b = document.getElementById("btn-house");
    if (b && b.firstChild) b.firstChild.textContent = "Committees ";
  }

  document.getElementById("subcommittee-select").addEventListener("change", (e) => {
    const subId = e.target.value;
    renderDetail(null);
    drawCommittee(subId || state.currentCommittee);
  });

  // Open directly to a committee if the URL names one (shareable permalink).
  restoreFromUrl();
}

init();
