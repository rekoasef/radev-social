// Cover image of each video. The text sits in the centre: profile grids crop top and bottom.
import { AbsoluteFill } from "remotion";
import { Background, C, DISPLAY, Orb, TEXT } from "./kit";

export type CoverProps = { before: string; accent: string; after: string; kicker: string };

export function Cover({ before, accent, after, kicker }: CoverProps) {
  return (
    <AbsoluteFill>
      <Background />
      <Orb x={540} y={560} size={400} />
      <div
        style={{
          position: "absolute",
          top: 860,
          left: 80,
          right: 80,
          textAlign: "center",
          fontFamily: DISPLAY,
          fontWeight: 800,
          fontSize: 124,
          lineHeight: 1.06,
          letterSpacing: "-0.025em",
          color: C.text,
          textShadow: "0 8px 40px rgba(0,0,0,0.75)",
        }}
      >
        {before} <span style={{ color: C.accent }}>{accent}</span> {after}
      </div>
      <div
        style={{
          position: "absolute",
          top: 1330,
          width: "100%",
          display: "flex",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            fontFamily: TEXT,
            fontWeight: 700,
            fontSize: 44,
            color: C.bg,
            background: C.text,
            borderRadius: 99,
            padding: "24px 52px",
          }}
        >
          {kicker}
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          top: 1480,
          width: "100%",
          textAlign: "center",
          fontFamily: DISPLAY,
          fontWeight: 600,
          fontSize: 52,
          letterSpacing: "0.18em",
          color: "#e4dfff",
        }}
      >
        LUMUS
      </div>
    </AbsoluteFill>
  );
}
