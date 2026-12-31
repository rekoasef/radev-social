"""Puts together the two sides: the same instant of the recording and of the cut.
python3 build.py <recording prepared, 1080x1920 30 fps> <exported cut>"""
import json, subprocess, sys
from pathlib import Path
here = Path(__file__).parent
recording, cut = sys.argv[1:3]
FROM, TO = 239, 657  # frames of the cut: "ahora me aparezca una frase que diga Lumus" to "luminosidad"
every = json.loads((here / "segments.json").read_text())
own = []
for s in every:
    start, end = max(FROM, s["at"]), min(TO, s["at"] + s["frames"])
    if start < end:
        own.append({"source": s["source"] + start - s["at"], "frames": end - start})
# The voice starts before the transition ends and goes on after the last word: the picture is held meanwhile.
HEAD, TAIL = 4, 12
hold = f"tpad=start={HEAD}:start_mode=clone:stop={TAIL}:stop_mode=clone"
pub = here / "out/public"
enc = ["-c:v", "libx264", "-crf", "14", "-preset", "veryfast", "-g", "15", "-pix_fmt", "yuv420p"]
parts = "".join(
    f"[0:v]trim=start_frame={s['source']}:end_frame={s['source'] + s['frames']},setpts=PTS-STARTPTS[p{i}];"
    for i, s in enumerate(own))
joined = "".join(f"[p{i}]" for i in range(len(own))) + f"concat=n={len(own)}:v=1,scale=540:-2,{hold}[v]"
run = lambda *a: subprocess.Popen(["ffmpeg", "-v", "error", "-y", *a])
jobs = [
    run("-i", recording, "-filter_complex", parts + joined, "-map", "[v]", *enc, str(pub / "before.mp4")),
    run("-i", cut, "-vf", f"trim=start_frame={FROM}:end_frame={TO},setpts=PTS-STARTPTS,scale=720:-2,{hold}", "-an", *enc, str(pub / "after.mp4")),
    run("-ss", str((FROM - HEAD) / 30), "-t", str((TO + TAIL - FROM + HEAD) / 30), "-i", cut, "-vn", str(pub / "sound.wav")),
]
if any([j.wait() for j in jobs]): sys.exit("ffmpeg failed")
(here / "out/props.json").write_text(json.dumps({
    "from": FROM - HEAD, "frames": TO + TAIL - FROM + HEAD, "recorded": 2405, "segments": every}))
