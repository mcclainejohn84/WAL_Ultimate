# Suavizado de las figuras del emblema (public/assets/emblemas/figuras.json).
# Uso: node rasterizar_figuras.cjs  (deja png/<clave>.png a partir de figuras.json)
#      python3 suavizar_figuras.py 8 figuras-suaves.json
# Suaviza las figuras: alfa a 1400 px con 100 de margen -> desenfoque gaussiano -> umbral -> potrace.
# Sale en el mismo cuadro de 1000, centrado, con su caja w x h.
import json, sys, os
import numpy as np
from PIL import Image, ImageFilter
import potrace

SIGMA = float(sys.argv[1]) if len(sys.argv) > 1 else 6.0
SALIDA = sys.argv[2] if len(sys.argv) > 2 else 'figuras-suaves.json'
ESC = 1.4  # px por unidad del cuadro de 1000
MARGEN = 100  # px de aire alrededor (ver raster.cjs)
figs = json.load(open('figuras.json'))
out = {}
for k, f in figs.items():
    im = Image.open(f'png/{k}.png').split()[-1]  # alfa
    if SIGMA > 0:
        im = im.filter(ImageFilter.GaussianBlur(SIGMA))
    a = np.array(im) > 127
    bmp = potrace.Bitmap(a)
    camino = bmp.trace(turdsize=150, turnpolicy=potrace.POTRACE_TURNPOLICY_MINORITY, alphamax=1.2, opticurve=True, opttolerance=0.5)
    ys, xs = np.where(a)
    x0, x1, y0, y1 = (xs.min() - MARGEN) / ESC, (xs.max() + 1 - MARGEN) / ESC, (ys.min() - MARGEN) / ESC, (ys.max() + 1 - MARGEN) / ESC
    w, h = x1 - x0, y1 - y0
    dx, dy = (1000 - w) / 2 - x0, (1000 - h) / 2 - y0  # centrar en el cuadro de 1000
    fmt = lambda p: f'{round((p.x - MARGEN) / ESC + dx)} {round((p.y - MARGEN) / ESC + dy)}'
    partes = []
    H, W = a.shape
    for c in camino:
        pts = [c.start_point] + [s.end_point for s in c]
        # potrace devuelve también el MARCO de la imagen: ese no es la figura.
        if min(q.x for q in pts) <= 2 and max(q.x for q in pts) >= W - 2:
            continue
        partes.append('M' + fmt(c.start_point))
        for s in c:
            if s.is_corner:
                partes.append('L' + fmt(s.c) + 'L' + fmt(s.end_point))
            else:
                partes.append('C' + fmt(s.c1) + ' ' + fmt(s.c2) + ' ' + fmt(s.end_point))
        partes.append('Z')
    d = ''.join(partes).replace('.0 ', ' ').replace('.0C', 'C').replace('.0L', 'L').replace('.0Z', 'Z')
    out[k] = {**f, 'd': d, 'w': round(w), 'h': round(h)}
json.dump(out, open(SALIDA, 'w'), ensure_ascii=False, separators=(',', ':'))
print('bytes', os.path.getsize(SALIDA), 'antes', os.path.getsize('figuras.json'))
