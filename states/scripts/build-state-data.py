#!/usr/bin/env python3
"""build-state-data.py <abbr> — OpenStates YAML -> app JSON for any state.

Generalized version of the per-state builders. Writes
states/<abbr>/data/{committees,members,membership}.json. Resolves each person's
CURRENT role by today's date (states mid-transition after an election carry
both outgoing and incoming terms). District is kept as the raw OpenStates
string. Pass --refresh to re-pull the source YAML.

  python3 scripts/build-state-data.py md [--refresh]
"""
import datetime, glob, json, os, re, shutil, subprocess, sys, tempfile
import yaml

TODAY = datetime.date.today()
STATE = (sys.argv[1] if len(sys.argv) > 1 else "").lower()
ABBR = STATE.upper()
if not STATE:
    sys.exit("usage: build-state-data.py <abbr> [--refresh]")

# States whose lower-house district codes carry a SEAT letter (A/B) rather than
# a real sub-district: both seats share one geographic district, so strip the
# letter to match the single Census polygon. (Idaho: 10A/10B -> 10. Contrast
# South/North Dakota, where A/B are genuine single-member sub-districts.)
STRIP_SEAT_LETTER = {"id"}

# States whose districts are NAMED, not numbered (MA: "10th Bristol", "First
# Essex and Middlesex"; VT: "Addison-1", "Chittenden Southeast"). The Census
# file names them too but differently (suffixes like "State House District",
# "South East" vs "Southeast"), so we match on a canonical form (filler words
# dropped, then only alphanumerics kept) and keep the original name for display.
# The same canon() runs in build-state-geo.
NAMED = {"ma", "vt", "nh"}


def canon(name):
    n = name.lower()
    n = re.sub(r"\b(district|and|state|house|senate|senatorial|representative|floterial)\b", " ", n)
    n = re.sub(r"\b0+(\d)", r"\1", n)     # strip zero-padding: "08" -> "8"
    return re.sub(r"[^a-z0-9]+", "", n)   # keep only alphanumerics (ignore spacing/punct)

HERE = os.path.dirname(os.path.abspath(__file__))          # states/scripts
DATA = os.path.normpath(os.path.join(HERE, "..", STATE, "data"))
SRC = os.path.join(DATA, "_openstates-" + STATE)

PARTY = {"Republican": "R", "Democratic": "D", "Democrat": "D", "Independent": "I"}
# Nebraska is unicameral ("legislature"); map it to "house" so it rides the
# app's House-default layer (fit + default view). The geo build reads NE's SLDU
# file but writes it as the house topo to match.
CHAMBER = {"lower": "house", "upper": "senate", "legislature": "house"}


def ensure_source(refresh=False):
    if refresh:
        shutil.rmtree(SRC, ignore_errors=True)
    if os.path.isdir(os.path.join(SRC, "legislature")):
        return
    tmp = tempfile.mkdtemp()
    subprocess.run(["git", "clone", "--depth", "1", "--filter=blob:none", "--sparse",
                    "https://github.com/openstates/people", tmp], check=True)
    subprocess.run(["git", "-C", tmp, "sparse-checkout", "set",
                    f"data/{STATE}/legislature", f"data/{STATE}/committees"], check=True)
    os.makedirs(SRC, exist_ok=True)
    for sub in ("legislature", "committees"):
        src = os.path.join(tmp, f"data/{STATE}", sub)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(SRC, sub), dirs_exist_ok=True)
    shutil.rmtree(tmp, ignore_errors=True)


def _date(v):
    if not v:
        return None
    if isinstance(v, datetime.date):
        return v
    try:
        return datetime.date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def current_role(roles):
    legi = [r for r in roles if r.get("type") in ("lower", "upper", "legislature")]
    if not legi:
        return None

    def active(r):
        sd, ed = _date(r.get("start_date")), _date(r.get("end_date"))
        if sd and sd > TODAY:
            return False
        if ed and ed <= TODAY:
            return False
        return True

    pool = [r for r in legi if active(r)] or \
           [r for r in legi if not r.get("end_date")] or legi
    pool.sort(key=lambda r: str(r.get("start_date", "")), reverse=True)
    return pool[0]


def role_title(role):
    r = (role or "").lower()
    if "chair" in r and "vice" not in r and "ranking" not in r:
        return "Chair"
    if "vice" in r:
        return "Vice Chair"
    if "ranking" in r:
        return "Ranking Member"
    return ""


def build_members():
    members = {}
    for f in glob.glob(os.path.join(SRC, "legislature", "*.yml")):
        with open(f) as fh:
            p = yaml.safe_load(fh)
        role = current_role(p.get("roles", []) or [])
        if not role:
            continue
        party_name = (p.get("party") or [{}])[0].get("name", "")
        offices = p.get("offices", []) or []
        cap = next((o for o in offices if o.get("classification") == "capitol"),
                   offices[0] if offices else {})
        links = p.get("links", []) or []
        all_urls = [s.get("url", "") for s in links + (p.get("sources") or [])]
        find = lambda host: next((u for u in all_urls if host in u), "")
        chamber = CHAMBER.get(role.get("type"), "")
        district = str(role.get("district", ""))
        district_name = ""  # display override for named-district states
        if STATE in STRIP_SEAT_LETTER and chamber == "house":
            district = re.sub(r"[A-Za-z]+$", "", district)
        if STATE in NAMED:
            district_name = district   # keep the readable name for display
            district = canon(district)  # canonical key matches the geometry
        members[p["id"]] = {
            "bioguide": p["id"],
            "first": p.get("given_name", ""),
            "last": p.get("family_name", ""),
            "full": p.get("name", ""),
            "party": PARTY.get(party_name, party_name[:1].upper() if party_name else ""),
            "state": ABBR,
            "district": district,
            "districtName": district_name,
            "chamber": chamber,
            "image": p.get("image", ""),
            "office": cap.get("address", ""),
            "phone": cap.get("voice", ""),
            "email": p.get("email", ""),
            "url": links[0]["url"] if links else "",
            "ballotpedia": find("ballotpedia.org"),
            "votesmart": find("votesmart.org"),
            "wikipedia": find("wikipedia.org"),
        }
    return members


def build_committees(members):
    committees, membership = [], {}
    for f in glob.glob(os.path.join(SRC, "committees", "*.yml")):
        with open(f) as fh:
            c = yaml.safe_load(fh)
        resolved = [m for m in (c.get("members") or []) if m.get("person_id") in members]
        counts = {}
        for m in resolved:
            pty = members[m["person_id"]]["party"]
            counts[pty] = counts.get(pty, 0) + 1
        majority = max(counts, key=counts.get) if counts else None
        entries = []
        for m in resolved:
            pid = m["person_id"]
            role = (m.get("role") or "member")
            entries.append({
                "bioguide": pid, "role": role, "roleTitle": role_title(role),
                "side": "majority" if members[pid]["party"] == majority else "minority",
            })
        ctype = {"lower": "house", "upper": "senate", "legislature": "house"}.get(c.get("chamber"), "joint")
        links = c.get("links", []) or []
        committees.append({
            "id": c["id"], "name": c.get("name", ""), "type": ctype,
            "url": links[0]["url"] if links else "", "subcommittees": [],
        })
        membership[c["id"]] = entries
    committees.sort(key=lambda c: c["name"])
    return committees, membership


def main():
    os.makedirs(DATA, exist_ok=True)
    ensure_source(refresh="--refresh" in sys.argv)
    members = build_members()
    committees, membership = build_committees(members)
    for name, obj in (("members", members), ("committees", committees), ("membership", membership)):
        with open(os.path.join(DATA, name + ".json"), "w") as fh:
            json.dump(obj, fh)
    by = lambda t: sum(1 for c in committees if c["type"] == t)
    h = sum(1 for m in members.values() if m["chamber"] == "house")
    s = sum(1 for m in members.values() if m["chamber"] == "senate")
    print(f"{ABBR}: members {len(members)} (house {h}, senate {s}) | "
          f"committees {len(committees)} (house {by('house')}, senate {by('senate')}, joint {by('joint')})")


if __name__ == "__main__":
    main()
