/**
 * Complete recordings in the user's own Firebase project (spec 0109). Same pieces as in MuonHub
 * (spec 0108), other destination. Nothing here talks to MuonHub's project, and the password goes
 * only to the user's: MuonHub never receives it.
 */
import { getApp, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  initializeAuth,
  signInWithEmailAndPassword,
  signOut,
  type Persistence,
} from "firebase/auth";
import {
  Bytes,
  collection,
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getDocsFromServer,
  getFirestore,
  orderBy,
  query,
  writeBatch,
} from "firebase/firestore";
import { v2 } from "@muonhub/shared";
import { parseInput, DataProviderError, mapError } from "./errors.js";
import { parseEntries, type ListResult } from "./quarantine.js";
import {
  createRestorablePersistence,
  exchangeRefreshToken,
  idTokenClaims,
} from "./session-restore.js";
import type { RawPieceUpload } from "./storage.js";

export interface OwnStorageConfig {
  apiKey: string;
  projectId: string;
  emulators?: { auth: string; firestore: { host: string; port: number } };
}

export interface OwnStorage {
  readonly projectId: string;
  /** The signed-in user of the person's own project, or null. */
  uid(): string | null;
  signIn(email: string, password: string): Promise<{ uid: string }>;
  signOut(): Promise<void>;
  getRefreshToken(): string | null;
  /** Node.js only (the agent, after a restart). */
  restore(refreshToken: string): Promise<void>;
  putRawPiece(upload: RawPieceUpload): Promise<"stored" | "duplicate">;
  listRawPieces(streamId: string): Promise<ListResult<v2.RawPiece>>;
  getRawPieceData(streamId: string, pieceId: string): Promise<Uint8Array>;
}

const ROOT = "muonhubRaw";
const TIMEOUT_MS = 30_000;

let connections = 0;

/** Opens the user's project. The session lives in memory: a reload of the page asks again. */
export function connectOwnStorage(config: OwnStorageConfig): OwnStorage {
  connections += 1;
  const appName = `own-storage-${String(connections)}`;
  let app: FirebaseApp;
  try {
    app = getApp(appName);
  } catch {
    app = initializeApp(
      {
        apiKey: config.apiKey,
        projectId: config.projectId,
        authDomain: `${config.projectId}.firebaseapp.com`,
      },
      appName,
    );
  }
  const restorer = createRestorablePersistence();
  const auth = initializeAuth(app, {
    persistence: restorer.persistence as unknown as Persistence,
  });
  const fs = getFirestore(app);
  if (config.emulators !== undefined) {
    connectAuthEmulator(auth, config.emulators.auth, { disableWarnings: true });
    connectFirestoreEmulator(fs, config.emulators.firestore.host, config.emulators.firestore.port);
  }

  const guard = async <T>(operation: () => Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new DataProviderError("unavailable"));
          }, TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      throw mapError(error);
    } finally {
      clearTimeout(timer);
    }
  };
  const pieceRef = (streamId: string, id: string) => doc(fs, ROOT, streamId, "pieces", id);
  const contentsRef = (streamId: string, id: string) =>
    doc(fs, ROOT, streamId, "pieces", id, "contents", "v1");
  const signedIn = (): void => {
    if (auth.currentUser === null) throw new DataProviderError("unauthenticated");
  };

  return {
    projectId: config.projectId,
    uid: () => auth.currentUser?.uid ?? null,
    signIn: (email, password) =>
      guard(async () => ({
        uid: (await signInWithEmailAndPassword(auth, email, password)).user.uid,
      })),
    signOut: () => guard(() => signOut(auth)),
    getRefreshToken: () => auth.currentUser?.refreshToken ?? null,
    restore: (token) =>
      guard(async () => {
        await auth.authStateReady();
        const fresh = await exchangeRefreshToken(config.apiKey, token, config.emulators?.auth);
        const claims = idTokenClaims(fresh.idToken);
        await restorer.seed({
          uid: fresh.uid,
          ...(claims.email === undefined ? {} : { email: claims.email }),
          emailVerified: claims.emailVerified,
          isAnonymous: false,
          providerData: [],
          stsTokenManager: {
            refreshToken: fresh.refreshToken,
            accessToken: fresh.idToken,
            expirationTime: Date.now() + fresh.expiresInSec * 1000,
          },
          apiKey: config.apiKey,
          appName,
        });
        signedIn();
      }),
    putRawPiece: ({ piece: input, data }) =>
      guard(async () => {
        signedIn();
        const piece: v2.RawPiece = { ...parseInput(v2.RawPieceSchema, input) };
        // The trash belongs to MuonHub's space, not to the person's own service.
        delete piece.trashedAt;
        if (data.length !== piece.bytes) throw new DataProviderError("invalid-argument");
        const existing = await getDocFromServer(pieceRef(piece.streamId, piece.id));
        if (existing.exists()) {
          if (existing.get("sha256") !== piece.sha256) throw new DataProviderError("conflict");
          return "duplicate";
        }
        const batch = writeBatch(fs);
        batch.set(pieceRef(piece.streamId, piece.id), piece);
        batch.set(contentsRef(piece.streamId, piece.id), { data: Bytes.fromUint8Array(data) });
        await batch.commit();
        return "stored";
      }),
    listRawPieces: (streamId) =>
      guard(async () => {
        signedIn();
        const snap = await getDocsFromServer(
          query(collection(fs, ROOT, streamId, "pieces"), orderBy("fromTs")),
        );
        return parseEntries(
          snap.docs.map((d) => [d.ref.path, d.data()] as const),
          (_, value) => v2.RawPieceSchema.parse(value),
        );
      }),
    getRawPieceData: (streamId, pieceId) =>
      guard(async () => {
        signedIn();
        const data: unknown = (await getDocFromServer(contentsRef(streamId, pieceId))).get("data");
        if (!(data instanceof Bytes)) throw new DataProviderError("not-found");
        return data.toUint8Array();
      }),
  };
}
