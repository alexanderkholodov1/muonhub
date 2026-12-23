/**
 * Shared setup of the emulator suites: providers with real client identities, and admin-bypass
 * reads and writes to plant the states an interrupted operation leaves behind.
 */
import { describe } from "vitest";
import { createFirebaseProviderV2 } from "./firebase-provider.js";
import type { DataProviderV2 } from "./interface.js";

const authHost = process.env["FIREBASE_AUTH_EMULATOR_HOST"];
const firestoreHost = process.env["FIRESTORE_EMULATOR_HOST"];
const databaseHost = process.env["FIREBASE_DATABASE_EMULATOR_HOST"];
const emulatorOn = Boolean(authHost && firestoreHost && databaseHost);
export const describeEmu: (name: string, body: () => void) => void = emulatorOn
  ? describe
  : describe.skip;

export const PROJECT = "demo-muonhub";
export const DB_NS = `${PROJECT}-default-rtdb`;

function hostPort(value: string | undefined): { host: string; port: number } {
  const [host, port] = (value ?? "127.0.0.1:0").split(":");
  return { host: host ?? "127.0.0.1", port: Number(port) };
}

let appSeq = 0;
/** The Firebase app behind each provider (to take it offline in a test). */
export const appNames = new WeakMap<DataProviderV2, string>();
export function connect(): DataProviderV2 {
  appSeq += 1;
  const appName = `v2-test-${appSeq}-${Date.now()}`;
  const provider = createFirebaseProviderV2({
    apiKey: "fake-api-key",
    projectId: PROJECT,
    databaseURL: `https://${DB_NS}.firebaseio.com`,
    appName,
    emulators: {
      auth: `http://${authHost}`,
      firestore: hostPort(firestoreHost),
      database: hostPort(databaseHost),
    },
  });
  appNames.set(provider, appName);
  return provider;
}

/** Admin-bypass seeding through the emulators' REST APIs (`Authorization: Bearer owner`). */
export async function seedRtdb(path: string, value: unknown): Promise<void> {
  const res = await fetch(`http://${databaseHost}/${path}.json?ns=${DB_NS}`, {
    method: "PUT",
    headers: { Authorization: "Bearer owner" },
    body: JSON.stringify(value),
  });
  if (!res.ok) throw new Error(`seed failed: ${res.status}`);
}

export async function readRtdb(path: string): Promise<unknown> {
  const res = await fetch(`http://${databaseHost}/${path}.json?ns=${DB_NS}`, {
    headers: { Authorization: "Bearer owner" },
  });
  return (await res.json()) as unknown;
}

/** Firestore REST value encoding, for admin-bypass seeding of a document. */
function firestoreValue(value: unknown): unknown {
  if (value === null) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  const fields = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => [k, firestoreValue(v)]);
  return { mapValue: { fields: Object.fromEntries(fields) } };
}

export async function seedFirestore(path: string, data: Record<string, unknown>): Promise<void> {
  const url = `http://${firestoreHost}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: (firestoreValue(data) as { mapValue: { fields: unknown } }).mapValue.fields,
    }),
  });
  if (!res.ok) throw new Error(`seed failed: ${res.status}`);
}

export async function waitFor(predicate: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

export interface Actor {
  provider: DataProviderV2;
  uid: string;
}

let counter = 0;
export async function newActor(): Promise<Actor> {
  counter += 1;
  const provider = connect();
  const email = `actor${counter}-${Date.now()}@example.org`;
  const user = await provider.createAccount(email, "CorrectHorse123!");
  const username = `user${counter}x${Date.now().toString(36)}`.slice(0, 30);
  await provider.createUserProfile({
    schemaVersion: 2,
    uid: user.uid,
    displayName: `Actor ${counter}`,
    username,
    email,
    createdAt: Date.now(),
  });
  return { provider, uid: user.uid };
}

export async function deleteFirestore(path: string): Promise<void> {
  const url = `http://${firestoreHost}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`;
  const res = await fetch(url, { method: "DELETE", headers: { Authorization: "Bearer owner" } });
  if (!res.ok) throw new Error(`delete failed: ${res.status}`);
}
