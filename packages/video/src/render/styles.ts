import { DEFAULT_VIDEO_STYLE, type VideoStyle } from "@radev/core";

// How each editing style looks (ADR 0040). Plain data, no React: the composition, the still frame
// and the tests read the same thing. A style never changes timing: the entrance happens inside
// the scene, so the video lasts the same with any style.

export type StyleLook = {
  /** Behind the photo (seen in the entrance and around a whole photo). */
  background: string;
  photo: {
    /** CSS filter of the photo. */
    filter: string;
    /** Color layer over the photo and how it blends, or null. `multiply` also tints the whites. */
    tint: { color: string; blend: "soft-light" | "multiply" } | null;
  };
  /** Vignette and gradients so subtitles and credit read. */
  shade: string;
  /** Zoom pace: `smooth` starts and stops slowly, `steady` moves at an even pace. */
  motion: "smooth" | "steady";
  /** How a scene comes in (the first one always fades in from black). */
  entrance: "fade" | "cut" | "flash";
  captions: {
    /** `karaoke`: the whole line, what is still to be said in grey. `pop`: word by word. */
    mode: "karaoke" | "pop";
    /** The strip behind the line. */
    strip: string;
    radius: number;
    unsaid: string;
    key: { color: string; background: string; border: string };
    uppercase: boolean;
    /** Relative to the format's size (capitals are wider). */
    scale: number;
  };
  panel: {
    /**
     * `card`: a box with a colored left edge that comes up. `band`: a newscast's lower third, flush
     * with the screen's edge, a colored strip with the fact over a dark one, unrolled from the left.
     */
    shape: "card" | "band";
    background: string;
    /** The card's left edge, or the band's colored strip. */
    edge: string;
    radius: number;
    text: string;
    /** Dates, figures, roles. */
    accent: string;
    /** Timeline dots and the quote mark (cards). */
    mark: string;
  };
  /** «Opinión» and the chapter card. */
  badge: { background: string; color: string };
};

export const STYLE_LOOKS: Record<VideoStyle, StyleLook> = {
  // The look of every video before ADR 0040: archive paper, ink, ochre and brick.
  archivo: {
    background: "#0C0B0A",
    photo: { filter: "sepia(0.18) contrast(1.05) brightness(0.92)", tint: null },
    shade:
      "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%), linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0) 28%, rgba(0,0,0,0) 80%, rgba(0,0,0,0.6) 100%)",
    motion: "smooth",
    entrance: "fade",
    captions: {
      mode: "karaoke",
      strip: "rgba(12, 10, 30, 0.62)",
      radius: 26,
      unsaid: "rgba(255,255,255,0.42)",
      key: { color: "#FFFFFF", background: "#2E5BDA", border: "#6F95FF" },
      uppercase: false,
      scale: 1,
    },
    panel: {
      shape: "card",
      background: "rgba(16,13,10,0.8)",
      edge: "#D2563A",
      radius: 18,
      text: "#F1E8D4",
      accent: "#E3B04B",
      mark: "#D2563A",
    },
    badge: { background: "#E3B04B", color: "#100D0A" },
  },
  // A newscast: cold and contrasted, dry cuts, an even zoom, word-by-word capitals on a square
  // strip, and lower thirds from edge to edge (blue over night blue) instead of cards.
  noticiero: {
    background: "#05080D",
    photo: {
      filter: "grayscale(0.68) contrast(1.16) brightness(1.04)",
      tint: { color: "#B4D5FC", blend: "multiply" },
    },
    shade:
      "radial-gradient(ellipse at center, rgba(0,0,0,0) 62%, rgba(0,0,0,0.38) 100%), linear-gradient(to bottom, rgba(2,8,20,0.55) 0%, rgba(0,0,0,0) 26%, rgba(0,0,0,0) 78%, rgba(2,8,20,0.62) 100%)",
    motion: "steady",
    entrance: "cut",
    captions: {
      mode: "pop",
      strip: "rgba(6,14,28,0.86)",
      radius: 6,
      unsaid: "transparent",
      key: { color: "#FFFFFF", background: "#1F6FE0", border: "#1F6FE0" },
      uppercase: true,
      scale: 0.88,
    },
    panel: {
      shape: "band",
      background: "rgba(6,14,28,0.92)",
      edge: "#1A5FCC",
      radius: 0,
      text: "#FFFFFF",
      accent: "#7FB8FF",
      mark: "#2F80ED",
    },
    badge: { background: "#2F80ED", color: "#FFFFFF" },
  },
};

export const styleLook = (style: VideoStyle | undefined): StyleLook =>
  STYLE_LOOKS[style ?? DEFAULT_VIDEO_STYLE];
