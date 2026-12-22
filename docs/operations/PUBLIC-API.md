# Public data without an account

Everything a **public** station shows can be read by any program, without an account or a key. It is
the same database the website reads (specs 0107 and 0102), so there is no second copy to keep. The
data has the CC BY 4.0 licence: cite the station and MuonHub.

`PROJECT` is `muonhub`; `DATABASE` is `https://muonhub-default-rtdb.firebaseio.com`.

## Stations

```bash
curl "https://firestore.googleapis.com/v1/projects/PROJECT/databases/(default)/documents/publicStations?pageSize=100"
```

Each has its name, place (as precise as its owner chose) and `streams`: the recordings, whose `id`
is used below.

## Minutes of a recording

```bash
curl -G "DATABASE/minutes/STREAM_ID.json" \
  --data-urlencode 'orderBy="$key"' \
  --data-urlencode 'startAt="1767225600000"' \
  --data-urlencode 'limitToFirst=1440'
```

Keys are the start of each minute (Unix milliseconds). `limitToFirst` is required, 1441 at most; the
next request starts one minute after the last key. `n` is the raw count and `lm` the live time in
milliseconds: the rate per second is `1000 · n / lm`. `l` says how the live time is known: `c`, dead time
measured by the detector; `t`, calculated from a declared dead time per event; `n`, not corrected, and then
`lm` is absent: take 60 000, and the rate is a lower bound. A minute that was not recorded complete is absent, never zero.
The other fields are described in [`DATA-MODEL.md`](../architecture/DATA-MODEL.md).

## A chart inside another page

```html
<iframe src="https://muonhub.web.app/embed/station?id=STATION_ID" width="100%" height="340"></iframe>
```

## Limits

MuonHub runs on a free plan: 10 GB of downloads a month for everyone. Read each minute once and keep
it; do not ask more than once a minute.
