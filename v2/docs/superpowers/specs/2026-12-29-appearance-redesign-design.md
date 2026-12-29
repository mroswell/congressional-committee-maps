# CommitteeMaps v2 — Appearance redesign (Foundation-style chrome)

**Date:** 2026-12-29
**Status:** Proposed — awaiting approval

## Intent / why

Margie liked the look and feel of her original 2012 site, which was built on the
Zurb Foundation framework. The current v2 chrome is plainer, and the rebuild
collapsed the old chamber picker into a single grouped dropdown, which felt like
a regression to her. This project restores the old site's *feel* — teal chamber
"dropdown buttons," a light tiled basemap, and a roster-as-links sidebar — on the
modern vanilla-JS / Leaflet v2, **without** reintroducing Foundation or jQuery.

## Goals

- Three solid-**teal buttons** — "House Committees »", "Senate Committees »",
  "Joint Committees »" — each opening an **attached dropdown** (connected to the
  button by a triangle nub, white panel, `#ccc` border) listing that chamber's
  committees. Reproduces the Foundation `f-dropdown` look in plain CSS.
- Selecting a committee colors the map and auto-shows the right chamber
  (districts for House, states for Senate, both for Joint) — chamber follows the
  committee, as both the old and current code already do underneath.
- A **subcommittee dropdown appears below the pills**, only when the selected
  committee has subcommittees; it eases in and nudges the map down.
- A **light tiled basemap** (CartoDB Positron) under the colored districts/states.
- **Sidebar**: selected committee name with a subtle 🔗 link to the committee's
  official page; roster rendered as **blue member links** with roles in gray.

## Non-goals / anti-goals

- **No framework** — do not reintroduce Foundation, jQuery, Handlebars, or a
  build step. Reproduce the look in plain CSS/JS. (Reintroducing them would be a
  failure even if it looked identical.)
- **Not** the map hover interaction — "hover a district shows the full box, click
  pins it open" is the agreed next project, not this one.
- No changes to the data pipeline, geometry, or TopoJSON work.

## Constraints

- Vanilla JS + Leaflet 1.9, no build step.
- Dropdowns must be click/keyboard accessible: close on outside click and Esc.
- Must stay legible on a low-contrast monitor (Margie's earlier note).

## Approaches considered

- **A — Pills-as-dropdown-menus (chosen).** Each teal button opens its chamber's
  committee menu; this *replaces* both the current single grouped `<select>` and
  the House/Senate map toggle built earlier. Faithful to 2012, least clutter.
- **B — Keep the grouped `<select>`, add teal pills as a chamber view-toggle.**
  Rejected: two controls both expressing chamber (redundant), not what she
  remembered, more UI.
- **C — Native `<select>` styled teal.** Rejected: a native select can't carry
  the attached-nub menu look, so it loses the Foundation feel entirely.

## Decisions made (with Margie)

- Buttons solid teal, labels keep "… Committees »"; current selection shows in
  the **sidebar**, pills keep their labels (her A choice).
- Attached dropdown + nub, white panel, `#ccc` border — geometry lifted from the
  old `foundation.css` (`:before`/`:after` triangles at `top:-12/-14px`).
- Subcommittee sits **below the pills**, appears only when subcommittees exist,
  eases in; the small downward map shift is acceptable and signals "more to pick."
- Basemap: **CartoDB Positron** (my call; the old CloudMade tiles are dead).
- Sidebar: roster-as-links + 🔗 committee-page icon.

## Left to the builder

- Exact teal shade to match the old screenshot; nub pixel position; dropdown
  panel width; max-height + scroll for long lists (Senate has ~21 committees).
- Whether unselected districts keep a faint outline over the basemap for context
  (default: yes, subtle).
- Narrow/mobile layout: pills wrap; dropdown max-width; sidebar stacks under map.
- Icon choice for the committee-page link (emoji 🔗 vs a small inline SVG).
