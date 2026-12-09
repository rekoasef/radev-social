import { randomUUID } from "node:crypto";
import {
  appendFile,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";

// Files under MEDIA_DIR (uploaded brand assets; rendered slides from phase 2). The database
// stores paths relative to it, so the folder can move between machines. The folder is only known
// at runtime: the `turbopackIgnore` comments stop Next from tracing the whole project into the
// production build because of these calls.

export function requireMediaDir(): string {
  const dir = process.env.MEDIA_DIR;
  if (!dir) throw new Error("MEDIA_DIR no está definida. Revisá tu .env (ver .env.example).");
  return dir;
}

// Lowercase folders, then a file name without dots at the start: no "..", no hidden files.
const RELATIVE_PATH = /^[a-z0-9-]+(\/[a-z0-9-]+)*\/[a-z0-9][a-z0-9._-]*$/;

/**
 * Absolute path of a file in MEDIA_DIR, or undefined when `relativePath` is not one of ours
 * (e.g. "../.env", absolute paths, backslashes). Safe to call with user input.
 */
export function resolveMediaPath(relativePath: string): string | undefined {
  if (!RELATIVE_PATH.test(relativePath) || relativePath.split("/").includes("..")) {
    return undefined;
  }
  const root = resolve(/*turbopackIgnore: true*/ requireMediaDir());
  const absolute = resolve(root, relativePath);
  return absolute.startsWith(root + sep) ? absolute : undefined;
}

function mustResolve(relativePath: string): string {
  const absolute = resolveMediaPath(relativePath);
  if (!absolute) throw new Error(`Ruta de media inválida: ${relativePath}`);
  return absolute;
}

/** A new, unguessable path for a brand asset. */
export function newBrandAssetPath(brandSlug: string, extension: string): string {
  return `${brandSlug}/brand/${randomUUID()}.${extension}`;
}

/** A new, unguessable path for a screenshot attached to a post (ADR 0024). */
export function newScreenshotPath(brandSlug: string, extension: string): string {
  return `${brandSlug}/screens/${randomUUID()}.${extension}`;
}

/** Writes the whole file or nothing: a half-written file never takes the final name. */
export async function writeMediaFile(relativePath: string, bytes: Uint8Array): Promise<void> {
  const absolute = mustResolve(relativePath);
  await mkdir(/*turbopackIgnore: true*/ dirname(absolute), { recursive: true });
  const temporary = `${absolute}.${randomUUID()}.tmp`;
  try {
    await writeFile(/*turbopackIgnore: true*/ temporary, bytes, { flag: "wx" });
    await rename(/*turbopackIgnore: true*/ temporary, absolute);
  } catch (error) {
    await rm(/*turbopackIgnore: true*/ temporary, { force: true });
    throw error;
  }
}

/** Contents of a file, or undefined when the path is invalid or the file does not exist. */
export async function readMediaFile(relativePath: string): Promise<Buffer | undefined> {
  const absolute = resolveMediaPath(relativePath);
  if (!absolute) return undefined;
  try {
    return await readFile(/*turbopackIgnore: true*/ absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** Size and date of a file, without reading it; undefined like `readMediaFile`. */
export async function statMediaFile(
  relativePath: string,
): Promise<{ size: number; mtimeMs: number } | undefined> {
  const absolute = resolveMediaPath(relativePath);
  if (!absolute) return undefined;
  try {
    const info = await stat(/*turbopackIgnore: true*/ absolute);
    return info.isFile() ? { size: info.size, mtimeMs: info.mtimeMs } : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

const CHUNK_BYTES = 256 * 1024;

/**
 * A file (or the bytes `start`..`end`, both included) in chunks, so big files such as videos never
 * sit whole in memory. The file is opened on the first read and closed when the loop ends or is
 * abandoned. Fails if the file turns out shorter than asked.
 */
export async function* readMediaChunks(
  relativePath: string,
  range?: { start: number; end: number },
): AsyncGenerator<Uint8Array<ArrayBuffer>, void, undefined> {
  const file = await open(/*turbopackIgnore: true*/ mustResolve(relativePath), "r");
  try {
    const end = range?.end ?? (await file.stat()).size - 1;
    let position = range?.start ?? 0;
    while (position <= end) {
      // A new buffer each time: whoever receives the chunk may keep it.
      const buffer = new Uint8Array(Math.min(CHUNK_BYTES, end - position + 1));
      const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
      if (bytesRead === 0)
        throw new Error(`El archivo se acortó mientras se leía: ${relativePath}`);
      position += bytesRead;
      yield buffer.subarray(0, bytesRead);
    }
  } finally {
    await file.close();
  }
}

/** Deletes a file; a file that is already gone is not an error. */
export async function removeMediaFile(relativePath: string): Promise<void> {
  await rm(/*turbopackIgnore: true*/ mustResolve(relativePath), { force: true });
}

/**
 * Adds bytes at the end of a file, creating it (and its folder) if needed. For the parts of a big
 * upload (ADR 0037): whoever calls it decides, from the file's size, whether the part is the next.
 */
export async function appendMediaFile(relativePath: string, bytes: Uint8Array): Promise<void> {
  const absolute = mustResolve(relativePath);
  await mkdir(/*turbopackIgnore: true*/ dirname(absolute), { recursive: true });
  await appendFile(/*turbopackIgnore: true*/ absolute, bytes);
}

/** Moves a file inside MEDIA_DIR (an upload that is complete takes its final name). */
export async function moveMediaFile(from: string, to: string): Promise<void> {
  const target = mustResolve(to);
  await mkdir(/*turbopackIgnore: true*/ dirname(target), { recursive: true });
  await rename(/*turbopackIgnore: true*/ mustResolve(from), target);
}

/** Deletes a folder of MEDIA_DIR with everything in it; a folder already gone is not an error. */
export async function removeMediaFolder(relativePath: string): Promise<void> {
  await rm(/*turbopackIgnore: true*/ mustResolve(relativePath), { recursive: true, force: true });
}

/** The names inside a folder of MEDIA_DIR (files and folders); none if it does not exist. */
export async function listMediaFolder(relativePath: string): Promise<string[]> {
  try {
    return await readdir(/*turbopackIgnore: true*/ mustResolve(relativePath));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** Free bytes on the disk of MEDIA_DIR, for the panel's space warning. */
export async function mediaFreeBytes(): Promise<number> {
  const info = await statfs(/*turbopackIgnore: true*/ resolve(requireMediaDir()));
  return info.bavail * info.bsize;
}
