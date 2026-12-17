# Sim-to-real recognition from Startup City renders

COMS W4995 Deep Learning for Computer Vision, Fall 2026. Heramb Chaudhari (htc2119).

## Overview
Can a classifier trained only on rendered images of 3D models recognise the same kinds of objects in real photos?
Three networks are trained on 1,103 renders of models from the Startup City app (7 classes: bag, bottle, chair, cup/mug,
desk/table, laptop, phone) and tested on 210 real photos from Open Images V7. Two baselines need no training on renders.
In this setup the renders did not help: the more of the network was trained on them, the worse it did on real photos.

**Report:** [report/htc2119_DLCV_final_report.pdf](report/htc2119_DLCV_final_report.pdf) · **Video (2:46):** [report/htc2119_DLCV_video.mp4](report/htc2119_DLCV_video.mp4)

## Results
| Model | Held-out renders (mean per class) | Real photos | 95% interval |
|---|---|---|---|
| Small CNN | 62.7% | 13.8% | 9.8 to 19.1 |
| ResNet-18, last layer only | 80.5% | 59.0% | 52.3 to 65.5 |
| ResNet-18, all layers (main model) | 85.5% | 41.4% | 35.0 to 48.2 |
| ImageNet names, no training | - | 92.9% | 88.6 to 95.6 |
| CLIP zero-shot, no training | - | 97.1% | 93.9 to 98.7 |
| Chance | 14.3% | 14.3% | |

**Photo to 3D, small test.** Six photos outside the test set were turned into textured 3D models with
[Stable Fast 3D](https://huggingface.co/spaces/stabilityai/stable-fast-3d) and rendered 20 times each. The main model labelled
60 of the 120 renders correctly. With only six objects this is an illustration, not a measurement.

## How to run
Tested with Python 3.11 on a Mac with Apple silicon.

```bash
pip install -r requirements.txt
python tools/make_split.py
jupyter notebook sim2real.ipynb
```
Then choose Run All. It takes about 5 minutes and writes the figures and `results.csv` to `figures/`.
- On another computer, change `device = "mps"` in the first code cell to `"cuda"` or `"cpu"`. Numbers may then differ slightly.
- The first run downloads the ResNet-18 weights and the CLIP weights (about 605 MB).
- The small apartment test (section 8) is skipped, because those photos show personal papers and are not published.

## Data
See [data/README.md](data/README.md) for sources, licences and the split.

## Use of AI tools
Claude (Anthropic) wrote the data tools and most of the notebook, and ran it. The training loop and the ResNet-18 models are
adapted from the [PyTorch transfer learning tutorial](https://docs.pytorch.org/tutorials/beginner/transfer_learning_tutorial.html)
by Sasank Chilamkurthy. The small CNN is adapted from Homework 4.
