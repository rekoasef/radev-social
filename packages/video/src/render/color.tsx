import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useId,
  useMemo,
} from "react";
import { type ColorSettings, type ColorStep, colorFilterSteps } from "../color";

// The footage's color (ADR 0043) in a composition: one SVG filter, defined once, used by every
// photo and take of the operator's material through its style. Texts, graphics and logos never use
// it. Its primitives are `colorFilterSteps`, the same list the tests run pixel by pixel.

const FootageFilter = createContext<string | undefined>(undefined);

/** Defines the color filter and hands it to the footage under it; null: nothing changes. */
export function FootageColor({
  color,
  children,
}: {
  color: ColorSettings | null | undefined;
  children: ReactNode;
}) {
  // An id per player: the panel can show more than one composition.
  const id = `footage-color-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const steps = useMemo(() => (color ? colorFilterSteps(color) : []), [color]);
  // The same tree with and without color: it can change along the video (ADR 0054), and mounting
  // what is under it again would load the footage again.
  return (
    <FootageFilter.Provider value={steps.length > 0 ? `url(#${id})` : undefined}>
      <svg width={0} height={0} style={{ position: "absolute" }} aria-hidden>
        <filter id={id} colorInterpolationFilters="sRGB">
          {steps.map((step) => (
            <Primitive key={step.result} step={step} />
          ))}
        </filter>
      </svg>
      {children}
    </FootageFilter.Provider>
  );
}

/** A style of footage with the color, before the style's own filter (a blur, a darkening). */
export function useFootageStyle(): (style: CSSProperties) => CSSProperties {
  const filter = useContext(FootageFilter);
  return (style) =>
    filter ? { ...style, filter: style.filter ? `${filter} ${style.filter}` : filter } : style;
}

function Primitive({ step }: { step: ColorStep }) {
  if (step.kind === "matrix") {
    return (
      <feColorMatrix
        in={step.in}
        type="matrix"
        values={step.values.join(" ")}
        result={step.result}
      />
    );
  }
  if (step.kind === "gamma") {
    const curve = { type: "gamma", amplitude: 1, exponent: step.exponent, offset: 0 } as const;
    return (
      <feComponentTransfer in={step.in} result={step.result}>
        <feFuncR {...curve} />
        <feFuncG {...curve} />
        <feFuncB {...curve} />
      </feComponentTransfer>
    );
  }
  if (step.kind === "within") {
    return <feComposite in={step.in} in2={step.in2} operator="in" result={step.result} />;
  }
  return (
    <feMerge result={step.result}>
      <feMergeNode in={step.under} />
      <feMergeNode in={step.top} />
    </feMerge>
  );
}
