import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Ban,
  Banknote,
  Bell,
  Bot,
  Calendar,
  Camera,
  Captions as CaptionsIcon,
  ChartColumn,
  Check,
  Clock,
  Cloud,
  Code,
  CreditCard,
  Database,
  EqualNot,
  FileText,
  Folder,
  Gift,
  Globe,
  Heart,
  House,
  Image,
  Key,
  Laptop,
  Lightbulb,
  Link,
  Lock,
  type LucideIcon,
  Mail,
  MapPin,
  MessageCircle,
  Mic,
  Music,
  Package,
  Play,
  Rocket,
  Scissors,
  Search,
  Settings,
  Shield,
  Shirt,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Sun,
  Table,
  Target,
  TriangleAlert,
  Truck,
  User,
  Users,
  Video,
  Wallet,
  WandSparkles,
  X,
  Zap,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { GraphicIcon } from "../camera/graphic-icons";
import {
  GRAPHIC_CANVAS,
  type GraphicColor,
  type GraphicElement,
  graphicColors,
  type TimedElement,
} from "../camera/graphics";
import type { CameraGraphicSpan } from "../camera/props";
import { type CameraType, typePair } from "../camera/type";
import { type EditFont, FontGate, LookContext, lookOf, useLook } from "./edit-text";
import { faceFamily, faceStyle } from "./type-text";

/** One of the icons, as it is; «versus» is only the panel's. */
export function GraphicMark({
  icon,
  size,
  color,
  stroke,
  style,
}: {
  icon: GraphicIcon | "versus";
  size: number;
  color: string;
  stroke: number;
  style?: CSSProperties;
}) {
  const Icon = icon === "versus" ? EqualNot : ICONS[icon];
  return <Icon size={size} color={color} strokeWidth={stroke} style={style} />;
}

// Draws a graphic of the AI (ADR 0053, D5): the shapes of its design, on their moments. Only what
// `graphicDesignSchema` describes can get here: there is no code, no address and no style of its own.

const ICONS: Record<GraphicIcon, LucideIcon> = {
  captions: CaptionsIcon,
  sliders: SlidersHorizontal,
  sun: Sun,
  "arrow-down": ArrowDown,
  "arrow-right": ArrowRight,
  "arrow-up": ArrowUp,
  ban: Ban,
  bell: Bell,
  calendar: Calendar,
  camera: Camera,
  chart: ChartColumn,
  chat: MessageCircle,
  check: Check,
  clock: Clock,
  cloud: Cloud,
  code: Code,
  computer: Laptop,
  "credit-card": CreditCard,
  database: Database,
  file: FileText,
  folder: Folder,
  gift: Gift,
  globe: Globe,
  heart: Heart,
  home: House,
  idea: Lightbulb,
  image: Image,
  key: Key,
  link: Link,
  lock: Lock,
  mail: Mail,
  mic: Mic,
  money: Banknote,
  music: Music,
  package: Package,
  phone: Smartphone,
  pin: MapPin,
  play: Play,
  robot: Bot,
  rocket: Rocket,
  scissors: Scissors,
  search: Search,
  settings: Settings,
  shield: Shield,
  shirt: Shirt,
  shop: Store,
  sparkles: Sparkles,
  star: Star,
  table: Table,
  target: Target,
  truck: Truck,
  user: User,
  users: Users,
  video: Video,
  wallet: Wallet,
  warning: TriangleAlert,
  wand: WandSparkles,
  x: X,
  zap: Zap,
};

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.bezier(0.22, 1, 0.36, 1);
/** Frames an entrance takes, and one more thing leaving. */
const ENTERS = 14;
const LEAVES = 7;

type Pose = { dx: number; dy: number; scale: number; turn: number; opacity: number };

/** Where its moves have taken an element by a frame. */
function poseAt({ element, moves }: TimedElement, frame: number, fps: number): Pose {
  let pose: Pose = { dx: 0, dy: 0, scale: 1, turn: 0, opacity: 1 };
  const steps = element.moves
    .map((move, i) => ({ move, at: moves[i] ?? 0 }))
    .sort((a, b) => a.at - b.at);
  for (const { move, at } of steps) {
    if (frame < at) break;
    const p = interpolate(frame, [at, at + Math.max(1, move.seconds * fps)], [0, 1], {
      ...clamp,
      easing: Easing.inOut(Easing.cubic),
    });
    const to = (from: number, end: number) => from + (end - from) * p;
    pose = {
      dx: to(pose.dx, move.dx),
      dy: to(pose.dy, move.dy),
      scale: to(pose.scale, move.scale),
      turn: to(pose.turn, move.turn),
      opacity: to(pose.opacity, move.opacity),
    };
  }
  return pose;
}

function Shape({ timed, paint, type }: { timed: TimedElement; paint: Paint; type: CameraType }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { element, start, end } = timed;
  if (frame < start || (end !== null && frame > end + LEAVES)) return null;
  const { how } = element.enter;
  const p = interpolate(frame, [start, start + ENTERS], [0, 1], { ...clamp, easing: ease });
  const pop = spring({ frame: frame - start, fps, config: { damping: 13, stiffness: 190 } });
  const out = end === null ? 1 : interpolate(frame, [end, end + LEAVES], [1, 0], clamp);
  const pose = poseAt(timed, frame, fps);
  const seconds = (frame - start) / fps;
  const beat = element.loop === "pulse" ? 1 + 0.05 * Math.sin(seconds * Math.PI * 2) : 1;
  const float = element.loop === "float" ? 10 * Math.sin(seconds * Math.PI) : 0;
  const spin = element.loop === "spin" ? seconds * 90 : 0;
  const grown = how === "grow" || how === "growUp";
  const drawn = how === "draw" && element.kind === "path";
  const fades = grown || drawn ? 1 : Math.min(1, p * 1.6);
  const centered: CSSProperties = { transformBox: "fill-box", transformOrigin: "center" };
  return (
    <g
      style={{
        ...centered,
        opacity: fades * out * pose.opacity,
        transform: [
          `translate(${pose.dx - (how === "slide" ? 90 * (1 - p) : 0)}px, ${pose.dy + float + (how === "rise" ? 70 * (1 - p) : 0)}px)`,
          `rotate(${pose.turn + spin}deg)`,
          `scale(${pose.scale * beat * (how === "pop" ? pop : 1)})`,
        ].join(" "),
      }}
    >
      <g
        style={
          grown
            ? {
                transformBox: "fill-box",
                transformOrigin: how === "grow" ? "left center" : "center bottom",
                transform: how === "grow" ? `scaleX(${p})` : `scaleY(${p})`,
              }
            : undefined
        }
      >
        <Drawn element={element} paint={paint} type={type} progress={p} drawn={drawn} />
      </g>
    </g>
  );
}

type Paint = Record<GraphicColor, string>;

function Drawn({
  element,
  paint,
  type,
  progress,
  drawn,
}: {
  element: GraphicElement;
  paint: Paint;
  type: CameraType;
  progress: number;
  drawn: boolean;
}): ReactNode {
  const look = useLook();
  if (element.kind === "text") {
    const pair = typePair(type);
    const face = pair?.[element.face];
    const style: CSSProperties = face
      ? { ...faceStyle(face, element.size) }
      : {
          fontFamily: look.family,
          fontWeight: element.face === "title" ? look.weight : 600,
          fontSize: element.size,
          letterSpacing: "-0.02em",
        };
    return (
      <text
        x={element.x}
        y={element.y}
        dy="0.35em"
        textAnchor={element.align}
        fill={paint[element.color]}
        style={style}
      >
        {element.count ? counted(element.text, progress) : element.text}
      </text>
    );
  }
  if (element.kind === "icon") {
    const Icon = ICONS[element.name];
    const { size } = element;
    return (
      <Icon
        x={element.x - size / 2}
        y={element.y - size / 2}
        width={size}
        height={size}
        color={paint[element.color]}
        strokeWidth={1.9}
      />
    );
  }
  const colors = {
    fill: element.fill ? paint[element.fill] : "none",
    stroke: element.stroke ? paint[element.stroke] : "none",
    strokeWidth: element.strokeWidth,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  if (element.kind === "box") {
    const { x, y, width, height, round } = element;
    return <rect x={x} y={y} width={width} height={height} rx={round} {...colors} />;
  }
  if (element.kind === "circle") {
    return <circle cx={element.x} cy={element.y} r={element.radius} {...colors} />;
  }
  const head = element.arrow && element.stroke ? `head-${element.stroke}` : null;
  // Its head comes when the line gets there.
  const arrived = !drawn || progress > 0.9;
  return (
    <path
      d={element.d}
      {...colors}
      {...(drawn ? { pathLength: 1, strokeDasharray: "1 1", strokeDashoffset: 1 - progress } : {})}
      markerEnd={head && arrived ? `url(#${head})` : undefined}
    />
  );
}

/** The first number of a text on its way up from 0, written as it is at the end. */
function counted(text: string, progress: number): string {
  return text.replace(/\d+(?:[.,]\d+)*/, (written) => {
    const digits = written.replace(/\D/g, "");
    const now = String(Math.round(Number(digits) * progress)).padStart(1, "0");
    if (progress >= 1) return written;
    const thousands = /^\d{1,3}(?:[.,]\d{3})+$/.exec(written) ? written.match(/[.,]/)?.[0] : null;
    if (thousands) return now.replace(/\B(?=(\d{3})+$)/g, thousands);
    const decimals = /[.,](\d+)$/.exec(written)?.[1]?.length ?? 0;
    if (!decimals) return now;
    const mark = written.at(-decimals - 1) ?? ",";
    const long = now.padStart(decimals + 1, "0");
    return `${long.slice(0, -decimals)}${mark}${long.slice(-decimals)}`;
  });
}

const PANELS = { none: "transparent", dark: "rgba(13,13,13,0.9)", light: "#ffffff" } as const;

export function CameraGraphic({
  graphic,
  accent,
  type,
}: {
  graphic: CameraGraphicSpan;
  accent: string | null;
  type: CameraType;
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const wide = graphic.width * width;
  const tall = GRAPHIC_CANVAS * graphic.ratio;
  const paint = graphicColors(accent);
  const p = spring({ frame, fps, config: { damping: 18, stiffness: 170 } });
  const out = interpolate(frame, [graphic.frames - 7, graphic.frames], [1, 0], clamp);
  const bare = graphic.panel === "none";
  return (
    <div
      style={{
        position: "absolute",
        left: graphic.x * width,
        top: graphic.y * height,
        width: wide,
        height: wide * graphic.ratio,
        transform: `translate(-50%, -50%) scale(${bare ? 1 : 0.92 + 0.08 * p})`,
        opacity: Math.min(1, frame / 4) * out,
        background: PANELS[graphic.panel],
        borderRadius: wide * 0.04,
        overflow: bare ? "visible" : "hidden",
        boxShadow: bare ? "none" : `0 ${wide * 0.012}px ${wide * 0.05}px rgba(0,0,0,.4)`,
        filter: bare ? "drop-shadow(0 4px 14px rgba(0,0,0,.65))" : undefined,
      }}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${GRAPHIC_CANVAS} ${tall}`}
        width="100%"
        height="100%"
        style={{ display: "block", overflow: bare ? "visible" : "hidden" }}
      >
        <defs>
          {(Object.keys(paint) as GraphicColor[]).map((color) => (
            <marker
              key={color}
              id={`head-${color}`}
              viewBox="0 0 10 10"
              refX="6"
              refY="5"
              markerWidth="4"
              markerHeight="4"
              orient="auto-start-reverse"
            >
              <path d="M0 0 L10 5 L0 10 z" fill={paint[color]} />
            </marker>
          ))}
        </defs>
        {graphic.elements.map((timed, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the shapes of a design never change places
          <Shape key={i} timed={timed} paint={paint} type={type} />
        ))}
      </svg>
    </div>
  );
}

/** One graphic alone, for its designer to look at it: on a gray background, without the video. */
export type GraphicStillProps = {
  format: "9x16" | "16x9";
  graphic: CameraGraphicSpan;
  accent: string | null;
  font: EditFont;
  type: CameraType;
};

export function GraphicStill({ graphic, accent, font, type }: GraphicStillProps) {
  const { width, height } = useVideoConfig();
  const look = lookOf(font);
  const pair = typePair(type);
  // The whole picture is the graphic, with a little air.
  const big = { ...graphic, x: 0.5, y: 0.5, width: 0.94 };
  return (
    <LookContext.Provider value={look}>
      <AbsoluteFill style={{ background: "#6f747d", width, height }}>
        {font ? <FontGate look={look} /> : null}
        {(pair ? [pair.title, pair.second] : []).map((face) => (
          <FontGate
            key={face.family}
            look={{ family: faceFamily(face), weight: face.weight, italic: face.italic }}
          />
        ))}
        <CameraGraphic graphic={big} accent={accent} type={type} />
      </AbsoluteFill>
    </LookContext.Provider>
  );
}
