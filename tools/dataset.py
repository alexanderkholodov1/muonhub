"""Builds a citable dataset from the public stations: one CSV per recording, a description and checksums.

    python tools/dataset.py OUT_FOLDER --from 2026-01-01 --until 2027-01-01 [--station ID ...]

It reads only what anybody can read without an account (docs/operations/PUBLIC-API.md), so nothing
private can enter it. It publishes nothing: uploading the folder is a decision of the maintainer.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlencode
from urllib.request import urlopen

PAGE = 1440
LIVE = {"c": "counter", "t": "tau", "n": "nominal"}
FIELDS = {
    "utc": "Start of the minute (UTC)",
    "count": "Events recorded in the minute, raw, without corrections",
    "live_seconds": "Time in the minute the detector could count; empty when it is not known",
    "live_source": "How the live time is known: counter (dead time measured by the detector), tau (calculated "
    "from a declared dead time per event), nominal (not corrected: take 60 s, and the rate is a lower bound)",
    "pressure_hpa": "Mean pressure, empty when the detector has no barometer",
    "temperature_c": "Mean temperature of the detector",
}


def get(url: str) -> dict:
    with urlopen(url, timeout=60) as r:
        return json.load(r) or {}


def plain(v: dict):
    """A Firestore REST value as a Python one."""
    kind, value = next(iter(v.items()))
    if kind == "mapValue":
        return {k: plain(x) for k, x in value.get("fields", {}).items()}
    if kind == "arrayValue":
        return [plain(x) for x in value.get("values", [])]
    return int(value) if kind == "integerValue" else None if kind == "nullValue" else value


def stations(firestore: str, project: str):
    token = ""
    while True:
        page = get(
            f"{firestore}/v1/projects/{project}/databases/(default)/documents/publicStations?"
            + urlencode({"pageSize": 100, **({"pageToken": token} if token else {})})
        )
        for d in page.get("documents", []):
            yield d["name"].rsplit("/", 1)[1], plain({"mapValue": {"fields": d.get("fields", {})}})
        token = page.get("nextPageToken", "")
        if not token:
            return


def minutes(database: str, namespace: str, stream: str, start: int, end: int):
    while start < end:
        query = {"orderBy": '"$key"', "startAt": f'"{start}"', "endAt": f'"{end - 1}"', "limitToFirst": PAGE}
        if namespace:
            query["ns"] = namespace
        page = get(f"{database}/minutes/{quote(stream)}.json?{urlencode(query)}")
        for ts in sorted(page, key=int):
            yield int(ts), page[ts]
        if len(page) < PAGE:
            return
        start = max(map(int, page)) + 60_000


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    day = lambda s: int(datetime.strptime(s, "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp() * 1000)
    p.add_argument("out", type=Path)
    p.add_argument("--from", dest="start", type=day, required=True)
    p.add_argument("--until", type=day, required=True)
    p.add_argument("--station", action="append", help="only these; all public stations by default")
    p.add_argument("--project", default="muonhub")
    p.add_argument("--database", default="https://muonhub-default-rtdb.firebaseio.com")
    p.add_argument("--namespace", default="", help="emulator only")
    p.add_argument("--firestore", default="https://firestore.googleapis.com")
    o = p.parse_args()
    o.out.mkdir(parents=True)  # never over an earlier dataset
    resources = []
    for sid, st in stations(o.firestore, o.project):
        if o.station and sid not in o.station:
            continue
        for stream in st.get("streams") or []:
            path = o.out / f"{sid}_{stream['id']}.csv"
            n = 0
            with path.open("w", newline="", encoding="utf-8") as f:
                w = csv.writer(f, lineterminator="\n")
                w.writerow(FIELDS)
                for ts, m in minutes(o.database, o.namespace, stream["id"], o.start, o.until):
                    w.writerow([
                        datetime.fromtimestamp(ts / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                        m["n"], m["lm"] / 1000 if "lm" in m else "", LIVE.get(m["l"], m["l"]), m.get("p", ""), m.get("t", ""),
                    ])
                    n += 1
            if n == 0:
                path.unlink()
                continue
            resources.append({
                "name": path.stem.lower(), "path": path.name, "format": "csv", "rows": n,
                "hash": "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest(),
                "station": st, "schema": {"fields": [{"name": k, "description": d} for k, d in FIELDS.items()]},
            })
            print(f"{path.name}: {n} minutes")
    if not resources:
        raise SystemExit("no public minutes in those dates")
    iso = lambda ms: datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%d")
    (o.out / "datapackage.json").write_text(json.dumps({
        "name": "muonhub-public-minutes",
        "title": f"MuonHub: charged particles per minute, {iso(o.start)} to {iso(o.until)}",
        "description": "Counts of low-cost scintillator detectors, as recorded. Minutes that were not recorded "
        "complete are absent. A detector with one sensor counts charged particles, not only muons, and also "
        "some background radiation.",
        "licenses": [{"name": "CC-BY-4.0", "path": "https://creativecommons.org/licenses/by/4.0/"}],
        "created": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "resources": resources,
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
