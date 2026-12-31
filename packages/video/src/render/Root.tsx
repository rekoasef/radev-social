import { Composition } from "remotion";
import type { BeforeAfterProps } from "../camera/before-after";
import { DEFAULT_BEFORE_AFTER } from "../camera/before-after-doc";
import type { CameraVideoProps } from "../camera/props";
import { EDIT_FPS } from "../edits/framing";
import type { CoverProps } from "../edits/publish";
import type { FrameProps } from "../frames";
import { BeforeAfter } from "./BeforeAfter";
import { GraphicStill, type GraphicStillProps } from "./CameraGraphic";
import { CameraVideo, cameraVideoFrames, cameraVideoSize } from "./CameraVideo";
import { Cover, coverFrames } from "./Cover";
import { EditVideo, type EditVideoProps, editVideoFrames, editVideoSize } from "./EditVideo";
import { FrameStill } from "./FrameStill";
import { PHOTO_SIZE, PhotoVideo, type PhotoVideoProps, photoFrames } from "./PhotoVideo";
import { THUMB_SIZE, Thumb, type ThumbProps } from "./Thumb";

const FPS = 30;

const NO_VIDEO: EditVideoProps = {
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
};

/** Las composiciones: el video documental (`photos`, dos formatos), los de material propio (`edit`, por tomas, y `camera`, a cámara; ADR 0037), la portada de estos (`cover`, ADR 0045), el «antes y después» (`before-after`), un gráfico solo (`graphic`, ADR 0053), el cuadro fijo de una escena y la miniatura. */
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
      defaultProps={NO_VIDEO}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(1, editVideoFrames(props.plan)),
        ...editVideoSize(props.format),
      })}
    />
    <Composition
      id="camera"
      component={CameraVideo}
      width={1080}
      height={1920}
      fps={EDIT_FPS}
      durationInFrames={30 * EDIT_FPS}
      defaultProps={
        {
          format: "9x16",
          style: "lively",
          type: "brand",
          motion: "jump",
          accents: [],
          sideLogo: null,
          color: null,
          people: [],
          shots: [],
          pieces: [],
          hook: null,
          behind: [],
          signs: [],
          steps: null,
          compare: null,
          closing: null,
          sound: {
            make: { seconds: 0, music: null, effects: null, kit: "classic" },
            music: null,
            effects: null,
            takes: 0,
          },
          covers: [],
          captions: { settings: { show: true, y: 0.72, size: "medium" }, words: [] },
          accent: null,
          font: null,
          base: "",
        } satisfies CameraVideoProps
      }
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(1, cameraVideoFrames(props)),
        ...cameraVideoSize(props.format),
      })}
    />
    <Composition
      id="before-after"
      component={BeforeAfter}
      width={1080}
      height={1920}
      fps={EDIT_FPS}
      durationInFrames={1}
      defaultProps={
        {
          ...DEFAULT_BEFORE_AFTER,
          after: "",
          frames: 1,
          pieces: [],
          recorded: 1,
          accent: null,
          font: null,
          type: "brand",
        } satisfies BeforeAfterProps as BeforeAfterProps
      }
      calculateMetadata={({ props }) => ({ durationInFrames: Math.max(1, props.frames) })}
    />
    <Composition
      id="graphic"
      component={GraphicStill}
      width={1080}
      height={1080}
      fps={EDIT_FPS}
      durationInFrames={1}
      defaultProps={
        {
          format: "9x16",
          graphic: {
            at: 0,
            from: 0,
            frames: 60,
            x: 0.5,
            y: 0.5,
            width: 0.9,
            ratio: 0.5,
            panel: "dark",
            elements: [],
          },
          accent: null,
          font: null,
          type: "brand",
        } satisfies GraphicStillProps
      }
      calculateMetadata={({ props }) => ({
        durationInFrames: props.graphic.frames,
        width: 1080,
        height: Math.round(1080 * props.graphic.ratio) + 60,
      })}
    />
    <Composition
      id="cover"
      component={Cover}
      width={1080}
      height={1920}
      fps={EDIT_FPS}
      durationInFrames={1}
      defaultProps={{ video: { kind: "edit", props: NO_VIDEO }, title: "Título" } as CoverProps}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(1, coverFrames(props)),
        ...editVideoSize(props.video.props.format),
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
          title: "",
          accent: "",
        } satisfies ThumbProps
      }
      calculateMetadata={({ props }) => THUMB_SIZE[props.format]}
    />
  </>
);
