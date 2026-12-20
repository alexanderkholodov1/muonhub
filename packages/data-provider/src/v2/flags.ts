/**
 * Feature flags from Firebase Remote Config (OPS-14, D13). Any failure leaves the defaults of
 * `FEATURE_FLAG_DEFAULTS` (every PoC off) and says so in `status`, which the admin area shows.
 */
import type { FirebaseApp } from "firebase/app";
import {
  fetchAndActivate,
  getRemoteConfig,
  getValue,
  isSupported,
  type RemoteConfig,
} from "firebase/remote-config";
import { v2 } from "@muonhub/shared";

export interface FlagsSnapshot {
  flags: v2.FeatureFlags;
  /**
   * `remote`: values published in Remote Config; `defaults`: nothing fetched yet or nothing
   * published; `failed`: the fetch failed (defaults or the last activated values apply);
   * `unavailable`: no Remote Config here (emulators, a non-browser runtime).
   */
  status: "remote" | "defaults" | "failed" | "unavailable";
}

export interface FlagsApi {
  getFeatureFlags(): Promise<FlagsSnapshot>;
}

/** How often the browser may fetch new values (Remote Config throttles more frequent fetches). */
export const FLAGS_FETCH_INTERVAL_MS = 60 * 60_000;

export function defaultFlags(): v2.FeatureFlags {
  return { ...v2.FEATURE_FLAG_DEFAULTS };
}

function read(rc: RemoteConfig): { flags: v2.FeatureFlags; remote: boolean } {
  const flags = defaultFlags();
  let remote = false;
  for (const name of v2.FEATURE_FLAGS) {
    const value = getValue(rc, name);
    if (value.getSource() === "remote") remote = true;
    flags[name] = v2.flagValue(value.asString(), v2.FEATURE_FLAG_DEFAULTS[name]);
  }
  return { flags, remote };
}

export function firebaseFlags(app: FirebaseApp, enabled: boolean): FlagsApi {
  let rc: Promise<RemoteConfig | null> | null = null;
  const instance = (): Promise<RemoteConfig | null> => {
    rc ??= (async () => {
      if (!enabled || !(await isSupported().catch(() => false))) return null;
      const config = getRemoteConfig(app);
      config.settings.minimumFetchIntervalMillis = FLAGS_FETCH_INTERVAL_MS;
      config.defaultConfig = Object.fromEntries(
        v2.FEATURE_FLAGS.map((f) => [f, String(v2.FEATURE_FLAG_DEFAULTS[f])]),
      );
      return config;
    })();
    return rc;
  };
  return {
    async getFeatureFlags() {
      const config = await instance();
      if (config === null) return { flags: defaultFlags(), status: "unavailable" };
      try {
        await fetchAndActivate(config);
      } catch {
        return { flags: read(config).flags, status: "failed" };
      }
      const { flags, remote } = read(config);
      return { flags, status: remote ? "remote" : "defaults" };
    },
  };
}
