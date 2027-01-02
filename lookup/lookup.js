/* Find Your Legislators — address -> all your legislators, client-side only.
 *
 * One JSONP call to the free US Census geocoder returns an address's state,
 * congressional district, and state upper/lower districts. We map those to the
 * member records already shipped for the maps, list each member's committees,
 * and link each committee to its map with the legislator pre-opened (?member=).
 * No API key, no backend, nothing stored. JSONP (not fetch) because the Census
 * geocoder sends no CORS headers but does support &format=jsonp&callback=.
 */

/* ---------- small helpers ------------------------------------------------- */
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// District normalizer + matcher, ported from the BeeHeardMaryland project.
function normDistrict(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .filter((w) => w !== "and")
    .map((w) => w.replace(/^0+(?=.)/, "")).join("");
}
function districtMatches(state, chamber, census, member) {
  const a = normDistrict(census), b = normDistrict(member);
  if (state === "dc") return b === "atlarge" || b === "chairman" || b === "ward" + a || b === a;
  if (state === "pr" && b === "atlarge") return true;
  if (state === "id" && chamber === "lower") return b === a + "a" || b === a + "b" || b === a;
  return a === b;
}

/* ---------- Census geocode (JSONP) --------------------------------------- */
function geocodeJSONP(address, timeoutMs = 9000) {
  return new Promise((resolve, reject) => {
    const cb = "__cmGeo" + Math.random().toString(36).slice(2);
    const s = document.createElement("script");
    let done = false;
    const cleanup = () => { try { delete window[cb]; } catch (e) { window[cb] = undefined; } s.remove(); clearTimeout(t); };
    const t = setTimeout(() => { if (!done) { done = true; cleanup(); reject(new Error("timeout")); } }, timeoutMs);
    window[cb] = (data) => { if (done) return; done = true; cleanup(); resolve(data); };
    s.onerror = () => { if (done) return; done = true; cleanup(); reject(new Error("script-error")); };
    s.src = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress"
      + "?address=" + encodeURIComponent(address)
      + "&benchmark=Public_AR_Current&vintage=Current_Current&format=jsonp&callback=" + cb;
    document.head.appendChild(s);
  });
}

// Pull state + the three district levels out of one Census match. Keys are
// year-prefixed ("120th Congressional Districts", "2026 State Legislative
// Districts - Lower"), so match on substrings. State comes from the reliable
// addressComponents.
function placeFromMatch(match) {
  const g = match.geographies || {};
  const out = { cong: null, upper: null, lower: null };
  for (const k of Object.keys(g)) {
    const first = (g[k] || [])[0];
    if (!first) continue;
    if (k.indexOf("Congressional District") >= 0) out.cong = first.BASENAME;
    else if (k.indexOf("State Legislative Districts - Upper") >= 0) out.upper = first.BASENAME;
    else if (k.indexOf("State Legislative Districts - Lower") >= 0) out.lower = first.BASENAME;
  }
  out.state = String((match.addressComponents && match.addressComponents.state) || "").toLowerCase();
  out.address = match.matchedAddress || "";
  return out;
}
function readCensus(json) {
  const r = (json && json.result) || {};
  const matches = r.addressMatches || [];
  if (!matches.length) return { status: "none" };
  const places = matches.map(placeFromMatch);
  const p0 = places[0];
  const same = places.every((p) => p.state === p0.state && p.cong === p0.cong && p.upper === p0.upper && p.lower === p0.lower);
  if (!same) return { status: "choose", matches: places };
  return Object.assign({ status: "ok" }, p0);
}

/* ---------- data loaders (cached) ---------------------------------------- */
const _cache = {};
function loadJSON(url) {
  if (!_cache[url]) _cache[url] = fetch(url).then((r) => { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); });
  return _cache[url];
}
async function loadFederal() {
  const [members, membership, committees] = await Promise.all([
    loadJSON("/data/members.json"), loadJSON("/data/membership.json"), loadJSON("/data/committees.json")]);
  return { members, membership, committees };
}
async function loadState(abbr) {
  const base = `/states/${abbr}/data/`;
  const [members, membership, committees] = await Promise.all([
    loadJSON(base + "members.json"), loadJSON(base + "membership.json"), loadJSON(base + "committees.json")]);
  return { members, membership, committees };
}
const loadStateMeta = () => loadJSON("/data/state-meta.json");

/* ---------- district -> members resolvers -------------------------------- */
function usSenators(members, STATE) {
  return Object.values(members).filter((m) => m.state === STATE && m.chamber === "senate");
}
function usRep(members, STATE, cong) {
  const c = normDistrict(cong || "");
  const atLarge = !c || c === "0" || c.indexOf("large") >= 0;
  return Object.values(members).filter((m) => {
    if (m.state !== STATE || m.chamber !== "house") return false;
    const d = normDistrict(String(m.district));
    return atLarge ? d === "0" : d === c;
  });
}
function stateUpper(members, stateAbbr, upper) {
  if (upper == null) return [];
  return Object.values(members).filter((m) => m.chamber === "senate"
    && districtMatches(stateAbbr, "upper", upper, m.district));
}
function stateLower(members, stateAbbr, lower) {
  if (lower == null) return [];
  // State data labels the lower house "house", not "lower"; key off !== senate.
  return Object.values(members).filter((m) => m.chamber !== "senate"
    && districtMatches(stateAbbr, "lower", lower, m.district));
}

// A member's committees + the subcommittees they sit on (indented under each
// parent). Direct scan — fine for a handful of members.
function committeesForMember(memberId, membership, committees) {
  const out = [];
  for (const c of committees) {
    const e = (membership[c.id] || []).find((x) => x.bioguide === memberId);
    const subs = [];
    for (const sc of c.subcommittees || []) {
      const se = (membership[sc.id] || []).find((x) => x.bioguide === memberId);
      if (se) subs.push({ name: sc.name, role: se.roleTitle || se.title || "" });
    }
    if (e || subs.length) {
      out.push({ id: c.id, name: c.name, type: c.type, url: c.url, role: e ? (e.roleTitle || e.title || "") : "", subs });
    }
  }
  return out;
}

/* ---------- rendering ----------------------------------------------------- */
const PHOTO_BASE = "https://raw.githubusercontent.com/unitedstates/images/gh-pages/congress/225x275";
const SILHOUETTE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='225' height='275' viewBox='0 0 225 275'%3E%3Crect width='225' height='275' fill='%23e8eaed'/%3E%3Ccircle cx='112' cy='108' r='48' fill='%23b7bcc4'/%3E%3Cpath d='M40 250c0-46 33-74 72-74s72 28 72 74z' fill='%23b7bcc4'/%3E%3C/svg%3E";
function photoFallback(img) { img.onerror = null; img.src = SILHOUETTE; }
const SOCIAL_ICONS = {
  x: '<svg viewBox="0 0 24 24" width="16" height="16" fill="#000" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" width="16" height="16" fill="#1877F2" aria-hidden="true"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24" width="16" height="16" fill="#FF0000" aria-hidden="true"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" width="16" height="16" fill="#E4405F" aria-hidden="true"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg>',
};
const socialLink = (href, label, icon) =>
  `<a class="soc" href="${href}" target="_blank" rel="noopener" aria-label="${label}" title="${label}">${icon}</a>`;

function committeeHref(base, c, memberId) {
  const p = new URLSearchParams();
  p.set("type", c.type); p.set("committee", slugify(c.name)); p.set("member", memberId);
  return base + "?" + p.toString();
}

// One legislator card. opts: {subtitle, committees, base, federal}.
function legislatorCard(m, opts) {
  const party = m.party || "";
  const img = opts.federal
    ? `<img class="headshot" alt="" src="${PHOTO_BASE}/${m.bioguide}.jpg" onerror="photoFallback(this)">`
    : `<img class="headshot" alt="" src="${esc(m.image || SILHOUETTE)}" onerror="photoFallback(this)">`;

  const rows = [];
  if (m.office) rows.push(`<div>${esc(m.office)}</div>`);
  if (m.phone) rows.push(`<div>${esc(m.phone)}</div>`);
  if (m.email) rows.push(`<div><a href="mailto:${esc(m.email)}">${esc(m.email)}</a></div>`);

  const official = [];
  if (opts.federal) {
    if (m.url) official.push(`<a href="${esc(m.url)}" target="_blank" rel="noopener">Website</a>`);
    if (m.contact_form) official.push(`<a href="${esc(m.contact_form)}" target="_blank" rel="noopener">Contact</a>`);
    if (m.opensecrets) official.push(`<a href="https://www.opensecrets.org/members-of-congress/summary?cid=${esc(m.opensecrets)}" target="_blank" rel="noopener">OpenSecrets</a>`);
  } else {
    if (m.url) official.push(`<a href="${esc(m.url)}" target="_blank" rel="noopener">Legislature page</a>`);
    if (m.ballotpedia) official.push(`<a href="${esc(m.ballotpedia)}" target="_blank" rel="noopener">Ballotpedia</a>`);
    if (m.votesmart) official.push(`<a href="${esc(m.votesmart)}" target="_blank" rel="noopener">VoteSmart</a>`);
    if (m.wikipedia) official.push(`<a href="${esc(m.wikipedia)}" target="_blank" rel="noopener">Wikipedia</a>`);
  }

  const social = [];
  if (opts.federal) {
    if (m.twitter) social.push(socialLink(`https://x.com/${m.twitter}`, "X", SOCIAL_ICONS.x));
    if (m.facebook) social.push(socialLink(`https://facebook.com/${m.facebook}`, "Facebook", SOCIAL_ICONS.facebook));
    if (m.youtube) social.push(socialLink(`https://youtube.com/${m.youtube}`, "YouTube", SOCIAL_ICONS.youtube));
    if (m.instagram) social.push(socialLink(`https://instagram.com/${m.instagram}`, "Instagram", SOCIAL_ICONS.instagram));
  }

  const committees = (opts.committees || []).map((c) => {
    const href = esc(committeeHref(opts.base, c, m.bioguide));
    const row = `<a class="leg-cmte" href="${href}">${esc(c.name)}${c.role ? ` <span class="leg-role">(${esc(c.role)})</span>` : ""} <span class="raq">&rsaquo;</span></a>`;
    const subs = (c.subs || []).map((s) =>
      `<a class="leg-cmte leg-subcmte" href="${href}">${esc(s.name)}${s.role ? ` <span class="leg-role">(${esc(s.role)})</span>` : ""} <span class="raq">&rsaquo;</span></a>`).join("");
    return row + subs;
  }).join("");

  return `<article class="leg-card">
    <div class="detail-head">
      ${img}
      <div>
        <p class="detail-name"><span class="party-pill ${esc(party)}">${esc(party)}</span> ${esc(m.full)}</p>
        <p class="detail-sub">${esc(opts.subtitle)}</p>
      </div>
    </div>
    ${rows.length ? `<div class="detail-rows">${rows.join("")}</div>` : ""}
    ${official.length ? `<div class="detail-official">${official.join(" · ")}</div>` : ""}
    ${social.length ? `<div class="detail-social">${social.join("")}</div>` : ""}
    <div class="leg-committees">
      <div class="leg-cmte-label">Committees</div>
      ${committees || '<p class="hint">No committee assignments on record.</p>'}
    </div>
  </article>`;
}

const pluralTitle = (t, n) => (n === 1 ? t : t + "s");
function section(title, cards) {
  return `<section class="result-section"><h2>${esc(title)}</h2>${cards.length ? cards.join("") : '<p class="hint">None found.</p>'}</section>`;
}

function renderResults(place, meta, fed, st) {
  const STATE = place.state.toUpperCase();
  const name = (meta && meta.name) || NAMES[STATE] || STATE;
  const out = [];
  out.push(section("U.S. Senators", usSenators(fed.members, STATE).map((m) =>
    legislatorCard(m, { subtitle: `U.S. Senator · ${STATE}`, federal: true, base: "/",
      committees: committeesForMember(m.bioguide, fed.membership, fed.committees) }))));
  out.push(section("U.S. Representative", usRep(fed.members, STATE, place.cong).map((m) =>
    legislatorCard(m, { subtitle: `U.S. Representative · ${STATE}-${m.district || "At-Large"}`, federal: true, base: "/",
      committees: committeesForMember(m.bioguide, fed.membership, fed.committees) }))));

  if (st && meta) {
    const base = `/states/${place.state}/`;
    if (!meta.unicameral) {
      out.push(section(meta.upperTitle, stateUpper(st.members, place.state, place.upper).map((m) =>
        legislatorCard(m, { subtitle: `${meta.upperTitle} · District ${esc(m.district)}`, federal: false, base,
          committees: committeesForMember(m.bioguide, st.membership, st.committees) }))));
    }
    const lower = stateLower(st.members, place.state, place.lower);
    out.push(section(pluralTitle(meta.lowerTitle, lower.length), lower.map((m) =>
      legislatorCard(m, { subtitle: `${meta.lowerTitle} · District ${esc(m.district)}`, federal: false, base,
        committees: committeesForMember(m.bioguide, st.membership, st.committees) }))));
  } else {
    out.push(`<p class="hint">State legislative maps aren’t available for ${esc(name)} yet — showing your federal legislators.</p>`);
  }
  document.getElementById("results").innerHTML = out.join("");
}

/* ---------- status + flow ------------------------------------------------- */
function setStatus(msg, isError) {
  const el = document.getElementById("status");
  el.innerHTML = esc(msg);
  el.className = "lookup-status" + (isError ? " is-error" : "");
}
function clearResults() { document.getElementById("results").innerHTML = ""; }

let __lastPlace = null; // most recent resolved address, attached to issue reports
async function showPlace(place) {
  __lastPlace = place;
  setStatus("Showing legislators for " + place.address);
  const [meta, fed] = await Promise.all([loadStateMeta(), loadFederal()]);
  const m = meta[place.state] || null;
  let st = null;
  if (m) { try { st = await loadState(place.state); } catch (e) { st = null; } }
  renderResults(place, m, fed, st);
}

function renderChoose(matches) {
  setStatus("Did you mean one of these?");
  window.__chooseMatches = matches;
  document.getElementById("results").innerHTML =
    '<div class="choose">' + matches.map((m, i) =>
      `<button type="button" class="choose-btn" data-i="${i}">${esc(m.address)}</button>`).join("") + "</div>";
  document.querySelectorAll(".choose-btn").forEach((b) =>
    b.addEventListener("click", () => showPlace(Object.assign({ status: "ok" }, window.__chooseMatches[+b.dataset.i]))));
}

async function onSubmit(e) {
  e.preventDefault();
  const address = document.getElementById("addr").value.trim();
  if (!address) return;
  setStatus("Looking up your address…");
  clearResults();
  let json;
  try { json = await geocodeJSONP(address); }
  catch (err) { setStatus("The address lookup service isn’t responding. Please try again.", true); return; }
  const res = readCensus(json);
  if (res.status === "none") { setStatus("We couldn’t find that address. Add city, state, and ZIP, then try again. (U.S. addresses only.)", true); return; }
  if (res.status === "choose") { renderChoose(res.matches); return; }
  try { await showPlace(res); }
  catch (err) { setStatus("Something went wrong loading legislator data. Please try again.", true); }
}

/* ---------- chrome (hamburger + settings), mirrors states/index.html ------ */
const NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
  LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};
const DEFAULT_MENU_STATES = ["MD", "DE", "NJ", "PA"];
const BASEMAP_NAMES = ["Light", "Streets (Esri)", "Streets (OSM)", "Topographic (Esri)", "Topographic (USGS)", "Satellite"];
function getMenuStates() {
  try {
    const s = JSON.parse(localStorage.getItem("cm.menuStates"));
    if (Array.isArray(s) && s.length === 4 && s.every((a) => NAMES[a])) return s;
  } catch (e) { /* default */ }
  return DEFAULT_MENU_STATES.slice();
}
function geoDist(la1, lo1, la2, lo2) {
  const dlat = la1 - la2, dlon = (lo1 - lo2) * Math.cos(((la1 + la2) / 2) * Math.PI / 180);
  return dlat * dlat + dlon * dlon;
}
async function seedMenuStatesByLocation() {
  if (localStorage.getItem("cm.menuStates")) return;
  try {
    const [centroids, loc] = await Promise.all([
      fetch("/state-centroids.json").then((r) => r.json()),
      fetch("https://ipapi.co/json/").then((r) => r.json()),
    ]);
    if (loc.country_code !== "US" || loc.latitude == null) return;
    const near = Object.keys(centroids)
      .map((a) => [a, geoDist(loc.latitude, loc.longitude, centroids[a][0], centroids[a][1])])
      .sort((x, y) => x[1] - y[1]).slice(0, 4).map((x) => x[0]);
    if (near.length !== 4) return;
    localStorage.setItem("cm.menuStates", JSON.stringify(near));
    renderNavSub();
    document.querySelectorAll(".settings-state").forEach((sel, i) => { if (near[i]) sel.value = near[i]; });
  } catch (e) { /* keep defaults */ }
}
function renderNavSub() {
  const sub = document.querySelector(".nav-sub");
  if (!sub) return;
  sub.innerHTML = getMenuStates().map((a) =>
    `<a href="/states/${a.toLowerCase()}/" class="nav-item nav-state">${NAMES[a]}</a>`).join("") +
    '<a href="/states/" class="nav-item nav-all">All states &rarr;</a>';
}
const GEAR = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87a.49.49 0 0 0 .12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.39.3.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.03-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/></svg>';
function buildChrome() {
  const menuSel = getMenuStates();
  const savedBase = localStorage.getItem("cm.basemap") || "Light";
  const showPicker = localStorage.getItem("cm.showPicker") !== "0";
  const stateOptions = (sel) => Object.keys(NAMES).filter((a) => a !== "DC")
    .sort((a, b) => NAMES[a].localeCompare(NAMES[b]))
    .map((a) => `<option value="${a}"${a === sel ? " selected" : ""}>${NAMES[a]}</option>`).join("");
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
  const settings = document.createElement("div");
  settings.className = "settings";
  settings.innerHTML =
    '<button type="button" class="settings-btn" aria-haspopup="true" aria-expanded="false" aria-label="Settings" title="Settings">' + GEAR + '</button>' +
    '<div class="settings-panel" hidden>' +
      '<div class="settings-col"><div class="settings-label">States in menu</div>' +
        `<select class="settings-state">${stateOptions(menuSel[0])}</select>` +
        `<select class="settings-state">${stateOptions(menuSel[1])}</select>` +
        `<select class="settings-state">${stateOptions(menuSel[2])}</select>` +
        `<select class="settings-state">${stateOptions(menuSel[3])}</select>` +
      '</div>' +
      '<div class="settings-col"><div class="settings-label">Default basemap</div>' +
        BASEMAP_NAMES.map((n) => `<label class="settings-opt"><input type="radio" name="cm-base" value="${n}"${n === savedBase ? " checked" : ""}> ${n}</label>`).join("") +
        '<div class="settings-sep"></div>' +
        `<label class="settings-opt"><input type="checkbox" name="cm-picker"${showPicker ? " checked" : ""}> Show basemap picker</label>` +
      '</div>' +
    '</div>';
  const header = document.querySelector("header");
  header.insertBefore(nav, header.firstChild);
  header.appendChild(settings);
  const wire = (wrap, btnSel, popSel) => {
    const btn = wrap.querySelector(btnSel), pop = wrap.querySelector(popSel);
    const setOpen = (o) => { pop.hidden = !o; btn.setAttribute("aria-expanded", String(o)); };
    btn.addEventListener("click", (e) => { e.stopPropagation(); setOpen(pop.hidden); });
    pop.addEventListener("click", (e) => e.stopPropagation());
    document.addEventListener("click", () => setOpen(false));
    return setOpen;
  };
  wire(settings, ".settings-btn", ".settings-panel");
  const navOpen = wire(nav, ".nav-btn", ".nav-menu");
  let navTimer;
  nav.addEventListener("mouseenter", () => { clearTimeout(navTimer); navOpen(true); });
  nav.addEventListener("mouseleave", () => { navTimer = setTimeout(() => navOpen(false), 180); });
  const stateSels = settings.querySelectorAll(".settings-state");
  stateSels.forEach((sel) => sel.addEventListener("change", () => {
    localStorage.setItem("cm.menuStates", JSON.stringify(Array.from(stateSels).map((s) => s.value)));
    renderNavSub();
  }));
  settings.querySelectorAll('input[name="cm-base"]').forEach((r) =>
    r.addEventListener("change", () => localStorage.setItem("cm.basemap", r.value)));
  settings.querySelector('input[name="cm-picker"]').addEventListener("change", (e) =>
    localStorage.setItem("cm.showPicker", e.target.checked ? "1" : "0"));
  renderNavSub();
}

/* ---------- report-a-data-issue form (Formspree) ------------------------- */
// TODO: paste your Formspree endpoint here (https://formspree.io/f/xxxxxxx).
const FORMSPREE_ENDPOINT = "https://formspree.io/f/REPLACE_WITH_YOUR_FORM_ID";

function wireReport() {
  const modal = document.getElementById("report-modal");
  const form = document.getElementById("report-form");
  const status = document.getElementById("report-status");
  const open = () => {
    form.querySelector('[name="page"]').value = location.href;
    form.querySelector('[name="lookup_context"]').value = __lastPlace
      ? `state=${(__lastPlace.state || "").toUpperCase()} CD=${__lastPlace.cong || "?"} upper=${__lastPlace.upper || "?"} lower=${__lastPlace.lower || "?"} addr="${__lastPlace.address || ""}"`
      : "(no lookup run)";
    status.textContent = ""; status.className = "report-status";
    modal.hidden = false;
  };
  const close = () => { modal.hidden = true; };
  document.getElementById("report-open").addEventListener("click", (e) => { e.preventDefault(); open(); });
  document.getElementById("report-close").addEventListener("click", close);
  modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.hidden) close(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (FORMSPREE_ENDPOINT.indexOf("REPLACE_WITH") >= 0) {
      status.textContent = "Reporting isn’t set up yet — please email mroswell@gmail.com."; status.className = "report-status is-error"; return;
    }
    status.textContent = "Sending…"; status.className = "report-status";
    try {
      const r = await fetch(FORMSPREE_ENDPOINT, { method: "POST", headers: { Accept: "application/json" }, body: new FormData(form) });
      if (!r.ok) throw new Error("http " + r.status);
      form.reset();
      status.textContent = "Thanks — your report was sent."; status.className = "report-status is-ok";
    } catch (err) {
      status.textContent = "Couldn’t send. Please try again, or email mroswell@gmail.com."; status.className = "report-status is-error";
    }
  });
}

/* ---------- init ---------------------------------------------------------- */
buildChrome();
wireReport();
seedMenuStatesByLocation();
document.getElementById("lookup-form").addEventListener("submit", onSubmit);
// Optional shareable deep link: /lookup/?address=... auto-runs the search.
const _qAddr = new URLSearchParams(location.search).get("address");
if (_qAddr) { document.getElementById("addr").value = _qAddr; onSubmit({ preventDefault() {} }); }
