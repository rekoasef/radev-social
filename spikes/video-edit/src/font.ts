import { continueRender, delayRender, staticFile } from "remotion";

export function loadFont() {
  const handle = delayRender("font");
  const face = new FontFace("Hanken", `url(${staticFile("hanken.woff2")})`, { weight: "100 900" });
  face.load().then(() => {
    document.fonts.add(face);
    continueRender(handle);
  });
}
