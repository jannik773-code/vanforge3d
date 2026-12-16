#!/usr/bin/env python3
"""Import ambientCG material zips (CC0) into src/assets/textures/<AssetId>/.

Usage: python3 scripts/import-textures.py <folder with *_1K-JPG.zip files>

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


def main(src: str) -> None:
    for z in sorted(pathlib.Path(src).glob("*_1K-JPG*.zip")):
        asset = z.name.split("_")[0]
        target = OUT / asset
        target.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(z) as zf:
            found = []
            for name in zf.namelist():
                m = re.search(r"_(Color|NormalGL|Roughness)\.(jpg|png)$", name)
                if not m:
                    continue
                fname, size, quality, mode = MAPS[m.group(1)]
                img = Image.open(io.BytesIO(zf.read(name))).convert(mode)
                img = img.resize((size, size), Image.LANCZOS)
                img.save(target / fname, quality=quality)
                found.append(fname)
        print(asset, sorted(found))


if __name__ == "__main__":
    main(sys.argv[1])
