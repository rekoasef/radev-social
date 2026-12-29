import { Composition, registerRoot, Still } from "remotion";
import { FPS } from "../kit";
import { CLIP_SECONDS, Clip, Compare } from "./BudgetScene";
import data from "./budget.generated.json";

registerRoot(() => (
  <>
    {/* En píxeles CSS; se renderiza a 3×, como la captura del celular. */}
    <Still
      id="compare"
      component={Compare}
      width={Math.round(data.width)}
      height={Math.round(data.height)}
    />
    <Composition
      id="clip"
      component={Clip}
      durationInFrames={CLIP_SECONDS * FPS}
      fps={FPS}
      width={1080}
      height={1920}
    />
  </>
));
