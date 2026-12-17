"""AI-written data tool (Claude, at Heramb's request). Disclose in the report's AI-use note.

Copies the renders into data/split/train/<class>/ and data/split/val/<class>/ (the layout torchvision's ImageFolder reads).
Split by 3D MODEL: one whole model per class is held out, so no model appears in both. No training happens here.
"""
import csv, shutil
from collections import Counter
from pathlib import Path

D = Path(__file__).resolve().parents[1] / "data"
HELD_OUT = {"instacart/paper_bag", "superyou/shaker", "harvard/wainscot_chair", "stanley/quencher",
            "ycombinator/batch_desk", "wisprflow/old_laptop", "uber/phone_app"}
if (D / "split").exists(): shutil.rmtree(D / "split")
n, models = Counter(), {"train": set(), "val": set()}
for r in csv.DictReader(open(D / "renders" / "renders.csv")):
    s = "val" if r["model"] in HELD_OUT else "train"
    dst = D / "split" / s / r["class"]; dst.mkdir(parents=True, exist_ok=True)
    shutil.copy(D / "renders" / r["path"], dst); n[s, r["class"]] += 1; models[s].add(r["model"])
assert not models["train"] & models["val"] and models["val"] == HELD_OUT
for c in sorted({c for _, c in n}): print(f"{c:11s} train {n['train', c]:4d}  val {n['val', c]:3d}")
print("total", sum(v for (s, _), v in n.items() if s == "train"), sum(v for (s, _), v in n.items() if s == "val"))
