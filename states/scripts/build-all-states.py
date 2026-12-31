#!/usr/bin/env python3
"""build-all-states.py — unattended batch build of single-member states.

For each state: build data -> build geometry -> check that every member's
district has a matching polygon (the gate) -> if clean, write index.html from
the shared template and commit locally; else flag for review. Nothing is
pushed. Writes a morning report to states/BATCH-REPORT.md. Resumable: states
whose index.html already exists are skipped.

  python3 scripts/build-all-states.py
"""
import json, os, re, subprocess, sys, traceback

HERE = os.path.dirname(os.path.abspath(__file__))        # states/scripts
STATES_DIR = os.path.normpath(os.path.join(HERE, ".."))  # states/
REPO = os.path.normpath(os.path.join(STATES_DIR, ".."))
TEMPLATE = os.path.join(STATES_DIR, "shared", "index.template.html")
INDEX = os.path.join(STATES_DIR, "index.html")
REPORT = os.path.join(STATES_DIR, "BATCH-REPORT.md")

# abbr -> (fips, name, lowerTitle or None for default "State Representative")
# Alaska and Hawaii are excluded: non-contiguous geography breaks the generic
# bounds-fit (AK's Aleutians cross the antimeridian; HI's island chain spans a
# huge, mostly-empty frame), and AK uses letter-coded Senate districts. They
# need custom fit/geometry handling and will be built by hand later.
EXCLUDED = ["Alaska (AK)", "Hawaii (HI)"]
STATES = {
    'al': ('01', 'Alabama', None), 'ar': ('05', 'Arkansas', None),
    'ca': ('06', 'California', 'Assemblymember'), 'co': ('08', 'Colorado', None), 'ct': ('09', 'Connecticut', None),
    'fl': ('12', 'Florida', None), 'ga': ('13', 'Georgia', None),
    'il': ('17', 'Illinois', None), 'in': ('18', 'Indiana', None), 'ia': ('19', 'Iowa', None),
    'ks': ('20', 'Kansas', None), 'ky': ('21', 'Kentucky', None), 'la': ('22', 'Louisiana', None),
    'me': ('23', 'Maine', None), 'ma': ('25', 'Massachusetts', None), 'mi': ('26', 'Michigan', None),
    'mn': ('27', 'Minnesota', None), 'ms': ('28', 'Mississippi', None), 'mo': ('29', 'Missouri', None),
    'mt': ('30', 'Montana', None), 'nv': ('32', 'Nevada', 'Assemblymember'), 'nm': ('35', 'New Mexico', None),
    'ny': ('36', 'New York', 'Assemblymember'), 'nc': ('37', 'North Carolina', None), 'oh': ('39', 'Ohio', None),
    'ok': ('40', 'Oklahoma', None), 'or': ('41', 'Oregon', None), 'ri': ('44', 'Rhode Island', None),
    'sc': ('45', 'South Carolina', None), 'tn': ('47', 'Tennessee', None), 'tx': ('48', 'Texas', None),
    'ut': ('49', 'Utah', None), 'wi': ('55', 'Wisconsin', 'State Representative'), 'wy': ('56', 'Wyoming', None),
    # Tier A: multi-member House (2 per district). The deepening handles 2; the
    # alignment gate catches any district-key mismatch (e.g. ID seat A/B, SD/ND
    # subdistricts).
    'az': ('04', 'Arizona', None), 'id': ('16', 'Idaho', None),
    'nj': ('34', 'New Jersey', 'Assemblymember'), 'nd': ('38', 'North Dakota', None),
    'sd': ('46', 'South Dakota', None), 'wa': ('53', 'Washington', None),
}

results = []  # (abbr, status, detail)


def run(cmd, **kw):
    return subprocess.run(cmd, cwd=STATES_DIR, capture_output=True, text=True, **kw)


def topo_keys(path):
    t = json.load(open(path))
    obj = t["objects"][list(t["objects"].keys())[0]]
    return set(g["properties"]["DISTRICT"] for g in obj["geometries"])


def member_keys(members, abbr, chamber):
    return set(abbr.upper() + m["district"] for m in members.values() if m["chamber"] == chamber)


def write_index(abbr, name, lower_title):
    cfg = {"name": name}
    if lower_title:
        cfg["lowerTitle"] = lower_title
    html = open(TEMPLATE).read().replace("__NAME__", name).replace("__CONFIG__", json.dumps(cfg))
    open(os.path.join(STATES_DIR, abbr, "index.html"), "w").write(html)


def git(*args):
    subprocess.run(["git", *args], cwd=REPO, capture_output=True, text=True)


def update_manifest(success_abbrs):
    """Merge successful states into the AVAILABLE manifest in states/index.html."""
    txt = open(INDEX).read()
    m = re.search(r"const AVAILABLE = \{([^}]*)\};", txt)
    pairs = dict(re.findall(r'([A-Z]{2}):\s*"([^"]+)"', m.group(1)))
    for a in success_abbrs:
        pairs[a.upper()] = STATES[a][1]
    ordered = sorted(pairs.items(), key=lambda kv: kv[1])  # by name
    body = ", ".join(f'{k}: "{v}"' for k, v in ordered)
    txt = txt[:m.start()] + f"const AVAILABLE = {{ {body} }};" + txt[m.end():]
    open(INDEX, "w").write(txt)


def report():
    ok = [r for r in results if r[1] == "OK"]
    flag = [r for r in results if r[1] == "FLAG"]
    err = [r for r in results if r[1] == "ERROR"]
    lines = ["# Overnight batch build report", "",
             f"Built **{len(ok)}** states, flagged **{len(flag)}**, errored **{len(err)}**. "
             "All local, nothing pushed.", "",
             "## Built OK", ""]
    for a, _, d in ok:
        lines.append(f"- **{STATES[a][1]}** ({a.upper()}) — {d}")
    lines += ["", "## Flagged for review", ""]
    for a, _, d in flag:
        lines.append(f"- **{STATES[a][1]}** ({a.upper()}) — {d}")
    lines += ["", "## Errors", ""]
    for a, _, d in err:
        lines.append(f"- **{STATES[a][1]}** ({a.upper()}) — {d}")
    lines += ["", "## Excluded (manual follow-up)", ""]
    for e in EXCLUDED:
        lines.append(f"- {e} — non-contiguous geography, needs custom map fit.")
    open(REPORT, "w").write("\n".join(lines) + "\n")


abbr = None
for abbr, (fips, name, lower) in STATES.items():
    sdir = os.path.join(STATES_DIR, abbr)
    if os.path.exists(os.path.join(sdir, "index.html")):
        results.append((abbr, "OK", "already built (skipped)"))
        continue
    try:
        print(f"=== {abbr.upper()} {name} ===", flush=True)
        d = run([sys.executable, os.path.join(HERE, "build-state-data.py"), abbr])
        if d.returncode != 0:
            raise RuntimeError("data build failed: " + (d.stderr.strip()[-300:] or "?"))
        counts = d.stdout.strip()
        g = run(["node", os.path.join(HERE, "build-state-geo.mjs"), abbr, fips])
        if g.returncode != 0:
            raise RuntimeError("geo build failed: " + (g.stderr.strip()[-300:] or "?"))

        members = json.load(open(os.path.join(sdir, "data", "members.json")))
        gh = topo_keys(os.path.join(sdir, "data", "districts.topo.json"))
        gs = topo_keys(os.path.join(sdir, "data", "districts-senate.topo.json"))
        hk = member_keys(members, abbr, "house")
        sk = member_keys(members, abbr, "senate")
        h_missing = sorted(hk - gh)
        s_missing = sorted(sk - gs)
        h_vacant = len(gh - hk)
        s_vacant = len(gs - sk)

        if h_missing or s_missing:
            detail = (f"{len(h_missing)} house + {len(s_missing)} senate member-districts "
                      f"have no matching polygon (e.g. {(h_missing + s_missing)[:4]}). "
                      "Likely named/non-numeric districts — needs a crosswalk.")
            results.append((abbr, "FLAG", detail))
            print("  FLAG:", detail, flush=True)
            continue

        open(os.path.join(sdir, "data", ".gitignore"), "w").write(f"_openstates-{abbr}/\n")
        write_index(abbr, name, lower)
        git("add", f"states/{abbr}")
        git("commit", "-q", "-m", f"feat(states): {name} committee maps (batch build)\n\n{counts}")
        vac = (f", vacant: {h_vacant}H/{s_vacant}S" if (h_vacant or s_vacant) else "")
        detail = f"{counts.split(':',1)[1].strip()}{vac}"
        results.append((abbr, "OK", detail))
        print("  OK:", detail, flush=True)
    except Exception as e:
        results.append((abbr, "ERROR", str(e)[:300]))
        print("  ERROR:", e, flush=True)
        traceback.print_exc()
    report()  # rewrite after each state so partial progress survives a crash

# Finalize: manifest + report commit
success = [a for a, s, _ in results if s == "OK"]
if success:
    update_manifest(success)
report()
git("add", "states/index.html", "states/BATCH-REPORT.md")
git("commit", "-q", "-m", f"feat(states): batch build — {len(success)} states added to index + report")
print(f"\nDONE. OK={len(success)} "
      f"FLAG={sum(1 for _,s,_ in results if s=='FLAG')} "
      f"ERROR={sum(1 for _,s,_ in results if s=='ERROR')}", flush=True)
