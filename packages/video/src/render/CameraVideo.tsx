import type { EditFormat } from "@radev/core";
import type { CSSProperties } from "react";
import { AbsoluteFill, Img, OffthreadVideo, Sequence, staticFile } from "remotion";
import type { CameraVideoProps } from "../camera/props";
import { EDIT_FPS, EDIT_SIZE, type EditFraming } from "../edits/framing";

// An on-camera video (ADR 0037): the pieces of the talk that stayed, one after the other with their
// own sound, and the takes over them while the voice goes on. Hard cuts for now: closer shots,
// captions, transitions, music and graphics come with C3 and C4.

export const cameraVideoFrames = (props: Pick<CameraVideoProps, "pieces">) =>
  props.pieces.reduce((sum, piece) => sum + piece.frames, 0);

export const cameraVideoSize = (format: EditFormat) => EDIT_SIZE[format];

const resolve = (base: string, path: string) => (base ? `${base}${path}` : staticFile(path));

/** Fills the frame, or whole over a blurred copy of itself. */
function Framed({
  framing,
  x,
  media,
}: {
  framing: EditFraming;
  x: number;
  media: (style: CSSProperties, copy: boolean) => React.ReactNode;
}) {
  const fill: CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    objectPosition: `${x * 100}% 50%`,
  };
  if (framing === "cover") return <AbsoluteFill>{media(fill, false)}</AbsoluteFill>;
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      <AbsoluteFill style={{ filter: "blur(40px) brightness(0.6)", transform: "scale(1.2)" }}>
        {media(fill, true)}
      </AbsoluteFill>
      <AbsoluteFill>{media({ ...fill, objectFit: "contain" }, false)}</AbsoluteFill>
    </AbsoluteFill>
  );
}

export function CameraVideo(props: CameraVideoProps) {
  const person = resolve(props.base, props.person.src);
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {props.pieces.map((piece) => (
        <Sequence
          key={piece.from}
          from={piece.from}
          durationInFrames={piece.frames}
          premountFor={EDIT_FPS}
        >
          <Framed
            framing={props.person.framing}
            x={0.5}
            media={(style, copy) => (
              <OffthreadVideo src={person} trimBefore={piece.source} muted={copy} style={style} />
            )}
          />
        </Sequence>
      ))}
      {props.covers.map((cover) => (
        <Sequence
          key={cover.from}
          from={cover.from}
          durationInFrames={cover.frames}
          premountFor={EDIT_FPS}
        >
          <Framed
            framing={cover.framing}
            x={cover.x}
            media={(style) =>
              cover.kind === "photo" ? (
                <Img src={resolve(props.base, cover.src)} style={style} />
              ) : (
                <OffthreadVideo
                  src={resolve(props.base, cover.src)}
                  trimBefore={cover.source}
                  muted
                  style={style}
                />
              )
            }
          />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}
