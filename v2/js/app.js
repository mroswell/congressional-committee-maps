/* Congressional Committee Maps — vanilla JS + Leaflet.
 *
 * Flow: pick a committee (or subcommittee) -> we color each member's seat
 * (House members by district, Senators by state) by party -> hover shows a
 * quick box, click shows full detail. Joint committees color both layers.
 *
 * All data is local (see data/ and scripts/build-data.mjs) — no third-party
 * API at runtime, which is what kept breaking the old versions.
 */

const COLORS = { D: "#1a56db", R: "#d32f2f", I: "#00b0a7", mixed: "#84207c" };

const state = {
  committees: [],
  membership: {},
  members: {},
  districtMembers: {}, // DISTRICT key ("IA4") -> [member]
  stateMembers: {}, // STATE abbrev ("WA") -> [member]
};

let map, districtLayer, stateLayer, info, chamberToggle;

/* ---------- styling helpers ---------------------------------------------- */

function partyColor(members) {
  const p = new Set(members.map((m) => m.party));
  const d = p.has("D"), r = p.has("R"), i = p.has("I");
  if ((d && r) || (d && i) || (r && i)) return COLORS.mixed;
  if (d) return COLORS.D;
  if (i) return COLORS.I;
  return COLORS.R;
}

const faintDistrict = { fillOpacity: 0, weight: 1, color: "#8d949d", opacity: 1 };
const faintState = { fillColor: "#fff", fillOpacity: 0.55, weight: 1, color: "#8d949d", opacity: 1 };

function coloredStyle(members) {
  return {
    fillColor: partyColor(members),
    fillOpacity: 0.72,
    weight: 1,
    color: "#fff",
    opacity: 1,
  };
}

function styleDistrict(feature) {
  const m = state.districtMembers[feature.properties.DISTRICT];
  return m ? coloredStyle(m) : faintDistrict;
}
function styleState(feature) {
  const m = state.stateMembers[feature.properties.STATE];
  return m ? coloredStyle(m) : faintState;
}

/* ---------- the main action: draw a committee ---------------------------- */

function membersFor(feature) {
  return feature.properties.DISTRICT
    ? state.districtMembers[feature.properties.DISTRICT]
    : state.stateMembers[feature.properties.STATE];
}

function drawCommittee(committeeId) {
  const roster = state.membership[committeeId] || [];

  // Reset the member buckets, then place each roster member on its seat.
  state.districtMembers = {};
  state.stateMembers = {};

  const resolved = []; // roster entries joined to full member records
  for (const entry of roster) {
    const m = state.members[entry.bioguide];
    if (!m) continue;
    const member = { ...m, rank: entry.rank, roleTitle: entry.title, side: entry.side };
    resolved.push(member);
    if (member.chamber === "house") {
      const key = member.state + member.district;
      (state.districtMembers[key] ||= []).push(member);
    } else {
      (state.stateMembers[member.state] ||= []).push(member);
    }
  }

  districtLayer.setStyle(styleDistrict);
  stateLayer.setStyle(styleState);

  // Auto-switch the visible chamber to the one this committee actually
  // populates (Senate-only -> states; House or Joint -> districts). The user
  // can still flip the toggle manually afterward.
  const hasDistricts = Object.keys(state.districtMembers).length > 0;
  const hasStates = Object.keys(state.stateMembers).length > 0;
  if (hasStates && !hasDistricts) showChamber("senate");
  else if (hasDistricts) showChamber("house");

  renderCommitteeList(committeeId, resolved);
}

/* ---------- sidebar rendering -------------------------------------------- */

function sortRoster(members) {
  // Leadership (has a title) first, then by seniority rank.
  return [...members].sort((a, b) => {
    if (!!a.roleTitle !== !!b.roleTitle) return a.roleTitle ? -1 : 1;
    return (a.rank ?? 99) - (b.rank ?? 99);
  });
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
  const sorted = sortRoster(members);
  const el = document.getElementById("committee-list");

  const items = sorted
    .map((m) => {
      const where = m.chamber === "house"
        ? `${m.state}-${m.district || "AL"}`
        : m.state;
      const title = m.roleTitle ? ` · <span class="title-tag">${m.roleTitle}</span>` : "";
      return `<li><button data-bioguide="${m.bioguide}">
        <span class="dot ${m.party}"></span>${m.full} (${m.party}-${where})${title}
      </button></li>`;
    })
    .join("");

  el.innerHTML = `
    <h2>${url ? `<a href="${url}" target="_blank" rel="noopener">${name}</a>` : name}</h2>
    <p class="cx-url">${sorted.length} members</p>
    <ul>${items}</ul>`;

  el.querySelectorAll("button[data-bioguide]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = members.find((x) => x.bioguide === btn.dataset.bioguide);
      renderDetail([m]);
    });
  });
}

function renderDetail(members) {
  const el = document.getElementById("member-detail");
  if (!members || !members.length) {
    el.innerHTML = `<p class="hint">Hover a colored area for a quick look, or click for full detail.</p>`;
    return;
  }
  el.innerHTML = members.map(detailCard).join("");
}

function detailCard(m) {
  const where = m.chamber === "house"
    ? `U.S. Representative · ${m.state}-${m.district || "At-Large"}`
    : `U.S. Senator · ${m.state}`;
  const role = m.roleTitle ? ` · ${m.roleTitle}` : "";

  const links = [];
  if (m.url) links.push(`<a href="${m.url}" target="_blank" rel="noopener">Website</a>`);
  if (m.contact_form) links.push(`<a href="${m.contact_form}" target="_blank" rel="noopener">Contact</a>`);
  if (m.twitter) links.push(`<a href="https://twitter.com/${m.twitter}" target="_blank" rel="noopener">X/Twitter</a>`);
  if (m.facebook) links.push(`<a href="https://facebook.com/${m.facebook}" target="_blank" rel="noopener">Facebook</a>`);
  if (m.youtube) links.push(`<a href="https://youtube.com/${m.youtube}" target="_blank" rel="noopener">YouTube</a>`);
  if (m.instagram) links.push(`<a href="https://instagram.com/${m.instagram}" target="_blank" rel="noopener">Instagram</a>`);
  if (m.opensecrets) links.push(`<a href="https://www.opensecrets.org/members-of-congress/summary?cid=${m.opensecrets}" target="_blank" rel="noopener">OpenSecrets</a>`);

  const rows = [];
  if (m.office) rows.push(`<div>${m.office}</div>`);
  if (m.phone) rows.push(`<div>${m.phone}</div>`);

  return `
    <div class="detail-card">
      <p class="detail-name"><span class="party-pill ${m.party}">${m.party}</span> ${m.full}</p>
      <p class="detail-sub">${where}${role}</p>
      ${rows.length ? `<div class="detail-rows">${rows.join("")}</div>` : ""}
      ${links.length ? `<div class="detail-links">${links.join("")}</div>` : ""}
    </div>`;
}

/* ---------- map interaction ---------------------------------------------- */

function onEachFeature(feature, layer) {
  layer.on({
    mouseover: (e) => {
      const members = membersFor(feature);
      if (!members) return;
      e.target.setStyle({ weight: 2.5, color: "#444" });
      e.target.bringToFront();
      info.update(members);
    },
    mouseout: (e) => {
      const base = feature.properties.DISTRICT ? styleDistrict : styleState;
      e.target.setStyle(base(feature));
      info.update();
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
    this._div.innerHTML = members
      .map((m) => {
        const where = m.chamber === "house"
          ? `${m.state}-${m.district || "AL"}`
          : m.state;
        const role = m.roleTitle ? `, ${m.roleTitle}` : "";
        return `<div><span class="nm">${m.full}</span> (${m.party}-${where})${role}</div>`;
      })
      .join("");
  };
  return ctl;
}

/* ---------- dropdowns ----------------------------------------------------- */

// Fill each chamber's dropdown menu (#menu-house|senate|joint) with its
// committees, as <li><a data-committee="ID">name</a>. Behavior (open/close,
// selection) is wired in init.
function buildChamberMenus() {
  for (const type of ["house", "senate", "joint"]) {
    const menu = document.getElementById(`menu-${type}`);
    menu.innerHTML = "";
    for (const c of state.committees.filter((c) => c.type === type)) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = "#";
      a.dataset.committee = c.id;
      a.textContent = c.name;
      li.appendChild(a);
      menu.appendChild(li);
    }
  }
}

const CHAMBERS = ["house", "senate", "joint"];

function closeMenus() {
  for (const type of CHAMBERS) {
    document.getElementById(`menu-${type}`).hidden = true;
    document.getElementById(`btn-${type}`).setAttribute("aria-expanded", "false");
  }
}

// Toggle one chamber's menu; opening it closes the others.
function openMenu(type) {
  const menu = document.getElementById(`menu-${type}`);
  const wasOpen = !menu.hidden;
  closeMenus();
  if (!wasOpen) {
    menu.hidden = false;
    document.getElementById(`btn-${type}`).setAttribute("aria-expanded", "true");
  }
}

// Wire the chamber buttons: click toggles their menu; a menu item selects a
// committee; outside-click and Esc close any open menu.
function wireChamberMenus() {
  for (const type of CHAMBERS) {
    document.getElementById(`btn-${type}`).addEventListener("click", (e) => {
      e.stopPropagation();
      openMenu(type);
    });
    document.getElementById(`menu-${type}`).addEventListener("click", (e) => {
      const a = e.target.closest("a[data-committee]");
      if (!a) return;
      e.preventDefault();
      const id = a.dataset.committee;
      renderDetail(null);
      populateSubcommitteeSelect(id);
      drawCommittee(id);
      closeMenus();
    });
  }
  document.addEventListener("click", closeMenus);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenus();
  });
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

// The district geometry ships as TopoJSON (compact — shared borders stored
// once). Decode it to a GeoJSON FeatureCollection that L.geoJSON can draw.
async function fetchDistrictsTopo() {
  const topo = await fetch("data/districts.topo.json").then((r) => r.json());
  const obj = topo.objects[Object.keys(topo.objects)[0]];
  return topojson.feature(topo, obj);
}

// Show one chamber's base map at a time: House = district polygons, Senate =
// state polygons. Keeps the map legible (no stacked layers) and lets the user
// flip views directly, while committee selection also drives it automatically.
function showChamber(chamber) {
  state.chamber = chamber;
  const [on, off] =
    chamber === "senate" ? [stateLayer, districtLayer] : [districtLayer, stateLayer];
  if (map.hasLayer(off)) map.removeLayer(off);
  if (!map.hasLayer(on)) on.addTo(map);
  on.bringToFront();
  if (chamberToggle) chamberToggle.sync(chamber);
}

// Upper-left House/Senate toggle.
function addChamberToggle() {
  const ctl = L.control({ position: "topleft" });
  ctl.onAdd = () => {
    const div = L.DomUtil.create("div", "chamber-toggle");
    div.innerHTML = `
      <button type="button" data-chamber="house">House</button>
      <button type="button" data-chamber="senate">Senate</button>`;
    L.DomEvent.disableClickPropagation(div);
    div.querySelectorAll("button").forEach((b) =>
      b.addEventListener("click", () => showChamber(b.dataset.chamber))
    );
    ctl._buttons = div.querySelectorAll("button");
    return div;
  };
  ctl.sync = (chamber) => {
    (ctl._buttons || []).forEach((b) =>
      b.classList.toggle("active", b.dataset.chamber === chamber)
    );
  };
  ctl.addTo(map);
  return ctl;
}

async function init() {
  const base = "data/";
  const [committees, membership, members, districts, states] = await Promise.all([
    fetch(base + "committees.json").then((r) => r.json()),
    fetch(base + "membership.json").then((r) => r.json()),
    fetch(base + "members.json").then((r) => r.json()),
    fetchDistrictsTopo(), // district geometry (TopoJSON, ~1.1 MB gzipped)
    fetch(base + "states.geojson").then((r) => r.json()),
  ]);
  state.committees = committees;
  state.membership = membership;
  state.members = members;

  map = L.map("map", {
    minZoom: 3,
    maxZoom: 10,
    attributionControl: false,
  }).setView([39.5, -98.5], 4);
  // No basemap: the state/district polygons are the content and cover the whole
  // country, so we skip tiles entirely — faster, and no third-party key needed.

  stateLayer = L.geoJSON(states, { style: faintState, onEachFeature });
  districtLayer = L.geoJSON(districts, { style: faintDistrict, onEachFeature });
  chamberToggle = addChamberToggle();
  showChamber("house"); // House districts are the default view

  info = buildInfoControl();
  info.addTo(map);

  buildChamberMenus();
  wireChamberMenus();

  document.getElementById("subcommittee-select").addEventListener("change", (e) => {
    const subId = e.target.value;
    const committeeId = document.getElementById("committee-select").value;
    renderDetail(null);
    drawCommittee(subId || committeeId);
  });
}

init();
