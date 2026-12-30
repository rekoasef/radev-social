import type { Matte } from "./big";
import type { CameraFace } from "./shots";

// The person cut out for the panel (ADR 0054): on a light sheet everything around the head shows.
// What was right behind it (a fan, a lamp) comes out stuck to the hair, in some frames and not in
// others, and the blurred edge brings a line of the wall. Pure: one byte per point.

/** Points this transparent or more go out, and this opaque or more stay whole: a tighter edge. */
const EDGE = [70, 225] as const;
/** What sticks out of the hair is as narrow as this, in parts of the face: half its width. */
const NARROW = 0.24;
/** Loose hairs past the round shape of the head that stay, and where they are gone, in points. */
const HAIR = [1.5, 4] as const;

/** Roughly how far each point is from the closest one that counts. */
function distances(width: number, height: number, counts: (i: number) => boolean): Float32Array {
  const far = Float32Array.from({ length: width * height }, (_, i) => (counts(i) ? 0 : 1e6));
  const near = (i: number, j: number, step: number) => {
    far[i] = Math.min(far[i] ?? 0, (far[j] ?? 0) + step);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x > 0) near(i, i - 1, 1);
      if (y > 0) near(i, i - width, 1);
      if (y > 0 && x > 0) near(i, i - width - 1, Math.SQRT2);
      if (y > 0 && x < width - 1) near(i, i - width + 1, Math.SQRT2);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (x < width - 1) near(i, i + 1, 1);
      if (y < height - 1) near(i, i + width, 1);
      if (y < height - 1 && x < width - 1) near(i, i + width + 1, Math.SQRT2);
      if (y < height - 1 && x > 0) near(i, i + width - 1, Math.SQRT2);
    }
  }
  return far;
}

/**
 * The cut out with a tighter edge and without what sticks out over the head. `face`: where it is, in
 * parts of the recording. Only right over the forehead: a hand up beside it stays, and so does an
 * arm that crosses over, which goes on past the sides.
 */
export function cleanHead(matte: Matte, face: CameraFace | null): Matte {
  const { width, height } = matte;
  const [out, whole] = EDGE;
  const alpha = matte.alpha.map((a) =>
    Math.min(255, Math.max(0, Math.round(((a - out) * 255) / (whole - out)))),
  );
  if (!face?.h) return { width, height, alpha };
  const size = face.h * height;
  const radius = NARROW * size;
  const left = Math.max(0, Math.round(face.x * width - size * 0.8));
  const right = Math.min(width, Math.round(face.x * width + size * 0.8));
  const bottom = Math.min(height, Math.round(face.y * height - size * 0.3));
  // Down to the chin, so the forehead counts as the inside of the head.
  const deep = Math.min(height, Math.round(face.y * height + size * 0.5));
  const [w, h] = [right - left, deep];
  if (w <= 0 || bottom <= 0) return { width, height, alpha };
  const at = (i: number) => alpha[Math.floor(i / w) * width + left + (i % w)] ?? 0;
  const inside = distances(w, h, (i) => at(i) < 128);
  const round = distances(w, h, (i) => (inside[i] ?? 0) > radius);
  const [stays, gone] = HAIR;
  for (let y = 0; y < bottom; y++) {
    const row = y * w;
    // Something as wide as the space over the head is not a thing behind it: an arm.
    if (at(row) >= 128 || at(row + w - 1) >= 128) continue;
    for (let x = 0; x < w; x++) {
      const past = (round[row + x] ?? 0) - radius;
      if (past <= stays) continue;
      const i = y * width + left + x;
      alpha[i] = Math.round((alpha[i] ?? 0) * Math.max(0, 1 - (past - stays) / (gone - stays)));
    }
  }
  return { width, height, alpha };
}
