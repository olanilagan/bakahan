"""Prepare our own farm photos for the website.

Reads originals from assets/incoming/photos/ (never committed), crops them to 3:2, applies the
site's colour grade and writes public/images/photos/<key>-{800,1600}.webp plus the 1200x630
share image public/images/og/<key>.jpg. Files are written from raw pixels, so camera metadata
(including the GPS location) is never copied.

Run from the repo root:  python own.py [key ...]     needs: pillow pillow-heif numpy
Crops leave out faces and number plates. Check that when you add a photo.
"""
import os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageOps
import pillow_heif
from grade import grade

pillow_heif.register_heif_opener()
SRC, OUT, OG = 'assets/incoming/photos/', 'public/images/photos/', 'public/images/og/'

# key: (file, left, right, vertical centre), as fractions of the upright photo
PHOTOS = {
    'farm-cane':          ('IMG_6238.HEIC', 0.10, 1.00, 0.60),
    'farm-cane-clouds':   ('IMG_3308.HEIC', 0.00, 1.00, 0.50),
    'farm-layout':        ('IMG_5131.HEIC', 0.00, 1.00, 0.52),
    'farm-boards':        ('IMG_4925.HEIC', 0.00, 1.00, 0.50),
    'farm-plan':          ('att.JaEo-5cG0BwNKD_g87M1KmG_-OoAH7lJJK0JPTkr1O0.JPEG', 0.05, 0.85, 0.50),
    'farm-silo-walls':    ('IMG_5177.HEIC', 0.05, 1.00, 0.42),
    'farm-pen-walls':     ('IMG_5441.HEIC', 0.05, 1.00, 0.42),
    'farm-corn-damage':   ('IMG_5465.HEIC', 0.00, 1.00, 0.45),
    'farm-corn-field':    ('IMG_5557.HEIC', 0.00, 1.00, 0.52),
    'farm-corn-height':   ('IMG_5678.HEIC', 0.00, 1.00, 0.38),
    'farm-corn-ear':      ('IMG_5714.HEIC', 0.00, 1.00, 0.55),
    'farm-silo-lined':    ('IMG_5827.HEIC', 0.00, 1.00, 0.50),
    'farm-corn-truck':    ('IMG_5842.HEIC', 0.10, 1.00, 0.40),
    'farm-silo-filling':  ('IMG_5849.HEIC', 0.00, 1.00, 0.42),
    'farm-ploughed':      ('IMG_5927.HEIC', 0.00, 1.00, 0.50),
    'farm-floor-pour':    ('IMG_5986.HEIC', 0.27, 1.00, 0.42),
    'farm-floor-done':    ('IMG_5994.HEIC', 0.00, 1.00, 0.52),
    'farm-water-trough':  ('IMG_6154.HEIC', 0.00, 1.00, 0.52),
    'farm-silage':        ('IMG_6410.HEIC', 0.05, 0.98, 0.52),
    'farm-choosing':      ('IMG_6486.HEIC', 0.00, 1.00, 0.50),
    'farm-brahman':       ('IMG_6467.HEIC', 0.00, 1.00, 0.44),
    'farm-ear-tag':       ('IMG_6469.HEIC', 0.00, 1.00, 0.56),
    'farm-pen-morning':   ('IMG_0041.HEIC', 0.00, 1.00, 0.70),
    'farm-first-cattle':  ('IMG_0042.HEIC', 0.00, 1.00, 0.56),
    'farm-feeding':       ('IMG_6985.heic', 0.00, 1.00, 0.44),
    'farm-drinking':      ('IMG_6985.heic', 0.05, 0.80, 0.72),
    'farm-shade':         ('IMG_7043.HEIC', 0.00, 1.00, 0.27),
    'farm-resting':       ('IMG_7045.HEIC', 0.10, 1.00, 0.50),
    'farm-chopping':      ('IMG_7901.HEIC', 0.13, 1.00, 0.52),
    'farm-pen':           ('IMG_7905.HEIC', 0.00, 1.00, 0.50),
}

def one(key):
    name, l, r, cy = PHOTOS[key]
    im = ImageOps.exif_transpose(Image.open(SRC + name)).convert('RGB')
    W, H = im.size
    x0, x1 = round(l * W), round(r * W)
    h = min(H, round((x1 - x0) / 1.5))
    y0 = max(0, min(H - h, round(cy * H - h / 2)))
    im = im.crop((x0, y0, x1, y0 + h))
    im.thumbnail((2400, 1600))
    im = Image.fromarray(np.asarray(grade(im)))
    for w in (1600, 800):
        x = im.copy(); x.thumbnail((w, w)); x.save(f'{OUT}{key}-{w}.webp', 'WEBP', quality=78 if w == 800 else 64, method=6)
    ImageOps.fit(im, (1200, 630), centering=(0.5, 0.45)).save(f'{OG}{key}.jpg', quality=82, optimize=True)
    return key, im.size, [os.path.getsize(f'{OUT}{key}-{w}.webp') // 1024 for w in (800, 1600)]

if __name__ == '__main__':
    with ProcessPoolExecutor(4) as pool:
        for r in pool.map(one, sys.argv[1:] or PHOTOS): print(*r)
