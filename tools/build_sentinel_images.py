#!/usr/bin/env python3
"""
Build the public Sentinel screenshots from the private originals.

The originals carry LAN addresses, device identifiers and a ZIP code, and this
repository is public, so they stay untracked in assets/ (see .gitignore). Only
the WebP derivatives written here are published.

Nothing is redrawn, masked or stretched. Private details are removed by cropping
to a region that does not contain them, so every published pixel is as captured.
Originals are only ever read.

Usage:  python tools/build_sentinel_images.py        (needs Pillow)
"""
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets", "Sentinel Screenshots", "Horizon 3.0")
OUT = os.path.join(ROOT, "site", "assets", "sentinel", "horizon")
FULL = (1920, 1280, 800)

# output name: (original, crop box or None for the whole capture, widths)
IMAGES = {
    "home":              ("Sentinel_Home.jpg", None, FULL),
    "home-phone":        ("Sentinel_Home.jpg", (0, 0, 900, 532), (900,)),
    "entry":             ("Sentinel_EntryPoints_Closed.jpg", None, FULL),
    "entry-phone":       ("Sentinel_EntryPoints_Closed.jpg", (30, 110, 960, 660), (930,)),
    "environment":       ("Sentinel_Enviroment_Alerts.jpg", None, FULL),
    "environment-phone": ("Sentinel_Enviroment_Alerts.jpg", (30, 212, 964, 726), (934,)),
    "thermal":           ("Sentinel_Enviromental_Thermal.png", (948, 16, 1692, 850), (744,)),
    "cameras":           ("Sentinel_Cameras.jpg", None, FULL),
    "cameras-phone":     ("Sentinel_Cameras.jpg", (30, 110, 960, 642), (930,)),
    "camera-expanded":   ("Sentinel_Cameras_Full.png", None, FULL),
    # Settings: only the device overview. The sidebar (ZIP code, build number)
    # falls outside the crop. The panel pages are not published at all: they
    # list addresses, device IDs and which doors have an entry delay.
    "settings-devices":  ("Sentinel_Settings2.png", (360, 206, 1874, 798), (1514, 900)),
    "settings-devices-phone": ("Sentinel_Settings2.png", (360, 206, 1105, 624), (745,)),
}
for state, name in (("closed", "Sentinel_Garages.jpg"),
                    ("opening", "Sentinel_Garage_Opening.jpg"),
                    ("open", "Sentinel_Garage_Open.jpg"),
                    ("warning", "Sentinel_Garage_Closing_Warning.jpg"),
                    ("closing", "Sentinel_Garage_Closing.jpg")):
    IMAGES["garage-" + state] = (name, None, FULL)
    IMAGES["garage-%s-phone" % state] = (name, (30, 212, 1100, 822), (1070,))


def main():
    if not os.path.isdir(SRC):
        print("FAIL: originals not found: %s" % SRC)
        return 2
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for out, (name, box, widths) in IMAGES.items():
        im = Image.open(os.path.join(SRC, name)).convert("RGB")
        if box:
            im = im.crop(box)
        for w in widths:
            h = round(im.height * w / im.width)
            scaled = im if w == im.width else im.resize((w, h), Image.LANCZOS)
            path = os.path.join(OUT, "%s-%d.webp" % (out, w))
            scaled.save(path, "WEBP", quality=84, method=6)
            total += os.path.getsize(path)
            print("%-34s %4d x %-4d %4d KB" % (os.path.basename(path), w, h, os.path.getsize(path) // 1024))
    # social card: JPEG is the most widely accepted format; native ratio kept
    im = Image.open(os.path.join(SRC, "Sentinel_Home.jpg")).convert("RGB")
    im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS).save(
        os.path.join(OUT, "share.jpg"), "JPEG", quality=88, optimize=True)
    print("total %d KB" % (total // 1024))
    return 0


if __name__ == "__main__":
    sys.exit(main())
