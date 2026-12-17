"""Shrink the home page's pictures to the size they are actually shown, so phones download and
unpack less while scrolling. Nothing visible changes: every picture stays at least as sharp as the
sharpest screen that shows it (3 pixels per dot on phones, 2 on tablets and computers).

    python3 tools/site/shrink-images.py          # show what would change
    python3 tools/site/shrink-images.py --write  # do it

The sizes come from tools/site/display-sizes.json (measured in the browser). After a layout change,
measure again first. weight-test.mjs checks the result.
"""
import json, math, os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', '..', 'cereallovers-preview')
QUALITY = 80          # webp quality for photos; alpha stays lossless
MARGIN = 1.05         # a little room for rounding and tiny layout shifts

def need_width(path, nw, nh, sizes):
    """Pixels wide the picture must be for the sharpest screen that shows it (0 = never shown)."""
    ar = nw / nh
    best = 0.0
    for vp, shown in sizes['shown'].items():
        w, h = shown.get(path, (0, 0))
        if not w or not h: continue
        best = max(best, max(w, h * ar) * sizes['dpr'][vp])   # fills its box ('cover'): the box's tighter side decides
    return best

def target_width(path, nw, nh, sizes):
    n = need_width(path, nw, nh, sizes)
    if not n: return nw                                        # not shown at any measured size: leave it alone
    return min(nw, int(math.ceil(n * MARGIN / 10.0) * 10))

def main(write):
    sizes = json.load(open(os.path.join(HERE, 'display-sizes.json')))
    paths = sorted({p for shown in sizes['shown'].values() for p in shown})
    before = after = 0
    for p in paths:
        f = os.path.join(SITE, p)
        if not os.path.isfile(f): print('missing', p); continue
        im = Image.open(f); nw, nh = im.size; old = os.path.getsize(f)
        tw = target_width(p, nw, nh, sizes)
        if tw >= nw * 0.9:                                     # less than 10% narrower: not worth a re-encode
            before += old; after += old; continue
        th = round(nh * tw / nw)
        small = im.convert('RGBA' if im.mode in ('RGBA', 'LA', 'P') else 'RGB').resize((tw, th), Image.LANCZOS)
        tmp = f + '.tmp.webp'
        small.save(tmp, 'WEBP', quality=QUALITY, method=6)
        new = os.path.getsize(tmp)
        if new >= old * 0.95:                                  # no real saving: keep the original
            os.remove(tmp); before += old; after += old; continue
        print(f'{p:48} {nw}x{nh} -> {tw}x{th}   {old/1e3:6.0f} KB -> {new/1e3:5.0f} KB')
        before += old; after += new
        if write: os.replace(tmp, f)
        else: os.remove(tmp)
    print(f'\nall measured pictures: {before/1e6:.2f} MB -> {after/1e6:.2f} MB' + ('' if write else '   (dry run: nothing written)'))

if __name__ == '__main__':
    main('--write' in sys.argv)
