import { Composition, registerRoot, Still } from "remotion";
import { DURATION as AVISO, Aviso, FPS } from "./Aviso";
import { Cover } from "./Cover";
import { DURATION as PRESUPUESTOS, Presupuestos } from "./Presupuestos";
import { HEIGHT, type Placement } from "./placement";

const PLACEMENTS: Placement[] = ["organic", "reels", "feed"];
const size = { width: 1080, height: 1920 };

registerRoot(() => (
  <>
    {PLACEMENTS.flatMap((placement) => {
      const suffix = placement === "organic" ? "" : `-${placement}`;
      return [
        ["aviso", Aviso, AVISO] as const,
        ["presupuestos", Presupuestos, PRESUPUESTOS] as const,
      ].map(([name, component, durationInFrames]) => (
        <Composition
          key={name + suffix}
          id={name + suffix}
          component={component}
          durationInFrames={durationInFrames}
          fps={FPS}
          width={1080}
          height={HEIGHT[placement]}
          defaultProps={{ placement }}
        />
      ));
    })}
    <Still
      id="cover-aviso"
      component={Cover}
      {...size}
      defaultProps={{
        before: "¿En qué se te fue el",
        accent: "sueldo?",
        after: "",
        kicker: "Tu plata, por fin clara",
      }}
    />
    <Still
      id="cover-presupuestos"
      component={Cover}
      {...size}
      defaultProps={{
        before: "Ponele un",
        accent: "tope",
        after: "a tus gastos",
        kicker: "Presupuestos por categoría",
      }}
    />
  </>
));
