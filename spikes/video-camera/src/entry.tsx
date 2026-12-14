import { Composition, registerRoot } from "remotion";
import { type CameraProps, CameraVideo } from "./Video";

const empty: CameraProps = {
  frames: 30,
  person: "",
  face: { x: 0.5, y: 0.4 },
  shots: [],
  covers: [],
  captions: [],
  hook: { text: "", frames: 1 },
  signs: [],
  steps: null,
  compare: null,
  closing: null,
  accent: "#e8432a",
};

registerRoot(() => (
  <Composition
    id="camera"
    component={CameraVideo}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={30}
    defaultProps={empty}
    calculateMetadata={({ props }) => ({ durationInFrames: props.frames })}
  />
));
