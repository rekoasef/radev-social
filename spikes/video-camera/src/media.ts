import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";

export const ffmpeg = (args: string[]) =>
  execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...args], {
    maxBuffer: 1 << 28,
  });

const probe = (file: string, args: string[]) =>
  execFileSync("ffprobe", ["-v", "error", ...args, "-of", "csv=p=0", file])
    .toString()
    .trim();

/** The filler clips of a folder, with the short name the AI uses (`r1`, `r2`…). */
export function fillerClips(folder: string) {
  return readdirSync(folder)
    .filter((f) => /\.(mp4|mov)$/i.test(f))
    .sort()
    .map((name, i) => {
      const file = `${folder}/${name}`;
      const size = probe(file, ["-select_streams", "v:0", "-show_entries", "stream=width,height"]);
      const turned = /-?90/.test(
        probe(file, ["-select_streams", "v:0", "-show_entries", "stream_side_data=rotation"]),
      );
      const [w = 0, h = 0] = size.split(",").map(Number);
      return {
        id: `r${i + 1}`,
        file,
        seconds: Number(probe(file, ["-show_entries", "format=duration"])),
        wide: turned ? h > w : w > h,
        sound: probe(file, ["-select_streams", "a", "-show_entries", "stream=index"]) !== "",
      };
    });
}
