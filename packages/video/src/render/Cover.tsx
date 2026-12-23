import { AbsoluteFill } from "remotion";
import {
  COVER_LINE,
  type CoverProps,
  cleanCameraProps,
  cleanEditProps,
  coverTitleLayout,
} from "../edits/publish";
import { CameraVideo, cameraVideoFrames } from "./CameraVideo";
import { EditVideo, editVideoFrames } from "./EditVideo";
import { FontGate, lookOf, readableOn, SHADOW, WARM } from "./edit-text";

/** La portada de una edición (ADR 0045): su video en un cuadro, sin nada escrito, y el título. */
export const Cover = ({ video, title }: CoverProps) => {
  const { accent: brandAccent, font, format } = video.props;
  const accent = brandAccent ?? WARM;
  const look = lookOf(font);
  const layout = coverTitleLayout(title, format);
  const { size } = layout;
  const line = { height: size * COVER_LINE, lineHeight: `${size * COVER_LINE}px` } as const;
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
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          height: layout.bottom,
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          alignItems: "center",
          fontFamily: look.family,
          fontWeight: look.weight,
          fontSize: size,
          textTransform: "uppercase",
          whiteSpace: "nowrap",
          color: "white",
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
          <div
            style={{
              background: accent,
              width: size * 1.6,
              height: Math.max(8, size * 0.12),
              borderRadius: size,
              marginBottom: size * 0.24,
            }}
          />
        )}
        {layout.lines.map((text) => (
          <div key={text} style={{ ...line, textShadow: SHADOW }}>
            {text}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

export const coverFrames = ({ video }: Pick<CoverProps, "video">) =>
  video.kind === "camera"
    ? cameraVideoFrames(cleanCameraProps(video.props))
    : editVideoFrames(video.props.plan);
