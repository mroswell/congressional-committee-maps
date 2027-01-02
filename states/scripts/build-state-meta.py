#!/usr/bin/env python3
"""build-state-meta.py — emit data/state-meta.json for the legislator lookup.

Reads each built state's window.STATE_CONFIG (the canonical per-state titles,
e.g. MD "Delegate", CA "Assemblymember", NE unicameral) from states/<abbr>/
index.html and writes a compact map the /lookup/ page can read without loading
any state's full map app:

  { "md": {"name":"Maryland","lowerTitle":"Delegate","upperTitle":"State Senator",
           "unicameral": false}, ... }

Defaults: lowerTitle -> "State Representative", upperTitle -> "State Senator".
"""
import glob, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))              # states/scripts
STATES_DIR = os.path.normpath(os.path.join(HERE, ".."))        # states
REPO = os.path.normpath(os.path.join(STATES_DIR, ".."))        # repo root
OUT = os.path.join(REPO, "data", "state-meta.json")

CONFIG_RE = re.compile(r"window\.STATE_CONFIG\s*=\s*(\{.*?\})\s*;", re.S)

meta = {}
for path in sorted(glob.glob(os.path.join(STATES_DIR, "*", "index.html"))):
    abbr = os.path.basename(os.path.dirname(path))
    if len(abbr) != 2:
        continue
    m = CONFIG_RE.search(open(path).read())
    if not m:
        continue
    cfg = json.loads(m.group(1))
    meta[abbr] = {
        "name": cfg["name"],
        "lowerTitle": cfg.get("lowerTitle", "State Representative"),
        "upperTitle": cfg.get("upperTitle", "State Senator"),
        "unicameral": bool(cfg.get("unicameral", False)),
    }

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(meta, open(OUT, "w"), indent=0, sort_keys=True)
open(OUT, "a").write("\n")
print(f"wrote {OUT} ({len(meta)} states)")
