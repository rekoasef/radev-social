import { Composition, registerRoot } from "remotion";
import { Ad } from "./Ad";
import timeline from "./timeline.json";

registerRoot(() => (
  <Composition
    id="casa"
    component={Ad}
    width={1080}
    height={1920}
    fps={timeline.fps}
    durationInFrames={timeline.frames}
  />
));
