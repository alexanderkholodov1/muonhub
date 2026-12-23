import type { SerialLike } from "@muonhub/app-core/lab/serial";

/** The browser's Web Serial API, or null where it does not exist. */
export const browserSerial = (): SerialLike | null =>
  (globalThis.navigator as (Navigator & { serial?: SerialLike }) | undefined)?.serial ?? null;
