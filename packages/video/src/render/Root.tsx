import { Composition } from "remotion";
import { EDIT_FPS } from "../edits/framing";
import type { FrameProps } from "../frames";
import { EditVideo, type EditVideoProps, editVideoFrames, editVideoSize } from "./EditVideo";
import { FrameStill } from "./FrameStill";
import { PHOTO_SIZE, PhotoVideo, type PhotoVideoProps, photoFrames } from "./PhotoVideo";
import { THUMB_SIZE, Thumb, type ThumbProps } from "./Thumb";

const FPS = 30;

/** Las composiciones: el video documental (`photos`, dos formatos), el de material propio (`edit`, ADR 0037), el cuadro fijo de una escena y la miniatura. */
export const Root = () => (
  <>
    <Composition
      id="photos"
      component={PhotoVideo}
      width={1080}
      height={1920}
      fps={FPS}
      durationInFrames={30 * FPS}
      defaultProps={{ voices: [], shots: [], format: "9x16" } satisfies PhotoVideoProps}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(1, photoFrames(props)),
        ...PHOTO_SIZE[props.format ?? "9x16"],
      })}
    />
    <Composition
      id="edit"
      component={EditVideo}
      width={1080}
      height={1920}
      fps={EDIT_FPS}
      durationInFrames={30 * EDIT_FPS}
      defaultProps={
        {
          format: "9x16",
          plan: { scenes: [], end: null, music: { asset: null, volume: 0 } },
          assets: {},
          music: null,
          logo: null,
          accent: null,
          font: null,
          voiceSource: "none",
          voice: null,
          base: "",
        } satisfies EditVideoProps
      }
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(1, editVideoFrames(props.plan)),
        ...editVideoSize(props.format),
      })}
    />
    <Composition
      id="frame"
      component={FrameStill}
      width={1080}
      height={1920}
      fps={FPS}
      durationInFrames={1}
      defaultProps={
        {
          format: "9x16",
          image: "",
          aspect: 1,
          from: { cx: 0.5, cy: 0.5, vw: 1 },
          to: { cx: 0.5, cy: 0.5, vw: 1 },
          credit: "",
          whole: false,
          graphics: [],
          highlight: [],
          narration: "",
        } satisfies FrameProps
      }
      calculateMetadata={({ props }) => PHOTO_SIZE[props.format]}
    />
    <Composition
      id="thumb"
      component={Thumb}
      width={1280}
      height={720}
      fps={FPS}
      durationInFrames={1}
      defaultProps={
        {
          format: "16x9",
          image: "",
          aspect: 1,
          view: { cx: 0.5, cy: 0.5, vw: 1 },
          kicker: "",
          lines: [],
          accent: "",
        } satisfies ThumbProps
      }
      calculateMetadata={({ props }) => THUMB_SIZE[props.format]}
    />
  </>
);
