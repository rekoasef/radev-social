"""Timeline from plan.json + voice times, and one 1080x1920 SDR clip per scene (public/<id>.mp4)."""
import json, shutil, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FPS = 30
# Seconds each scene breathes after its words, and the shortest it can be.
TAIL = {"s1": 0.5, "s2": 0.7, "s3": 0.7, "s4": 0.6, "s5": 0.8, "s6": 0.9, "s7": 0.6, "s8": 2.6}
MIN = {"s5": 1.9}

# The font is not in git: take it from the dependency of the other spike.
FONT = ROOT / "../lumus-ads/node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2"
(ROOT / "public").mkdir(exist_ok=True)
shutil.copyfile(FONT, ROOT / "public/hanken.woff2")

plan = json.loads((ROOT / "plan.json").read_text())
words = json.loads((ROOT / "src/voice.json").read_text())["words"]
scenes, i, at = [], 0, 0.0
for s in plan["scenes"]:
    n = len(s["say"].split())
    mine = words[i : i + n]
    i += n
    start, end = mine[0]["start"], mine[-1]["end"]
    frames = round(max(MIN.get(s["id"], 0), end - start + TAIL[s["id"]]) * FPS)
    scenes.append({
        **s, "at": at, "frames": frames, "audioFrom": start, "audioTo": end + 0.04,
        "words": [{"word": w["word"], "start": w["start"] - start, "end": w["end"] - start} for w in mine],
    })
    at += frames / FPS

def run(*a):
    subprocess.run(a, check=True)

def probe(path, entry):
    return subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", entry,
                           "-of", "csv=p=0", str(path)], capture_output=True, text=True).stdout.strip()

for s in scenes:
    src = ROOT / f"raw/{s['clip']}.mov"
    hdr = "arib-std-b67" in probe(src, "stream=color_transfer")
    # ffmpeg applies the phone's rotation before the filters.
    vf = []
    if hdr:
        vf += ["zscale=t=linear:npl=203", "format=gbrpf32le", "zscale=p=bt709",
               "tonemap=hable:desat=0", "zscale=t=bt709:m=bt709:r=tv", "format=yuv420p"]
    vf += ["crop='min(iw,ih*9/16)':ih", "scale=1080:1920:flags=lanczos", "fps=30"]
    if not hdr:
        vf += ["eq=contrast=1.04:saturation=1.08"]
    vf += ["unsharp=5:5:0.5", "format=yuv420p"]
    run("ffmpeg", "-v", "error", "-y", "-ss", str(s["from"]), "-i", str(src), "-t", str(s["frames"] / FPS + 0.2),
        "-vf", ",".join(vf), "-c:v", "libx264", "-crf", "17", "-c:a", "aac", "-ar", "48000",
        str(ROOT / f"public/{s['id']}.mp4"))
    print(s["id"], s["clip"], f"{s['frames'] / FPS:.2f}s")

(ROOT / "src/timeline.json").write_text(json.dumps({"fps": FPS, "frames": sum(s["frames"] for s in scenes), "scenes": scenes}, ensure_ascii=False, indent=1))
print("total", round(at, 2))
