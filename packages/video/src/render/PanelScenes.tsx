import type { CSSProperties, ReactNode } from "react";
import {
  Easing,
  Freeze,
  Img,
  interpolate,
  OffthreadVideo,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { bigWidth } from "../camera/big";
import type { GraphicIcon } from "../camera/graphic-icons";
import { iconPose } from "../camera/icon-moves";
import { PANEL_HEIGHT, panelDown } from "../camera/panel";
import type { CameraCardImage, CameraPanelProps } from "../camera/props";
import { type CameraType, faceWidth, typePair } from "../camera/type";
import { GraphicMark } from "./CameraGraphic";
import { useFootageStyle } from "./color";
import { readableOn, useLook } from "./edit-text";
import { faceStyle } from "./type-text";

// The panel that explains (ADR 0054): a light sheet over the top of the frame, with one scene after
// another. Drawn as in its sample (spikes/panel), which the operator approved: nothing is there
// before it is named, and what is being said stands out. Sizes, on a frame 1080 wide.

const PAPER = "#f7f2e9";
const INK = "#15130f";
/** The sheet goes on over the frame by this much, for when it lands. */
export const PANEL_OVER = 60;
/** The height the head leaves free, and where it starts. */
const TOP = 100;
const BOTTOM = 486;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

type Scene = CameraPanelProps["scenes"][number];

/** The titles' letters: the video's own, always in capitals. */
function usePanelType(type: CameraType) {
  const look = useLook();
  const pair = typePair(type);
  const wide = (text: string) => {
    const capitals = text.toLocaleUpperCase("es");
    return pair ? faceWidth(capitals, { ...pair.title, upper: true }) : bigWidth(capitals);
  };
  return {
    /** As big as it fits in a width. */
    size: (text: string, width: number, most: number) =>
      Math.min(most, width / Math.max(0.1, wide(text))),
    style: (size: number): CSSProperties => ({
      ...(pair
        ? faceStyle(pair.title, size)
        : { fontFamily: look.family, fontWeight: look.weight, letterSpacing: "-0.02em" }),
      fontSize: size,
      lineHeight: 1.12,
      textTransform: "uppercase",
      whiteSpace: "nowrap",
    }),
  };
}

/** Something that comes up from under its line, in focus as it arrives. */
function Rise({ at, children, style }: { at: number; children: ReactNode; style?: CSSProperties }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < at) return null;
  const p = spring({ frame: frame - at, fps, config: { damping: 15, stiffness: 190 } });
  const blur = interpolate(frame - at, [0, 6], [10, 0], clamp);
  return (
    <span
      style={{
        display: "inline-block",
        opacity: interpolate(frame - at, [0, 5], [0, 1], clamp),
        filter: blur > 0 ? `blur(${blur}px)` : undefined,
        transform: `translateY(${(1 - p) * 46}px)`,
        ...style,
      }}
    >
      {children}
    </span>
  );
}

/** The sheet, down while its scenes last. */
export function CameraPanel({
  panel,
  type,
  accent,
  resolve,
}: {
  panel: CameraPanelProps;
  type: CameraType;
  accent: string;
  resolve: (path: string) => string;
}) {
  const frame = useCurrentFrame();
  const { height, width } = useVideoConfig();
  const down = panelDown(panel.runs, frame);
  if (down <= 0) return null;
  const tall = PANEL_HEIGHT * height;
  const scene = panel.scenes.find((s) => frame >= s.from && frame < s.from + s.frames);
  const chapter = panel.chapters.find((c) => frame >= c.from && frame < c.from + c.frames);
  const glow = 50 + 22 * Math.sin(frame / 38);
  return (
    <div
      style={{
        position: "absolute",
        width: "100%",
        height: tall,
        overflow: "hidden",
        transform: `translateY(${-(1 - down) * (tall + PANEL_OVER)}px)`,
        background: `radial-gradient(ellipse 62% 70% at ${glow}% 62%, ${accent}57, transparent), ${PAPER}`,
        // It bounces a little when it lands: more of it above, so nothing shows.
        boxShadow: `0 14px 50px rgba(0,0,0,.35), 0 -80px 0 ${PAPER}`,
      }}
    >
      <div
        style={{
          position: "absolute",
          width: 1080,
          height: 700,
          transformOrigin: "0 0",
          transform: `scale(${width / 1080})`,
        }}
      >
        {chapter ? <Chapter {...chapter} type={type} accent={accent} /> : null}
        {scene ? (
          <SceneView
            key={scene.at}
            scene={scene}
            type={type}
            accent={accent}
            resolve={resolve}
            low={chapter !== undefined}
          />
        ) : null}
      </div>
    </div>
  );
}

function Chapter({
  text,
  from,
  type,
  accent,
}: {
  text: string;
  from: number;
  type: CameraType;
  accent: string;
}) {
  const letters = usePanelType(type);
  return (
    <div style={{ position: "absolute", top: 44, width: "100%", textAlign: "center" }}>
      <Rise
        key={from}
        at={from}
        style={{
          ...letters.style(34),
          letterSpacing: "0.04em",
          padding: "6px 26px",
          borderRadius: 30,
          background: INK,
          color: accent,
        }}
      >
        {text}
      </Rise>
    </div>
  );
}

type ViewProps = {
  scene: Scene;
  type: CameraType;
  accent: string;
  resolve: (path: string) => string;
};

function SceneView({ low, ...props }: ViewProps & { low: boolean }) {
  const frame = useCurrentFrame();
  const letters = usePanelType(props.type);
  const { scene } = props;
  const until = scene.from + scene.frames;
  const out = interpolate(frame, [until - 6, until], [0, 1], {
    ...clamp,
    easing: Easing.in(Easing.quad),
  });
  const heading = scene.kind !== "title" && scene.title !== "";
  const top = low ? TOP + 22 : TOP;
  const picture = scene.kind === "show" && !heading && !low;
  const from = heading ? top + 78 : picture ? PICTURE.top : top;
  const height = (picture ? PICTURE.bottom : BOTTOM) - from;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        color: INK,
        opacity: 1 - out,
        transform: `translateY(${-out * 60}px)`,
      }}
    >
      {heading ? (
        <div style={{ position: "absolute", top, width: "100%", textAlign: "center" }}>
          <Rise at={scene.from} style={letters.style(letters.size(scene.title, 940, 56))}>
            {scene.title}
          </Rise>
        </div>
      ) : null}
      <div style={{ position: "absolute", top: from, width: "100%", height }}>
        <Blocks {...props} height={height} />
      </div>
    </div>
  );
}

function Blocks(props: ViewProps & { height: number }) {
  switch (props.scene.kind) {
    case "title":
      return <Title {...props} />;
    case "list":
      return <List {...props} />;
    case "show":
      return <Show {...props} />;
    case "photos":
      return <Photos {...props} />;
    case "cards":
    case "flow":
    case "compare":
      return <Cards {...props} />;
  }
}

/** A phrase, with its strong word on the accent. */
function Title({ scene, type, accent, height }: ViewProps & { height: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const letters = usePanelType(type);
  const strong = scene.items[0];
  const words = scene.title.split(/\s+/).filter(Boolean);
  // One word after another, on the way to the strong one.
  const step = Math.min(5, ((strong?.from ?? scene.from + 20) - scene.from) / (words.length || 1));
  const p = strong
    ? spring({ frame: frame - strong.from, fps, config: { damping: 14, stiffness: 200 } })
    : 0;
  // In two lines if that leaves it bigger.
  const lines = strong && strong.text.length > 14 ? twoLines(strong.text) : [strong?.text ?? ""];
  const most = lines.length > 1 ? 122 : words.length > 0 ? 168 : 210;
  const size = Math.min(...lines.map((line) => letters.size(line, 860, most)));
  return (
    <div
      style={{
        height,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
      }}
    >
      {words.length > 0 ? (
        <div style={{ ...letters.style(letters.size(scene.title, 940, 92)), wordSpacing: "0.1em" }}>
          {words.map((word, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the words never change place
            <span key={i}>
              <Rise at={scene.from + Math.round(i * step)}>{word}</Rise>{" "}
            </span>
          ))}
        </div>
      ) : null}
      {strong && frame >= strong.from ? (
        <div style={{ ...letters.style(size), position: "relative", padding: "0 30px" }}>
          <span
            style={{
              position: "absolute",
              inset: "4px 0",
              borderRadius: 26,
              background: accent,
              transformOrigin: "0 50%",
              transform: `scaleX(${p})`,
            }}
          />
          <Rise at={strong.from + 2} style={{ position: "relative", color: readableOn(accent) }}>
            {lines.map((line) => (
              <span key={line} style={{ display: "block", textAlign: "center" }}>
                {line}
              </span>
            ))}
          </Rise>
        </div>
      ) : null}
    </div>
  );
}

/** What a card says, in two lines if in one it would be too small. */
function twoLines(text: string): string[] {
  const words = text.split(/\s+/);
  if (words.length < 2 || text.length < 10) return [text];
  const cuts = words.slice(1).map((_, i) => {
    const [a, b] = [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")];
    return { lines: [a, b], longest: Math.max(a.length, b.length) };
  });
  return cuts.sort((a, b) => a.longest - b.longest)[0]?.lines ?? [text];
}

/**
 * Cards that come in when they are named, and the others make room. With an arrow from one to the
 * next (`flow`) or two of them face to face (`compare`).
 */
function Cards({ scene, type, accent, resolve, height }: ViewProps & { height: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const letters = usePanelType(type);
  const { items, kind } = scene;
  const gap = kind === "flow" ? 84 : kind === "compare" ? 56 : 24;
  const width = Math.min(
    // One or two cards fill the panel; three or more share it.
    items.length === 1 ? 500 : 430,
    (1000 - gap * (items.length - 1)) / items.length,
  );
  const tall = Math.min(height - 24, items.length === 1 ? 390 : 360);
  const place = width + gap;
  const current = items.findLastIndex((item) => frame >= item.from);
  // Half a place to the left for each one that comes after the first.
  const after = items
    .slice(1)
    .reduce(
      (sum, item) =>
        sum + spring({ frame: frame - item.from, fps, config: { damping: 18, stiffness: 170 } }),
      0,
    );
  return items.map((item, i) => {
    if (frame < item.from) return null;
    const since = frame - item.from;
    const on = spring({ frame: since, fps, config: { damping: 12, stiffness: 210 } });
    const active = i === current;
    const lines = twoLines(item.text);
    const longest = [...lines].sort((a, b) => b.length - a.length)[0] ?? "";
    const size = letters.size(
      longest,
      width - 40,
      (lines.length > 1 ? 44 : 52) * (width > 400 ? 1.35 : 1),
    );
    const seen = item.icon !== null || item.image !== null;
    const color = active ? readableOn(accent) : INK;
    return (
      <div
        // biome-ignore lint/suspicious/noArrayIndexKey: the cards never change place
        key={i}
        style={{
          position: "absolute",
          left: 540 - width / 2 + i * place - (after * place) / 2,
          top: (height - tall) / 2,
          width,
          height: tall,
          opacity: interpolate(since, [0, 4], [0, 1], clamp),
          transform: `translateY(${(1 - on) * 110}px) scale(${active ? 0.7 + 0.32 * on : 1})`,
          zIndex: active ? 2 : 1,
        }}
      >
        <div
          style={{
            height: "100%",
            boxSizing: "border-box",
            overflow: "hidden",
            borderRadius: 40,
            background: active ? accent : "white",
            border: `5px solid ${accent}`,
            boxShadow: "0 18px 44px rgba(60,45,15,.22)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 16,
            color,
          }}
        >
          {item.image ? (
            <div style={{ alignSelf: "stretch", flex: 1, position: "relative", minHeight: 0 }}>
              <Picture image={item.image} since={since} resolve={resolve} still />
            </div>
          ) : item.icon ? (
            <LiveIcon
              icon={item.icon}
              since={since - 3}
              active={active}
              size={Math.min(items.length === 1 ? 200 : 170, tall * 0.5, width * 0.6)}
              color={color}
              stroke={2.1}
            />
          ) : null}
          <span
            style={{
              ...letters.style(seen ? size : letters.size(longest, width - 40, 84)),
              textAlign: "center",
              lineHeight: 1.05,
              paddingBottom: item.image ? 14 : 0,
            }}
          >
            {lines.map((line) => (
              <span key={line} style={{ display: "block" }}>
                {line}
              </span>
            ))}
          </span>
        </div>
        {i > 0 && kind !== "cards" ? (
          <Between kind={kind} gap={gap} since={since} accent={accent} />
        ) : null}
      </div>
    );
  });
}

/** An icon that is drawn and then moves like the thing it is, while it is being named. */
function LiveIcon({
  since,
  active,
  style,
  ...mark
}: {
  icon: GraphicIcon;
  since: number;
  active: boolean;
  size: number;
  color: string;
  stroke: number;
  style?: CSSProperties;
}) {
  const { dash, x, y, rotate, scale } = iconPose(mark.icon, since, active);
  return (
    <GraphicMark
      {...mark}
      style={{
        ...style,
        flexShrink: 0,
        overflow: "visible",
        opacity: since < 0 ? 0 : 1,
        transform: `translate(${x * mark.size}px, ${y * mark.size}px) rotate(${rotate}deg) scale(${scale})`,
        ...(dash ? { strokeDasharray: dash.array, strokeDashoffset: dash.offset } : {}),
      }}
    />
  );
}

/** What goes between a card and the one before: the arrow, or that they are face to face. */
function Between({
  kind,
  gap,
  since,
  accent,
}: {
  kind: Scene["kind"];
  gap: number;
  since: number;
  accent: string;
}) {
  const { fps } = useVideoConfig();
  const p = spring({ frame: since - 3, fps, config: { damping: 13, stiffness: 200 } });
  const size = kind === "flow" ? 76 : 96;
  return (
    <div
      style={{
        position: "absolute",
        left: -gap / 2 - 5 - size / 2,
        top: "50%",
        width: size,
        height: size,
        marginTop: -size / 2,
        borderRadius: size / 2,
        background: INK,
        color: accent,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transform: `translateX(${(1 - p) * -30}px) scale(${p})`,
      }}
    >
      <GraphicMark
        icon={kind === "flow" ? "arrow-right" : "versus"}
        size={size * 0.62}
        color={accent}
        stroke={3}
      />
    </div>
  );
}

/** Numbered, from top to bottom; the one being said stands out. */
function List({ scene, type, accent, height }: ViewProps & { height: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const letters = usePanelType(type);
  const { items } = scene;
  const row = Math.min(104, height / items.length);
  const current = items.findLastIndex((item) => frame >= item.from);
  const size = Math.min(
    ...items.map((item) => letters.size(item.text, 640, Math.min(62, row * 0.58))),
  );
  return items.map((item, i) => {
    if (frame < item.from) return null;
    const active = i === current;
    const p = spring({
      frame: frame - item.from,
      fps,
      config: { damping: 15, stiffness: 190 },
    });
    return (
      <div
        // biome-ignore lint/suspicious/noArrayIndexKey: the rows never change place
        key={i}
        style={{
          position: "absolute",
          left: 130,
          width: 820,
          top: (height - row * items.length) / 2 + i * row,
          height: row - 12,
          borderRadius: 26,
          background: active ? accent : "white",
          color: active ? readableOn(accent) : INK,
          boxShadow: "0 8px 22px rgba(60,45,15,.14)",
          display: "flex",
          alignItems: "center",
          gap: 26,
          padding: "0 26px",
          boxSizing: "border-box",
          opacity: interpolate(frame - item.from, [0, 4], [0, 1], clamp),
          transform: `translateX(${(1 - p) * -120}px)`,
        }}
      >
        <span style={{ ...letters.style(size * 1.05), minWidth: size * 0.8 }}>{i + 1}</span>
        <span style={letters.style(size)}>{item.text}</span>
        {item.icon ? (
          <LiveIcon
            icon={item.icon}
            since={frame - item.from - 3}
            active={active}
            size={size * 1.05}
            color="currentColor"
            stroke={2.2}
            style={{ marginLeft: "auto" }}
          />
        ) : null}
      </div>
    );
  });
}

/** A take or a photo of the operator's; a take plays, or stays on its moment (`still`). */
function Picture({
  image,
  since,
  resolve,
  still = false,
  box,
  screen = false,
}: {
  image: CameraCardImage;
  since: number;
  resolve: (path: string) => string;
  still?: boolean;
  /** How wide the place is for its height: a picture much taller goes by from top to bottom. */
  box?: number;
  /** What a screen shows: as it is, without the video's color. */
  screen?: boolean;
}) {
  const long = box !== undefined && image.ratio !== undefined && image.ratio < box * 0.8;
  const down = interpolate(since, [14, 104], [0, 100], {
    ...clamp,
    easing: Easing.inOut(Easing.ease),
  });
  const graded = useFootageStyle();
  const style = (screen ? (plain: CSSProperties) => plain : graded)({
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    objectFit: "cover",
    objectPosition: `${image.x * 100}% ${long ? down : 50}%`,
    transform: `scale(${long ? 1 : 1 + Math.min(0.08, since * 0.0007)})`,
  });
  const src = resolve(image.src);
  if (image.kind === "photo") return <Img src={src} style={style} />;
  // Outside a `Sequence`, a video's own clock is the whole video's: `Freeze` puts it on its second.
  return (
    <Freeze frame={still ? image.source : image.source + since}>
      <OffthreadVideo src={src} muted style={style} />
    </Freeze>
  );
}

/** The bar of a computer's window. */
const WINDOW_BAR = 42;
const PHONE = { width: 430, height: 880 };
/** Where a picture without a title goes: it takes all the place the panel has. */
const PICTURE = { top: 60, bottom: 520 };

/** A real picture, in what it is seen in: a photo, a window of a computer or a phone. */
function Show({ scene, type, accent, resolve, height }: ViewProps & { height: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const letters = usePanelType(type);
  const item = scene.items[0];
  if (!item?.image || frame < item.from) return null;
  const since = frame - item.from;
  const p = spring({ frame: since, fps, config: { damping: 16, stiffness: 160 } });
  const phone = scene.frame === "phone";
  const bar = scene.frame === "window" ? WINDOW_BAR : 0;
  // Big enough to be read on a phone. The computer's window is almost as wide as the video and the
  // screen goes by inside it; the phone is whole, and its lower part stays under the panel's edge.
  const tall = phone ? PHONE.height : height - 6;
  const wide = tall * (item.image.ratio ?? 1.5);
  const width = phone ? PHONE.width : bar ? 900 : Math.min(800, Math.max(tall * 0.8, wide));
  const rise = phone
    ? interpolate(since, [20, 110], [0, 90], { ...clamp, easing: Easing.inOut(Easing.ease) })
    : 0;
  return (
    <div
      style={{
        position: "absolute",
        left: 540 - width / 2,
        width,
        height: tall,
        opacity: interpolate(since, [0, 4], [0, 1], clamp),
        transform: `perspective(1400px) translateY(${(1 - p) * 120 - rise}px) rotateX(${(1 - p) * 24}deg) rotate(${scene.frame === "photo" || !scene.frame ? -2 : 0}deg)`,
      }}
    >
      <div
        style={{
          height: "100%",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          background: phone ? INK : "white",
          border: phone
            ? `12px solid ${INK}`
            : scene.frame === "window"
              ? "none"
              : "12px solid white",
          borderRadius: phone ? 44 : 24,
          boxShadow: "0 22px 54px rgba(60,45,15,.32)",
        }}
      >
        {scene.frame === "window" ? (
          <div
            style={{
              display: "flex",
              gap: 10,
              height: WINDOW_BAR,
              boxSizing: "border-box",
              padding: "13px 18px",
              background: "#e9e3d8",
            }}
          >
            {["#ee6a5f", "#f5bd4f", "#61c454"].map((color) => (
              <span
                key={color}
                style={{ width: 16, height: 16, borderRadius: 8, background: color }}
              />
            ))}
          </div>
        ) : null}
        <div
          style={{
            position: "relative",
            flex: 1,
            overflow: "hidden",
            borderRadius: phone ? 30 : 0,
          }}
        >
          <Picture
            image={item.image}
            since={since}
            resolve={resolve}
            box={width / (tall - bar)}
            screen={phone || bar > 0}
          />
        </div>
      </div>
      {item.text ? (
        <Tag text={item.text} letters={letters} accent={accent} since={since - 5} />
      ) : null}
    </div>
  );
}

function Tag({
  text,
  letters,
  accent,
  since,
}: {
  text: string;
  letters: ReturnType<typeof usePanelType>;
  accent: string;
  since: number;
}) {
  const { fps } = useVideoConfig();
  const p = spring({ frame: since, fps, config: { damping: 13, stiffness: 200 } });
  return (
    <span
      style={{
        ...letters.style(letters.size(text, 420, 46)),
        position: "absolute",
        left: -30,
        top: 26,
        padding: "6px 24px",
        borderRadius: 18,
        background: accent,
        color: readableOn(accent),
        boxShadow: "0 10px 24px rgba(60,45,15,.25)",
        transform: `scale(${p})`,
      }}
    >
      {text}
    </span>
  );
}

/** Some photos in a fan, each one on its word. */
function Photos({ scene, type, resolve, height }: ViewProps & { height: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const letters = usePanelType(type);
  const { items } = scene;
  const middle = (items.length - 1) / 2;
  const tall = height - 34;
  const width = Math.min(310, tall * 0.88);
  return items.map((item, i) => {
    if (!item.image || frame < item.from) return null;
    const since = frame - item.from;
    const p = spring({ frame: since, fps, config: { damping: 14, stiffness: 170 } });
    const tilt = (i - middle) * 7 + (items.length === 1 ? -2 : 0);
    return (
      <div
        // biome-ignore lint/suspicious/noArrayIndexKey: the photos never change place
        key={i}
        style={{
          position: "absolute",
          left: 540 - width / 2 + (i - middle) * (width * 0.94),
          top: 14 + Math.abs(i - middle) * 14,
          width,
          height: tall,
          boxSizing: "border-box",
          padding: 12,
          borderRadius: 20,
          background: "white",
          boxShadow: "0 20px 46px rgba(60,45,15,.3)",
          display: "flex",
          flexDirection: "column",
          opacity: interpolate(since, [0, 4], [0, 1], clamp),
          transform: `translateY(${(1 - p) * 160}px) rotate(${tilt + (1 - p) * 16}deg)`,
          zIndex: i,
        }}
      >
        <div style={{ position: "relative", flex: 1, overflow: "hidden", borderRadius: 12 }}>
          <Picture image={item.image} since={since} resolve={resolve} still />
        </div>
        {item.text ? (
          <span
            style={{
              ...letters.style(letters.size(item.text, width - 40, 38)),
              textAlign: "center",
              paddingTop: 10,
            }}
          >
            {item.text}
          </span>
        ) : null}
      </div>
    );
  });
}
