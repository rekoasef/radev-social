import type { EditUploadZone } from "@radev/core";

// A file of an edit, in parts of 8 MB (ADR 0037): a part that fails is sent again (up to five times,
// waiting longer each time), and the server always says how many bytes it has, so a lost answer
// never duplicates anything.

class Refused extends Error {}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

/** Sends a file and gives its short name (`f2`); null: it arrived, but the answer got lost. */
export async function sendFile(
  editId: string,
  item: { zone: EditUploadZone; file: File; shows?: string },
  onProgress: (sent: number) => void,
): Promise<string | null> {
  const start = await fetch(`/edits/${editId}/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      zone: item.zone,
      name: item.file.name,
      size: item.file.size,
      shows: item.shows,
    }),
  });
  const started = await readJson(start);
  if (!start.ok) throw new Refused(String(started.message ?? "No se pudo empezar la subida."));
  const uploadId = String(started.uploadId);
  const chunk = Number(started.chunkBytes);
  const base = `/edits/${editId}/upload/${uploadId}`;

  let offset = 0;
  let failures = 0;
  while (offset < item.file.size) {
    try {
      const response = await fetch(`${base}?offset=${offset}`, {
        method: "PUT",
        body: item.file.slice(offset, Math.min(offset + chunk, item.file.size)),
      });
      const body = await readJson(response);
      // 409: a gap; the answer says where to go on from.
      if ((response.ok || response.status === 409) && typeof body.received === "number") {
        offset = body.received;
        failures = 0;
        onProgress(offset);
        continue;
      }
      if (response.status < 500) throw new Refused(String(body.message ?? "Parte rechazada."));
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (error instanceof Refused) throw error;
      failures++;
      if (failures > 5) throw new Error("Se cortó la conexión. Probá de nuevo.");
      await wait(1000 * 2 ** failures);
    }
  }

  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(base, { method: "POST" });
      // A 404 after a lost answer: the end already arrived.
      const body = await readJson(response);
      if (response.ok) return typeof body.ref === "string" ? body.ref : null;
      if (response.status === 404 && attempt > 1) return null;
      if (response.status < 500) throw new Refused(String(body.message ?? "No se pudo terminar."));
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (error instanceof Refused || attempt >= 5) throw error;
      await wait(1000 * 2 ** attempt);
    }
  }
}
