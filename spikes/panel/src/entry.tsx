import { Composition, registerRoot } from "remotion";
import { Panel, type PanelProps } from "./Panel";

registerRoot(() => (
  <Composition
    id="panel"
    component={Panel}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={1}
    defaultProps={{ pieces: [], place: [], said: {}, frames: 1 } as PanelProps}
    calculateMetadata={({ props }) => ({ durationInFrames: props.frames })}
  />
));
