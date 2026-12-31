import { Composition, registerRoot } from "remotion";
import { BeforeAfter, type Props } from "./BeforeAfter";

registerRoot(() => (
  <Composition
    id="before-after"
    component={BeforeAfter}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={1}
    defaultProps={{ from: 0, frames: 1, recorded: 1, segments: [] } as Props}
    calculateMetadata={({ props }) => ({ durationInFrames: props.frames })}
  />
));
