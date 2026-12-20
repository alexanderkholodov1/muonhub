/**
 * Clock synchronization on Windows (spec 0104 FR3): `w32tm /query /status`, which needs no
 * administrator. Its labels are translated with Windows, so the values are read by line position:
 * line 1 the leap indicator, line 2 the stratum. The offset is not claimed.
 */
export function parseW32tmStatus(text: string): { synchronized: boolean } | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
  const value = (i: number): string | undefined => {
    const line = lines[i];
    const colon = line?.indexOf(":") ?? -1;
    return colon < 0 ? undefined : line!.slice(colon + 1).trim();
  };
  const leap = /^(\d)/.exec(value(0) ?? "")?.[1];
  const stratum = /^(\d+)/.exec(value(1) ?? "")?.[1];
  if (leap === undefined || stratum === undefined) return null;
  return { synchronized: Number(leap) <= 2 && Number(stratum) > 0 };
}
