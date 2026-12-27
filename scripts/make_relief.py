# Atemwetter – erzeugt das Gelände unter der Regenkarte: public/assets/berge1/<x>_<y>.webp (einmalig, nur bei Bedarf).
# Quelle: Höhendaten Copernicus DEM GLO-90. Lizenz: kostenlos, auch verändert und gewerblich, Quellenangabe nötig (steht im Impressum).
#   https://copernicus-dem-90m.s3.amazonaws.com/ (Lizenztext liegt bei: INFO/eula_F.pdf)
# Ein Bild ist 100 × 100 km groß, 2 Punkte je km, dazu rundum 1 km Rand (keine Fugen). Rechnung der Karte: EPSG:31287, wie in src/radar.js.
# Wer etwas ändert, erhöht die Nummer im Ordnernamen (berge2) hier, in src/relief.js und in src/sw.js: Sonst zeigen Geräte das gespeicherte alte Bild.
# Aufruf: pip install numpy scipy pillow rasterio && python scripts/make_relief.py <Arbeitsordner für rund 300 MB Höhendaten>
import math, os, sys, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from PIL import Image
from rasterio.crs import CRS
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform, transform_bounds
from scipy.ndimage import gaussian_filter

WORK, OUT = sys.argv[1], os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'berge1')
X0, X1, Y0, Y1, SIDE, FINE, PER, EDGE = -400, 800, 0, 1100, 100, 4, 2, 2      # km; FINE = Punkte je km beim Rechnen, PER = im fertigen Bild, EDGE = Rand in Punkten
MAP = CRS.from_proj4('+proj=lcc +lat_1=49 +lat_2=46 +lat_0=47.5 +lon_0=13.3333333333333 +x_0=400000 +y_0=400000 +ellps=bessel +units=m +no_defs')
W, H, R = (X1 - X0) * FINE, (Y1 - Y0) * FINE, 1000 / FINE
os.makedirs(WORK, exist_ok=True); os.makedirs(OUT, exist_ok=True)


def load(cell):
    """Eine Datei je Breiten- und Längengrad. Über dem Meer gibt es keine."""
    name = 'Copernicus_DSM_COG_30_N%02d_00_E%03d_00_DEM' % cell; path = os.path.join(WORK, name + '.tif')
    for _ in range(4):
        if os.path.exists(path): return path
        try:
            with urllib.request.urlopen('https://copernicus-dem-90m.s3.amazonaws.com/%s/%s.tif' % (name, name), timeout=60) as r, open(path + '.x', 'wb') as f: f.write(r.read())
            os.rename(path + '.x', path)
        except urllib.error.HTTPError as e:
            if e.code in (403, 404): return None
        except OSError: pass
    raise SystemExit('Nicht erreichbar: ' + name)


def place(path):
    """Höhen einer Datei auf das Raster der Karte umrechnen (Mittelwert je Feld)."""
    with rasterio.open(path) as d:
        l, b, r, t = transform_bounds(d.crs, MAP, *d.bounds, densify_pts=50)
        c0, c1 = max(0, int((l - X0 * 1000) / R) - 2), min(W, int((r - X0 * 1000) / R) + 3); r0, r1 = max(0, int((Y1 * 1000 - t) / R) - 2), min(H, int((Y1 * 1000 - b) / R) + 3)
        if c0 >= c1 or r0 >= r1: return None
        a = np.full((r1 - r0, c1 - c0), np.nan, np.float32)
        reproject(rasterio.band(d, 1), a, dst_transform=from_origin(X0 * 1000 + c0 * R, Y1 * 1000 - r0 * R, R, R), dst_crs=MAP, resampling=Resampling.average, dst_nodata=np.nan)
        return r0, c0, a


xs, ys = np.meshgrid(np.linspace(X0, X1, 30) * 1000, np.linspace(Y0, Y1, 30) * 1000)
lon, lat = transform(MAP, CRS.from_epsg(4326), xs.ravel(), ys.ravel())
with ThreadPoolExecutor(12) as ex: files = [f for f in ex.map(load, [(a, o) for a in range(math.floor(min(lat)), math.floor(max(lat)) + 1) for o in range(math.floor(min(lon)), math.floor(max(lon)) + 1)]) if f]
Z = np.zeros((H, W), np.float32)
with ThreadPoolExecutor(6) as ex:
    for part in ex.map(place, files):
        if part: r0, c0, a = part; m = ~np.isnan(a); Z[r0:r0 + a.shape[0], c0:c0 + a.shape[1]][m] = a[m]

# Farbe nach Höhe: Täler grün, Hügel gelbgrün, Berge ocker, Gipfel hell. Blass, damit der Regen darüber auffällt.
RAMP = {0: 'cbe6bd', 350: 'd5eac2', 600: 'e2eec6', 900: 'eeeec6', 1300: 'f1e3be', 1800: 'ead5b4', 2300: 'e2d2c2', 2800: 'efeae6', 3400: 'ffffff'}
rgb = [[int(c[i:i + 2], 16) for c in RAMP.values()] for i in (0, 2, 4)]
col = np.stack([np.interp(Z, list(RAMP), v) for v in rgb], -1).astype(np.float32); grey = col.mean(-1, keepdims=True); col = grey + (col - grey) * 1.15
# Schatten: Licht aus Nordwest, dazu weich aus West und Nord. Dunkle Hänge etwas kühler.
gy, gx = np.gradient(gaussian_filter(Z, 0.6), R); gx, gy = 2.2 * gx, -2.2 * gy
def light(az):
    a, e = np.radians(az), np.radians(45); return np.clip((-gx * np.sin(a) * np.cos(e) - gy * np.cos(a) * np.cos(e) + np.sin(e)) / np.sqrt(gx ** 2 + gy ** 2 + 1), 0, 1) / np.sin(e)
f = np.clip(1 + (0.6 * light(315) + 0.2 * light(270) + 0.2 * light(0) - 1) * 0.38, 0.6, 1.08)[..., None]
col = np.clip(col * f * np.where(f < 1, 1 + np.array([-0.06, -0.02, 0.06], np.float32) * np.clip((1 - f) * 2.2, 0, 1), 1), 0, 255)
k = FINE // PER; img = np.pad(col.reshape(H // k, k, W // k, k, 3).mean((1, 3)).astype(np.uint8), ((EDGE, EDGE), (EDGE, EDGE), (0, 0)), 'edge')
size, n = 0, SIDE * PER
for x in range(X0 // SIDE, X1 // SIDE):
    for y in range(Y0 // SIDE, Y1 // SIDE):
        c, r = (x * SIDE - X0) * PER, (Y1 - (y + 1) * SIDE) * PER; path = os.path.join(OUT, '%d_%d.webp' % (x, y))
        Image.fromarray(img[r:r + n + 2 * EDGE, c:c + n + 2 * EDGE]).save(path, quality=64, method=6); size += os.path.getsize(path)
print(len(os.listdir(OUT)), 'Bilder, zusammen', size >> 10, 'KB')
