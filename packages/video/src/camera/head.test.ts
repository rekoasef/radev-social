import { describe, expect, it } from "vitest";
import { cleanHead } from "./head";

const [width, height] = [200, 300];
const face = { x: 0.5, y: 0.5, h: 0.25 };
/** A round head over some shoulders, and what `more` adds. */
const matte = (more: (x: number, y: number) => boolean = () => false) => ({
  width,
  height,
  alpha: Uint8Array.from({ length: width * height }, (_, i) => {
    const [x, y] = [i % width, Math.floor(i / width)];
    const head = Math.hypot(x - 100, y - 140) < 48;
    return head || (y > 200 && Math.abs(x - 100) < 80) || more(x, y) ? 255 : 0;
  }),
});
const point = (m: { alpha: Uint8Array }, x: number, y: number) => m.alpha[y * width + x];

describe("the head over the panel (ADR 0054)", () => {
  it("leaves the head as it is", () => {
    const { alpha } = matte();
    const cut = cleanHead(matte(), face).alpha;
    expect(alpha.filter((a, i) => a !== cut[i]).length).toBeLessThan(40);
  });

  it("takes out what was behind it and sticks out of the hair", () => {
    const fan = (x: number, y: number) => Math.hypot(x - 100, y - 88) < 11;
    const cut = cleanHead(matte(fan), face);
    expect(point(cut, 100, 82)).toBe(0);
    expect(point(cut, 100, 96)).toBe(255);
  });

  it("keeps a hand up beside the head and an arm that crosses over it", () => {
    const hand = (x: number, y: number) => x > 170 && x < 182 && y > 40 && y < 210;
    expect(point(cleanHead(matte(hand), face), 176, 60)).toBe(255);
    const arm = (_: number, y: number) => y > 60 && y < 80;
    expect(point(cleanHead(matte(arm), face), 100, 70)).toBe(255);
  });

  it("tightens the edge, with or without a face", () => {
    const soft = { width: 3, height: 1, alpha: Uint8Array.from([60, 150, 240]) };
    const [a, b, c] = cleanHead(soft, null).alpha;
    expect([a, c]).toEqual([0, 255]);
    expect(b).toBeGreaterThan(100);
  });
});
