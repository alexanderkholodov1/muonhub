# MuonHub as one system of parts

MuonHub is **one system**. Its key parts have a repository of their own so that each can be understood, used and cited alone;
together they are the platform. This is the map of the whole. Each part keeps only its own piece of it and links here.

```
 detectors ─▶ recorder ─▶ MuonHub: raw data, never altered
                              │
                              ▼
                         calibration ──────────┬──────────────┬──────────────┐
                                               ▼              ▼              ▼
 other observatories ─▶ spaceweather ─────▶ forbush       muography       seismic ◀─ seismic sensor
                              │                │              │              │
                              └────────────────┴──────┬───────┴──────────────┘
                                                      ▼
                                    MuonHub: what people see, compare and cite
```

## The parts

| Part | Answers | Receives | Gives | Never does |
|---|---|---|---|---|
| `muonhub` | Where are my data, and what do they say? | Everything the others give | Accounts, stations, storage, the web, the public dataset | The science of a part in its own code |
| `muonhub-recorder` | What did the detector say? | Lines of a device | Every line as it came, and complete minutes | Correct, filter or discard |
| `muonhub-calibration` | How much was that, and how sure are we? | Minutes and events of one device | Measurements with their uncertainty and how they were obtained | Look for events, compare stations |
| `muonhub-spaceweather` | What did others see? | Public data of observatories | One series format, with source, licence and citation | Republish what its owner does not allow |
| `muonhub-forbush` | Did the sky change, or the instrument? | Measurements, and series of other observatories | Findings with their evidence; methods ready for the platform | Name a cause from one detector alone |
| `muonhub-muography` | What is inside this object? | Tracks of a muograph, a geometry, a flux model | Opacity and density images with their uncertainty | Call simulated images measurements |
| `muonhub-seismic` | Did the ground move? | The seismic channel | Events and features aligned in time with the particles | Claim a relation that was not registered before looking |

Until a part has its own repository, its code is a package of this one: `apps/agent` (recorder), `packages/physics` (calibration),
`packages/external-data` (spaceweather), `packages/muography` and `packages/seismic`.

## Rules that make it one system

1. **Parts meet only through declared shapes.** What a part gives is a versioned schema with its tests. Nobody reads the
   inside of another part.
2. **A part is a dependency with a version, never a copy.** Code that two parts need moves to the one it belongs to.
3. **One vocabulary** (ADR-004) and **one rule for data** (ADR-006): raw data are never altered, and what is derived says from what and how.
4. **One dataset format:** the one `tools/dataset.py` writes. A part that publishes data uses it.
5. **Two languages, one answer.** Research may be in Python and the platform in TypeScript. What crosses carries shared cases:
   inputs and the outputs both must give.
6. **No arrow goes backwards.** `muonhub` depends on the parts; no part depends on `muonhub`'s code.
7. **Every part starts with its foundations:** scope, place in this map, shapes it receives and gives, how to extend it, and its plan. Results
   come after, on top of them.
8. **Any station.** No part names a place, a detector or a date in its code: those facts travel with the data.

## Adding a part

A part deserves its own repository when it answers one question of its own, has an input and an output that can be written
down, and is useful to someone who does not use the rest. Otherwise it is a package here. Add it to the map and the table first.
