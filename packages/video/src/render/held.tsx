/// <reference lib="dom" />
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { getRemotionEnvironment } from "remotion";

// The panel's player shows each piece with its own <video>, which is empty until it has its first
// picture: jumping to a point, or a cut that arrives early, went black meanwhile (2026-12-30). Under
// the pieces stays the last picture that was seen, so what is missing looks like a held frame.
// The export never needs it: the render waits for every frame.

/** How often the picture is kept while it plays, in ms. */
const EVERY = 120;

export function Held({
  frame,
  children,
}: {
  /** Draws the kept picture framed as the footage is. */
  frame: (media: (style: CSSProperties) => ReactNode) => ReactNode;
  children: ReactNode;
}) {
  return getRemotionEnvironment().isPlayer ? <Holding frame={frame}>{children}</Holding> : children;
}

function Holding({ frame, children }: Parameters<typeof Held>[0]) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pieces = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let request = 0;
    let kept = 0;
    let seen: HTMLVideoElement | null = null;
    let at = 0;
    const keep = (now: number) => {
      request = requestAnimationFrame(keep);
      if (now - kept < EVERY || !canvas.current || !pieces.current) return;
      const video = [...pieces.current.querySelectorAll("video")]
        .filter((v) => v.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        .at(-1);
      // Still on its way: what is kept stays.
      if (!video || video.readyState < 2 || video.seeking || video.videoWidth === 0) return;
      if (video === seen && video.currentTime === at) return;
      const { width, height } = canvas.current;
      if (width !== video.videoWidth || height !== video.videoHeight) {
        canvas.current.width = video.videoWidth;
        canvas.current.height = video.videoHeight;
      }
      canvas.current.getContext("2d")?.drawImage(video, 0, 0);
      kept = now;
      seen = video;
      at = video.currentTime;
    };
    request = requestAnimationFrame(keep);
    return () => cancelAnimationFrame(request);
  }, []);
  return (
    <>
      {frame((style) => (
        <canvas ref={canvas} width={1} height={1} style={style} aria-hidden />
      ))}
      <div ref={pieces} style={{ position: "absolute", inset: 0 }}>
        {children}
      </div>
    </>
  );
}
