/**
 * DataProviderV2 — the v2 data layer contract (specs 0083 and 0084), split by responsibility.
 *
 * Rules every implementation follows:
 * - create and metadata-update are separate operations (a create never overwrites; an update never
 *   changes immutable fields);
 * - minutes are write-once; a minute that already exists is reported, never replaced;
 * - invalid stored records come back as quarantine counts, never silently dropped;
 * - every failure is a {@link DataProviderError}; nothing is swallowed;
 * - reads come from the server, never from the SDK's local cache: a document with a write still
 *   pending in the SDK is refused with `outcome-unknown`, and a Realtime Database read is made only
 *   while connected (`unavailable` otherwise). A read can therefore confirm a write (read-back);
 * - there is no Cloud Storage API (ADR-005).
 */
import type { v2 } from "@muonhub/shared";
import type { ListResult, Page } from "./quarantine.js";
import type { MinuteRangeQuery } from "./pagination.js";
import type { ScienceApi } from "./science-api.js";
import type { SampledApi } from "./sampled.js";
import type { CatalogueApi } from "./catalogue.js";
import { DataProviderError } from "./errors.js";
import type { OperationsApi } from "./operations.js";
import type { FlagsApi } from "./flags.js";
import type { NotificationsApi } from "./notifications.js";
import type { OwnershipApi } from "./ownership.js";
import type { StorageApi } from "./storage.js";

export type Unsubscribe = () => void;

/** Subscription handlers: data, plus an error channel and an invalid-record channel. */
export interface SubscriptionHandlers<T> {
  onData(value: T): void;
  /** Called when the subscription fails (e.g. permission denied); it is then dead. */
  onError(error: Error): void;
  /** Called for a stored record that failed validation (quarantined, not delivered). */
  onInvalid(entry: { key: string; reason: string }): void;
}

// ── Auth and identity ──────────────────────────────────────────────────────────────────────────

export interface AuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

export interface AuthApi {
  currentUser(): AuthUser | null;
  onAuthChange(handlers: {
    onChange(user: AuthUser | null): void;
    onError(error: Error): void;
  }): Unsubscribe;
  signInWithEmail(email: string, password: string): Promise<AuthUser>;
  createAccount(email: string, password: string): Promise<AuthUser>;
  /** Resolves identically for known and unknown email addresses (no account enumeration). */
  sendPasswordReset(email: string): Promise<void>;
  /** Sends a verification message to the signed-in user without changing verification state. */
  sendEmailVerification(): Promise<void>;
  /** Browser popup sign-in using the enabled Google provider. */
  signInWithGoogle(): Promise<AuthUser>;
  /** Refreshes account state and notifies auth subscribers; null when signed out. */
  reloadUser(): Promise<AuthUser | null>;
  signOut(): Promise<void>;
}

/**
 * Persisting a session without the password (the device agent, spec 0087 FR11). Only the refresh
 * token is ever stored by the caller.
 */
export interface SessionRestoreApi {
  /** The current refresh token after a successful sign-in, or null when signed out. */
  getRefreshToken(): string | null;
  /**
   * Signs in with a stored refresh token. Fails with `unauthenticated` when the token is revoked,
   * expired or its account is disabled or deleted; with `unavailable` when the service cannot be
   * reached (the token may still be good).
   */
  signInWithRefreshToken(token: string): Promise<AuthUser>;
  /** Forces a token refresh: false when the session is no longer valid; throws when it cannot tell. */
  checkSession(): Promise<boolean>;
}

export interface IdentityApi {
  /**
   * Creates `users/{uid}`, claims `usernames/{username}` and writes the public profile in one
   * atomic write.
   */
  createUserProfile(user: v2.User): Promise<void>;
  getUser(uid: string): Promise<v2.User | null>;
  updateDisplayName(uid: string, displayName: string): Promise<void>;
  /** Resolves a username to its owner (for sharing by username). */
  findUidByUsername(username: string): Promise<string | null>;
  /**
   * Another user's public profile (display name and username, never the email), or null when the
   * user has not published one. Signed-in users only.
   */
  getPublicProfile(uid: string): Promise<v2.PublicProfile | null>;
  /**
   * Writes the signed-in user's public profile as a copy of their own profile (accounts created
   * before public profiles existed, or after an out-of-band change). Returns what was written.
   */
  publishPublicProfile(): Promise<v2.PublicProfile>;
}

// ── Stations, members, transfers ───────────────────────────────────────────────────────────────

/** Fields of a station that owners and editors may change. */
export interface StationMetadataPatch {
  name?: string;
  timezone?: string;
  institutionId?: string;
}

/** Fields only the owner may change (spec 0084 FR7, FR13). */
export interface StationOwnerPatch extends StationMetadataPatch {
  location?: v2.StationLocation;
  publicPrecision?: v2.PublicPrecision;
  visibility?: v2.Visibility;
  /** Only for a place created as an experiment (spec 0110). */
  experiment?: v2.Experiment;
}

export interface StationsApi {
  /**
   * Creates a station: mirror first, then station (+ projection when public). The id must be
   * a random id without the owner uid (see `newStationId`). Fails with `already-exists` when the id is taken.
   * Ordering: grants (addMember, role upgrade, visibility to public) write Firestore first and then
   * the mirror; revocations write the mirror first; the first write is rolled back if the second
   * fails.
   */
  createStation(station: v2.Station): Promise<void>;
  getStation(stationId: string): Promise<v2.Station | null>;
  /** Stations owned by the signed-in user, without the deleted ones. */
  listMyStations(): Promise<ListResult<v2.Station>>;
  /** Stations the signed-in user belongs to as editor or viewer. */
  listSharedWithMe(): Promise<ListResult<{ station: v2.Station; role: v2.MemberRole }>>;
  /**
   * Updates station fields. The projection and the access mirror are updated in the same
   * operation when the change affects them (mirror first when rights shrink). Safe with several
   * people editing at once: each keeps the fields they changed. Repeating a visibility change that
   * was cut half-way finishes it.
   */
  updateStation(stationId: string, patch: StationOwnerPatch): Promise<void>;
  /** Recomputes the public projection (device count, active flag); owner only. */
  refreshPublicProjection(stationId: string): Promise<void>;
  /** One public projection, or null. Readable without an account. */
  getPublicStation(stationId: string): Promise<v2.PublicStation | null>;
  /**
   * Public projections, in id order. The rules require a page size of at most 100, so this is
   * paged: pass `nextCursor` back until it is `null`. A full page may be followed by an empty one.
   */
  listPublicStations(options?: {
    limit?: number;
    cursor?: string | null;
  }): Promise<Page<v2.PublicStation>>;

  listMembers(stationId: string): Promise<ListResult<v2.StationMember>>;
  /**
   * Fails with `already-exists` for someone who is a member; when they have the same role, their
   * access to the data is written again first, so repeating an interrupted call finishes it.
   */
  addMember(stationId: string, uid: string, role: v2.MemberRole): Promise<void>;
  changeMemberRole(stationId: string, uid: string, role: v2.MemberRole): Promise<void>;
  removeMember(stationId: string, uid: string): Promise<void>;
  /**
   * The signed-in member leaves: their own mirror entries are removed first (the rules allow
   * self-removal), then the membership document.
   */
  leaveStation(stationId: string): Promise<void>;

  /**
   * Checks that everything about an owned station agrees (who reads its data, who its devices belong
   * to, who is charged for its space) and corrects what an interrupted operation left behind. Meant
   * to be called when an owner opens a station; `ok` costs only reads.
   */
  repairStation(stationId: string): Promise<"ok" | "repaired">;

  /**
   * Takes over the RTDB mirror (after accepting or restoring a station) and re-shares it with the
   * Firestore members. Can be repeated.
   */
  claimStationMirror(stationId: string): Promise<void>;
  getTransfer(transferId: string): Promise<v2.OwnershipTransfer | null>;
}

// ── Devices, device types, calibrations ────────────────────────────────────────────────────────

export interface DeviceMetadataPatch {
  label?: string;
  serial?: string;
  geometry?: v2.Geometry;
  saturation?: { value: number; unit: v2.AmplitudeUnit };
  status?: v2.Device["status"];
}

export interface DevicesApi {
  createDevice(device: v2.Device): Promise<void>;
  getDevice(deviceId: string): Promise<v2.Device | null>;
  listDevices(stationId: string): Promise<ListResult<v2.Device>>;
  updateDevice(deviceId: string, patch: DeviceMetadataPatch): Promise<void>;

  /** Publishes a device type version (create-only) and moves the current pointer to it. */
  publishDeviceType(deviceType: v2.DeviceType): Promise<void>;
  getDeviceType(id: string, version?: number): Promise<v2.DeviceType | null>;
  /**
   * Published device types (`builtin`, `verified`); for a signed-in user also the shared ones
   * (`community`, `review`) and their own in any status — exactly what the rules let a non-admin
   * read (spec 0098 FR5). At most `LIST_LIMIT` of each kind, `truncated` when there are more; with
   * `status`, only the types in it, so none is hidden by many of another.
   */
  listDeviceTypes(status?: v2.DeviceTypeStatus): Promise<ListResult<v2.DeviceType>>;

  /** Calibrations are append-only: a new version is a new document. */
  addCalibration(calibration: v2.Calibration): Promise<void>;
  listCalibrations(deviceId: string): Promise<ListResult<v2.Calibration>>;

  getAssembly(stationId: string): Promise<v2.Assembly | null>;
  putAssembly(assembly: v2.Assembly): Promise<void>;
}

// ── Streams and sessions ───────────────────────────────────────────────────────────────────────

export interface SessionEnd {
  endedAt: number;
  endReason: v2.EndReason;
  counters?: v2.SessionCounters;
}

/** Options of {@link StreamsApi.createStream}. */
export interface CreateStreamOptions {
  /**
   * History streams only (`origin: "import"`, spec 0103 FR4): the earliest minute the stream will
   * accept, at or before its creation (default: its creation time).
   */
  since?: number;
}

/** The earliest `since` a history stream may declare (2010-01-01 UTC), as the rules enforce. */
export const HISTORY_SINCE_MIN = Date.UTC(2010, 0, 1);

/** Checks the `since` option against the stream; returns the `since` to store. */
export function streamSince(stream: v2.Stream, options?: CreateStreamOptions): number {
  if (options?.since === undefined) return stream.createdAt;
  if (stream.origin !== "import") {
    throw new DataProviderError("invalid-argument", {
      message: "Only a history stream (origin import) may start before its creation.",
    });
  }
  const since = options.since;
  if (!Number.isInteger(since) || since < HISTORY_SINCE_MIN || since > stream.createdAt) {
    throw new DataProviderError("invalid-argument", {
      message: "A history stream's since must be between 2010-01-01 and its creation.",
    });
  }
  return since;
}

export interface StreamsApi {
  /**
   * Mirror (`streamStation`) first, then the stream document. A history stream
   * (`origin: "import"`) gets `history: true` in the mirror and may take an earlier `since`.
   */
  createStream(stream: v2.Stream, options?: CreateStreamOptions): Promise<void>;
  getStream(streamId: string): Promise<v2.Stream | null>;
  listStreams(stationId: string): Promise<ListResult<v2.Stream>>;
  /**
   * Moves an imported recording to another station or experiment of the same owner (spec 0110). Only
   * its link changes; the device it was recorded with is copied there. Can be repeated.
   */
  moveHistoryStream(streamId: string, toStationId: string): Promise<void>;
  setStreamStatus(streamId: string, status: v2.Stream["status"]): Promise<void>;

  startSession(session: v2.Session): Promise<void>;
  /** Updates the counters of an open session; counters only grow (spec 0084 FR11). */
  updateSessionCounters(
    streamId: string,
    sessionId: string,
    counters: v2.SessionCounters,
  ): Promise<void>;
  /** Closes a session once; fails with `conflict` if it is already closed. */
  endSession(streamId: string, sessionId: string, end: SessionEnd): Promise<void>;
  /**
   * One session by id, read from the server (never from a local cache); `null` when absent.
   * Throws `outcome-unknown` while a local write to it is still pending in the SDK.
   */
  getSession(streamId: string, sessionId: string): Promise<v2.Session | null>;
  /** Newest first. */
  listSessions(streamId: string, options?: { limit?: number }): Promise<ListResult<v2.Session>>;
}

// ── Minutes, day summaries ─────────────────────────────────────────────────────────────────────

export interface WriteMinutesResult {
  written: number;
  /** Timestamps that already existed; they were left untouched (write-once). */
  alreadyExisted: number[];
  /**
   * For every skipped minute, the session id stored there, so the caller can tell its own earlier
   * write (same session: a harmless replay) from a conflicting one (different session). `null` when
   * the stored value has no readable session id.
   */
  existing: { ts: number; sessionId: string | null }[];
}

export interface MinutesApi {
  /**
   * Write-once. Existing minutes are reported in `alreadyExisted`/`existing`, never overwritten.
   * Not atomic across chunks: when a chunk fails (after one re-read and retry of only the missing
   * keys) the thrown {@link DataProviderError} carries `partial: { writtenSoFar, pending }`; a
   * timeout leaves that chunk in `pending` with code `outcome-unknown`.
   */
  writeMinutes(streamId: string, records: readonly v2.MinuteRecord[]): Promise<WriteMinutesResult>;
  /** Cursor-paginated range read, `fromTs` inclusive and `toTs` exclusive, oldest first. */
  readMinutes(streamId: string, query: MinuteRangeQuery): Promise<Page<v2.MinuteRecord>>;
  /**
   * The same read for a public station, without an account and without opening a Realtime Database
   * connection (spec 0107): at most 7 days per query and 1440 minutes per page.
   */
  readPublicMinutes(streamId: string, query: MinuteRangeQuery): Promise<Page<v2.MinuteRecord>>;
}

export interface DaySummariesApi {
  /** Replaces the summary of one stream-day (it is recomputed from minutes as they arrive). */
  putDaySummary(summary: v2.DaySummary): Promise<void>;
  /** Throws `invalid-data` if the stored document does not validate. */
  getDaySummary(streamId: string, day: string): Promise<v2.DaySummary | null>;
  /**
   * Days `fromDay`..`toDay` inclusive (`YYYY-MM-DD`), oldest first; days with no data are absent.
   * Page size is at most 100 (the rules bound list queries); a full page may be followed by an
   * empty one.
   */
  listDaySummaries(
    streamId: string,
    fromDay: string,
    toDay: string,
    options?: { limit?: number; cursor?: string | null },
  ): Promise<Page<v2.DaySummary>>;
}

/** Muography derived counts (spec 0096 FR16): one create-only document per stream, session, hour. */
export interface MuographyApi {
  /** Creates the hour document; `already-exists` when it was written before (write-once). */
  putMuographyHour(hour: v2.MuographyHour): Promise<void>;
  /**
   * Hours with `fromHour <= hourStart < toHour` (epoch ms), oldest first, at most 200 per page;
   * invalid stored documents are quarantined.
   */
  listMuographyHours(
    streamId: string,
    fromHour: number,
    toHour: number,
    options?: { limit?: number; cursor?: string | null },
  ): Promise<Page<v2.MuographyHour>>;
}

// ── Live window and status ─────────────────────────────────────────────────────────────────────

export interface PruneResult {
  removed: number;
  /** Expired-looking entries that were not ours and were left alone. */
  skipped: number;
}

export interface LiveApi {
  /**
   * Whether the live channel is connected, now and on every change. While it is not, live events
   * and status stop arriving without an error: what is on screen is old. It uses one of the limited
   * live connections, so subscribe only next to live data.
   */
  subscribeConnection(onChange: (connected: boolean) => void): Unsubscribe;
  /** Batched push with unique, time-ordered keys. */
  pushLiveEvents(streamId: string, events: readonly v2.LiveEvent[]): Promise<{ pushed: number }>;
  /**
   * Deletes entries older than the retention window, downloading only the expired ones. `nowMs` is
   * clamped to the local clock plus a small skew allowance, so a bad argument cannot delete live
   * data. On a partial failure the error carries `partial: { removed }`.
   */
  pruneLive(streamId: string, nowMs?: number): Promise<PruneResult>;
  /** Delivers the current window once, then only new events. */
  subscribeLive(streamId: string, handlers: SubscriptionHandlers<v2.LiveEvent>): Unsubscribe;
}

export interface StatusApi {
  /** Writes `status/{streamId}`; with `publish: true` also `statusPublic/{streamId}` atomically. */
  setStatus(
    streamId: string,
    status: v2.StreamStatus,
    options?: { publish?: boolean },
  ): Promise<void>;
  getStatus(streamId: string): Promise<v2.StreamStatus | null>;
  subscribeStatus(
    streamId: string,
    handlers: SubscriptionHandlers<v2.StreamStatus | null>,
  ): Unsubscribe;
  getStatusPublic(streamId: string): Promise<v2.StreamStatusPublic | null>;
  subscribeStatusPublic(
    streamId: string,
    handlers: SubscriptionHandlers<v2.StreamStatusPublic | null>,
  ): Unsubscribe;
}

export interface DataProviderV2
  extends
    AuthApi,
    SessionRestoreApi,
    IdentityApi,
    StationsApi,
    OwnershipApi,
    StorageApi,
    DevicesApi,
    StreamsApi,
    MinutesApi,
    SampledApi,
    DaySummariesApi,
    MuographyApi,
    LiveApi,
    StatusApi,
    ScienceApi,
    CatalogueApi,
    OperationsApi,
    FlagsApi,
    NotificationsApi {
  /** Releases connections. */
  close(): Promise<void>;
}
