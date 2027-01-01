"""Bakes data/clock.json: the hours of the detector at USFQ beside two public records of the same days.

Kp: GFZ Helmholtz Centre for Geosciences, Potsdam (CC BY 4.0), https://kp.gfz.de/
Earthquakes: U.S. Geological Survey (public domain), https://earthquake.usgs.gov/fdsnws/event/1/
Run from this folder: python clock.py
"""
import csv, datetime as dt, io, json, math, urllib.request

A, B = "2026-11-13T00:00:00Z", "2026-12-29T12:00:00Z"
QUITO = (-0.2, -78.4)
UTC = dt.timezone.utc


def get(url):
    with urllib.request.urlopen(url, timeout=30) as r:
        return r.read().decode()


def stamp(text):
    return int(dt.datetime.fromisoformat(text.replace("Z", "+00:00")).replace(tzinfo=UTC).timestamp())


hours = []
for row in csv.DictReader(open("../../figure/data/usfq-hourly.csv", encoding="utf-8")):
    if int(row["minutes_recorded"]) < 30:
        continue  # half an hour at least, so that one value means the same everywhere
    num = lambda k, n: round(float(row[k]), n) if row[k] else None
    hours.append([stamp(row["hour_start_utc"]), num("counts_per_minute", 2), num("uncertainty_sqrt_n", 2), num("pressure_hpa", 2), num("temperature_c", 2)])

kp = json.loads(get(f"https://kp.gfz.de/app/json/?start={A}&end={B}&index=Kp"))
kp = [[stamp(t), v] for t, v in zip(kp["datetime"], kp["Kp"])]


def far(lat, lon):
    r = math.radians
    a = math.sin(r(lat - QUITO[0]) / 2) ** 2 + math.cos(r(lat)) * math.cos(r(QUITO[0])) * math.sin(r(lon - QUITO[1]) / 2) ** 2
    return round(12742 * math.asin(math.sqrt(a)))


box = "minlatitude=-10.2&maxlatitude=9.8&minlongitude=-88.4&maxlongitude=-68.4"
quakes = csv.DictReader(io.StringIO(get(f"https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&starttime={A}&endtime={B}&minmagnitude=4&{box}")))
quakes = [[stamp(q["time"][:19] + "Z"), float(q["mag"]), far(float(q["latitude"]), float(q["longitude"])), q["place"]] for q in quakes]
quakes = sorted(q for q in quakes if q[2] <= 1000)

json.dump({"hours": hours, "kp": kp, "quakes": quakes}, open("../data/clock.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(len(hours), len(kp), max(v for _, v in kp), quakes)
