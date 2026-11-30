// Where the video will run. The picture is designed at 1080×1920 for an organic post; for paid
// placements it is shrunk so the important things stay out of what Meta draws on top.
import { createContext, type ReactNode, useContext } from "react";

export type Placement = "organic" | "reels" | "feed";

/** Height of the video: the feed takes 4:5. */
export const HEIGHT: Record<Placement, number> = { organic: 1920, reels: 1920, feed: 1350 };

const FIT = {
  organic: { body: [1, 0], close: [1, 0], phone: 1 },
  // Reels: Meta covers about 14 % at the top and 35 % at the bottom.
  reels: { body: [0.8, 200], close: [0.72, 68], phone: 0.8 },
  // 4:5: nothing on top, but less height.
  feed: { body: [0.84, -34], close: [0.89, -185], phone: 0.74 },
} as const;

const Context = createContext<Placement>("organic");
export const PlacementProvider = Context.Provider;

export function Stage({ part, children }: { part: "body" | "close"; children: ReactNode }) {
  const [scale, y] = FIT[useContext(Context)][part];
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: 1080,
        height: 1920,
        transformOrigin: "540px 0",
        transform: `translateY(${y}px) scale(${scale})`,
      }}
    >
      {children}
    </div>
  );
}

/** The phone is the tallest piece: it shrinks a bit more, from its top edge. */
export function usePhoneFit() {
  return { transformOrigin: "540px 610px", transform: `scale(${FIT[useContext(Context)].phone})` };
}
