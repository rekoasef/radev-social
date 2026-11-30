import { Composition, registerRoot, Still } from "remotion";
import { DURATION as AVISO, Aviso, FPS } from "./Aviso";
import { Cover } from "./Cover";
import { DURATION as PRESUPUESTOS, Presupuestos } from "./Presupuestos";

const size = { width: 1080, height: 1920 };

registerRoot(() => (
  <>
    <Composition
      id="aviso"
      component={Aviso}
      durationInFrames={AVISO}
      fps={FPS}
      {...size}
      defaultProps={{ music: true }}
    />
    <Composition
      id="presupuestos"
      component={Presupuestos}
      durationInFrames={PRESUPUESTOS}
      fps={FPS}
      {...size}
    />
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
