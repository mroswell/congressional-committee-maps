# Legislator photos in the detail card (design)

**Date:** 2026-12-29
**Status:** Approved — small change

## Intent / why

Show each legislator's official headshot in the member detail card so the map
feels personal and members are recognizable. The photos exist for every member,
keyed by the same `bioguide` id our member data already uses (the `unitedstates`
project).

## Goals

- When a member's detail card renders (on click), show their headshot (225×275)
  at the top of the card, beside the name/role.
- **Hotlink primary, local backup, auto-fallback:** `<img src>` points at the
  hotlinked image (the working `unitedstates/images` GitHub mirror). On load
  error it falls back to a committed local copy `data/photos/<bioguide>.jpg`; if
  that is missing too, a plain gray silhouette placeholder shows.
- A build script `scripts/build-photos.mjs` downloads all current members'
  headshots into `data/photos/` as the committed backups.

## Non-goals / anti-goals

- No photos in the roster list or the hover box — detail card only.
- No photos for non-current members; no framework; no change to the data join.

## Constraints

- Vanilla JS + Leaflet, no build step for the *site*. `build-photos.mjs` is a
  dev/build script run on demand, like `build-data.mjs`.
- Honor the project's "self-contained" principle: the hotlink is a convenience,
  the committed backups are the resilience (the old site died from runtime deps).

## Approaches considered

- **A — hotlink + committed local backup + silhouette (chosen).** Best of both:
  light pages (hotlinked), but resilient (local copies auto-serve if the host
  dies). Matches her "hotlink is fine, but keep backups."
- **B — hotlink only.** Rejected: no resilience; she explicitly wants backups.
- **C — vendor only (local `src`).** Rejected: heavier page/repo with no upside
  over A; she's fine hotlinking as the default.

## Decisions (with Margie)

- Size 225×275 (sharp enough for a card, light to hotlink).
- Photo at the top-left of the detail card.
- Fallback cascade: hotlink → `data/photos/<bioguide>.jpg` → silhouette.

## Left to the builder

- Exact card layout and rendered photo size (~96–110px wide).
- Silhouette placeholder asset (inline SVG data-URI is fine).
- `build-photos.mjs` politeness (sequential/throttled downloads; skip existing;
  report members with no available photo).
- Hotlink base URL (the reachable `raw.githubusercontent.com/unitedstates/images/gh-pages/congress/225x275/`).
