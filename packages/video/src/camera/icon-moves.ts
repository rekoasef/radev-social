import type { GraphicIcon } from "./graphic-icons";

// The icons of the panel are alive (ADR 0054): they are drawn line by line and then move like the
// thing they are, while it is the one being named. Everything comes from the frame, so the editor
// and the exported video show the same.

/** Frames an icon takes to be drawn. */
export const ICON_DRAW_FRAMES = 16;
/** Longer than any line of the icons, which are drawn on a 24 × 24 square. */
const LONGEST_LINE = 80;

type Move = "spin" | "beat" | "swing" | "lift" | "right" | "down" | "snip" | "twinkle" | "float";

/** What moves in its own way; the rest just floats. */
const MOVES: Partial<Record<GraphicIcon, Move>> = {
  sun: "spin",
  settings: "spin",
  globe: "swing",
  heart: "beat",
  play: "beat",
  target: "beat",
  mic: "beat",
  pin: "beat",
  warning: "beat",
  bell: "swing",
  clock: "swing",
  key: "swing",
  music: "swing",
  phone: "swing",
  robot: "swing",
  wand: "swing",
  gift: "swing",
  rocket: "lift",
  "arrow-up": "lift",
  chart: "lift",
  cloud: "right",
  truck: "right",
  "arrow-right": "right",
  sliders: "right",
  "arrow-down": "down",
  scissors: "snip",
  sparkles: "twinkle",
  star: "twinkle",
  zap: "twinkle",
  idea: "twinkle",
};

export type IconPose = {
  /** The part of the lines not drawn yet, for `stroke-dashoffset`; null once it is whole. */
  dash: { array: number; offset: number } | null;
  /** In parts of the icon's size. */
  x: number;
  y: number;
  rotate: number;
  scale: number;
};

/** How the icon is `since` frames after it came in. Quiet when it is not its turn. */
export function iconPose(icon: GraphicIcon, since: number, active: boolean): IconPose {
  const drawn = Math.min(1, Math.max(0, since / ICON_DRAW_FRAMES));
  const pose: IconPose = {
    dash:
      drawn < 1 ? { array: LONGEST_LINE, offset: LONGEST_LINE * (1 - drawn * (2 - drawn)) } : null,
    x: 0,
    y: 0,
    rotate: 0,
    scale: 1,
  };
  const t = since - ICON_DRAW_FRAMES;
  if (!active || t <= 0) return pose;
  // It starts moving little by little, so that nothing jumps.
  const ease = Math.min(1, t / 12);
  const wave = (frames: number) => Math.sin((t / frames) * Math.PI * 2) * ease;
  switch (MOVES[icon] ?? "float") {
    case "spin":
      return { ...pose, rotate: (t * t * 1.2) / (t + 12) };
    case "beat":
      // Two beats and a rest.
      return { ...pose, scale: 1 + 0.12 * Math.max(0, wave(13)) * (t % 39 < 26 ? 1 : 0) };
    case "swing": {
      // It rings and calms down, again and again.
      const ring = t % 48;
      return { ...pose, rotate: Math.sin(ring * 0.75) * 14 * Math.exp(-ring / 13) * ease };
    }
    case "lift":
      return { ...pose, y: -0.07 * (1 - Math.cos((t / 30) * Math.PI * 2)) * 0.5 * ease };
    case "right":
      return { ...pose, x: 0.06 * wave(32) };
    case "down":
      return { ...pose, y: 0.06 * wave(26) };
    case "snip":
      return { ...pose, rotate: 9 * wave(12) * (t % 48 < 24 ? 1 : 0) };
    case "twinkle":
      return { ...pose, scale: 1 + 0.09 * wave(22), rotate: 6 * wave(44) };
    case "float":
      return { ...pose, y: 0.035 * wave(44), rotate: 2.5 * wave(60) };
  }
}
