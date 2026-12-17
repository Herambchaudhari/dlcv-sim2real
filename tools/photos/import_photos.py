"""AI-written data tool (Claude, at Heramb's request). Disclose in the report's AI-use note.

Turns phone photos into the real test set. Only prepares data: no training, no evaluation.
  in : data/real_incoming/<class>/<any name>.HEIC|jpg|png
       (optional: data/real_incoming/<class>/<object>/... to record which physical object it is)
  out: data/real/<class>/<class>_001.jpg  + data/real/real.csv
Fixes rotation, shrinks to 512 px on the long side, removes all metadata (including GPS).
Refuses to overwrite an existing set, so the frozen test set can't change by accident.
Usage: python import_photos.py [incoming_dir] [output_dir]
"""
import csv, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2] / "data"
src = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "real_incoming"
out = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "real"
if (out / "real.csv").exists():
    sys.exit(f"{out} already holds a test set. Move it away first to re-import.")

def load(p):
    if p.suffix.lower() == ".heic":
        with tempfile.TemporaryDirectory() as t:
            j = Path(t) / "x.jpg"
            subprocess.run(["sips", "-s", "format", "jpeg", str(p), "--out", str(j)],
                           check=True, capture_output=True)
            return ImageOps.exif_transpose(Image.open(j)).convert("RGB")
    return ImageOps.exif_transpose(Image.open(p)).convert("RGB")

rows = []
for cdir in sorted(d for d in src.iterdir() if d.is_dir()):
    files = sorted(f for f in cdir.rglob("*") if f.suffix.lower() in {".heic", ".jpg", ".jpeg", ".png"})
    for i, f in enumerate(files, 1):
        im = load(f); im.thumbnail((512, 512))
        clean = Image.new("RGB", im.size); clean.paste(im)   # new image = no metadata
        dst = out / cdir.name / f"{cdir.name}_{i:03d}.jpg"
        dst.parent.mkdir(parents=True, exist_ok=True); clean.save(dst, quality=92)
        obj = f.parent.name if f.parent != cdir else ""
        rows.append([f"{cdir.name}/{dst.name}", cdir.name, obj, f.name])
    if files: print(f"{cdir.name:14s}{len(files):4d}")
if not rows: sys.exit("No photos found yet.")
with open(out / "real.csv", "w", newline="") as fh:
    w = csv.writer(fh); w.writerow(["file", "class", "object", "original"]); w.writerows(rows)
print("total", len(rows))
