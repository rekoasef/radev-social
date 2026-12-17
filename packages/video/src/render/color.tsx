import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useId,
  useMemo,
} from "react";
import { type ColorSettings, colorMatrix } from "../color";

// The footage's color (K1) in a composition: one SVG filter, defined once, used by every photo
// and take of the operator's material through its style. Texts, graphics and logos never use it.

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
  const values = useMemo(() => (color ? colorMatrix(color).join(" ") : null), [color]);
  if (!values) return <>{children}</>;
  return (
    <FootageFilter.Provider value={`url(#${id})`}>
      <svg width={0} height={0} style={{ position: "absolute" }} aria-hidden>
        <filter id={id} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={values} />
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
