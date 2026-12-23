// The panel walkthrough's own world (Playwright, `pnpm --filter @radev/web e2e`): a throwaway
// Postgres in memory (PGlite), its own media folder and a test secret. It never touches the local
// database, the real .env or production.
import { tmpdir } from "node:os";
import { join } from "node:path";

export const WEB_PORT = 3100;
export const DB_PORT = 55433;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`;

const ROOT = join(tmpdir(), "radev-e2e");
export const MEDIA_DIR = join(ROOT, "media");
/** The operator's signed-in session, for every test (written by the global setup). */
export const STORAGE_STATE = join(ROOT, "state.json");

/** Only for this throwaway world: the panel's session cookies are signed with it. */
export const AUTH_SECRET = "e2e-only-secret-never-used-outside-the-walkthrough-0001";
export const OPERATOR_EMAIL = "operador@e2e.test";

/** What the test web starts with: nothing from the real .env. */
export const WEB_ENV: Record<string, string> = {
  DATABASE_URL,
  BETTER_AUTH_SECRET: AUTH_SECRET,
  BETTER_AUTH_URL: WEB_URL,
  ALLOWED_EMAILS: OPERATOR_EMAIL,
  GITHUB_CLIENT_ID: "e2e",
  GITHUB_CLIENT_SECRET: "e2e",
  RENDER_TOKEN: "e2e-render-token",
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  MEDIA_DIR,
  NEXT_DIST_DIR: ".next-e2e",
  NEXT_TELEMETRY_DISABLED: "1",
};

// Fixed ids of the fixtures, so the walkthroughs can open them.
export const IDS = {
  brand: "0e2e0000-0000-4000-8000-000000000001",
  cameraEdit: "0e2e0000-0000-4000-8000-000000000010",
  cameraRecording: "0e2e0000-0000-4000-8000-000000000011",
  cameraSecond: "0e2e0000-0000-4000-8000-000000000013",
  cameraTake: "0e2e0000-0000-4000-8000-000000000012",
  takesEdit: "0e2e0000-0000-4000-8000-000000000020",
  takesVideo: "0e2e0000-0000-4000-8000-000000000021",
  takesPhoto: "0e2e0000-0000-4000-8000-000000000022",
  scriptEdit: "0e2e0000-0000-4000-8000-000000000030",
  publishEdit: "0e2e0000-0000-4000-8000-000000000040",
} as const;
export const BRAND_NAME = "Marca de prueba";
export const BRAND_SLUG = "prueba";
