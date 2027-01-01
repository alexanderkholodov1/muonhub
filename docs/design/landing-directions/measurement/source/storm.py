"""Writes ../data/storm.json: the solar storm of June 2015 as the Pierre Auger Observatory counted it, hour by hour.

Run: python storm.py <scalers.zip>, from https://zenodo.org/records/10488964 (Pierre Auger Collaboration, Auger Open Data,
DOI 10.5281/zenodo.10488964, CC BY-SA 4.0). Changed: only quarters of an hour with at least 90 % of the array, averaged by
the hour, as a difference from the mean of the four days before 22 June. The rate is already corrected for the air pressure.
"""
import collections
import csv
import json
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

day = lambda d: int(datetime(2015, 6, d, tzinfo=timezone.utc).timestamp()) // 3600
hours = collections.defaultdict(list)
rows = csv.DictReader(zipfile.ZipFile(sys.argv[1]).read("scalers/scalers.csv").decode().splitlines())
for r in rows:
    h = int(float(r["time"])) // 3600
    if day(18) <= h < day(30) + 48 and float(r["arrayFraction"]) >= 90:
        hours[h].append(float(r["rateCorr"]))
mean = {h: sum(v) / len(v) for h, v in hours.items()}
quiet = [mean[h] for h in range(day(18), day(22)) if h in mean]
base = sum(quiet) / len(quiet)
sigma = (sum((v / base - 1) ** 2 for v in quiet) / len(quiet)) ** 0.5 * 100
out = [round((mean[h] / base - 1) * 100, 2) if h in mean else None for h in range(day(18), day(30) + 48)]
Path(__file__).resolve().parent.parent.joinpath("data/storm.json").write_text(json.dumps(
    {"licence": "CC BY-SA 4.0", "source": "Pierre Auger Collaboration, DOI 10.5281/zenodo.10488964", "start": day(18) * 3600, "scatter": round(sigma, 2), "percent": out}, separators=(",", ":")))
print(len(out), "hours, missing", out.count(None), "scatter", round(sigma, 2), "lowest", min(v for v in out if v is not None))
