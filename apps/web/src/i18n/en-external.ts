/** English UI strings of the external-data page (spec 0100), spread into `en.ts`. */
export const enExternal = {
  "nav.external": "Space weather",
  "external.title": "Space weather and neutron monitors",
  "external.lead":
    "Put the charged-particle rate of your detector beside the geomagnetic indices, solar storms and neutron monitors of the same days.",
  "external.notice":
    "The detector's rate here is corrected for dead time where the detector measures it, but not for pressure, and a pressure change moves it too. A correlation is exploratory: it does not show that one causes the other.",
  "external.nominal":
    "This detector did not report its live time for all of this range: that part has no dead-time correction.",
  "external.streamSection": "Your stream",
  "external.stream": "Stream",
  "external.noStream": "Choose a stream",
  "external.from": "From (UTC)",
  "external.to": "To (UTC)",
  "external.loadStream": "Load the stream",
  "external.sources": "External data",
  "external.fetchKp": "Fetch the Kp index (last 7 days)",
  "external.fetchStorms": "Fetch the solar storms of the range",
  "external.file":
    "Or load a file downloaded from one of these sources (their sites do not let a browser read them directly)",
  "external.compareWith": "Compare with",
  "external.seriesOption": "{key} ({points} values, {skipped} missing)",
  "external.chartRelative": "Change from the median (%)",
  "external.time": "Time (UTC)",
  "external.percent": "%",
  "external.muonRate": "Detector rate",
  "external.storm": "Storm (Kp {kp})",
  "external.fdMuon": "Detector decrease",
  "external.fdExternal": "Neutron decrease",
  "external.correlation": "Correlation",
  "external.tooFew": "Only {n} common intervals: too few to correlate.",
  "external.r": "Pearson r",
  "external.nEff": "Intervals (effective)",
  "external.nEffValue": "{n} ({neff} independent, after autocorrelation)",
  "external.p": "p-value",
  "external.pNotComputable":
    "not computable: too few independent intervals (the series change too slowly for this range)",
  "external.bestLag": "Strongest lag",
  "external.lagValue": "{hours} h (r = {r}, the largest of {tried} tried)",
  "external.correlationNote":
    "Both series are on the external source's cadence. The p-value uses the effective number of independent intervals (Bretherton et al. 1999); with many lags tried, the strongest one is expected to look stronger than it is. For short series that change slowly the p-value is approximate, and too small rather than too large.",
  "external.fdFound": "{count} decreases of the detector's rate found (deepest {depth} %).",
  "external.citations": "Sources",
  "external.error.unexpected-shape":
    "This file or answer is not in the format the source publishes. Download it again from the source's page.",
  "external.error.empty": "The file has no values.",
  "external.error.too-large": "The file is too large (5 MB at most).",
  "external.error.http": "The source did not answer. Try again later.",
} as const;
