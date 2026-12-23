"""Text behind the person (ADR 0037): cuts the person out with MODNet and puts a word in between.

usage: behind.py <video> <from> <seconds> <WORD> <top 0-1> <out.mp4>
"""
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw, ImageFont

MODEL = Path(__file__).parent / "out/model/modnet.onnx"
FPS = 30
SHORT_SIDE = 512  # what the model was made for; the sides must be multiples of 32


def matte(session, image):
    scale = SHORT_SIDE / min(image.size)
    size = tuple(round(side * scale / 32) * 32 for side in image.size)
    pixels = np.asarray(image.resize(size, Image.BILINEAR), dtype=np.float32) / 127.5 - 1
    alpha = session.run(None, {"input": pixels.transpose(2, 0, 1)[None]})[0][0, 0]
    return Image.fromarray((alpha.clip(0, 1) * 255).astype(np.uint8)).resize(image.size, Image.BILINEAR)


def text_layer(size, word, top):
    layer = Image.new("RGBA", size)
    draw = ImageDraw.Draw(layer)
    probe = ImageFont.load_default(100)
    font = ImageFont.load_default(100 * size[0] * 0.86 / draw.textlength(word, font=probe))
    x, y = (size[0] - draw.textlength(word, font=font)) / 2, top * size[1]
    draw.text((x + 5, y + 5), word, font=font, fill="#111111", stroke_width=3)
    draw.text((x, y), word, font=font, fill="#ff8a00", stroke_width=3)
    return layer


def main():
    video, start, seconds, word, top, out = sys.argv[1:]
    probe = ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", video]
    size = tuple(int(n) for n in subprocess.check_output(probe, text=True).strip().split(",")[:2])
    raw = ["-f", "rawvideo", "-pix_fmt", "rgb24"]
    frames = subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", start, "-t", seconds, "-i", video, "-vf", f"fps={FPS}", *raw, "-"],
        check=True, capture_output=True,
    ).stdout
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(str(MODEL), options, providers=["CPUExecutionProvider"])
    layer = text_layer(size, word, float(top))
    done, began, step = bytearray(), time.time(), size[0] * size[1] * 3
    for at in range(0, len(frames), step):
        image = Image.frombytes("RGB", size, frames[at : at + step])
        behind = Image.alpha_composite(image.convert("RGBA"), layer).convert("RGB")
        done += Image.composite(image, behind, matte(session, image)).tobytes()
    count = len(frames) // step
    print(f"{count} frames, {(time.time() - began) / count:.2f} s each")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", *raw, "-s", f"{size[0]}x{size[1]}", "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p", out],
        check=True, input=bytes(done),
    )


main()
