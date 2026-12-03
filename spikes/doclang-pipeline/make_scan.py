"""Generate two image-only versions of the public LSR fixture."""
import argparse
import io
from pathlib import Path

import numpy as np
import pymupdf
from PIL import Image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    rng = np.random.default_rng(1547)
    args.output.mkdir(parents=True, exist_ok=True)
    with pymupdf.open(args.source) as source, pymupdf.open() as clean, pymupdf.open() as noisy:
        for page in source:
            pixmap = page.get_pixmap(dpi=200, colorspace=pymupdf.csGRAY, alpha=False)
            image = Image.frombytes("L", (pixmap.width, pixmap.height), pixmap.samples)
            rotated = image.rotate(0.5, Image.Resampling.BICUBIC, fillcolor=255)
            pixels = np.clip(np.asarray(rotated, dtype=np.float32) + rng.normal(0, 3, (image.height, image.width)), 0, 255)
            for target, raster in [(clean, image), (noisy, Image.fromarray(pixels.astype(np.uint8)))]:
                stream = io.BytesIO()
                raster.save(stream, format="PNG", dpi=(200, 200))
                dest = target.new_page(width=page.rect.width, height=page.rect.height)
                dest.insert_image(dest.rect, stream=stream.getvalue())
                if dest.get_text():
                    raise RuntimeError("Unexpected text layer")
        clean.save(args.output / "scan.pdf", deflate=True)
        noisy.save(args.output / "scan-noisy.pdf", deflate=True)


if __name__ == "__main__":
    main()
