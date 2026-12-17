// Before the walkthroughs: a throwaway Postgres in memory (PGlite, served on a local port so the
// web connects to it as to any Postgres), every migration, the fixtures and the operator's session.
// It lives as long as this process.
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { PgBoss } from "pg-boss";
import {
  AUTH_SECRET,
  DATABASE_URL,
  DB_PORT,
  MEDIA_DIR,
  OPERATOR_EMAIL,
  STORAGE_STATE,
} from "./env";
import { seed } from "./fixtures";

const MIGRATIONS = fileURLToPath(new URL("../../../packages/db/migrations", import.meta.url));

export default async function globalSetup() {
  if (!/@127\.0\.0\.1:55433\//.test(DATABASE_URL))
    throw new Error("El recorrido usa solo su base.");
  await rm(dirname(MEDIA_DIR), { recursive: true, force: true });
  await mkdir(MEDIA_DIR, { recursive: true });

  const db = await PGlite.create();
  const server = new PGLiteSocketServer({
    db,
    host: "127.0.0.1",
    port: DB_PORT,
    // The web's pool, pg-boss and the walkthroughs' own checks, all at once.
    maxConnections: 50,
  } as ConstructorParameters<typeof PGLiteSocketServer>[0]);
  await server.start();

  const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 2 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS });
    // The queue's own tables: the worker makes them in production, and the web only queues.
    const boss = new PgBoss({ connectionString: DATABASE_URL, schema: "pgboss", supervise: false });
    await boss.start();
    await boss.stop({ graceful: false });
    await seed(pool, { media: writeMedia });
    const token = await signIn(pool);
    await writeFile(
      STORAGE_STATE,
      JSON.stringify({
        cookies: [
          {
            name: "better-auth.session_token",
            value: encodeURIComponent(`${token}.${sign(token)}`),
            domain: "localhost",
            path: "/",
            expires: Math.floor(Date.now() / 1000) + 86_400,
            httpOnly: true,
            secure: false,
            sameSite: "Lax",
          },
        ],
        origins: [],
      }),
    );
  } finally {
    await pool.end();
  }

  // No teardown: the database goes with this process, after Playwright stops the web (closing it
  // first would leave the web with its connections cut).
}

/** The operator and a session of a day, as Better Auth stores them after the GitHub sign-in. */
async function signIn(pool: pg.Pool): Promise<string> {
  const userId = randomUUID();
  const token = randomUUID().replaceAll("-", "");
  await pool.query(
    `insert into "user" (id, name, email, email_verified) values ($1, 'Operador', $2, true)`,
    [userId, OPERATOR_EMAIL],
  );
  await pool.query(
    `insert into session (id, token, user_id, expires_at) values ($1, $2, $3, now() + interval '1 day')`,
    [randomUUID(), token, userId],
  );
  return token;
}

/** The cookie's signature, like Better Auth's (HMAC-SHA256 of the token, in base64). */
function sign(value: string): string {
  return createHmac("sha256", AUTH_SECRET).update(value).digest("base64");
}

/**
 * A file of the fixtures' material in MEDIA_DIR: a short test video (color bars and a tone) or a
 * still, made with ffmpeg.
 */
async function writeMedia(
  relativePath: string,
  what: { kind: "video"; seconds: number; width: number; height: number } | { kind: "photo" },
) {
  const out = join(MEDIA_DIR, relativePath);
  await mkdir(dirname(out), { recursive: true });
  const args =
    what.kind === "video"
      ? [
          ...[
            "-f",
            "lavfi",
            "-i",
            `testsrc2=s=${what.width}x${what.height}:r=30:d=${what.seconds}`,
          ],
          ...["-f", "lavfi", "-i", `sine=frequency=330:duration=${what.seconds}`],
          ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"],
          ...["-c:a", "aac", "-shortest", "-movflags", "+faststart"],
        ]
      : ["-f", "lavfi", "-i", "testsrc2=s=1080x1350:d=1", "-frames:v", "1"];
  execFileSync("ffmpeg", ["-v", "error", "-y", ...args, out]);
}
