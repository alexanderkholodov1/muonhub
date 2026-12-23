# MuonHub — User manual

> **Start here to understand how MuonHub thinks.** This guide explains the **mental model and the
> terminology** behind the platform — stations, devices, streams, sessions, views — and what the data
> actually means, then goes **step by step** (section 6) and answers the usual **questions**
> (section 7). (English is the source; Spanish and Portuguese follow.)

---

## 1. What MuonHub is for

You have a cosmic-ray detector (or another scientific device). MuonHub is where you **register it,
let it record continuously, see its data live, keep that data safe, and — if you want — share it and
compare it** with other devices, other places, and external references such as neutron monitors and
space-weather data. Universities, schools and people on their own form one shared scientific network.

---

## 2. The mental model

The words below are used consistently across the platform (they are defined in ADR-004,
[`docs/decisions/`](../decisions/)).

```
Institution (optional)   "Universidad San Francisco de Quito"
  └─ Station             "USFQ Rooftop"        a place: location, privacy, public or private
       ├─ Assembly       "2 devices stacked 5 cm apart"   how the devices are physically arranged
       └─ Device         "CosmicWatch #3"      the physical hardware, of a given device type
            └─ Stream    "CosmicWatch #3 @ USFQ Rooftop"  where its data lives in MuonHub
                 └─ Session   one continuous recording period
```

### Station
A **place** where measuring happens — with a location, a city, and a visibility. A station is what
appears **on the map**. You always store the exact location; you choose how precisely the public may
see it (exact, approximate, city, country, or hidden).

### Device and device type
A **device** is always the **physical** object — the actual board plugged into a computer. Its
**device type** describes what kind of hardware it is: how its output is formatted, what each column
means, its units, channels, and default geometry. Device types can be shared with other users
(**Bring Your Own Detector**).

### Assembly
How the devices of a station are arranged in space — for example two devices stacked on top of each
other to detect the same particle in **coincidence**. The geometry (areas, separation, orientation)
matters for interpreting and comparing the data.

### Experiment
Recordings where the detector moved, such as a flight, or where something was changed on purpose. An
experiment has a description, dates and, if you want, a route. It is listed apart from the stations.

### Stream and session
A **stream** is the space in MuonHub where a device's data is stored. If you move a device to
another station, a new stream begins, so data is always tied to where it was measured. A **session**
is one continuous recording period inside a stream.

---

## 3. What the data means (important and honest)

A basic detector with **one sensor** cannot tell apart a muon, an electron, or a gamma ray — at this
scale their pulses overlap. So MuonHub is careful and honest:

- It shows a **charged-particle rate** (also called "MIP-type rate"), **not** a "muon count".
- It shows an **amplitude spectrum** — the distribution of how strong each pulse was — which is the
  real physical fingerprint a single sensor can give.
- A **coincidence** setup (two or more devices registering the same particle) selects mostly muons,
  more so with an absorber between them. It still does not identify each particle.

**Your raw data is never altered.** Corrections (dead time, atmospheric pressure), calibrations, and
filters are applied **on top of** the stored data, through **views**. Every view records exactly how
it was produced, so you can compare, for example, a pure view and a filtered view of the same stream.

---

## 4. The basic workflow (conceptual, not button-by-button)

1. **Create an account** (your MuonHub identity).
2. **Register a station** — its location, the public display precision of that location, and its
   **visibility** (public, institution, or private). Visibility is required; there is no hidden default.
3. **Add a device** — choose its device type (or configure a new one); its calibration starts from
   documented defaults that you control.
4. **Connect the device** through the MuonHub **agent**, a small program that runs in the background
   on the computer next to the device. It reads the device, keeps a **local copy of everything**, and
   syncs to the cloud — surviving internet and power interruptions.
5. **Watch it live** — the dashboard shows the charged-particle rate, pressure, and amplitude
   spectrum. Public stations can also be watched by anyone on the public live page.
6. **Compare and analyse** — create views (calibrations, filters, corrections), compare streams and
   views, and study coincidences.

---

## 5. Glossary

| Term | Meaning |
|---|---|
| **Institution** | A university or organization grouping users and stations. Optional. |
| **Station** | A registered place with a location; appears on the map; has an owner and a visibility. |
| **Device** | The physical hardware unit. |
| **Device type** | The definition of a kind of hardware: format, columns, units, channels, geometry. |
| **Experiment** | Recordings made for a purpose and not by a fixed station, for example on a flight. |
| **Complete recording** | Every event of a device, not only the summary of each minute. |
| **Assembly** | The physical arrangement of a station's devices (stacking, separation, tilt). |
| **Stream** | Where a device's data lives in MuonHub; one device at one station. |
| **Session** | One continuous recording period inside a stream. |
| **Calibration** | A versioned set of a device's parameters, valid from a given moment. |
| **Recipe** | A reusable sequence of processing steps (calibration, filters, corrections). |
| **View** | A recipe applied to a stream. The raw view always exists and is never altered. |
| **Agent** | The background program next to the device that reads it, keeps a local copy, and syncs. |
| **Charged-particle / MIP-type rate** | The honest name for what a single-sensor detector counts (not "muons"). |
| **Amplitude spectrum** | The distribution of pulse strengths — a single sensor's real physical signal. |
| **Coincidence** | Two or more devices registering the same particle within a short time window. |
| **Dead time** | The short time a device is busy after an event and cannot count; corrected in views. |
| **Barometric correction** | Adjusting the rate for atmospheric pressure, with a coefficient measured locally. |
| **Visibility** | Who can see a station: **public** (anyone), **institution** (your organization), or **private** (you and the people you share with). |
| **Live vs. minute data** | Live = the last few minutes, event by event, replaced all the time; minute data = the summary of each minute, kept for good. |

---

## 6. Step by step

### Record with your detector
1. **Create account** and confirm your email.
2. In **My stations**, choose **New station**: name, place, and who can see it. **Visibility** has no
   default. **Public location precision** decides how exactly others see the place.
3. In the station, **Add device**: its type, and its real area and thickness if you measured them. If
   your detector is not in the list, describe its format in **Device types**.
4. In the station, **Add stream** for that device.
5. Install the **agent** on the computer the detector is plugged into. It runs on Linux, Windows and
   macOS: [`AGENT.md`](../operations/AGENT.md). Its own page on that computer asks you to sign in and to
   choose the station, the device and the stream.
6. Open the stream. The first minute appears after a whole minute has been recorded.

### See and understand the data
- A stream shows the rate, pressure, temperature, amplitude and live time. Change the range at the top,
  and download the same minutes as CSV.
- The **live window** shows each event of the last minutes.
- To correct for dead time and pressure, create a recipe on the stream page. The raw data stays as it is,
  and the page always says which view you are looking at.

### Compare with a seismic sensor
**Seismic channel** puts the sensor beside the particle rate. The plan of the test is stored before its data are
read, with the time of the server, and nobody can change it. Choose **Next 7 days** (or more) if you want to be
able to show that you fixed the plan before the data existed; run it when those days have passed.

### Keep every event
On the detector's page, **What this detector saves in the cloud** has two choices:

- **Simplified:** one row per minute. It takes almost no space.
- **Complete:** also every event, about 3 MB a day, from the space of the station's owner.

The recording computer always keeps every event, whatever you choose. When the space is full nothing is
lost: the minutes keep arriving and the events wait on that computer. To make room, convert old recordings
to simplified (it can be undone for 30 days) or **keep the complete recordings in your own service**, a free
Firebase project of yours; the page explains each step.

### Work with others
- In a station, add people as viewers or editors.
- **Ownership** can be passed to another person, who has to accept it.
- A deleted station can be recovered for 30 days.

### Bring recordings you already have
`muonhub-agent import <file>` brings text files recorded earlier, and `--v5-profile` the history of the
previous MuonHub. They go to a stream of their own, marked as imported, and its page asks
whether they belong to a station or to an experiment ([`AGENT.md`](../operations/AGENT.md)).

### Take your data away
**Account → Download your data** gives everything of yours in open formats. Public stations can also be
read by any program, without an account: [`PUBLIC-API.md`](../operations/PUBLIC-API.md).

---

## 7. Questions

**Why does it not say "muons"?** One sensor cannot tell a muon from an electron or a gamma ray. Two or more
detectors in coincidence select mostly muons, more so with an absorber between them; they still do not
identify each particle.

**There is a gap in my chart.** Only minutes recorded complete are saved, and a missing minute is never
shown as zero. If the computer was off or the detector unplugged, nothing was recorded. If only the
internet failed, the agent sends those minutes when it returns.

**The rate goes up and down by several percent each minute.** That is counting chance. With 144 counts a
minute, about 8 % is normal. Look at hours: chance falls to about 1 %.

**The rate changes with the weather.** Higher pressure means more air above you and fewer particles.
Measure your own coefficient in the stream page and use a corrected view; it differs from place to place.

**My rate is higher than someone else's.** Altitude, area, threshold and orientation all change it. The
comparison page says what can be compared and what cannot.

**"No detector data" although it is plugged in.** Only one program can read a USB detector at a time.
Close the Arduino serial monitor, or any other program reading it, and look at the agent's page.

**Who can see my station?** Nobody but you and the people you add, unless you made it public. A public
station shows its place only as precisely as you chose, and its minutes; not your email.

**What happens to my data if I delete my account?** Stations you own must first be deleted or given to
someone else. Your profile is erased. Records that other people's data depends on keep only a random
identifier.

**Does it cost anything?** No.
