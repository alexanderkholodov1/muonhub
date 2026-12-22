/** Spec 0102 CA3, CA4: the serial reader and the drawing of the plates. */
import { describe, expect, it } from "vitest";
import { v2 } from "@muonhub/shared";
import { facesOf } from "./box3d";
import { lineCutter, reader, readPort, type SerialPortLike } from "./serial";

const LINE = "270 111753 60 1881 0.9 76501.6 27.1 46100 0 COSMIC";
const munra = v2.BUILTIN_DEVICE_TYPES.find((d) => d.id === "munra")!;

describe("a detector read by the browser", () => {
  it("cuts lines whatever the pieces, also two records without a line break", () => {
    const text = `${LINE}\r\n${LINE}${LINE}\n${LINE}\r`;
    for (const size of [1, 7, 1000]) {
      const cut = lineCutter();
      const out: string[] = [];
      for (let i = 0; i < text.length; i += size) out.push(...cut(text.slice(i, i + size)));
      out.push(...cut("\n"));
      expect(out).toEqual([LINE, LINE, LINE, LINE]);
    }
  });

  it("counts events and lines not understood, skips the first cut line, and closes the port", async () => {
    let closed = 0;
    const text = `53 60 COSMIC\n${LINE}\n1 2 broken\n${LINE}\n`;
    const port: SerialPortLike = {
      open: async () => undefined,
      close: async () => void (closed += 1),
      readable: new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode(text));
        },
      }),
    };
    const control = new AbortController();
    let tally = { events: [] as v2.LiveEvent[], unread: 0, total: 0, lastLine: "" };
    const take = reader(munra);
    await readPort(
      port,
      9600,
      (lines) => {
        tally = take(tally, lines, 5);
        control.abort();
      },
      control.signal,
    );
    expect(tally).toMatchObject({ total: 2, unread: 1, lastLine: LINE });
    expect(tally.events[0]).toEqual({ t: 5, amplitude: 0.9 });
    expect(closed).toBe(1);
  });
});

describe("plates in space", () => {
  const plate = (id: string, z: number, tiltDeg = 0) => ({
    id,
    label: id,
    x: 0,
    y: 0,
    z,
    side: 10,
    thickness: 1,
    tiltDeg,
  });
  it("seen from above, the upper plate is drawn last and shows its whole face", () => {
    const faces = facesOf([plate("top", 5), plate("bottom", -5)], 0, 90);
    expect(faces.at(-1)?.id).toBe("top");
    expect(faces.at(-1)?.light).toBeCloseTo(1);
    const xs = faces.at(-1)!.points.map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(10);
  });
  it("a plate on edge, seen from above, shows its thickness", () => {
    const ys = facesOf([plate("a", 0, 90)], 0, 90).flatMap((f) => f.points.map((p) => p[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(1);
  });
});
