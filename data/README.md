# Data notes

*Written by Claude (AI) as dataset documentation, together with the scripts in `tools/`. Disclosed in the report.*

| Folder | What it is | Images |
|---|---|---|
| `renders/` | Renders of Startup City 3D models, 200 per class. `renders.csv` holds every render setting | 1,400 |
| `split/` | The renders copied into `train/` (1,103) and `val/` (297). Made by `python tools/make_split.py`, not stored in git | 1,400 |
| `real/` | Test photos from Open Images V7, 30 per class, 384 x 384 | 210 |
| `demo/` | Spare Open Images photos for the demo, not in the test set. None for desk_table | 6 |
| `generated/` | 3D models made from the six `demo/` photos with Stable Fast 3D (16 Dec 2026, default settings, one attempt each), 20 renders of each, render settings and generation times | 120 |

- Classes: bag, bottle, chair, cup_mug, desk_table, laptop, phone.
- The split holds out one whole 3D model per class, so no model is in both `train` and `val`.
- `classes.csv` lists the 88 models labelled for the original 12 classes. The renders here cover 41 models in 7 classes.
- `real/real.csv` gives the author, licence and source page of every test photo (listed as CC BY 2.0).
  `real/selection_log.csv` gives every accepted and rejected candidate with the reason.
- The photos were cropped and resized from the originals.

## Scripts
- `tools/make_split.py` rebuilds `split/`. Run it once before the notebook.
- `tools/openimages/select_open_images.py` drew the candidate photos.
- `tools/photos/import_photos.py` imports phone photos. Not used for the final test set.
- `tools/render/render.mjs` made the renders. It needs the Startup City project, which is not in this repo (set `BUILD_DIR`).
