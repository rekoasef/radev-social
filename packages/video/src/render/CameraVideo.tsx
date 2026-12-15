import type { EditFormat } from "@radev/core";
import { type CSSProperties, useMemo } from "react";
import { AbsoluteFill, Img, OffthreadVideo, Sequence, staticFile } from "remotion";
import type { CameraVideoProps } from "../camera/props";
import { EDIT_FPS, EDIT_SIZE, type EditFraming } from "../edits/framing";
import { captionGroups } from "../edits/voice";
import { Captions, FontGate, LookContext, lookOf, WARM } from "./edit-text";

// An on-camera video (ADR 0037): the pieces of the talk that stayed, one after the other with their
// own sound, the takes over them while the voice goes on, and the captions word by word (C3). Hard
// cuts for now: closer shots, transitions, music and graphics come with C4.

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
  const look = lookOf(props.font);
  const groups = useMemo(() => captionGroups(props.captions.words), [props.captions.words]);
  return (
    <LookContext.Provider value={look}>
      <AbsoluteFill style={{ backgroundColor: "black" }}>
        {props.font ? <FontGate look={look} /> : null}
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
        {props.captions.settings.show && groups.length > 0 ? (
          <Captions
            groups={groups}
            settings={props.captions.settings}
            accent={props.accent ?? WARM}
          />
        ) : null}
      </AbsoluteFill>
    </LookContext.Provider>
  );
}
