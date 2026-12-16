#!/usr/bin/env python3
"""Import ambientCG material zips (CC0) into src/assets/textures/<AssetId>/.

Usage: python3 scripts/import-textures.py <folder with *_1K-JPG.zip files or extracted *_1K-JPG_<Map>.jpg files>

Keeps only what the app uses and shrinks it for the single-file build:
colour 512 px (JPEG q84), OpenGL normal map 512 px (q90), roughness 256 px greyscale (q85).
Requires Pillow.
"""
import io
import pathlib
import re
import sys
import zipfile

from PIL import Image

OUT = pathlib.Path(__file__).resolve().parent.parent / "src" / "assets" / "textures"
MAPS = {"Color": ("color.jpg", 512, 84, "RGB"), "NormalGL": ("normal.jpg", 512, 90, "RGB"), "Roughness": ("rough.jpg", 256, 85, "L")}


def save(asset: str, kind: str, data: bytes) -> str:
    fname, size, quality, mode = MAPS[kind]
    target = OUT / asset
    target.mkdir(parents=True, exist_ok=True)
    img = Image.open(io.BytesIO(data)).convert(mode)
    img = img.resize((size, size), Image.LANCZOS)
    img.save(target / fname, quality=quality)
    return fname


def main(src: str) -> None:
    loose: dict[str, list[str]] = {}
    for f in sorted(pathlib.Path(src).glob("*_1K-JPG_*.jpg")):
        m = re.match(r"^([^_]+)_1K-JPG_(Color|NormalGL|Roughness)\.jpg$", f.name)
        if m:
            loose.setdefault(m.group(1), []).append(save(m.group(1), m.group(2), f.read_bytes()))
    for asset, found in loose.items():
        print(asset, sorted(found))
    for z in sorted(pathlib.Path(src).glob("*_1K-JPG*.zip")):
        asset = z.name.split("_")[0]
        with zipfile.ZipFile(z) as zf:
            found = []
            for name in zf.namelist():
                m = re.search(r"_(Color|NormalGL|Roughness)\.(jpg|png)$", name)
                if m:
                    found.append(save(asset, m.group(1), zf.read(name)))
        print(asset, sorted(found))


if __name__ == "__main__":
    main(sys.argv[1])
