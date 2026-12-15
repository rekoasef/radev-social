import type { EditFormat } from "@radev/core";
import { type CSSProperties, type ReactNode, useMemo } from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { CameraVideoProps } from "../camera/props";
import { type CoverEnter, personMove, zoomAt } from "../camera/shots";
import { EDIT_FPS, EDIT_SIZE, type EditFraming } from "../edits/framing";
import { captionGroups } from "../edits/voice";
import { Captions, FontGate, LookContext, lookOf, WARM } from "./edit-text";

// An on-camera video (ADR 0037): the pieces of the talk that stayed, one after the other with their
// own sound, the camera closer or farther on each cut (C4a), the takes over them while the voice goes
// on, and the captions word by word (C3). Music, texts over the video and graphics come with C4b–c.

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

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/**
 * The camera on the person (C4a): closer or farther on each cut, moving in on a strong word, and a
 * small push when it comes back from a filler take. Without a face (a recording that does not fill
 * the frame) it stays still.
 */
function Camera({
  props,
  children,
}: {
  props: Pick<CameraVideoProps, "person" | "shots" | "covers">;
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const face = props.person.face;
  if (!face || props.shots.length === 0) return <AbsoluteFill>{children}</AbsoluteFill>;
  let shot = props.shots[0];
  for (const s of props.shots) if (s.at <= frame) shot = s;
  const arrive =
    shot?.soft === true
      ? spring({ frame: frame - shot.at, fps, config: { damping: 17, stiffness: 190 } })
      : 1;
  const zoom = zoomAt(props.shots, frame, arrive);
  const move = personMove(face, zoom, { width, height });
  const back = props.covers.find(
    (c) => frame >= c.from + c.frames && frame < c.from + c.frames + 8,
  );
  const land = back ? interpolate(frame - back.from - back.frames, [0, 8], [1.08, 1], clamp) : 1;
  return (
    <AbsoluteFill style={{ transform: `scale(${land})` }}>
      <AbsoluteFill
        style={{
          transformOrigin: "0 0",
          transform: `translate(${move.x}px, ${move.y}px) scale(${zoom})`,
        }}
      >
        {children}
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** A filler take coming in: from the side after the person, a small zoom or a flash after another. */
function Entering({
  enter,
  frames,
  children,
}: {
  enter: CoverEnter;
  frames: number;
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  if (enter === "none") return <AbsoluteFill>{children}</AbsoluteFill>;
  const p = interpolate(frame, [0, 7], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const drift = 1 + 0.06 * (frame / Math.max(1, frames));
  const scale = drift * (enter === "whip" ? 1 : 1 + (1 - p) * 0.16);
  return (
    <AbsoluteFill
      style={{
        transform: `translateX(${enter === "whip" ? (1 - p) * width : 0}px) scale(${scale})`,
        filter: `blur(${(1 - p) * (enter === "whip" ? 14 : 6)}px)`,
      }}
    >
      {children}
      {enter === "flash" ? (
        <AbsoluteFill
          style={{ background: "white", opacity: interpolate(frame, [0, 6], [0.75, 0], clamp) }}
        />
      ) : null}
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
        <Camera props={props}>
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
                  <OffthreadVideo
                    src={person}
                    trimBefore={piece.source}
                    muted={copy}
                    style={style}
                  />
                )}
              />
            </Sequence>
          ))}
        </Camera>
        {props.covers.map((cover) => (
          <Sequence
            key={cover.from}
            from={cover.from}
            durationInFrames={cover.frames}
            premountFor={EDIT_FPS}
          >
            <Entering enter={cover.enter} frames={cover.frames}>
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
            </Entering>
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
