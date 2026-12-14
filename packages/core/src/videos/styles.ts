// The editing styles of the documentary video (ADR 0040): color, scene entrance, zoom, subtitles
// and graphics change together. Only the ids live here; how each one looks is in
// packages/video (render/styles.ts). Styles are added one at a time, after the operator sees them.

export const VIDEO_STYLES = ["archivo", "noticiero"] as const;
export type VideoStyle = (typeof VIDEO_STYLES)[number];

/** The look every video had before ADR 0040: old videos keep it. */
export const DEFAULT_VIDEO_STYLE = "archivo" as const satisfies VideoStyle;

export const STYLE_LABELS: Record<VideoStyle, string> = {
  archivo: "Archivo",
  noticiero: "Noticiero",
};
