// The web build's configuration for the isolated emulator project `demo-muonhub`: used by the
// end-to-end suite (e2e/run.mjs) and by local development (scripts/dev-local.mjs), never for a
// cloud project.
export const EMULATOR_ENV = {
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_FIREBASE_API_KEY: "demo-api-key",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo-muonhub.firebaseapp.com",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-muonhub",
  NEXT_PUBLIC_FIREBASE_DATABASE_URL: "https://demo-muonhub-default-rtdb.firebaseio.com",
  NEXT_PUBLIC_FIREBASE_APP_ID: "1:0:web:demo",
  NEXT_PUBLIC_USE_EMULATORS: "1",
  NEXT_PUBLIC_EMULATOR_HOST: "127.0.0.1",
  NEXT_PUBLIC_AUTH_GOOGLE: "0",
  // The Demo sign-in button (features/auth/demo.ts); shown only when USE_EMULATORS is also "1".
  NEXT_PUBLIC_DEMO_LOGIN: "1",
};
