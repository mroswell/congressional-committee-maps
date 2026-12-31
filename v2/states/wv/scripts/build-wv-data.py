#!/usr/bin/env python3
"""build-wv-data.py — join vendored OpenStates WV YAML into the app's JSON.

Produces data/{committees,members,membership}.json in the same shapes the v2
app reads, keyed by OpenStates ocd-person id (reused as "bioguide") and with a
DISTRICT key of "WV"+<house district>. Re-run to refresh after OpenStates
updates; pass --refresh to re-pull the source YAML first.

  python3 scripts/build-wv-data.py [--refresh]

Prereqs: python3 + PyYAML, git (for the source fetch).
"""
import glob, json, os, shutil, subprocess, sys, tempfile
import yaml

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.normpath(os.path.join(HERE, "..", "data"))
SRC = os.path.join(DATA, "_openstates-wv")

PARTY = {"Republican": "R", "Democratic": "D", "Democrat": "D", "Independent": "I"}
CHAMBER = {"lower": "house", "upper": "senate"}


def ensure_source(refresh=False):
    if refresh:
        shutil.rmtree(SRC, ignore_errors=True)
    if os.path.isdir(os.path.join(SRC, "legislature")):
        return
    tmp = tempfile.mkdtemp()
    subprocess.run(["git", "clone", "--depth", "1", "--filter=blob:none", "--sparse",
                    "https://github.com/openstates/people", tmp], check=True)
    subprocess.run(["git", "-C", tmp, "sparse-checkout", "set",
                    "data/wv/legislature", "data/wv/committees"], check=True)
    os.makedirs(SRC, exist_ok=True)
    for sub in ("legislature", "committees"):
        shutil.copytree(os.path.join(tmp, "data/wv", sub), os.path.join(SRC, sub), dirs_exist_ok=True)
    shutil.rmtree(tmp, ignore_errors=True)


def current_role(roles):
    legi = [r for r in roles if r.get("type") in ("lower", "upper")]
    if not legi:
        return None
    no_end = [r for r in legi if not r.get("end_date")]
    pool = no_end or legi
    pool.sort(key=lambda r: r.get("start_date", ""), reverse=True)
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
        # Profile/finance links live in sources+links; pull the useful ones.
        all_urls = [s.get("url", "") for s in links + (p.get("sources") or [])]
        find = lambda host: next((u for u in all_urls if host in u), "")
        members[p["id"]] = {
            "bioguide": p["id"],
            "first": p.get("given_name", ""),
            "last": p.get("family_name", ""),
            "full": p.get("name", ""),
            "party": PARTY.get(party_name, party_name[:1].upper() if party_name else ""),
            "state": "WV",
            "district": str(role.get("district", "")),
            "chamber": CHAMBER.get(role.get("type"), ""),
            "image": p.get("image", ""),
            "office": cap.get("address", ""),
            "phone": cap.get("voice", ""),
            "email": p.get("email", ""),
            "url": next((l["url"] for l in links if "wvlegislature" in l.get("url", "")), links[0]["url"] if links else ""),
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
        # majority side = plurality party among resolved members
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
                "bioguide": pid,
                "role": role,
                "roleTitle": role_title(role),
                "side": "majority" if members[pid]["party"] == majority else "minority",
            })
        # Classify by the committee's own chamber (authoritative), not by who
        # happens to sit on it — a House committee may list an ex-officio senator.
        ctype = {"lower": "house", "upper": "senate"}.get(c.get("chamber"), "joint")
        links = c.get("links", []) or []
        committees.append({
            "id": c["id"], "name": c.get("name", ""), "type": ctype,
            "url": links[0]["url"] if links else "", "subcommittees": [],
        })
        membership[c["id"]] = entries
    committees.sort(key=lambda c: c["name"])
    return committees, membership


def main():
    ensure_source(refresh="--refresh" in sys.argv)
    members = build_members()
    committees, membership = build_committees(members)
    for name, obj in (("members", members), ("committees", committees), ("membership", membership)):
        with open(os.path.join(DATA, name + ".json"), "w") as fh:
            json.dump(obj, fh)
    by = lambda t: sum(1 for c in committees if c["type"] == t)
    print(f"members {len(members)} | committees {len(committees)} "
          f"(house {by('house')}, senate {by('senate')}, joint {by('joint')})")


if __name__ == "__main__":
    main()
