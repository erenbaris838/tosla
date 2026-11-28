"""Draw Tosla PNG icons (same design as icon.svg). Usage: python icons.py OUTDIR"""
import sys
from PIL import Image, ImageDraw

def draw(size, maskable=False):
    S = 4 * size
    top, bot = (0x5f, 0xc4, 0xff), (0x2a, 0x6f, 0xdb)
    grad = Image.new('RGB', (1, 2)); grad.putpixel((0, 0), top); grad.putpixel((0, 1), bot)
    grad = grad.resize((S, S), Image.BILINEAR).convert('RGBA')
    mask = Image.new('L', (S, S), 0); md = ImageDraw.Draw(mask)
    if maskable: md.rectangle([0, 0, S, S], fill=255)
    else: md.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 112 / 512), fill=255)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0)); img.paste(grad, (0, 0), mask)
    sc = 0.8 if maskable else 1.0
    u = S / 512 * sc; o = S * (1 - sc) / 2
    d = ImageDraw.Draw(img)
    P = lambda x, y: (o + x * u, o + y * u)
    def ell(cx, cy, rx, ry, col):
        (x0, y0), (x1, y1) = P(cx - rx, cy - ry), P(cx + rx, cy + ry); d.ellipse([x0, y0, x1, y1], fill=col)
    ell(256, 400, 190, 54, '#7a4b2a'); ell(256, 380, 190, 54, '#86dc5e')
    ell(180, 290, 92, 92, '#ff5d5d'); ell(350, 250, 78, 78, '#4d8bff')
    for cx, cy, r, c in [(150, 268, 24, '#ffffff'), (210, 268, 24, '#ffffff'), (158, 272, 12, '#1a1a2e'), (218, 272, 12, '#1a1a2e'),
                         (330, 232, 20, '#ffffff'), (376, 232, 20, '#ffffff'), (322, 236, 10, '#1a1a2e'), (368, 236, 10, '#1a1a2e')]:
        ell(cx, cy, r, r, c)
    for (x0, y0, x1, y1) in [(268, 150, 290, 190), (300, 140, 304, 184), (236, 162, 270, 192)]:
        d.line([P(x0, y0), P(x1, y1)], fill='#ffffff', width=int(16 * u))
        for (x, y) in [(x0, y0), (x1, y1)]: ell(x, y, 8, 8, '#ffffff')
    return img.resize((size, size), Image.LANCZOS)

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    draw(192).save(f'{out}/icon-192.png'); draw(512).save(f'{out}/icon-512.png'); draw(512, True).save(f'{out}/icon-maskable-512.png')
    print('icons ok')
