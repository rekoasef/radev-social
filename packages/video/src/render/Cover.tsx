import type { EditFormat } from "@radev/core";
import type { CSSProperties } from "react";
import { AbsoluteFill } from "remotion";
import {
  COVER_LINE,
  type CoverProps,
  cleanCameraProps,
  cleanEditProps,
  coverTitleLayout,
  coverTypeBlock,
} from "../edits/publish";
import { CameraVideo, cameraVideoFrames } from "./CameraVideo";
import { EditVideo, editVideoFrames } from "./EditVideo";
import { FontGate, isDark, lookOf, readableOn, SHADOW, WARM } from "./edit-text";
import { TypeLines } from "./type-text";

/** La raya del color de la marca que va arriba del título. */
const Bar = ({ size, accent }: { size: number; accent: string }) => (
  <div
    style={{
      background: accent,
      width: size * 1.6,
      height: Math.max(8, size * 0.12),
      borderRadius: size,
      marginBottom: size * 0.24,
    }}
  />
);

const titleBox = (bottom: number): CSSProperties => ({
  position: "absolute",
  left: 0,
  right: 0,
  top: 0,
  height: bottom,
  display: "flex",
  flexDirection: "column",
  justifyContent: "flex-end",
  alignItems: "center",
  whiteSpace: "nowrap",
  color: "white",
});

/** El título en dos letras, como los textos del video. */
function TypedTitle({
  pair,
  block,
  bottom,
  accent,
}: NonNullable<ReturnType<typeof coverTypeBlock>> & { accent: string }) {
  return (
    <div style={{ ...titleBox(bottom), textShadow: SHADOW }}>
      <Bar size={block.size * pair.title.width} accent={accent} />
      <TypeLines
        block={block}
        pair={pair}
        accent={isDark(accent) ? "white" : accent}
        // In small letters, the title's «g» or «p» would touch what goes under it.
        second={pair.title.upper ? undefined : { marginTop: block.size * 0.14 }}
      />
    </div>
  );
}

/** El título con la letra de la marca. */
function BrandTitle({
  title,
  format,
  accent,
  look,
}: {
  title: string;
  format: EditFormat;
  accent: string;
  look: ReturnType<typeof lookOf>;
}) {
  const layout = coverTitleLayout(title, format);
  const { size } = layout;
  const line = { height: size * COVER_LINE, lineHeight: `${size * COVER_LINE}px` } as const;
  return (
    <div
      style={{
        ...titleBox(layout.bottom),
        fontFamily: look.family,
        fontWeight: look.weight,
        fontSize: size,
        textTransform: "uppercase",
      }}
    >
      {layout.head.length > 0 ? (
        <div
          style={{
            background: accent,
            color: readableOn(accent),
            borderRadius: size * 0.14,
            padding: `${size * 0.06}px ${size * 0.24}px`,
            marginBottom: size * 0.2,
            textAlign: "center",
          }}
        >
          {layout.head.map((text) => (
            <div key={text} style={line}>
              {text}
            </div>
          ))}
        </div>
      ) : (
        <Bar size={size} accent={accent} />
      )}
      {layout.lines.map((text) => (
        <div key={text} style={{ ...line, textShadow: SHADOW }}>
          {text}
        </div>
      ))}
    </div>
  );
}

/** La portada de una edición (ADR 0045): su video en un cuadro, sin nada escrito, y el título. */
export const Cover = ({ video, title }: CoverProps) => {
  const { accent: brandAccent, font, format } = video.props;
  const accent = brandAccent ?? WARM;
  const look = lookOf(font);
  // En las letras del video (ADR 0047); por tomas no tiene.
  const typed = video.kind === "camera" ? coverTypeBlock(title, video.props.type, format) : null;
  return (
    <AbsoluteFill style={{ background: "black" }}>
      {video.kind === "camera" ? (
        <CameraVideo {...cleanCameraProps(video.props)} />
      ) : (
        <EditVideo {...cleanEditProps(video.props)} />
      )}
      <FontGate look={look} />
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to top, rgba(8,8,10,0.86) 0%, rgba(8,8,10,0.7) 34%, rgba(8,8,10,0) 66%)",
        }}
      />
      {typed ? (
        <TypedTitle {...typed} accent={accent} />
      ) : (
        <BrandTitle title={title} format={format} accent={accent} look={look} />
      )}
    </AbsoluteFill>
  );
};

export const coverFrames = ({ video }: Pick<CoverProps, "video">) =>
  video.kind === "camera"
    ? cameraVideoFrames(cleanCameraProps(video.props))
    : editVideoFrames(video.props.plan);
