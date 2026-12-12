#!/usr/bin/env python3
"""Classify Korean ground surfaces from Sentinel-2 satellite imagery: school fields, pitches, tracks, playgrounds,
parking lots, plazas, and the green of built-up areas.

Map data only says "school", "pitch" or "parking", so those grounds were drawn as lawn or plain concrete. Each 10 m
point inside such polygons, and every point of WorldCover built-up cells, gets a class read from a cloud-free
Sentinel-2 L2A scene (10 m bands B02, B03, B04, B08, SCL cloud mask), leaf-on May to September first (dormant grass reads as dirt):
  sat 1 dirt   (bright, reddish, little chlorophyll: B04 >= 0.19, B04 >= 1.25 B02, NDVI < 0.25, or very bright and not green)
  sat 2 turf   (green but low NDVI: artificial turf, green painted courts)
  sat 3 plants (NDVI >= 0.4: lawns, trees, flower beds)
  sat 4 paved  (everything else)
  strict green (NDVI >= 0.5 with 7 of its 3x3 block too, in groups of 6 or more points: lawns and tree groups, not street trees)
Stored classes (u8 per point), drawn by src/korea-stream.js SG_COV:
  1 masato dirt, 2 turf, 3 plants (school grounds), 4 paved yard, 5 red tartan track (OSM surface tag on a thin ring),
  6 asphalt parking, 7 stone plaza, 8 lawn in built-up areas, 9 bare soil parking, 10 tree group in built-up areas
  (NDVI >= 0.65 and dark green B03 < 0.075; drawn as shaded lawn with broadleaf trees). 8 and 10 stay 3 m off roads at runtime.
  20 to 35 asphalt parking with painted stalls, 16 stall directions (long side of the lot's minimum rotated rectangle,
  modulo 90 degrees, 5.6 degree steps) for lots of 250 m2 or more; the terrain shader reads the direction from the vertex colour.
Isolated dirt or turf points (fewer than 3 of the same class in their 3x3 neighbourhood) fall back to paved.
Points under clouds in every candidate scene use the OSM surface tag, else a class default (a model guess).
Tracks are too narrow for 10 m pixels, so tartan comes from the surface tag only.

Output: public/korea/sg_{gx}_{gz}.bin (deflate-raw) per 16 km macro tile with at least one point:
  u32 magic 'SKSG', u16 n (1600), u16 cell (10 m), then n*n u8 classes for points (gx*16000 + i*10, gz*16000 + j*10).
Tile list goes to korea-atlas.json as sgTiles [gx, gz, ...].

Sources: polygons from Overture Maps base/land_use and base/infrastructure (OpenStreetMap contributors, ODbL), built-up
cells from the ESA WorldCover tiles in public/korea/lc_*.bin (CC BY 4.0); imagery: contains modified Copernicus Sentinel
data 2024 to 2025 (free and open licence), read as COGs from the public AWS bucket sentinel-cogs, no key.
Usage: python3 scripts/build-korea-school-grounds.py [--only 36.61,127.50,3000] [--workers 4] [--no-urban] [--parking-lines-only]
"""
import json, os, sys, zlib, struct, time, math, re, urllib.request
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = '/tmp/koop-sg'
REL = '2026-11-18.0'
N, CELL, MACRO = 1600, 10, 16000
S3 = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com'
# leaf-on months first: April and October scenes left bare trees and dormant lawns reading as paved or dirt
MONTHS = [(2025, 5), (2025, 6), (2025, 7), (2025, 8), (2025, 9), (2024, 5), (2024, 6), (2024, 7), (2024, 8), (2024, 9), (2025, 4), (2025, 10)]
SEASON = {4: 6, 10: 4, 5: 1}  # sort penalty (in cloud %) for shoulder months
args = sys.argv[1:]
ONLY = [float(v) for v in args[args.index('--only') + 1].split(',')] if '--only' in args else None
WORKERS = int(args[args.index('--workers') + 1]) if '--workers' in args else 4
URBAN = '--no-urban' not in args
os.makedirs(CACHE, exist_ok=True)
for k, v in {'GDAL_DISABLE_READDIR_ON_OPEN': 'EMPTY_DIR', 'CPL_VSIL_CURL_ALLOWED_EXTENSIONS': '.tif', 'GDAL_CACHEMAX': '3000',
             'GDAL_HTTP_MAX_RETRY': '5', 'GDAL_HTTP_RETRY_DELAY': '2', 'VSI_CACHE': 'TRUE'}.items():
    os.environ.setdefault(k, v)


def _get(url, tries=6):
    for k in range(tries):
        try:
            return urllib.request.urlopen(url, timeout=60).read()
        except Exception:
            if k == tries - 1:
                raise
            time.sleep(2 * 2 ** k)


def fetch_polygons():
    fp = os.path.join(CACHE, f'landuse2-{REL}.json')
    if os.path.exists(fp):
        return json.load(open(fp))
    import pyarrow.fs as pafs, pyarrow.dataset as ds
    import shapely.wkb as wkb
    W, S, E, Nn = 124.48, 33.02, 131.97, 38.68
    s3 = pafs.S3FileSystem(anonymous=True, region='us-west-2')
    bb = (ds.field('bbox', 'xmin') < E) & (ds.field('bbox', 'xmax') > W) & (ds.field('bbox', 'ymin') < Nn) & (ds.field('bbox', 'ymax') > S)
    rows = []
    for typ, cls in (('land_use', ['school', 'kindergarten', 'pitch', 'track', 'playground', 'plaza', 'pedestrian']), ('infrastructure', ['parking'])):
        d = ds.dataset(f'overturemaps-us-west-2/release/{REL}/theme=base/type={typ}/', filesystem=s3, format='parquet')
        for r in d.to_table(filter=bb & ds.field('class').isin(cls), columns=['id', 'class', 'geometry', 'source_tags', 'surface']).to_pylist():
            t = dict(r['source_tags'] or [])
            if t.get('indoor') == 'yes' or t.get('location') in ('indoor', 'underground', 'roof', 'rooftop') or t.get('layer', '0') not in ('0', ''):
                continue
            if r['class'] == 'parking' and t.get('parking', 'surface') not in ('surface', ''):
                continue  # multi-storey and underground garages are buildings or hidden
            g = wkb.loads(r['geometry'])
            for p in (list(g.geoms) if g.geom_type == 'MultiPolygon' else [g] if g.geom_type == 'Polygon' else []):
                rows.append({'c': 'plaza' if r['class'] == 'pedestrian' else r['class'], 'sf': (r['surface'] or t.get('surface', '')),
                             'ring': [[round(x, 7), round(y, 7)] for x, y in p.exterior.coords],
                             'holes': [[[round(x, 7), round(y, 7)] for x, y in h.coords] for h in p.interiors]})
    json.dump(rows, open(fp, 'w'))
    return rows


def surface_guess(sf, school):
    s = (sf or '').lower()
    if re.search(r'sand|dirt|soil|clay|gravel|ground|earth', s): return 1
    if re.search(r'artificial|turf|plastic', s): return 2
    if 'grass' in s: return 2  # Overture recreation_grass covers both; turf is the common case on Korean pitches
    if re.search(r'paved|asphalt|concrete|tartan|rubber|urethan|우레탄|acrylic|tiles', s): return 4
    return 1 if school else 4


def list_scenes(tile):
    fp = os.path.join(CACHE, f'scenes2-{tile}.json')
    if os.path.exists(fp):
        return json.load(open(fp))
    z, b, sq = tile[:2], tile[2], tile[3:]
    names = []
    for y, m in MONTHS:
        x = _get(f'{S3}/?list-type=2&prefix=sentinel-s2-l2a-cogs/{z}/{b}/{sq}/{y}/{m}/&delimiter=/').decode()
        names += [(y, m, p.rstrip('/').split('/')[-1]) for p in re.findall(r'<Prefix>([^<]*L2A/)</Prefix>', x)]

    def meta(t):
        y, m, s = t
        try:
            j = json.loads(_get(f'{S3}/sentinel-s2-l2a-cogs/{z}/{b}/{sq}/{y}/{m}/{s}/{s}.json'))
            p = j['properties']
            return {'base': f'{S3}/sentinel-s2-l2a-cogs/{z}/{b}/{sq}/{y}/{m}/{s}/', 'cloud': p.get('eo:cloud_cover', 100), 'nodata': p.get('s2:nodata_pixel_percentage', 100), 'id': s}
        except Exception:
            return None
    with ThreadPoolExecutor(16) as ex:
        sc = [s for s in ex.map(meta, names) if s and s['cloud'] < 30]
    sc.sort(key=lambda s: (s['cloud'] + s['nodata'] * .2 + SEASON.get(int(s['id'].split('_')[2][4:6]), 0)))
    json.dump(sc, open(fp, 'w'))
    return sc


def classify(B2, B3, B4, B8):
    nd = (B8 - B4) / (B8 + B4 + 1e-6)
    c = np.full(B2.shape, 4, np.uint8)
    c[nd >= .4] = 3
    c[(B3 >= B4 * 1.12) & (nd < .4) & (B3 >= .1)] = 2
    c[((B4 >= .19) & (B4 >= 1.25 * B2) & (nd < .25)) | ((B4 >= .28) & (B4 >= 1.1 * B2) & (B3 <= B4 * 1.05) & (nd < .2))] = 1
    # mode filter for dirt and turf: needs 3 of the same class in its 3x3 block (incl. itself)
    box = lambda m: sum(np.roll(np.roll(m, a, 0), b, 1) for a in (-1, 0, 1) for b in (-1, 0, 1))
    for v in (1, 2):
        c[(c == v) & (box((c == v).astype(np.int8)) < 3)] = 4
    from scipy import ndimage
    g = nd >= .5
    g &= box(g.astype(np.int8)) >= 7
    lab, nl = ndimage.label(g)
    if nl:
        sz = np.bincount(lab.ravel()); g &= sz[lab] >= 6  # lawns and tree groups of 600 m2 or more, not a row of street trees
    c[g] |= 16
    c[g & (nd >= .65) & (B3 < .075)] |= 32  # dark, very green: tree canopy rather than lawn
    return c


def finalize(kind, sat, green, miss, guess):
    """Satellite class (1 dirt, 2 turf, 3 plants, 4 paved, 0 no clear view) -> stored class for this polygon kind."""
    if kind == 'urban':
        return np.where(green & ~miss, 8, 0).astype(np.uint8)
    if kind == 'parking':  # gravel or dirt lots read as dirt; everything else is asphalt (trees over a lot do not change its ground)
        return np.where(sat == 1, 9, 6).astype(np.uint8)
    if kind == 'plaza':
        return np.where(green & ~miss, 3, 7).astype(np.uint8)
    if kind == 'track' and guess == 5:  # thin ring tagged tartan, rubber or urethane: too narrow for 10 m pixels
        return np.full(sat.shape, 5, np.uint8)
    c = sat.copy(); c[miss] = guess if guess != 5 else 4
    if kind == 'pitch' and guess == 1: c[c == 4] = 1  # dirt-tagged pitches: grey shadowed points are still dirt
    return c


def process_tile(job):
    """job: (tile, [(poly index, xs, zs, school flag, surface guess)]) -> list of (xs, zs, cls) arrays."""
    import rasterio
    from rasterio.windows import Window
    from pyproj import Transformer
    tile, items, O = job
    scenes = list_scenes(tile)[:4]
    allx = np.concatenate([it[1] for it in items]); allz = np.concatenate([it[2] for it in items])
    lat = O['lat'] - allz / O['kz']; lon = O['lon'] + allx / O['kx']
    cls = np.zeros(len(allx), np.uint8)
    used = []
    for sc in scenes:
        todo = np.nonzero(cls == 0)[0]
        if not len(todo): break
        try:
            ds = {b: rasterio.open(sc['base'] + b + '.tif') for b in ('B02', 'B03', 'B04', 'B08', 'SCL')}
        except Exception as e:
            print('[sg] open fail', sc['id'], e, file=sys.stderr); continue
        tr = Transformer.from_crs(4326, ds['B04'].crs, always_xy=True)
        ux, uy = tr.transform(lon[todo], lat[todo])
        T = ds['B04'].transform
        col = np.floor((ux - T.c) / T.a).astype(np.int64); row = np.floor((uy - T.f) / T.e).astype(np.int64)
        ok = (col >= 1) & (row >= 1) & (col < ds['B04'].width - 1) & (row < ds['B04'].height - 1)
        todo, col, row = todo[ok], col[ok], row[ok]
        if not len(todo):
            continue
        # read in 1024 px blocks that hold points, so each COG block is fetched once
        bk = (row // 1024) * 64 + col // 1024
        for k in np.unique(bk):
            sel = bk == k; r0, c0 = (k // 64) * 1024, (k % 64) * 1024
            rr, cc = row[sel] - r0, col[sel] - c0
            rmin, rmax, cmin, cmax = max(0, rr.min() - 1), rr.max() + 2, max(0, cc.min() - 1), cc.max() + 2
            win = Window(c0 + cmin, r0 + rmin, cmax - cmin, rmax - rmin)
            try:
                band = {b: ds[b].read(1, window=win, boundless=True, fill_value=0).astype(np.float32) / 1e4 for b in ('B02', 'B03', 'B04', 'B08')}
                scl = ds['SCL'].read(1, window=Window((c0 + cmin) // 2, (r0 + rmin) // 2, (cmax - cmin) // 2 + 2, (rmax - rmin) // 2 + 2), boundless=True, fill_value=0)
            except Exception as e:
                print('[sg] read fail', sc['id'], e, file=sys.stderr); continue
            c = classify(band['B02'], band['B03'], band['B04'], band['B08'])
            lr, lc = rr - rmin, cc - cmin
            sv = scl[np.clip((r0 + rr) // 2 - (r0 + rmin) // 2, 0, scl.shape[0] - 1), np.clip((c0 + cc) // 2 - (c0 + cmin) // 2, 0, scl.shape[1] - 1)]
            good = (band['B04'][lr, lc] > 0) & ~np.isin(sv, (0, 1, 3, 8, 9, 10, 11))
            idx = todo[sel][good]
            cls[idx] = c[lr[good], lc[good]]
        used.append(sc['id'])
        for d in ds.values(): d.close()
    out, k = [], 0
    for it in items:
        n = len(it[1]); raw = cls[k:k + n]; k += n
        miss = raw == 0; sat = raw & 15; green = (raw & 16) > 0
        c = finalize(it[0], sat, green, miss, it[3])
        if it[0] == 'urban': c[(c == 8) & ((raw & 32) > 0)] = 10
        if it[0] == 'urban':  # only the green points travel back
            keep = c > 0; out.append((it[1][keep], it[2][keep], c[keep], 0))
        else:
            out.append((it[1], it[2], c, int(miss.sum())))
    print(f'[sg] {tile}: {len(items)} polygons, {len(allx)} points, scenes {used}', file=sys.stderr, flush=True)
    return out


def parking_lines(grids, rows, O):
    """Asphalt parking points (class 6) of lots >= 250 m2 -> 20 + stall direction bucket (no satellite needed)."""
    import shapely
    from shapely.geometry import Polygon
    n = 0
    for r in rows:
        if r['c'] != 'parking': continue
        xz = lambda pts: [((lo - O['lon']) * O['kx'], -(la - O['lat']) * O['kz']) for lo, la in pts]
        try:
            P = Polygon(xz(r['ring']), [xz(h) for h in r['holes']])
            if not P.is_valid: P = P.buffer(0)
        except Exception:
            continue
        if P.is_empty or P.area < 250 or P.area > 3e5: continue
        R = P.minimum_rotated_rectangle
        if R.geom_type != 'Polygon': continue
        c = list(R.exterior.coords)
        e = max(((c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1]) for i in range(2)), key=lambda v: v[0] ** 2 + v[1] ** 2)
        k = int(round((math.atan2(e[1], e[0]) % (math.pi / 2)) / (math.pi / 2) * 16)) % 16
        x0, z0, x1, z1 = P.bounds
        gx = np.arange(math.ceil(x0 / CELL), math.floor(x1 / CELL) + 1) * CELL; gz = np.arange(math.ceil(z0 / CELL), math.floor(z1 / CELL) + 1) * CELL
        if not len(gx) or not len(gz): continue
        X, Z = np.meshgrid(gx, gz); X = X.ravel(); Z = Z.ravel()
        m = shapely.contains_xy(P, X, Z)
        gi = np.round(X[m] / CELL).astype(np.int64); gj = np.round(Z[m] / CELL).astype(np.int64)
        for a, b in zip(gi.tolist(), gj.tolist()):
            g = grids.get((a // N, b // N))
            if g is None: continue
            v = g[b - (b // N) * N, a - (a // N) * N]
            if v == 6 or 20 <= v < 36: g[b - (b // N) * N, a - (a // N) * N] = 20 + k; n += 1
    print(f'[sg] parking stall directions on {n} points', file=sys.stderr)


def main():
    import mgrs, shapely
    from shapely.geometry import Polygon
    O = json.load(open(os.path.join(ROOT, 'public/chunks/manifest.json')))['origin']
    rows = fetch_polygons()
    M = mgrs.MGRS()
    if '--parking-lines-only' in args:  # rewrite existing tiles: stall directions only
        grids = {}
        for f in os.listdir(os.path.join(ROOT, 'public/korea')):
            mm = re.match(r'sg_(-?\d+)_(-?\d+)\.bin$', f)
            if mm: grids[(int(mm[1]), int(mm[2]))] = np.frombuffer(zlib.decompress(open(os.path.join(ROOT, 'public/korea', f), 'rb').read(), -15)[8:], np.uint8).reshape(N, N).copy()
        parking_lines(grids, rows, O)
        for (gx, gz), g in grids.items():
            co = zlib.compressobj(9, zlib.DEFLATED, -15)
            open(os.path.join(ROOT, f'public/korea/sg_{gx}_{gz}.bin'), 'wb').write(co.compress(struct.pack('<IHH', 0x47534b53, N, CELL) + g.tobytes()) + co.flush())
        return
    schools, jobs = [], {}
    # later kinds win: built-up green first, then school ground, lots and plazas inside it, playgrounds, tracks, pitches
    prio = {'urban': -1, 'school': 0, 'kindergarten': 0, 'parking': 1, 'plaza': 1, 'playground': 2, 'track': 3, 'pitch': 4}
    rows.sort(key=lambda r: prio[r['c']])
    polys = []
    for r in rows:
        ring = np.array(r['ring']); cx, cy = ring[:, 0].mean(), ring[:, 1].mean()
        if ONLY and math.hypot((cy - ONLY[0]) * 110950, (cx - ONLY[1]) * 88237) > ONLY[2]: continue
        xz = lambda pts: [((lo - O['lon']) * O['kx'], -(la - O['lat']) * O['kz']) for lo, la in pts]
        try:
            P = Polygon(xz(r['ring']), [xz(h) for h in r['holes']])
        except Exception:
            continue
        if not P.is_valid: P = P.buffer(0)
        if P.is_empty or P.area < 150 or P.area > (1.2e5 if r['c'] in ('pitch', 'track', 'playground') else 3e5): continue
        x0, z0, x1, z1 = P.bounds
        gx = np.arange(math.ceil(x0 / CELL), math.floor(x1 / CELL) + 1) * CELL; gz = np.arange(math.ceil(z0 / CELL), math.floor(z1 / CELL) + 1) * CELL
        if not len(gx) or not len(gz): continue
        X, Z = np.meshgrid(gx, gz); X = X.ravel().astype(np.float64); Z = Z.ravel().astype(np.float64)
        m = shapely.contains_xy(P, X, Z)
        if not m.any(): continue
        tile = M.toMGRS(cy, cx, MGRSPrecision=0)
        school = r['c'] in ('school', 'kindergarten')
        guess = surface_guess(r['sf'], school or r['c'] == 'playground')
        if r['c'] == 'track' and re.search(r'tartan|rubber|urethan|우레탄|acrylic', (r['sf'] or '').lower()) and 2 * P.area / P.length < 16: guess = 5
        jobs.setdefault(tile, []).append((r['c'], X[m], Z[m], guess))
    if URBAN:  # every 10 m point of WorldCover built-up cells (40 m, class 0) gets a lawn and tree-group check
        n_u = 0
        for f in sorted(os.listdir(os.path.join(ROOT, 'public/korea'))):
            mm = re.match(r'lc_(-?\d+)_(-?\d+)\.bin$', f)
            if not mm: continue
            gx, gz = int(mm[1]), int(mm[2])
            u8 = zlib.decompress(open(os.path.join(ROOT, 'public/korea', f), 'rb').read(), -15)
            n, cell = u8[4] | u8[5] << 8, u8[6] | u8[7] << 8
            a = np.frombuffer(u8[8:], np.uint8).reshape(n, n)
            jj, ii = np.nonzero(a == 0)
            if not len(ii): continue
            cxs = gx * MACRO + (ii + .5) * cell; czs = gz * MACRO + (jj + .5) * cell
            if ONLY:
                d = np.hypot((O['lat'] - czs / O['kz'] - ONLY[0]) * 110950, (O['lon'] + cxs / O['kx'] - ONLY[1]) * 88237)
                keep = d <= ONLY[2]; ii, jj, cxs, czs = ii[keep], jj[keep], cxs[keep], czs[keep]
                if not len(ii): continue
            lat = O['lat'] - czs / O['kz']; lon = O['lon'] + cxs / O['kx']
            # one MGRS tile per 2 km block (tiles overlap by about 10 km, so the block centre's tile covers it)
            bkey = (np.floor(cxs / 2000).astype(np.int64) << 20) + np.floor(czs / 2000).astype(np.int64)
            for k in np.unique(bkey):
                sel = bkey == k
                tile = M.toMGRS(float(lat[sel].mean()), float(lon[sel].mean()), MGRSPrecision=0)
                ox = np.arange(cell // CELL) * CELL; dx, dz = np.meshgrid(ox, ox); dx, dz = dx.ravel(), dz.ravel()
                X = (gx * MACRO + ii[sel, None] * cell + dx[None, :]).ravel().astype(np.float64)
                Z = (gz * MACRO + jj[sel, None] * cell + dz[None, :]).ravel().astype(np.float64)
                jobs.setdefault(tile, []).append(('urban', X, Z, 0)); n_u += len(X)
        print(f'[sg] {n_u} built-up points', file=sys.stderr)
    print(f'[sg] {sum(len(v) for v in jobs.values())} polygons in {len(jobs)} Sentinel-2 tiles', file=sys.stderr)
    grids, miss, tot = {}, 0, 0
    order = sorted(jobs, key=lambda t: -len(jobs[t]))
    with ProcessPoolExecutor(WORKERS) as ex:
        results = list(ex.map(process_tile, [(t, jobs[t], O) for t in order]))
    # write in priority order (see prio)
    flat = [(prio[it[0]], res) for t, rr in zip(order, results) for it, res in zip(jobs[t], rr)]
    flat.sort(key=lambda v: v[0])
    for _, (xs, zs, c, ms) in flat:
        miss += ms; tot += len(xs)
        gi = np.round(xs / CELL).astype(np.int64); gj = np.round(zs / CELL).astype(np.int64)
        mx, mz = gi // (MACRO // CELL), gj // (MACRO // CELL)
        for key in set(zip(mx.tolist(), mz.tolist())):
            s = (mx == key[0]) & (mz == key[1])
            g = grids.setdefault(key, np.zeros((N, N), np.uint8))
            g[gj[s] - key[1] * N, gi[s] - key[0] * N] = c[s]
    parking_lines(grids, rows, O)
    for g in grids.values():  # a lone built-up green point (edge of a group outside the built-up mask) is dropped
        m = (g == 8) | (g == 10); k = sum(np.roll(np.roll(m, a, 0), b, 1).astype(np.int8) for a in (-1, 0, 1) for b in (-1, 0, 1))
        g[m & (k < 3)] = 0
    out_dir = os.path.join(ROOT, 'public/korea')
    atlas_p = os.path.join(ROOT, 'public/data/korea-atlas.json'); atlas = json.load(open(atlas_p))
    old = atlas.get('sgTiles', [])
    keys = set(grids)
    if ONLY:  # partial run: keep other tiles, merge into existing files
        for i in range(0, len(old), 2): keys.add((old[i], old[i + 1]))
    size, lst = 0, []
    for (gx, gz) in sorted(keys):
        fp = os.path.join(out_dir, f'sg_{gx}_{gz}.bin')
        g = grids.get((gx, gz))
        if g is None: lst += [gx, gz]; continue
        if ONLY and os.path.exists(fp):
            prev = np.frombuffer(zlib.decompress(open(fp, 'rb').read(), -15)[8:], np.uint8).reshape(N, N).copy()
            prev[g > 0] = g[g > 0]; g = prev
        co = zlib.compressobj(9, zlib.DEFLATED, -15)
        b = co.compress(struct.pack('<IHH', 0x47534b53, N, CELL) + g.tobytes()) + co.flush()
        open(fp, 'wb').write(b); size += len(b); lst += [gx, gz]
    if not ONLY:  # full run: drop tiles that no longer hold any point
        for i in range(0, len(old), 2):
            if (old[i], old[i + 1]) not in keys:
                fp = os.path.join(out_dir, f'sg_{old[i]}_{old[i + 1]}.bin')
                if os.path.exists(fp): os.remove(fp)
    atlas['sgTiles'] = lst
    s = json.dumps(atlas, ensure_ascii=False, separators=(',', ':'))
    open(atlas_p, 'w').write(s)
    print(f'[sg] {tot} points, {miss} without a clear satellite view ({miss / max(1, tot) * 100:.1f}%), {len(lst) // 2} tiles, {size / 1e6:.2f} MB', file=sys.stderr)


if __name__ == '__main__':
    main()
