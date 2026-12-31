// The walkthrough's fixtures: a brand, an on-camera edit and one of takes, both in the editor with
// a cut made, and their material (short test videos made with ffmpeg). Plain SQL through `pg`: the
// same shapes the worker saves (the unit tests of lib/camera-cut and lib/edit-cut use them too).
import type pg from "pg";
import { BRAND_NAME, BRAND_SLUG, IDS } from "./env";

type Media = (
  relativePath: string,
  what: { kind: "video"; seconds: number; width: number; height: number } | { kind: "photo" },
) => Promise<void>;

export async function seed(pool: pg.Pool, { media }: { media: Media }) {
  await pool.query(
    `insert into brands (id, slug, name, code_prefix, style_preset) values ($1, $2, $3, 'PRB', 'bold')`,
    [IDS.brand, BRAND_SLUG, BRAND_NAME],
  );
  await cameraEdit(pool, media);
  await takesEdit(pool, media);
  await publishEdit(pool, media);
  await pool.query(
    `insert into edits (id, brand_id, kind, name, brief, facts, format, voice_source, stage)
     values ($1, $2, 'camera', 'Prueba de guion', 'Por qué nuestras remeras duran más.',
       'Desde $12.500 la unidad, entrega en 15 días.', '9x16', 'none', 'uploading')`,
    [IDS.scriptEdit, IDS.brand],
  );
}

async function edit(
  pool: pg.Pool,
  row: { id: string; kind: "camera" | "takes"; name: string; voiceSource: string },
) {
  await pool.query(
    `insert into edits (id, brand_id, kind, name, brief, format, voice_source, stage)
     values ($1, $2, $3, $4, 'Un video de prueba del recorrido.', '9x16', $5, 'editing')`,
    [row.id, IDS.brand, row.kind, row.name, row.voiceSource],
  );
}

async function asset(
  pool: pg.Pool,
  row: {
    id: string;
    editId: string;
    ref: string;
    kind: "video" | "photo";
    recording?: boolean;
    preparedFile: string;
    seconds: number | null;
    width: number;
    height: number;
  },
) {
  await pool.query(
    `insert into edit_assets (id, edit_id, ref, kind, recording, original_name, mime, bytes, seconds,
       width, height, prepared_file, frames, prepared_at)
     values ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10, $11, '[]', now())`,
    [
      row.id,
      row.editId,
      row.ref,
      row.kind,
      row.recording ?? false,
      `${row.ref}.${row.kind === "photo" ? "jpg" : "mp4"}`,
      row.kind === "photo" ? "image/jpeg" : "video/mp4",
      row.seconds,
      row.width,
      row.height,
      row.preparedFile,
    ],
  );
}

async function document(pool: pg.Pool, editId: string, kind: string, data: unknown) {
  await pool.query(
    `insert into edit_documents (edit_id, kind, version, data, origin) values ($1, $2, 1, $3, 'office')`,
    [editId, kind, JSON.stringify(data)],
  );
}

/** «A cámara»: a recording of 12 s, its words and a cut of two pieces. */
async function cameraEdit(pool: pg.Pool, media: Media) {
  const id = IDS.cameraEdit;
  const prepared = `edits/${id}/prepared/v1.mp4`;
  // The prepared copy and the editor's lighter one (`proxyPath`), which the player plays.
  for (const file of [prepared, `edits/${id}/proxy/v1.mp4`]) {
    await media(file, { kind: "video", seconds: 12, width: 540, height: 960 });
  }
  // What the worker leaves when both are exported; the test that gets there writes its document.
  for (const file of ["video", "antes-despues"]) {
    await media(`edits/${id}/render/${file}.mp4`, {
      kind: "video",
      seconds: 6,
      width: 540,
      height: 960,
    });
  }
  await edit(pool, { id, kind: "camera", name: "Prueba a cámara", voiceSource: "none" });
  await asset(pool, {
    id: IDS.cameraRecording,
    editId: id,
    ref: "v1",
    kind: "video",
    recording: true,
    preparedFile: prepared,
    seconds: 12,
    width: 1080,
    height: 1920,
  });
  // A second recording (C10), after the first on the timeline.
  const other = `edits/${id}/prepared/v3.mp4`;
  for (const file of [other, `edits/${id}/proxy/v3.mp4`]) {
    await media(file, { kind: "video", seconds: 5, width: 540, height: 960 });
  }
  await asset(pool, {
    id: IDS.cameraSecond,
    editId: id,
    ref: "v3",
    kind: "video",
    recording: true,
    preparedFile: other,
    seconds: 5,
    width: 1080,
    height: 1920,
  });
  const word = (n: number, text: string, start: number) => ({
    id: n,
    word: text,
    start,
    end: start + 0.8,
  });
  await document(pool, id, "transcript", {
    assetId: IDS.cameraRecording,
    ref: "v1",
    seconds: 18,
    parts: [
      { assetId: IDS.cameraRecording, ref: "v1", from: 0, seconds: 12 },
      { assetId: IDS.cameraSecond, ref: "v3", from: 13, seconds: 5 },
    ],
    phrases: [
      {
        start: 1,
        end: 5,
        words: ["bueno", "hoy", "cortamos", "tela"].map((w, i) => word(i, w, 1 + i)),
      },
      { start: 7, end: 9, words: ["y", "listo"].map((w, i) => word(i + 4, w, 7 + i)) },
      { start: 14, end: 16, words: ["ahora", "parado"].map((w, i) => word(i + 6, w, 14 + i)) },
    ],
  });
  const take = `edits/${id}/prepared/v2.mp4`;
  for (const file of [take, `edits/${id}/proxy/v2.mp4`]) {
    await media(file, { kind: "video", seconds: 6, width: 960, height: 540 });
  }
  await asset(pool, {
    id: IDS.cameraTake,
    editId: id,
    ref: "v2",
    kind: "video",
    preparedFile: take,
    seconds: 6,
    width: 1920,
    height: 1080,
  });
  await document(pool, id, "catalog", {
    clips: [{ assetId: IDS.cameraTake, ref: "v2", seconds: 6 }],
    moments: [
      {
        id: "v2.1",
        clip: "v2",
        from: 0,
        to: 5,
        shows: "Unas manos cortan tela",
        goesWith: ["cortar"],
        steady: true,
        focus: "center",
      },
    ],
  });
  await document(pool, id, "plan", {
    idea: "Cómo se corta la tela.",
    pieces: [
      { first: 1, last: 3, why: "El paso." },
      { first: 4, last: 5, why: "El cierre." },
      { first: 6, last: 7, why: "La otra grabación." },
    ],
    covers: [],
    spelling: [{ id: 1, word: "Hoy" }],
    removed: ["La charla del principio."],
    doubts: [],
    assetId: IDS.cameraRecording,
    recordings: [IDS.cameraRecording, IDS.cameraSecond],
    request: null,
  });
}

/** «Tomas»: a video and a photo, in a cut of two scenes. */
async function takesEdit(pool: pg.Pool, media: Media) {
  const id = IDS.takesEdit;
  const video = `edits/${id}/prepared/v1.mp4`;
  const photo = `edits/${id}/prepared/f1.jpg`;
  for (const file of [video, `edits/${id}/proxy/v1.mp4`]) {
    await media(file, { kind: "video", seconds: 8, width: 960, height: 540 });
  }
  await media(photo, { kind: "photo" });
  await edit(pool, { id, kind: "takes", name: "Prueba de tomas", voiceSource: "none" });
  await asset(pool, {
    id: IDS.takesVideo,
    editId: id,
    ref: "v1",
    kind: "video",
    preparedFile: video,
    seconds: 8,
    width: 1920,
    height: 1080,
  });
  await asset(pool, {
    id: IDS.takesPhoto,
    editId: id,
    ref: "f1",
    kind: "photo",
    preparedFile: photo,
    seconds: null,
    width: 1080,
    height: 1350,
  });
  const scene = (ref: string, from: number, seconds: number) => ({
    asset: ref,
    from,
    seconds,
    say: "",
    title: "",
    chips: [],
    keepSound: false,
    why: "Se ve bien.",
  });
  await document(pool, id, "plan", {
    idea: "Un aviso de prueba.",
    scenes: [scene("v1", 1, 3.5), scene("f1", 0, 3)],
    end: null,
    music: { asset: null, volume: 0.2 },
    missing: [],
    discarded: [],
    questions: [],
    request: null,
  });
}

/** An approved edit with its video and nothing written yet to publish it. */
async function publishEdit(pool: pg.Pool, media: Media) {
  const id = IDS.publishEdit;
  await media(`edits/${id}/render/video.mp4`, {
    kind: "video",
    seconds: 6,
    width: 540,
    height: 960,
  });
  await media(`edits/${id}/render/portada-e2e.jpg`, { kind: "photo" });
  await pool.query(
    `insert into edits (id, brand_id, kind, name, brief, facts, format, voice_source, stage, approved_at)
     values ($1, $2, 'takes', 'Prueba para publicar', 'Un aviso de bolsas.',
       'Desde $12.500 la unidad.', '9x16', 'none', 'approved', now())`,
    [id, IDS.brand],
  );
  await document(pool, id, "render", {
    file: "render/video.mp4",
    seconds: 6,
    bytes: 1000,
    width: 1080,
    height: 1920,
    renderMs: 1,
    planVersion: 1,
    voiceVersion: null,
  });
}
