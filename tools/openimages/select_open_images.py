"""AI-written data tool (Claude, at Heramb's request). Disclose in the report's AI-use note.

Builds candidates for the REAL test set from Open Images (validation + test splits, CC BY photos, human-drawn boxes).
No training and no evaluation happens here; no model sees the photos during selection.
Rules, fixed before any model was run:
  * one object per photo; box not a drawing, not a group, not seen from inside, not cut off
  * not marked occluded, except desk_table (real desks nearly always have things on them)
  * box covers >= 12% of the photo and is >= 200 px on its short side (at 1024 px)
  * square crop, 1.2x the longer box side, clipped to the photo
  * rejected if another of the 7 classes covers > 8% of the crop, or a person/face covers > 3%
  * candidates ordered by a seeded shuffle (seed 7); the first N that download are kept
Usage: python select_open_images.py <folder with the Open Images csv files> <output folder> [N] [class]
"""
import csv, hashlib, io, random, sys, urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

src, out, N = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else 55
WANT = {"bag": ["Plastic bag", "Handbag"], "bottle": ["Bottle"], "chair": ["Chair"],
        "cup_mug": ["Mug", "Coffee cup"], "desk_table": ["Desk", "Table", "Coffee table", "Kitchen & dining room table"],
        "laptop": ["Laptop"], "phone": ["Mobile phone"]}
PEOPLE = ["Person", "Man", "Woman", "Boy", "Girl", "Human face", "Human head", "Human hand"]
names = {r["DisplayName"]: r["LabelName"] for r in csv.DictReader(open(src / "oidv7-class-descriptions-boxable.csv"))}
label2cls = {names[n]: c for c, ns in WANT.items() for n in ns}
label2name = {v: k for k, v in names.items()}
people = {names[n] for n in PEOPLE if n in names}

boxes, split = defaultdict(list), {}
for s in ("validation", "test"):
    for r in csv.DictReader(open(src / f"{s}-annotations-bbox.csv")):
        if r["LabelName"] in label2cls or r["LabelName"] in people:
            boxes[r["ImageID"]].append(r); split[r["ImageID"]] = s
meta = {}
for s in ("validation", "test"):
    for r in csv.DictReader(open(src / f"{s}-images-with-rotation.csv")):
        if r["ImageID"] in boxes: meta[r["ImageID"]] = r

xy = lambda r: tuple(float(r[k]) for k in ("XMin", "YMin", "XMax", "YMax"))
cands = defaultdict(list)
for iid, rs in boxes.items():
    if meta.get(iid, {}).get("Rotation") not in ("", "0.0", "0", None): continue
    for r in rs:
        c = label2cls.get(r["LabelName"])
        if not c or any(r[k] == "1" for k in ("IsGroupOf", "IsDepiction", "IsInside", "IsTruncated")): continue
        if r["IsOccluded"] == "1" and c != "desk_table": continue
        x0, y0, x1, y1 = xy(r)
        if (x1 - x0) * (y1 - y0) >= 0.12: cands[c].append((iid, r))

def overlap(a, b):
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    return max(w, 0) * max(h, 0)

def fetch(item):
    c, iid, r = item
    url = f"https://open-images-dataset.s3.amazonaws.com/{split[iid]}/{iid}.jpg"
    try: raw = urllib.request.urlopen(url, timeout=25).read(); im = Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception as e: return None
    W, H = im.size; b = xy(r); bx = (b[0] * W, b[1] * H, b[2] * W, b[3] * H)
    if min(bx[2] - bx[0], bx[3] - bx[1]) < 200 * max(W, H) / 1024: return None
    side = min(1.2 * max(bx[2] - bx[0], bx[3] - bx[1]), W, H)
    cx, cy = (bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2
    x0 = min(max(cx - side / 2, 0), W - side); y0 = min(max(cy - side / 2, 0), H - side)
    crop = (x0, y0, x0 + side, y0 + side); area = side * side
    for o in boxes[iid]:
        if o is r: continue
        q = xy(o); q = (q[0] * W, q[1] * H, q[2] * W, q[3] * H); f = overlap(crop, q) / area
        if o["LabelName"] in people and f > 0.03: return None
        if label2cls.get(o["LabelName"], c) != c and f > 0.08: return None
    sq = im.crop(tuple(map(int, crop))).resize((384, 384), Image.LANCZOS); m = meta[iid]
    return c, iid, sq, [label2name[r["LabelName"]], split[iid], m["Author"], m["License"], m["OriginalLandingURL"],
                        "|".join(f"{v:.0f}" for v in crop)]

rows = []
only = sys.argv[4] if len(sys.argv) > 4 else None   # optional: one class
for c in sorted(WANT):
    if only and c != only: continue
    pool, seen = [], set()
    items = sorted(cands[c], key=lambda t: (t[0], t[1]["XMin"])); random.Random(7).shuffle(items)
    for iid, r in items:
        if iid not in seen: seen.add(iid); pool.append((c, iid, r))
    kept = []
    for i in range(0, len(pool), 40):
        with ThreadPoolExecutor(20) as ex: kept += [k for k in ex.map(fetch, pool[i:i + 40]) if k]
        if len(kept) >= N: break
    kept = kept[:N]; (out / c).mkdir(parents=True, exist_ok=True)
    for j, (_, iid, sq, info) in enumerate(kept, 1):
        fn = f"{c}/{c}_{j:03d}.jpg"; sq.save(out / fn, quality=92); rows.append([fn, c, iid, *info])
    print(f"{c:11s} eligible boxes {len(items):5d}  photos {len(pool):5d}  kept {len(kept)}", flush=True)
with open(out / "candidates.csv", "w", newline="") as fh:
    w = csv.writer(fh); w.writerow(["file", "class", "image_id", "open_images_label", "split", "author", "license", "source_page", "crop_px"]); w.writerows(rows)
