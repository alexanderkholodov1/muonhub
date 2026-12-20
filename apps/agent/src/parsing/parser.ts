/**
 * The device-type parser lives in `@muonhub/byod` (spec 0098 FR1), so the agent and the web's
 * configuration terminal run exactly the same code.
 */
export { builtinDeviceType, createParser } from "@muonhub/byod";
export type { LineParser, ParseResult, ParsedEvent } from "@muonhub/byod";
