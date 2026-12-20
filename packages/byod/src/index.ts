/**
 * @muonhub/byod — Bring Your Own Detector (spec 0098), pure and without I/O.
 *
 *   parser    : the device-type line parser (the agent runs this exact code)
 *   detect    : parser kind, separator, header names and column statistics from sample lines
 *   propose   : proposed canonical quantities per column, all unverified until confirmed
 *   draft     : a draft device type from the mapping, and its validation against the sample
 *   lifecycle : catalogue statuses each actor may set
 */
export { builtinDeviceType, createParser } from "./parser.js";
export type { LineParser, ParseResult, ParsedEvent } from "./parser.js";
export { columnStat, detectFormat, splitColumns } from "./detect.js";
export type { ColumnStat, Detection, ParserKind, Separator } from "./detect.js";
export { proposeMappings } from "./propose.js";
export type { Proposal } from "./propose.js";
export { buildDraft, deadTimeOf, timeSourceOf, validateAgainstSample } from "./draft.js";
export type { DraftInput, SampleValidation } from "./draft.js";
export { PUBLIC_STATUSES, SHARED_STATUSES, allowedTransitions, openReports } from "./lifecycle.js";
export type { CatalogueActor } from "./lifecycle.js";
