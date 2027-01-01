#!/usr/bin/env python3
"""openstates-sync.py — keep member/committee data current with openstates/people.

Run by .github/workflows/openstates-sync.yml (daily). Flow:

  1. Ask the GitHub API for openstates/people's current HEAD; compare it to the
     last sha we synced (openstates-sync-state.json). No change -> exit.
  2. From the compare, find which BUILT states had their data/<abbr>/ files
     touched upstream. Nothing relevant -> record the new sha and exit.
  3. Rebuild only those states' member/committee JSON (build-state-data.py).
  4. SANITY GATE per state: every committee member's district must still match
     the committed map geometry (the same alignment check the batch build uses),
     and the roster must not be empty. A state that fails is REVERTED (its data
     is left untouched) and reported as flagged — bad upstream scrapes never
     reach the live site.
  5. For states that changed and passed, append a plain-language entry to
     openstates-updates.json (shown on openstates-report.html) and advance the
     synced sha.

The script only edits files. The workflow decides whether to commit/push (if
anything changed) and whether to open an issue (if anything flagged). It writes
`changed` / `flagged` / `summary` to $GITHUB_OUTPUT for the workflow to read.
Geometry is never rebuilt here — district shapes come from the Census and are
stable; this gate is exactly "do the new people still fit the existing map?".
"""
import datetime, json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))              # states/scripts
STATES_DIR = os.path.normpath(os.path.join(HERE, ".."))        # states
REPO = os.path.normpath(os.path.join(STATES_DIR, ".."))        # repo root
SYNC_STATE = os.path.join(REPO, "openstates-sync-state.json")
UPDATES = os.path.join(REPO, "openstates-updates.json")
PEOPLE = "openstates/people"
TODAY = datetime.date.today().isoformat()


def gh_api(path):
    """GitHub API via the gh CLI (authed by GITHUB_TOKEN in CI, gh auth locally)."""
    r = subprocess.run(["gh", "api", path], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"gh api {path} failed: {r.stderr.strip()[:300]}")
    return json.loads(r.stdout)


def git(*args):
    return subprocess.run(["git", *args], cwd=REPO, capture_output=True, text=True)


def built_states():
    return sorted(
        d for d in os.listdir(STATES_DIR)
        if len(d) == 2 and os.path.isfile(os.path.join(STATES_DIR, d, "index.html"))
    )


def topo_keys(path):
    t = json.load(open(path))
    obj = t["objects"][list(t["objects"].keys())[0]]
    return set(g["properties"]["DISTRICT"] for g in obj["geometries"])


def member_keys(members, abbr, chamber):
    return set(abbr.upper() + m["district"] for m in members.values() if m["chamber"] == chamber)


def alignment_problem(abbr):
    """Return a short reason string if the rebuilt roster doesn't fit the map, else ''."""
    sdir = os.path.join(STATES_DIR, abbr, "data")
    members = json.load(open(os.path.join(sdir, "members.json")))
    if len(members) < 1:
        return "roster is empty after rebuild"
    try:
        gh = topo_keys(os.path.join(sdir, "districts.topo.json"))
        gs = topo_keys(os.path.join(sdir, "districts-senate.topo.json"))
    except FileNotFoundError:
        return ""  # no geometry to check against (shouldn't happen for a built state)
    h_missing = sorted(member_keys(members, abbr, "house") - gh)
    s_missing = sorted(member_keys(members, abbr, "senate") - gs)
    if h_missing or s_missing:
        ex = (h_missing + s_missing)[:4]
        return f"{len(h_missing)}H+{len(s_missing)}S member-districts have no polygon (e.g. {ex})"
    return ""


def set_output(**kv):
    out = os.environ.get("GITHUB_OUTPUT")
    if not out:
        return
    with open(out, "a") as f:
        for k, v in kv.items():
            f.write(f"{k}={v}\n")


def main():
    built = set(built_states())
    head = gh_api(f"repos/{PEOPLE}/commits/main")["sha"]
    state = json.load(open(SYNC_STATE)) if os.path.exists(SYNC_STATE) else {}
    last = state.get("lastSha")

    if last == head:
        print("Up to date — no new openstates/people commits.")
        set_output(changed="", flagged="", summary="No change.")
        return

    # What changed upstream, and which of OUR states it touched.
    commits, impacted = [], set()
    if last:
        cmp = gh_api(f"repos/{PEOPLE}/compare/{last}...{head}")
        commits = cmp.get("commits", [])
        for f in cmp.get("files", []):
            m = re.match(r"data/([a-z]{2})/", f["filename"])
            if m and m.group(1) in built:
                impacted.add(m.group(1))
        if not impacted:
            print("Upstream changed, but no built state's data was touched.")
            state.update(lastSha=head, lastRun=TODAY)
            json.dump(state, open(SYNC_STATE, "w"), indent=2)
            set_output(changed="", flagged="", summary="Upstream change did not affect mapped states.")
            return
        targets = sorted(impacted)
    else:
        targets = sorted(built)  # first run with no recorded sha: check everything

    print(f"Rebuilding {len(targets)} state(s): {', '.join(targets)}")
    changed, flagged = [], []
    for abbr in targets:
        r = subprocess.run(
            [sys.executable, os.path.join(HERE, "build-state-data.py"), abbr, "--refresh"],
            capture_output=True, text=True)
        if r.returncode != 0:
            flagged.append((abbr, "data build failed: " + (r.stderr.strip()[-160:] or "?")))
            git("checkout", "--", f"states/{abbr}/data")
            continue
        reason = alignment_problem(abbr)
        if reason:
            flagged.append((abbr, reason))
            git("checkout", "--", f"states/{abbr}/data")  # don't publish bad data
            continue
        if git("diff", "--quiet", "--", f"states/{abbr}/data").returncode != 0:
            changed.append(abbr)

    # Record a plain-language update entry for the states that actually changed.
    if changed:
        subjects, seen = [], set()
        for c in commits:
            s = c["commit"]["message"].splitlines()[0].strip()
            if s and s not in seen:
                seen.add(s)
                subjects.append(s)
        up = json.load(open(UPDATES)) if os.path.exists(UPDATES) else {"updates": []}
        entry = {
            "date": TODAY,
            "title": subjects[0] if len(subjects) == 1 else f"OpenStates data refresh ({len(changed)} state{'s' if len(changed) != 1 else ''})",
            "summary": (" · ".join(subjects[:6]) + (" …" if len(subjects) > 6 else "")) if subjects
                       else "Member or committee data changed upstream.",
            "states": [a.upper() for a in changed],
            "ref": "openstates compare",
            "url": f"https://github.com/{PEOPLE}/compare/{last}...{head}" if last else f"https://github.com/{PEOPLE}",
        }
        up["updates"].insert(0, entry)
        up["generated"] = TODAY
        json.dump(up, open(UPDATES, "w"), indent=2)

    # Advance the synced sha only when nothing is flagged for follow-up; otherwise
    # leave it so the next run re-checks the flagged states once upstream fixes them.
    if not flagged:
        state.update(lastSha=head, lastRun=TODAY)
        json.dump(state, open(SYNC_STATE, "w"), indent=2)

    flag_md = "\n".join(f"- **{a.upper()}**: {why}" for a, why in flagged)
    summary = (f"Updated: {', '.join(a.upper() for a in changed) or 'none'}. "
               f"Flagged: {', '.join(a.upper() for a, _ in flagged) or 'none'}.")
    print(summary)
    if flagged:
        print("FLAGGED:\n" + flag_md)
    set_output(changed=",".join(changed), flagged=",".join(a for a, _ in flagged),
               summary=summary)
    # Leave a body for the workflow to drop into an issue if needed.
    if flagged:
        with open(os.path.join(REPO, ".openstates-sync-flags.md"), "w") as f:
            f.write(f"OpenStates sync flagged {len(flagged)} state(s) on {TODAY}; "
                    f"their data was left unchanged (not published):\n\n{flag_md}\n\n"
                    f"Compare: https://github.com/{PEOPLE}/compare/{last}...{head}\n")


if __name__ == "__main__":
    main()
