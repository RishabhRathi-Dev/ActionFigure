"""Make local, silent test crops of three movements from two public demonstrations."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import cv2
import imageio_ffmpeg
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "build"


def check(path, name):
    spec = json.loads((ROOT / "fixtures/video" / (name + ".json")).read_text())
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != spec["sha256"]:
            raise ValueError("Expected the original demonstration from " + spec["source"])
    return range(spec["first"], spec["first"] + len(spec["frames"]))


def dance(path):
    exposures = check(path, "dance")
    frames = []
    with Image.open(path) as clip:
        for index in exposures:
            clip.seek(index)
            if clip.info.get("duration") != 70:
                raise ValueError("Unexpected GIF timing")
            frames.append(clip.convert("RGB").crop((0, 0, 320, 296)).tobytes())
    subprocess.run([
        imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "320x296",
        "-r", "100/7", "-i", "-", "-c:v", "libx264", "-threads", "1",
        "-preset", "fast", "-crf", "10", "-pix_fmt", "yuv420p", "-an",
        str(OUTPUT / "demo-dance.mp4"),
    ], input=b"".join(frames), check=True)


def flip(path):
    exposures = check(path, "flip")
    cap = cv2.VideoCapture(str(path))
    writer = cv2.VideoWriter(str(OUTPUT / "demo-flip.mp4"),
                             cv2.VideoWriter_fourcc(*"vp09"), 30, (512, 526))
    try:
        if not writer.isOpened():
            raise RuntimeError("OpenCV needs a VP9 encoder")
        for i in range(exposures.stop):
            ok, image = cap.read()
            if not ok:
                raise ValueError("Unable to read frame " + str(i))
            if i in exposures:
                writer.write(image[86:612, 600:1112])
    finally:
        writer.release()
        cap.release()


def transfer(path):
    # The crossing green arm briefly overlaps the grey torso. Both grey
    # shoes are visible throughout. Stop before the cut to the next scene.
    exposures = check(path, "transfer")
    filters = (f"trim=start_frame={exposures.start}:end_frame={exposures.stop},"
               "setpts=PTS-STARTPTS,crop=400:640:160:40")
    subprocess.run([
        imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-y",
        "-i", str(path), "-vf", filters, "-an", "-c:v", "libx264",
        "-threads", "1", "-preset", "fast", "-crf", "10", "-pix_fmt", "yuv420p",
        str(OUTPUT / "demo-transfer.mp4"),
    ], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dance_gif", type=Path)
    parser.add_argument("autophysics_mp4", type=Path)
    args = parser.parse_args()
    OUTPUT.mkdir(exist_ok=True)
    dance(args.dance_gif)
    flip(args.autophysics_mp4)
    transfer(args.autophysics_mp4)
    hashes = {}
    for tag in ("dance", "flip", "transfer"):
        with (OUTPUT / ("demo-" + tag + ".mp4")).open("rb") as stream:
            hashes[tag] = hashlib.file_digest(stream, "sha256").hexdigest()
    (OUTPUT / "demo-hashes.json").write_text(json.dumps(hashes))
