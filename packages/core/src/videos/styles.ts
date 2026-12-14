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

/** What each style looks like, for the operator's choice. */
export const STYLE_USES: Record<VideoStyle, string> = {
  archivo: "Papel viejo: sepia suave, fundidos cortos y tarjetas oscuras.",
  noticiero: "Frío y directo: cortes secos, mayúsculas palabra por palabra y zócalos azules.",
};

/**
 * The style a new video gets (ADR 0040): the one unused for longest, so with four styles none comes
 * back within the next two videos. `recent`: the styles of the latest videos, newest first.
 */
export function nextVideoStyle(recent: readonly VideoStyle[]): VideoStyle {
  const age = (style: VideoStyle) => {
    const at = recent.indexOf(style);
    return at === -1 ? Number.POSITIVE_INFINITY : at;
  };
  return VIDEO_STYLES.reduce((best, style) => (age(style) > age(best) ? style : best));
}
