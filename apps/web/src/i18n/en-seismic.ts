/**
 * English UI strings of the seismic channel (spec 0097), spread into the main catalogue (`en.ts`)
 * so the keys stay one type. Spanish comes with the translations, after approval.
 */
import { HONESTY_NOTICE } from "@muonhub/seismic";

export const enSeismic = {
  "nav.seismic": "Seismic channel",
  // Must equal the package's notice word for word (checked by a test).
  "seismic.notice": HONESTY_NOTICE,
  "seismic.dashboard.intro":
    "Per-minute features of the seismic sensor, computed on the station. Raw samples stay on the station; only these features and the event catalogue reach MuonHub.",
  "seismic.dashboard.compare": "Compare with the particle rate",
  "seismic.feature": "Feature",
  "seismic.feature.bandRms": "Band-limited RMS",
  "seismic.feature.rms": "RMS",
  "seismic.feature.peak": "Peak",
  "seismic.feature.mean": "Mean",
  "seismic.feature.triggers": "Event onsets",
  "seismic.coverage": "Complete minutes",
  "seismic.minutes": "Minutes stored",
  "seismic.events": "Events",
  "seismic.noData": "No seismic minutes in this range.",
  "seismic.channel": "Channel {channel}",
  "seismic.unit.onsets": "onsets",
  "seismic.unit.counts": "counts",
  "seismic.absentNote":
    "Gaps are minutes that were not stored, or values that are absent (the first 40 s of a session, while the filter settles). They are never drawn as zero.",
  "seismic.catalogue": "Event catalogue",
  "seismic.catalogue.note":
    "Onsets found by an STA/LTA trigger on the station. An onset is a change in ground motion at the sensor; it can be a footstep, a door, traffic or an earthquake.",
  "seismic.catalogue.empty": "No events in this range.",
  "seismic.catalogue.onset": "Onset",
  "seismic.catalogue.channel": "Channel",
  "seismic.catalogue.duration": "Duration",
  "seismic.catalogue.peak": "Peak (counts)",
  "seismic.catalogue.ratio": "Max STA/LTA",
  "seismic.catalogue.seconds": "{value} s",
  "seismic.catalogue.truncated": "(cut at the end of the record)",
  "seismic.compare.title": "Seismic channel and particle rate",
  "seismic.compare.lead":
    "Puts a seismic sensor's features beside a particle stream of the same station, flags minutes the seismic channel marks as suspect, and runs an exploratory test whose protocol is fixed.",
  "seismic.compare.particle": "Particle stream",
  "seismic.compare.seismic": "Seismic stream",
  "seismic.compare.choose": "Choose…",
  "seismic.compare.noSeismic":
    "None of your stations has a seismic sensor yet. A seismic sensor is added like any other device, with a seismic device type.",
  "seismic.compare.range": "Range",
  "seismic.compare.past": "Last {days} days",
  "seismic.compare.next": "Next {days} days",
  "seismic.compare.load": "Store the plan and continue",
  "seismic.plans": "Stored plans",
  "seismic.plans.note":
    "The plan of each analysis is stored before its data are read, with the time of the server. Nobody can change it, and it is deleted only with its station. For the strongest evidence, choose days to come: the test can be run once they have passed. A plan listed here may not have been run, or its result not reported. The owner and the editors of a station store plans; its viewers can open and run them.",
  "seismic.plans.count": "Plans stored for these two streams: {count}.",
  "seismic.plans.more": "There may be older ones.",
  "seismic.plans.damaged":
    "Plans of this particle stream that cannot be opened (damaged, or not one of MuonHub's protocols): {count}.",
  "seismic.plans.item": "{from} to {to}. Stored {at}.",
  "seismic.plans.before": "Fixed before the data existed.",
  "seismic.plans.after": "Its days had already begun: some or all of the data existed.",
  "seismic.plans.open": "Open",
  "seismic.plans.older": "Show older plans",
  "seismic.plans.waiting": "Can be run when its days have passed.",
  "seismic.compare.particleRate": "Particle rate",
  "seismic.compare.particleUnit": "events/min",
  "seismic.compare.bandRms": "Band-limited RMS, channel 0",
  "seismic.compare.flags": "Minutes flagged by the seismic channel",
  "seismic.compare.flags.note":
    "Thresholds come from this seismic stream's own series (five times the median of each channel). A flagged minute is a reason to check the particle rate there, not to discard it.",
  "seismic.compare.reasonCount": "{reason}: {count}",
  "seismic.compare.reason.vibration": "Vibration",
  "seismic.compare.reason.event": "Event onset",
  "seismic.compare.reason.tilt": "Tilt",
  "seismic.compare.reason.no-signal": "Sensor without signal",
  "seismic.compare.reason.no-seismic-data": "No seismic data",
  "seismic.compare.reason.warmup": "Filter warm-up",
  "seismic.protocol": "Fixed plan",
  "seismic.protocol.noteBefore":
    "The server stored this plan before its days began, so nobody could have seen the data. Its hash identifies the plan, not the data or the version of the program. Every other plan for these streams is one more trial.",
  "seismic.protocol.noteAfter":
    "The server stored this plan before MuonHub read the data for it, but some or all of the data already existed and may have been seen. Its hash identifies the plan, not the data or the version of the program. Another range or stream is a new trial, and the more trials, the easier it is to find a low p-value by chance.",
  "seismic.protocol.registered": "Stored",
  "seismic.protocol.hash": "Protocol hash",
  "seismic.protocol.template": "Template",
  "seismic.protocol.family": "Trials in the family",
  "seismic.protocol.show": "Show the protocol",
  "seismic.run": "Run the exploratory test",
  "seismic.running": "Running {surrogates} surrogates…",
  "seismic.result": "Result",
  "seismic.result.best": "Strongest trial",
  "seismic.result.bestValue": "{observable}, lag {lag} h: rank correlation {r} ({pairs} pairs)",
  "seismic.result.none": "No trial had enough pairs to compute.",
  "seismic.result.p": "Family-wise p-value",
  "seismic.result.alpha": "α of the protocol",
  "seismic.result.covariates": "Covariates used",
  "seismic.result.noCovariates": "None",
  "seismic.result.data": "Data",
  "seismic.result.dataValue": "{particle} particle and {seismic} seismic minutes, run {at}",
  "seismic.result.dataHash": "Data hash",
  "seismic.result.version": "Program version",
  "seismic.result.scope":
    "This p-value covers the trials of this plan only. It is not corrected for the other stored plans of this particle stream ({count}), nor for analyses made outside MuonHub.",
  "seismic.result.late":
    "Minutes that arrive later can change this result: report the first run, and any other.",
  "seismic.result.below":
    "Below α: an exploratory signal to investigate (instrumental causes first), not a discovery.",
  "seismic.result.above":
    "Not below α: no association detected in this family. That does not show there is none.",
  "seismic.result.null": "Null distribution of the family maximum",
  "seismic.result.nullNote": "Bars: surrogate maxima. Line: the observed value.",
  "seismic.result.limitations": "Limitations",
} as const;
