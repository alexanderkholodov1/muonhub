/**
 * FDSN StationXML essentials (spec 0097 FR9): networks, stations and channels with coordinates,
 * orientation, sample rate and the overall instrument sensitivity. A small, dependency-free XML
 * reader sufficient for StationXML (elements, attributes, text, comments, CDATA, the predefined
 * entities); it is not a general XML parser (no DTDs, no custom entities).
 */

export interface XmlElement {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: XmlElement[];
  text: string;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function unescape(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, e: string) => {
    if (e.startsWith("#x")) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith("#")) return String.fromCodePoint(parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? m;
  });
}

const localName = (n: string): string => n.slice(n.indexOf(":") + 1);

/** Parses XML text into an element tree (namespace prefixes dropped from names). */
export function parseXml(xml: string): XmlElement {
  const root: XmlElement = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: XmlElement[] = [root];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    const top = stack[stack.length - 1] as XmlElement;
    if (lt < 0) {
      top.text += unescape(xml.slice(i));
      break;
    }
    if (lt > i) top.text += unescape(xml.slice(i, lt));
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt);
      if (end < 0) throw new SyntaxError("unterminated comment");
      i = end + 3;
    } else if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt);
      if (end < 0) throw new SyntaxError("unterminated CDATA");
      top.text += xml.slice(lt + 9, end);
      i = end + 3;
    } else if (xml.startsWith("<?", lt) || xml.startsWith("<!", lt)) {
      const end = xml.indexOf(">", lt);
      if (end < 0) throw new SyntaxError("unterminated declaration");
      i = end + 1;
    } else if (xml.startsWith("</", lt)) {
      const end = xml.indexOf(">", lt);
      if (end < 0) throw new SyntaxError("unterminated end tag");
      const name = localName(xml.slice(lt + 2, end).trim());
      const open = stack.pop();
      if (open === undefined || open.name !== name || stack.length === 0) {
        throw new SyntaxError(`mismatched end tag </${name}>`);
      }
      open.text = open.text.trim();
      i = end + 1;
    } else {
      const end = xml.indexOf(">", lt);
      if (end < 0) throw new SyntaxError("unterminated start tag");
      let body = xml.slice(lt + 1, end);
      const selfClosing = body.endsWith("/");
      if (selfClosing) body = body.slice(0, -1);
      const nameMatch = /^[^\s/>]+/.exec(body);
      if (nameMatch === null) throw new SyntaxError("element without a name");
      const attrs: Record<string, string> = {};
      const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      for (let m = re.exec(body); m !== null; m = re.exec(body)) {
        attrs[localName(m[1] as string)] = unescape(m[3] ?? m[4] ?? "");
      }
      const el: XmlElement = { name: localName(nameMatch[0]), attrs, children: [], text: "" };
      top.children.push(el);
      if (!selfClosing) stack.push(el);
      i = end + 1;
    }
  }
  if (stack.length !== 1) throw new SyntaxError("unclosed elements");
  const doc = root.children[0];
  if (doc === undefined) throw new SyntaxError("empty document");
  return doc;
}

const child = (e: XmlElement, name: string): XmlElement | undefined =>
  e.children.find((c) => c.name === name);
const children = (e: XmlElement, name: string): XmlElement[] =>
  e.children.filter((c) => c.name === name);
const num = (e: XmlElement | undefined): number | undefined => {
  if (e === undefined || e.text === "") return undefined;
  const v = Number(e.text);
  return Number.isFinite(v) ? v : undefined;
};

export interface StationXmlChannel {
  readonly code: string;
  readonly locationCode: string;
  readonly startDate?: string;
  readonly endDate?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly elevationM?: number;
  readonly depthM?: number;
  readonly azimuthDeg?: number;
  readonly dipDeg?: number;
  readonly sampleRateHz?: number;
  /** Overall sensitivity (output units per input unit) at `sensitivityFrequencyHz`. */
  readonly sensitivity?: number;
  readonly sensitivityFrequencyHz?: number;
  readonly inputUnits?: string;
  readonly outputUnits?: string;
}

export interface StationXmlStation {
  readonly code: string;
  readonly siteName?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly elevationM?: number;
  readonly channels: StationXmlChannel[];
}

export interface StationXmlNetwork {
  readonly code: string;
  readonly description?: string;
  readonly stations: StationXmlStation[];
}

/** Drops undefined members: optional fields are absent, never `undefined` (exact optional types). */
type Compact<T> = { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

function compact<T extends object>(o: T): Compact<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Compact<T>;
}

/** Reads the essentials of an FDSN StationXML document. */
export function readStationXml(xml: string): StationXmlNetwork[] {
  const doc = parseXml(xml);
  if (doc.name !== "FDSNStationXML") throw new SyntaxError("not an FDSN StationXML document");
  return children(doc, "Network").map((n) =>
    compact({
      code: n.attrs["code"] ?? "",
      description: child(n, "Description")?.text,
      stations: children(n, "Station").map((s) =>
        compact({
          code: s.attrs["code"] ?? "",
          siteName: child(child(s, "Site") ?? s, "Name")?.text,
          latitude: num(child(s, "Latitude")),
          longitude: num(child(s, "Longitude")),
          elevationM: num(child(s, "Elevation")),
          channels: children(s, "Channel").map((c) => {
            const sens = child(child(c, "Response") ?? c, "InstrumentSensitivity");
            return compact({
              code: c.attrs["code"] ?? "",
              locationCode: c.attrs["locationCode"] ?? "",
              startDate: c.attrs["startDate"],
              endDate: c.attrs["endDate"],
              latitude: num(child(c, "Latitude")),
              longitude: num(child(c, "Longitude")),
              elevationM: num(child(c, "Elevation")),
              depthM: num(child(c, "Depth")),
              azimuthDeg: num(child(c, "Azimuth")),
              dipDeg: num(child(c, "Dip")),
              sampleRateHz: num(child(c, "SampleRate")),
              sensitivity: sens === undefined ? undefined : num(child(sens, "Value")),
              sensitivityFrequencyHz:
                sens === undefined ? undefined : num(child(sens, "Frequency")),
              inputUnits:
                sens === undefined
                  ? undefined
                  : child(child(sens, "InputUnits") ?? sens, "Name")?.text,
              outputUnits:
                sens === undefined
                  ? undefined
                  : child(child(sens, "OutputUnits") ?? sens, "Name")?.text,
            });
          }),
        }),
      ),
    }),
  );
}
