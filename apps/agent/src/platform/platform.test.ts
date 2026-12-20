/** Spec 0104 CA1: paths, socket addresses, the w32tm parser and `usb-serial:` resolution. */
import { describe, expect, it } from "vitest";
import { resolvePortPath } from "../sources/serial.js";
import { parseW32tmStatus } from "./clock.js";
import { defaultLayout, socketAddress } from "./paths.js";

describe("paths per platform (FR1, FR2)", () => {
  it("keeps Linux unchanged and gives Windows and macOS their own", () => {
    expect(defaultLayout("linux")).toEqual({
      configPath: "/etc/muonhub/agent.json",
      stateDir: "/var/lib/muonhub",
      runtimeDir: "/run/muonhub",
    });
    expect(defaultLayout("win32", { ProgramData: "D:\\Data" })).toEqual({
      configPath: "D:\\Data\\MuonHub\\agent.json",
      stateDir: "D:\\Data\\MuonHub\\state",
      runtimeDir: "D:\\Data\\MuonHub\\run",
    });
    expect(defaultLayout("darwin").stateDir).toBe("/Library/Application Support/MuonHub/state");
  });
  it("uses socket files on POSIX, a named pipe for control on Windows and no raw pipe", () => {
    expect(socketAddress("/run/muonhub", "control", "linux")).toBe("/run/muonhub/control.sock");
    const pipe = socketAddress("C:\\ProgramData\\MuonHub\\run", "control", "win32");
    expect(pipe).toMatch(/^\\\\\.\\pipe\\muonhub-[0-9a-f]{8}-control$/);
    expect(socketAddress("C:\\other\\run", "control", "win32")).not.toBe(pipe);
    expect(socketAddress("C:\\ProgramData\\MuonHub\\run", "raw", "win32")).toBeNull();
  });
});

describe("w32tm /query /status (FR3)", () => {
  const status = (leap: string, stratum: string): string =>
    [
      `Leap Indicator: ${leap}`,
      `Stratum: ${stratum}`,
      "Precision: -23 (119.209ns per tick)",
      "Source: time.windows.com,0x9",
    ].join("\r\n");
  it("is synchronized with leap 0–2 and a stratum above 0", () => {
    expect(parseW32tmStatus(status("0(no warning)", "4 (secondary reference)"))).toEqual({
      synchronized: true,
    });
    expect(parseW32tmStatus(status("3(not synchronized)", "0 (unspecified)"))).toEqual({
      synchronized: false,
    });
  });
  it("reads translated labels by position, and refuses what it cannot read", () => {
    const spanish = "Indicador de salto: 0(sin advertencia)\nEstrato: 3 (referencia secundaria)\n";
    expect(parseW32tmStatus(spanish)).toEqual({ synchronized: true });
    expect(parseW32tmStatus("The service has not been started.")).toBeNull();
  });
});

describe("usb-serial: device paths (FR4)", () => {
  const ports = () =>
    Promise.resolve([
      { path: "COM3", serialNumber: "A1B2" },
      { path: "/dev/tty.usbserial-X", serialNumber: "MAC1" },
      { path: "/dev/cu.usbserial-X", serialNumber: "MAC1" },
    ]);
  it("finds a port by its serial number, preferring cu.* on macOS", async () => {
    expect(await resolvePortPath("usb-serial:A1B2", ports)).toBe("COM3");
    expect(await resolvePortPath("usb-serial:MAC1", ports)).toBe("/dev/cu.usbserial-X");
    expect(await resolvePortPath("/dev/serial/by-id/usb-x", ports)).toBe("/dev/serial/by-id/usb-x");
    await expect(resolvePortPath("usb-serial:NONE", ports)).rejects.toThrow(/NONE/);
  });
});

describe("panel-url listener check off Linux", () => {
  it("accepts only the service as holder of the panel port", async () => {
    const { judgeHolders, parseLsofUids, parseSids, verifyPanelListenerOn } =
      await import("../panel/listener-check.js");
    expect(parseSids("S-1-5-19\r\n\r\nS-1-5-21-1-2-3-1001\n")).toEqual([
      "S-1-5-19",
      "S-1-5-21-1-2-3-1001",
    ]);
    expect(parseLsofUids("p412\nu299\nf7\n")).toEqual(["299"]);
    expect(judgeHolders(["S-1-5-19"], "S-1-5-19", 8787).ok).toBe(true);
    expect(judgeHolders(["S-1-5-19", "S-1-5-21-9"], "S-1-5-19", 8787).reason).toMatch(/S-1-5-21-9/);
    expect(judgeHolders([], "S-1-5-19", 8787).reason).toMatch(/nothing listens/);
    const mac = verifyPanelListenerOn("darwin", 8787, (cmd) =>
      cmd === "id" ? "299\n" : "p1\nu299\n",
    );
    expect(mac.ok).toBe(true);
  });
});
