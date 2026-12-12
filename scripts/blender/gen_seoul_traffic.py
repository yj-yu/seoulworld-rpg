"""
scripts/blender/gen_seoul_traffic.py -- procedural detailed AI traffic vehicles for src/traffic/index.js

Writes public/models/seoul-bus.glb (bus), public/models/seoul-traffic.glb (taxi/sedan/suv) and public/models/seoul-traffic-2.glb (sedan_l, suv_mid,
kcar_box, ev, truck, police, delivery; lighter level of detail) with named meshes (KHR_mesh_quantization int16 POSITION, stride 8;
the 4th short is a palette index into mesh.extras.pal, expanded to a colour attribute by src/glb-lite.js; no NORMAL
so three.js computeVertexNormals() rebuilds smooth/hard shading from the split vertices):
  'bus'   -- generic Seoul low-floor 10.9 m city bus (shared by traffic-blueBus / traffic-greenBus)
  'taxi'  -- generic mid-size sedan + Seoul roof taxi cap, baked orange taxi paint
  'sedan' -- generic compact sedan
  'suv'   -- generic compact SUV
  file 2: 'sedan_l' large sedan, 'suv_mid' mid-size SUV, 'kcar_box' tall kei box car, 'ev' closed-nose electric crossover,
          'truck' 1-ton cab-over with dry cargo box, 'police' crossover with baked white/blue livery + generic light bar
          (no emblem or text), 'delivery' 125 cc scooter with top box and a seated helmeted rider,
          'ambulance' high-roof van with red band, red/blue roof bar and rear beacons (no text or emblem),
          'firetruck' red pump engine with crew cab, shuttered body, roof ladder and light bar (baked red, no text or emblem)
All designs are original/generic (no badges, logos or copied production shapes).
Coordinates are written in three.js space: metres, +Y up, nose toward +Z, ground at y=0, curb side -X.

Vertex-colour contract with trafficMat.onBeforeCompile (src/traffic/index.js, TGLB material variant):
  * body paint is pure white (all channels >= .69) -> multiplied by the per-instance livery/palette colour
  * every other colour has a channel < .69 and is left untinted (glass, rubber, chrome, trims, plates)
  * HEAD  (.66,.78,.95) on z>.66 = headlight, TAIL (.80,.02,.03) / TAIL_DARK on z<-.6 = tail light (TGLB variant: Z=.6;
    other reds keep b < .6 g, e.g. CALIPER, so they never light up)
  * LED   (0,1,0) = dot-matrix destination sign (front/rear |x|<.84, y 2.555..2.765; side |x|>1.2)
  * BUS_GLASS (g > 1.7 r, b > .1) above y 1.4 = cabin window night glow
  * TAXI_CAP (r > 1.8 b, g > .4) above y 1.44, |x|<.25 = roof taxi lamp
Licence: original procedural geometry, same licence as this repository.

Usage (headless, one process at a time):
  blender -b --python-exit-code 1 -P scripts/blender/gen_seoul_traffic.py            # GLB + previews
  blender -b --python-exit-code 1 -P scripts/blender/gen_seoul_traffic.py -- --no-render
  Bus GLB and editable source only: replace --no-render with --bus.
  Without Blender: pip install bpy (into a venv), then
  python -c "import bpy, sys, runpy; sys.argv=['g','--','--no-render']; runpy.run_path('scripts/blender/gen_seoul_traffic.py', run_name='__main__')"
  (bpy must be imported first so bmesh planar decimation runs; plain python3 skips it and triples the triangle count)
"""
import math
import os
import struct
import json
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_GLB = os.path.join(ROOT, "public", "models", "seoul-traffic.glb")
OUT_GLB2 = os.path.join(ROOT, "public", "models", "seoul-traffic-2.glb")
SHOT_DIR = os.path.join(ROOT, ".agent-shots", "traffic")
ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def s2l(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexlin(h):
    return tuple(s2l(((h >> s) & 255) / 255.0) for s in (16, 8, 0))


# ---------------------------------------------------------------- palette (linear)
PAINT = (1.0, 1.0, 1.0)
TAXI_PAINT = (1.0, 0.184, 0.012)
HEAD = (0.66, 0.78, 0.95)
TAIL = (0.80, 0.02, 0.03)
TAIL_DARK = (0.30, 0.008, 0.012)
LED = (0.0, 1.0, 0.0)
BUS_GLASS = (0.035, 0.075, 0.11)
GLASS = (0.010, 0.014, 0.018)
GLASS_N = (0.016, 0.020, 0.024)
BLACK = (0.012, 0.012, 0.013)
TRIM = (0.028, 0.029, 0.031)
SEAM = (0.035, 0.035, 0.037)
RUBBER = (0.018, 0.018, 0.019)
SIDEWALL = (0.030, 0.030, 0.032)
CHROME = (0.52, 0.54, 0.56)
SILVER = (0.42, 0.44, 0.46)
DARKMET = (0.10, 0.105, 0.11)
DISC = (0.20, 0.20, 0.21)
CALIPER = (0.36, 0.07, 0.03)     # b < .6 g: never matches the tail-lamp class
PLATE = (0.64, 0.65, 0.66)
INK = (0.02, 0.02, 0.025)
AMBER = (1.0, 0.33, 0.0)
REVERSE = (0.55, 0.56, 0.58)
ROOF_WHITE = (0.58, 0.60, 0.62)
AC_GRAY = (0.42, 0.44, 0.46)
TAXI_CAP = (1.0, 0.72, 0.07)
GRILLE_A = (0.014, 0.014, 0.016)
GRILLE_B = (0.065, 0.068, 0.072)
INTERIOR = (0.03, 0.03, 0.032)
POL_BLUE = (0.010, 0.085, 0.50)    # police livery band (b < .62 so it never reads as a headlamp)
POL_RED = (0.60, 0.015, 0.02)      # light-bar lenses (unlit by day; the flashing modules use TAXI_CAP)
POL_LENS = (0.02, 0.06, 0.55)
ALU = (0.60, 0.62, 0.64)           # cargo box aluminium (untinted)
ALU_D = (0.42, 0.44, 0.46)
JACKET = (0.045, 0.06, 0.10)       # rider gear: every channel < .69 so the per-instance livery never tints it
JEANS = (0.035, 0.045, 0.075)
HELMET = (0.60, 0.61, 0.63)
SKIN = (0.50, 0.33, 0.22)


# ---------------------------------------------------------------- tiny vector helpers
def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def norm(a):
    l = math.sqrt(dot(a, a))
    return (a[0] / l, a[1] / l, a[2] / l) if l > 1e-12 else (0.0, 0.0, 0.0)


def newell(pts):
    n = [0.0, 0.0, 0.0]
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        n[0] += (a[1] - b[1]) * (a[2] + b[2])
        n[1] += (a[2] - b[2]) * (a[0] + b[0])
        n[2] += (a[0] - b[0]) * (a[1] + b[1])
    return tuple(n)


def smooth01(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


# ---------------------------------------------------------------- geometry container
class Geo:
    """Polygon soup with per-face colours, grouped in parts with their own smoothing angle."""

    def __init__(self):
        self.parts = []

    def add(self, verts, faces, cols, smooth=38.0, dissolve=0.0):
        if not isinstance(cols, list):
            cols = [cols] * len(faces)
        self.parts.append((list(verts), list(faces), cols, smooth, dissolve))

    def compile(self):
        """-> positions(list of xyz), colors(list of rgb), tris(list of (a,b,c))."""
        P, C, T = [], [], []
        for verts, faces, cols, smooth, dissolve in self.parts:
            if dissolve > 0:
                verts, faces, cols = bm_dissolve(verts, faces, cols, dissolve)
            cs = math.cos(math.radians(smooth))
            fn, fa, keep = [], [], []
            for fi, f in enumerate(faces):
                n = newell([verts[i] for i in f])
                a = math.sqrt(dot(n, n))
                if a < 1e-9 or len(set(f)) < 3:
                    fn.append((0, 0, 0)); fa.append(0.0); continue
                fn.append((n[0] / a, n[1] / a, n[2] / a)); fa.append(a); keep.append(fi)
            adj = {}
            for fi in keep:
                for vi in faces[fi]:
                    adj.setdefault(vi, []).append(fi)
            remap = {}
            for fi in keep:
                f = faces[fi]
                n0 = fn[fi]
                idx = []
                for vi in f:
                    acc = [0.0, 0.0, 0.0]
                    for fj in adj[vi]:
                        if dot(fn[fj], n0) >= cs:
                            w = fa[fj]
                            acc[0] += fn[fj][0] * w; acc[1] += fn[fj][1] * w; acc[2] += fn[fj][2] * w
                    nn = norm(acc)
                    key = (vi, cols[fi], round(nn[0] * 40), round(nn[1] * 40), round(nn[2] * 40))
                    k = remap.get(key)
                    if k is None:
                        k = remap[key] = len(P)
                        P.append(verts[vi]); C.append(cols[fi])
                    idx.append(k)
                # drop repeated consecutive indices (collapsed loft ends)
                clean = []
                for k in idx:
                    if not clean or (clean[-1] != k and P[clean[-1]] != P[k]):
                        clean.append(k)
                if len(clean) > 2 and P[clean[0]] == P[clean[-1]]:
                    clean.pop()
                for i in range(1, len(clean) - 1):
                    a, b, c = clean[0], clean[i], clean[i + 1]
                    nn = cross(sub(P[b], P[a]), sub(P[c], P[a]))
                    if dot(nn, nn) > 1e-14:
                        T.append((a, b, c))
        # drop unreferenced verts
        used = sorted({i for t in T for i in t})
        m = {o: n for n, o in enumerate(used)}
        return [P[i] for i in used], [C[i] for i in used], [(m[a], m[b], m[c]) for a, b, c in T]


def bm_dissolve(verts, faces, cols, angle):
    """Blender planar decimation: merge near-coplanar faces of the same colour, re-triangulate."""
    try:
        import bmesh
    except ImportError:
        return verts, faces, cols
    bm = bmesh.new()
    bv = [bm.verts.new(v) for v in verts]
    pal, inv = {}, []
    for f, c in zip(faces, cols):
        if len(set(f)) < 3:
            continue
        try:
            face = bm.faces.new([bv[i] for i in f])
        except ValueError:
            continue
        if c not in pal:
            pal[c] = len(inv); inv.append(c)
        face.material_index = pal[c]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(angle), use_dissolve_boundaries=False,
                             verts=list(bm.verts), edges=list(bm.edges), delimit={'MATERIAL'})
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='BEAUTY', ngon_method='BEAUTY')
    bm.verts.index_update()
    v2 = [tuple(v.co) for v in bm.verts]
    f2 = [tuple(v.index for v in f.verts) for f in bm.faces]
    c2 = [inv[f.material_index] for f in bm.faces]
    bm.free()
    return v2, f2, c2


# ---------------------------------------------------------------- primitives
def grid_faces(nrings, nring, closed):
    faces = []
    nj = nring if closed else nring - 1
    for k in range(nrings - 1):
        for j in range(nj):
            j2 = (j + 1) % nring
            faces.append((k * nring + j, (k + 1) * nring + j, (k + 1) * nring + j2, k * nring + j2))
    return faces


def box(g, c, size, col, smooth=30.0, rot=None):
    """Axis box (optionally rotated about Y by rot radians then about X by rot2)."""
    cx, cy, cz = c
    sx, sy, sz = size[0] / 2, size[1] / 2, size[2] / 2
    v = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
         (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
    if rot:
        v = [rotp(p, rot) for p in v]
    v = [(p[0] + cx, p[1] + cy, p[2] + cz) for p in v]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (0, 4, 7, 3)]
    g.add(v, f, col, smooth)


def rotp(p, rot):
    """rot = (rx, ry, rz) applied X then Y then Z."""
    x, y, z = p
    rx, ry, rz = rot
    if rx:
        c, s = math.cos(rx), math.sin(rx); y, z = y * c - z * s, y * s + z * c
    if ry:
        c, s = math.cos(ry), math.sin(ry); x, z = x * c + z * s, -x * s + z * c
    if rz:
        c, s = math.cos(rz), math.sin(rz); x, y = x * c - y * s, x * s + y * c
    return (x, y, z)


def rbox(g, c, size, col, r=0.02, seg=2, smooth=50.0, rot=None):
    """Rounded box as a superellipsoid-like lofted rounded rectangle (rounded in XY and Z ends)."""
    sx, sy, sz = size[0] / 2, size[1] / 2, size[2] / 2
    r = min(r, sx * 0.95, sy * 0.95, sz * 0.95)
    # rounded-rectangle ring in XY
    ring = []
    for cx_, cy_, a0 in ((sx - r, sy - r, 0), (-sx + r, sy - r, 90), (-sx + r, -sy + r, 180), (sx - r, -sy + r, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90.0 * i / seg)
            ring.append((cx_ + r * math.cos(a), cy_ + r * math.sin(a)))
    # z stations with rounded ends
    zs = [(-sz + r - r * math.cos(math.radians(90.0 * i / seg)), math.sin(math.radians(90.0 * i / seg))) for i in range(seg + 1)]
    stations = zs + [(-z, s) for z, s in reversed(zs)]
    verts = []
    for z, s in stations:
        inset = r * (1 - s)
        for x, y in ring:
            # shrink ring toward its inner rectangle by inset
            ix = max(sx - r, 0) * (1 if x > 0 else -1)
            iy = max(sy - r, 0) * (1 if y > 0 else -1)
            dx, dy = x - ix, y - iy
            l = math.hypot(dx, dy) or 1.0
            k = max(0.0, (l - inset)) / l
            verts.append((ix + dx * k, iy + dy * k, z))
    n = len(ring)
    faces = grid_faces(len(stations), n, True)
    # caps
    v0 = len(verts); verts.append((0, 0, stations[0][0]))
    v1 = len(verts); verts.append((0, 0, stations[-1][0]))
    for j in range(n):
        faces.append((v0, (j + 1) % n, j))
        faces.append((v1, (len(stations) - 1) * n + j, (len(stations) - 1) * n + (j + 1) % n))
    if rot:
        verts = [rotp(p, rot) for p in verts]
    verts = [(p[0] + c[0], p[1] + c[1], p[2] + c[2]) for p in verts]
    g.add(verts, faces, col, smooth)


def revolve_x(g, cx, cy, cz, prof, seg, side, smooth=40.0, phase=0.0, cellfn=None):
    """Revolve profile [(radius, axial_offset, color_of_segment_to_next)] about X axis.
    axial offset is along +side*X from cx."""
    verts = []
    for rad, ax, _ in prof:
        for i in range(seg):
            a = 2 * math.pi * i / seg + phase
            verts.append((cx + side * ax, cy + rad * math.cos(a), cz + rad * math.sin(a)))
    faces = grid_faces(len(prof), seg, True)
    cols = []
    for k in range(len(prof) - 1):
        cols += [prof[k][2]] * seg
    if cellfn:
        keep = [(f, cellfn(fi // seg, fi % seg, c)) for fi, (f, c) in enumerate(zip(faces, cols))]
        faces = [f for f, c in keep if c is not None]
        cols = [c for f, c in keep if c is not None]
    if side < 0:
        faces = [tuple(reversed(f)) for f in faces]
    g.add(verts, faces, cols, smooth)


def revolve_y(g, cx, cy, cz, prof, seg, up=1, smooth=40.0):
    """Revolve [(radius, height, colour_to_next)] about a vertical axis (faces outward/up for up=1)."""
    verts = [(cx + rad * math.cos(2 * math.pi * i / seg), cy + h * up, cz + rad * math.sin(2 * math.pi * i / seg))
             for rad, h, _ in prof for i in range(seg)]
    faces = grid_faces(len(prof), seg, True)
    cols = [prof[k][2] for k in range(len(prof) - 1) for _ in range(seg)]
    if up < 0:
        faces = [tuple(reversed(f)) for f in faces]
    g.add(verts, faces, cols, smooth)


def revolve_z(g, cx, cy, cz, prof, seg, side, smooth=40.0):
    """Revolve [(radius, axial_offset, colour_to_next)] about a Z-parallel axis; side=+1 faces +Z."""
    verts = [(cx + rad * math.cos(2 * math.pi * i / seg), cy + rad * math.sin(2 * math.pi * i / seg), cz + side * ax)
             for rad, ax, _ in prof for i in range(seg)]
    faces = grid_faces(len(prof), seg, True)
    cols = [prof[k][2] for k in range(len(prof) - 1) for _ in range(seg)]
    if side > 0:
        faces = [tuple(reversed(f)) for f in faces]
    g.add(verts, faces, cols, smooth)


def disc_x(g, x, cy, cz, r, col, seg=16, side=1):
    verts = [(x, cy + r * math.cos(2 * math.pi * i / seg), cz + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    f = tuple(range(seg)) if side > 0 else tuple(reversed(range(seg)))
    g.add(verts, [f], col, 10.0)


# ---------------------------------------------------------------- wheels
def wheel(g, cx, cy, cz, r, w, side, rim_r, style="alloy", seg=24, grooves=True):
    """Tyre + rim + hub + brake disc; outer face at cx (x), body inward along -side."""
    s = side
    # tyre: from outer bead over sidewall/tread to inner bead (axial offsets go inward = negative)
    sh = min(0.045, w * 0.2)
    gd = 0.007                                   # tread groove depth (V grooves)
    ng = (2 if w > 0.4 else 1) if grooves else 0
    tread = [(r, -sh, RUBBER)]
    for k in range(1, ng + 1):
        a = -sh - (w - 2 * sh) * k / (ng + 1)
        tread += [(r, a + 0.007, INK), (r - gd, a, INK), (r, a - 0.007, RUBBER)]
    tread.append((r, -w + sh, RUBBER))
    prof = [
        (rim_r * 1.02, 0.000, SIDEWALL),
        (rim_r + (r - rim_r) * 0.5, 0.013, SIDEWALL),
        (r - sh * 0.6, 0.002, RUBBER),
        (r - sh * 0.12, -sh * 0.55, RUBBER),
    ] + tread + [
        (r - sh * 0.3, -w + sh * 0.2, SIDEWALL),
        (rim_r * 1.02, -w, SIDEWALL),
    ]
    revolve_x(g, cx, cy, cz, prof, seg, s, smooth=55.0)
    if style == "steel":
        # bus: deep-dish steel wheel, 10 wheel nuts on the hub flange and 8 hand holes (open cells)
        rimp = [
            (rim_r * 1.02, 0.000, SILVER),
            (rim_r * 0.96, 0.006, SILVER),
            (rim_r * 0.90, -0.020, SILVER),
            (rim_r * 0.80, -0.040, SILVER),
            (rim_r * 0.62, -0.055, SILVER),
            (rim_r * 0.50, -0.050, DARKMET),
            (rim_r * 0.36, -0.045, DARKMET),
            (rim_r * 0.30, -0.030, DARKMET),
            (rim_r * 0.12, -0.020, DARKMET),
            (0.0001, -0.018, DARKMET),
        ]

        def cells(k, i, c):
            if k == 3 and i % 2 == 1:
                return None                      # hand holes
            if k == 5 and i % 2 == 0:
                return CHROME                    # wheel nuts
            return c
        revolve_x(g, cx, cy, cz, rimp, 16, s, smooth=35.0, cellfn=cells)
        disc_x(g, cx - s * 0.08, cy, cz, rim_r * 0.9, BLACK, seg=12, side=s)
        return
    # alloy: lip + barrel + 5 twin spokes + hub cap + brake disc behind
    rimp = [
        (rim_r * 1.02, 0.000, CHROME),
        (rim_r * 0.97, 0.008, CHROME),
        (rim_r * 0.93, -0.004, DARKMET),
        (rim_r * 0.90, -0.075, DARKMET),
    ]
    revolve_x(g, cx, cy, cz, rimp, seg, s, smooth=35.0)
    # back face (brake disc + dark well)
    disc_x(g, cx - s * 0.080, cy, cz, rim_r * 0.91, DARKMET, seg=seg, side=s)
    revolve_x(g, cx - s * 0.068, cy, cz, [(rim_r * 0.78, 0.0, DISC), (rim_r * 0.30, 0.0, DISC)], seg, s, smooth=10.0)
    # caliper (upper rear)
    box(g, (cx - s * 0.058, cy + rim_r * 0.42, cz - rim_r * 0.42), (0.04, rim_r * 0.28, rim_r * 0.40), CALIPER, rot=(math.radians(45), 0, 0))
    # twin-spoke face: 30 angular cells, open holes show the brake disc behind
    spoke = lambda k, i, c: None if (i % 6) in (1, 3, 4, 5) else (CHROME if k == 0 else SILVER)
    revolve_x(g, cx, cy, cz, [(rim_r * 0.92, -0.010, SILVER), (rim_r * 0.62, 0.000, SILVER), (rim_r * 0.30, -0.012, SILVER)],
              30, s, smooth=30.0, cellfn=spoke)
    # hub
    revolve_x(g, cx, cy, cz, [(rim_r * 0.30, -0.030, SILVER), (rim_r * 0.28, -0.004, SILVER), (rim_r * 0.20, 0.004, CHROME), (rim_r * 0.12, 0.006, DARKMET), (0.0001, 0.006, DARKMET)], 16, s, smooth=40.0)


# ---------------------------------------------------------------- lofted body
def ease_ws(u, u0):
    """linear rise then quadratic round-off to 1 with zero slope at u=1."""
    u = max(0.0, min(1.0, u))
    b = 1.0 / (1.0 - u0 * u0)
    a = 2 * b * (1 - u0)
    return a * u if u < u0 else 1 - b * (1 - u) ** 2


def superw(t, n):
    t = max(0.0, min(1.0, t))
    return (1.0 - t ** n) ** (1.0 / n)


def superz(f, n):
    """inverse of superw: half-width fraction f -> t."""
    f = max(0.0, min(1.0, f))
    return (1.0 - f ** n) ** (1.0 / n)


class Body:
    """Generic lofted vehicle 'tub' (lower body) with plan-rounded ends, sheared fascias, wheel arches."""

    def __init__(self, sp):
        self.sp = sp

    def half_w(self, z):
        sp = self.sp
        zF, zR = sp["L"] / 2, -sp["L"] / 2
        W2 = sp["W"] / 2
        if z > zF - sp["Rf"]:
            return W2 * superw((z - (zF - sp["Rf"])) / sp["Rf"], sp["nf"])
        if z < zR + sp["Rr"]:
            return W2 * superw(((zR + sp["Rr"]) - z) / sp["Rr"], sp["nr"])
        return W2

    def stations(self):
        sp = self.sp
        zF, zR = sp["L"] / 2, -sp["L"] / 2
        zs = []
        for f in sp["fx"]:  # rear end (half-width fractions)
            zs.append(zR + sp["Rr"] - sp["Rr"] * superz(f, sp["nr"]))
        z0, z1 = zR + sp["Rr"], zF - sp["Rf"]
        n = max(2, int(round((z1 - z0) / sp["dz"])))
        mid = [z0 + (z1 - z0) * i / n for i in range(n + 1)]
        mid += [z for z in sp["zfeat"] if z0 < z < z1]
        zs += mid
        for f in sp["fx"]:
            zs.append(zF - sp["Rf"] + sp["Rf"] * superz(f, sp["nf"]))
        zs = sorted(zs)
        out = []
        for z in zs:
            if not out or z - out[-1] > 1e-4:
                out.append(z)
        # keep the exact nose tip (zero half-width ring): dropping it left an open 15 cm slit down the front
        if out[-1] != zs[-1]:
            out[-1] = zs[-1]
        return out

    def build(self, color_fn):
        sp = self.sp
        zs = self.stations()
        rings, tags = [], None
        for z in zs:
            ring, tg = sp["ring"](self, z)
            rings.append(ring)
            tags = tg
        nring = len(rings[0])
        verts = [p for r in rings for p in r]
        orig = list(verts)
        inside = [False] * len(verts)
        # wheel arches: snap side verts horizontally onto the arch circle, remember 'inside' verts
        for (za, ya, Ra, w_in) in sp["arches"]:
            for i, (x, y, z) in enumerate(orig):
                if abs(x) < w_in:
                    continue
                dy = y - ya
                if dy * dy >= Ra * Ra:
                    continue
                hc = math.sqrt(Ra * Ra - dy * dy)
                if abs(z - za) < hc:
                    inside[i] = True
                    verts[i] = (x, y, za + (hc if z >= za else -hc))
        faces = grid_faces(len(rings), nring, True)
        keep, cols = [], []
        for fi, f in enumerate(faces):
            if all(inside[i] for i in f):
                continue
            k, j = divmod(f[0], nring)
            pts = [verts[i] for i in f]
            cen = tuple(sum(p[a] for p in pts) / 4 for a in range(3))
            nrm = norm(newell(pts))
            keep.append(f)
            cols.append(color_fn(cen, nrm, tags[j], zs[k]))
        return verts, keep, cols


def car_ring(body, z):
    """Cross-section ring for passenger cars (closed, symmetric)."""
    sp = body.sp
    w = body.half_w(z)
    t = sp["top"](z)
    b = sp["bot"](z)
    crown = sp["crown"]
    ys0max = t - 0.06
    # side profile (absolute rows, clamped)
    rows = sp["rows"]
    n = len(rows)
    ys = []
    for i, y in enumerate(rows):  # rows descending
        y = min(y, ys0max - 0.003 * (i + 1))
        y = max(y, b + 0.035 + 0.003 * (n - i))
        ys.append(y)
    for i in range(1, n):
        ys[i] = min(ys[i], ys[i - 1] - 1e-4)

    px = sp["px"]
    xs_top = w * px(ys0max)
    rsx = min(sp["rs"], 0.45 * xs_top)
    xt = xs_top - rsx
    top_y_edge = t + crown * (1 - (xt / max(w, 1e-6)) ** 2) if w > 1e-6 else t + crown
    rsy = top_y_edge - ys0max
    right, tags = [], []
    for f in sp["topf"]:  # from center outward, excluding 0 (center added separately)
        x = xt * f
        right.append((x, t + crown * (1 - (x / max(w, 1e-6)) ** 2) if w > 1e-6 else t + crown)); tags.append("top")
    for i in range(1, 6):
        a = math.radians(90 - 90 * i / 6)
        right.append((xt + rsx * math.cos(a), ys0max + rsy * math.sin(a))); tags.append("arc")
    for y in ys:
        right.append((w * px(y), y)); tags.append("side")
    yl = ys[-1]
    right.append((w * px(yl) * 0.985, b + 0.012)); tags.append("rock")
    right.append((w * px(yl) * 0.93, b)); tags.append("bot")
    right.append((w * 0.45, b)); tags.append("bot")
    zF, zR = sp["L"] / 2, -sp["L"] / 2
    def shear(y):
        if z > zF - sp["Rf"]:
            bl = ((z - (zF - sp["Rf"])) / sp["Rf"]) ** 2
            return bl * sp["shear_f"](y)
        if z < zR + sp["Rr"]:
            bl = (((zR + sp["Rr"]) - z) / sp["Rr"]) ** 2
            return bl * sp["shear_r"](y)
        return 0.0
    ring = [(0.0, t + crown, z + shear(t + crown))]
    rtags = ["top"]
    for (x, y), tg in zip(right, tags):
        ring.append((x, y, z + shear(y))); rtags.append(tg)
    ring.append((0.0, b, z + shear(b))); rtags.append("bot")
    for (x, y), tg in reversed(list(zip(right, tags))):
        ring.append((-x, y, z + shear(y))); rtags.append(tg)
    # ring order: top center -> right side down -> bottom center -> left side up (closed, outward winding)
    return ring, rtags


def greenhouse(g, sp, body, color_fn):
    """Lofted cabin from cowl (zA) to C-pillar base (zC); ring collapses to the belt at both ends."""
    zA, zWS, zRR, zC = sp["zA"], sp["zWS"], sp["zRR"], sp["zC"]
    zs = set()
    for i in range(sp["n_ws"] + 1):
        zs.add(zA + (zWS - zA) * (i / sp["n_ws"]) ** 0.85)
    n_roof = max(2, int((zRR - zWS) / 0.09))
    for i in range(n_roof + 1):
        zs.add(zWS + (zRR - zWS) * i / n_roof)
    for i in range(sp["n_bl"] + 1):
        zs.add(zRR + (zC - zRR) * (i / sp["n_bl"]) ** 1.15)
    for z in sp["gh_feat"]:
        if zA < z < zC:
            zs.add(z)
    zs = sorted(zs)
    zz = []
    for z in zs:
        if not zz or z - zz[-1] > 2e-3:
            zz.append(z)
    zs = zz
    rows_side = sp["gh_side"]  # fractions of side height (0 = belt, 1 = roof edge)
    roof_f = [0.84, 0.66, 0.48, 0.3, 0.13]
    rings = []
    for z in zs:
        wt = body.half_w(z)
        belt = sp["belt"](z)
        xb = wt * sp["gh_base"]
        top = sp["roof"](z)
        if z >= zWS:
            hf = ease_ws((z - zA) / (zWS - zA), sp["ws_u0"])
        elif z <= zRR:
            hf = ease_ws((zC - z) / (zC - zRR), sp["bl_u0"])
        else:
            hf = 1.0
        H = (top - belt) * hf
        side_h = H * sp["gh_sideh"]
        xr = xb - sp["gh_tumble"] * hf
        rr = sp["gh_rr"] * hf
        right, tags = [], []
        for f, tg in rows_side:
            right.append((lerp(xb, xr, f), belt + side_h * f)); tags.append(tg)
        # roof edge arc from (xr, belt+side_h) to (xr-rr, belt+H)
        rem = H - side_h
        for i in range(1, 6):
            a = math.radians(90 * i / 6)
            right.append((xr - rr + rr * math.cos(a), belt + side_h + rem * math.sin(a))); tags.append("edge")
        xt = xr - rr
        for f in roof_f:
            right.append((xt * f, belt + H + sp["gh_crown"] * hf * (1 - f * f))); tags.append("roof")
        ring = [(x, y, z) for (x, y) in right]
        ring.append((0.0, belt + H + sp["gh_crown"] * hf, z))
        ring += [(-x, y, z) for (x, y) in reversed(right)]
        rings.append(ring)
        rtags = tags + ["roof"] + list(reversed(tags))
    nring = len(rings[0])
    verts = [p for r in rings for p in r]
    faces = []
    cols = []
    for k in range(len(rings) - 1):
        for j in range(nring - 1):
            f = (k * nring + j, k * nring + j + 1, (k + 1) * nring + j + 1, (k + 1) * nring + j)
            pts = [verts[i] for i in f]
            cen = tuple(sum(p[a] for p in pts) / 4 for a in range(3))
            tg = rtags[j] if j < nring // 2 else rtags[j + 1]
            faces.append(f)
            cols.append(color_fn(cen, tg, 0.5 * (zs[k] + zs[k + 1])))
    g.add(verts, faces, cols, smooth=34.0)


def arch_parts(g, sp, body, za, ya, Ra, w_in, side, lip_col, lip_w, lip_t, px, n_seg=20):
    """Wheel-well liner + inner wall + protruding lip around the arch cut-out."""
    yb = sp["bot"](za)
    s0 = max(-1.0, min(1.0, (yb - ya) / (Ra + 0.01)))
    a0 = math.asin(s0)
    angs = [a0 + (math.pi - 2 * a0) * i / n_seg for i in range(n_seg + 1)]  # rear-bottom .. over top .. front-bottom (z decreasing)
    angs = list(reversed(angs))
    W2 = body.half_w(za)
    R = Ra + 0.004
    verts, faces = [], []
    for a in angs:
        y = ya + R * math.sin(a)
        z = za + R * math.cos(a)
        xo = side * (W2 * px(y) - 0.004)
        verts.append((xo, y, z))
        verts.append((side * w_in, y, z))
    n = len(angs)
    for i in range(n - 1):
        f = (2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1)
        faces.append(f if side > 0 else tuple(reversed(f)))
    g.add(verts, faces, BLACK, 30.0)
    # inner wall
    wall = [(side * w_in, ya + R * math.sin(a), za + R * math.cos(a)) for a in angs]
    c = (side * w_in, yb, za)
    wv = wall + [c]
    wf = [(i, i + 1, n) for i in range(n - 1)]
    g.add(wv, [f if side < 0 else tuple(reversed(f)) for f in wf], INTERIOR, 10.0)
    # lip (stops just above the sill so it never hangs below the body)
    angs = [a for a in angs if ya + Ra * math.sin(a) > yb + 0.03]
    n = len(angs)
    if lip_w > 0:
        lv, lf = [], []
        for a in angs:
            ca, sa = math.cos(a), math.sin(a)
            y_in, z_in = ya + Ra * sa, za + Ra * ca
            y_out, z_out = ya + (Ra + lip_w) * sa, za + (Ra + lip_w) * ca
            xi = W2 * px(y_in)
            xo = W2 * px(y_out)
            lv.append((side * (xi - 0.01), y_in - 0.0 * sa, z_in))
            lv.append((side * (xi + lip_t), y_in, z_in))
            lv.append((side * (xo + lip_t * 0.35), y_out, z_out))
            lv.append((side * (xo - 0.002), ya + (Ra + lip_w + 0.012) * sa, za + (Ra + lip_w + 0.012) * ca))
        for i in range(n - 1):
            for k in range(3):
                f = (4 * i + k, 4 * i + k + 1, 4 * (i + 1) + k + 1, 4 * (i + 1) + k)
                lf.append(f if side < 0 else tuple(reversed(f)))
        g.add(lv, lf, lip_col, 40.0)


# ---------------------------------------------------------------- passenger cars
def offset_pt(fn, u, v, off, center_z):
    p = fn(u, v)
    if off == 0:
        return p
    e = 1e-3
    a, b = fn(u + e, v), fn(u - e, v)
    c, d = fn(u, v + e), fn(u, v - e)
    n = norm(cross(sub(a, b), sub(c, d)))
    if dot(n, (p[0], 0.0, p[2] - center_z)) < 0:
        n = (-n[0], -n[1], -n[2])
    return (p[0] + n[0] * off, p[1] + n[1] * off, p[2] + n[2] * off)


def patch(g, fn, us, vs, colfn, off=0.006, center_z=0.0, smooth=35.0, dissolve=0.0):
    """Surface-following decal grid (lamps, grilles): us across, vs up. colfn(i, j, u, v) per cell or None (hole)."""
    verts = [offset_pt(fn, u, v, off(u, v) if callable(off) else off, center_z) for v in vs for u in us]
    nu = len(us)
    faces, cols = [], []
    for j in range(len(vs) - 1):
        for i in range(nu - 1):
            c = colfn(i, j, 0.5 * (us[i] + us[i + 1]), 0.5 * (vs[j] + vs[j + 1]))
            if c is None:
                continue
            f = (j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i)
            p = [verts[k] for k in f]
            n = newell(p)
            cen = p[0]
            if dot(n, (cen[0], 0.0, cen[2] - center_z)) < 0:
                f = tuple(reversed(f))
            faces.append(f); cols.append(c)
    g.add(verts, faces, cols, smooth, dissolve)


def glyphs(g, y, z, sgn):
    """Generic plate characters as flat quads (no real registration number)."""
    v, f = [], []
    for i, xx in enumerate((-0.19, -0.14, -0.07, -0.01, 0.06, 0.12, 0.18)):
        hw = 0.025 if i == 2 else 0.017
        k = len(v)
        v += [(xx - hw, y - 0.035, z), (xx + hw, y - 0.035, z), (xx + hw, y + 0.035, z), (xx - hw, y + 0.035, z)]
        f.append((k, k + 1, k + 2, k + 3) if sgn > 0 else (k + 3, k + 2, k + 1, k))
    g.add(v, f, INK, 10.0)


def densify(vals, gap):
    """Insert midpoints wherever neighbouring values are further apart than gap (keeps order)."""
    out = [vals[0]]
    for v in vals[1:]:
        k = int(abs(v - out[-1]) / gap)
        a = out[-1]
        out += [a + (v - a) * i / (k + 1) for i in range(1, k + 1)]
        out.append(v)
    return out


def lin_space(a, b, n):
    return [a + (b - a) * i / n for i in range(n + 1)]


CAR_SPECS = {
    # mid-size sedan (taxi body)
    "taxi": dict(L=4.90, W=1.86, wb=2.84, f_oh=0.96, r=0.330, tw=0.225, rim=0.215,
                 roof_y=1.465, nose_y=0.715, cowl_y=0.965, deck_y=1.02, tail_y=0.99, clear=0.155,
                 zA_off=1.72, ws_len=0.82, roof_len=0.86, bl_len=0.96, suv=False, paint=TAXI_PAINT),
    # compact sedan
    "sedan": dict(L=4.66, W=1.81, wb=2.72, f_oh=0.90, r=0.318, tw=0.215, rim=0.205,
                  roof_y=1.435, nose_y=0.70, cowl_y=0.945, deck_y=1.00, tail_y=0.975, clear=0.15,
                  zA_off=1.60, ws_len=0.80, roof_len=0.80, bl_len=0.92, suv=False, paint=PAINT),
    # compact SUV
    "suv": dict(L=4.56, W=1.86, wb=2.70, f_oh=0.92, r=0.358, tw=0.235, rim=0.230,
                roof_y=1.645, nose_y=0.84, cowl_y=1.035, deck_y=1.06, tail_y=1.04, clear=0.20,
                zA_off=1.40, ws_len=0.70, roof_len=2.14, bl_len=0.22, suv=True, paint=PAINT),
    # ---- seoul-traffic-2.glb (lighter level of detail: lod < 1)
    # large sedan
    "sedan_l": dict(L=5.16, W=1.88, wb=2.885, f_oh=0.99, r=0.345, tw=0.235, rim=0.225,
                     roof_y=1.405, nose_y=0.72, cowl_y=0.975, deck_y=1.04, tail_y=1.00, clear=0.15,
                     zA_off=1.80, ws_len=0.86, roof_len=1.00, bl_len=1.00, suv=False, paint=PAINT, lod=0.7, dn=0.02, dt=0.025),
    # mid-size SUV
    "suv_mid": dict(L=4.94, W=1.90, wb=2.815, f_oh=0.94, r=0.365, tw=0.24, rim=0.235,
                    roof_y=1.668, nose_y=0.88, cowl_y=1.06, deck_y=1.09, tail_y=1.07, clear=0.20,
                    zA_off=1.44, ws_len=0.72, roof_len=2.36, bl_len=0.22, suv=True, paint=PAINT, lod=0.7, dn=0.04, dt=0.03),
    # tall kei box car
    "kcar_box": dict(L=3.70, W=1.60, wb=2.52, f_oh=0.62, r=0.29, tw=0.185, rim=0.19,
                roof_y=1.655, nose_y=0.80, cowl_y=1.00, deck_y=1.02, tail_y=1.00, clear=0.15,
                zA_off=0.72, ws_len=0.72, roof_len=1.86, bl_len=0.10, suv=True, paint=PAINT, lod=0.7, dn=-0.04, dt=-0.04,
                rails=False, over=dict(Rf=0.40, Rr=0.24, nf=3.4, nr=5.0)),
    # electric crossover (closed nose, light bars)
    "ev": dict(L=4.78, W=1.92, wb=2.89, f_oh=0.90, r=0.355, tw=0.24, rim=0.235,
               roof_y=1.565, nose_y=0.76, cowl_y=0.98, deck_y=1.03, tail_y=1.00, clear=0.17,
               zA_off=1.46, ws_len=0.95, roof_len=1.28, bl_len=0.78, suv=True, paint=PAINT, lod=0.7, dn=-0.08, dt=-0.04,
               rails=False, grille="closed"),
    # police crossover hatch (baked white/blue livery + generic light bar; no emblem)
    "police": dict(L=4.66, W=1.89, wb=2.98, f_oh=0.82, r=0.35, tw=0.235, rim=0.23,
                   roof_y=1.565, nose_y=0.80, cowl_y=1.00, deck_y=1.06, tail_y=1.04, clear=0.17,
                   zA_off=1.36, ws_len=0.80, roof_len=1.78, bl_len=0.30, suv=True, paint=PAINT, lod=0.7, dn=-0.04, dt=0.0,
                   rails=False, grille="closed", police=True),
}


def make_car(kind):
    sp = dict(CAR_SPECS[kind])
    L, W = sp["L"], sp["W"]
    W2 = W / 2
    zF, zR = L / 2, -L / 2
    suv = sp["suv"]
    paint = sp["paint"]
    za_f = zF - sp["f_oh"]
    za_r = za_f - sp["wb"]
    r = sp["r"]
    Ra = r + (0.058 if suv else 0.045)
    zA = zF - sp["zA_off"]
    zWS = zA - sp["ws_len"]
    zRR = zWS - sp["roof_len"]
    zC = zRR - sp["bl_len"]
    z_d1 = zA + 0.03                                       # front door leading edge
    z_d3 = za_r + 0.10                                     # rear door trailing edge (cut around the rear arch)
    z_b = 0.5 * (z_d1 + z_d3) + 0.08                       # B pillar / front door trailing edge
    seam_w = 0.0065
    ywide = 0.60 if not suv else 0.68
    ycr = 0.81 if not suv else 0.90
    tumble = 0.05 if not suv else 0.035

    def px(y):
        if y >= ywide:
            v = 1.0 - tumble * ((y - ywide) / 0.45) ** 2
        else:
            v = 1.0 - 0.085 * ((ywide - y) / 0.40) ** 2
        return v + 0.007 * max(0.0, 1.0 - abs(y - ycr) / 0.045)

    sp.update(dict(Rf=0.62 if not suv else 0.52, Rr=0.46 if not suv else 0.36, nf=2.9 if not suv else 3.6,
                   nr=3.8 if not suv else 4.5, dz=0.08, crown=0.035 if not suv else 0.03, rs=0.10 if not suv else 0.085,
                   px=px, topf=[0.16, 0.33, 0.5, 0.65, 0.78, 0.88, 0.95, 1.0]))
    sp["fx"] = [0.0, 0.15, 0.28, 0.39, 0.49, 0.58, 0.66, 0.73, 0.79, 0.84, 0.88, 0.915, 0.945, 0.968, 0.984, 0.994]
    lod = sp.get("lod", 1.0)
    if lod < 1:
        sp["fx"] = [0.0, 0.2, 0.36, 0.5, 0.62, 0.72, 0.81, 0.88, 0.93, 0.965, 0.985, 0.995]
        sp["topf"] = [0.2, 0.42, 0.62, 0.78, 0.9, 1.0]
    sp.update(sp.get("over", {}))
    dn, dt = sp.get("dn", 0.0), sp.get("dt", 0.0)          # fascia feature height shifts vs the base sedan/SUV
    closed = sp.get("grille") == "closed"
    police = sp.get("police", False)
    sp["zfeat"] = [z_d1 - seam_w, z_d1 + seam_w, z_b - seam_w, z_b + seam_w, z_d3 - seam_w, z_d3 + seam_w,
                   zA, zA - 0.11, zC, za_f, za_r]
    belt0 = sp["cowl_y"]

    def top(z):
        if z >= zA:
            u = (zF - z) / (zF - zA)
            return sp["nose_y"] + (belt0 - sp["nose_y"]) * (1 - (1 - min(1, u)) ** 1.8)
        if z >= zC:
            return lerp(belt0, sp["deck_y"], (zA - z) / (zA - zC))
        u = (zC - z) / (zC - zR)
        return sp["deck_y"] - (sp["deck_y"] - sp["tail_y"]) * smooth01((u - 0.55) / 0.45)

    bf = 0.29 if not suv else 0.36
    br = 0.32 if not suv else 0.40

    def bot(z):
        y = sp["clear"]
        if z > za_f + 0.30:
            y = lerp(y, bf, smooth01((z - (za_f + 0.30)) / (zF - za_f - 0.30)))
        if z < za_r - 0.30:
            y = lerp(y, br, smooth01(((za_r - 0.30) - z) / ((za_r - 0.30) - zR)))
        return y

    sp["top"], sp["bot"] = top, bot
    if suv:
        sp["rows"] = [1.00, 0.96, 0.93, 0.90, 0.85, 0.79, 0.72, 0.65, 0.58, 0.505, 0.47, 0.42, 0.36, 0.30, 0.25]
    else:
        sp["rows"] = [0.95, 0.90, 0.855, 0.81, 0.765, 0.72, 0.66, 0.60, 0.53, 0.46, 0.38, 0.343, 0.335, 0.27, 0.22]
    sp["rows"] = densify(sp["rows"], 0.05 if lod >= 1 else 0.1)

    def shear_f(y):
        yp = 0.46 if suv else 0.42
        if y > yp:
            return -0.10 * ((y - yp) / 0.40) ** 2
        return -0.05 * ((yp - y) / 0.22) ** 2

    def shear_r(y):
        yp = 0.55 if suv else 0.58
        if y > yp:
            return (0.04 if suv else 0.06) * ((y - yp) / 0.42) ** 2
        return 0.05 * ((yp - y) / 0.25) ** 2

    sp["shear_f"], sp["shear_r"] = shear_f, shear_r
    w_in = W2 - 0.33
    sp["arches"] = [(za_f, r, Ra, w_in), (za_r, r, Ra, w_in)]
    sp["ring"] = car_ring
    body = Body(sp)

    def seam_at(z):
        return any(abs(z - zs_) < seam_w for zs_ in (z_d1, z_b, z_d3))

    trim_f = 0.27 if not suv else 0.36
    trim_r = 0.38 if not suv else 0.47
    trim_s = 0.27 if not suv else 0.47

    def tub_col(c, n, tag, zst):
        x, y, z = c
        if tag == "bot" or n[1] < -0.6:
            return BLACK
        if z > zF - 0.30 and n[1] < 0.75:
            return TRIM if y < trim_f else paint
        if z < zR + 0.28 and n[1] < 0.75:
            return TRIM if y < trim_r else paint
        if abs(n[0]) > 0.45:
            if y < trim_s:
                return TRIM
            if seam_at(z) and (0.343 if not suv else 0.47) < y < top(z) - 0.035:
                return SEAM
            if not suv and 0.335 < y < 0.343 and z_d3 < z < z_d1:
                return SEAM
        if n[1] > 0.5 and zA - 0.11 < z < zA + 0.004 and abs(x) < W2 * 0.86:
            return BLACK  # cowl / wiper well
        if police and abs(n[0]) > 0.45 and 0.56 < y < 0.70 and zR + 0.25 < z < zF - 0.25:
            return POL_BLUE  # side livery band
        return paint

    verts, faces, cols = body.build(tub_col)
    g = Geo()
    g.add(verts, faces, cols, smooth=33.0, dissolve=0.8)

    # ---- fascia decals following the body surface (lamps, grilles)
    nf, nr, Rf, Rr = sp["nf"], sp["nr"], sp["Rf"], sp["Rr"]

    def front_fn(f, y):
        t = superz(min(abs(f), 0.999), nf)
        return (f * W2 * px(y), y, zF - Rf + Rf * t + t * t * shear_f(y))

    def rear_fn(f, y):
        t = superz(min(abs(f), 0.999), nr)
        return (f * W2 * px(y), y, zR + Rr - Rr * t + t * t * shear_r(y))

    hl0, hl1 = (0.78 + dn, 0.87 + dn) if suv else (0.625 + dn, 0.705 + dn)
    tl0, tl1 = (0.86 + dt, 0.96 + dt) if suv else (0.80 + dt, 0.895 + dt)
    for s in (-1, 1):
        us = [s * u for u in (0.50, 0.53, 0.56, 0.60, 0.64, 0.68, 0.72, 0.76, 0.80, 0.84, 0.88, 0.92, 0.95, 0.97, 0.985)]
        vs = lin_space(hl0, hl1, 6)

        def hl_col(i, j, u, v, s=s):
            a = abs(u)
            if j == 5:
                return HEAD if a > 0.53 else TRIM            # LED daytime running strip
            if j == 4:
                return TRIM if a < 0.56 else CHROME          # strip reflector
            if j == 0 or a < 0.56:
                return TRIM
            if 0.58 < a < 0.80:
                return GRILLE_B                              # dark bezel behind the projector bowls
            if a > 0.88:
                return HEAD if j % 2 else CHROME             # wrap-around reflector rows
            return DARKMET
        patch(g, front_fn, us, vs, hl_col, off=0.007, center_z=zF - 1.0)
        vm = hl0 + (hl1 - hl0) * 0.42
        rr_ = (hl1 - hl0) * 0.30
        for f in (0.64, 0.74):
            cx, cy, cz = front_fn(s * f, vm)
            revolve_z(g, cx, cy, cz + 0.004, [(rr_, 0.0, CHROME), (rr_ * 0.78, 0.004, HEAD), (rr_ * 0.4, 0.007, HEAD), (0.0, 0.008, HEAD)], 16 if lod >= 1 else 12, 1, smooth=50.0)
        # tail lamps wrapping onto the quarter panel
        us = [s * u for u in (0.38, 0.46, 0.54, 0.64, 0.74, 0.84, 0.91, 0.96, 0.985)]
        us = [s * u for u in (0.38, 0.42, 0.46, 0.50, 0.54, 0.59, 0.64, 0.69, 0.74, 0.79, 0.84, 0.88, 0.91, 0.94, 0.96, 0.975, 0.985)]
        vs = lin_space(tl0, tl1, 6)

        def tl_col(i, j, u, v):
            a = abs(u)
            if j <= 1 and a < 0.54:
                return REVERSE if j == 1 else TAIL_DARK
            if j in (2, 3):
                return TAIL                                  # light-guide bar
            if a < 0.46 or j == 0 or j == 5:
                return TAIL_DARK
            return TAIL_DARK if i % 4 == 3 else TAIL         # segmented LED blades
        patch(g, rear_fn, us, vs, tl_col, off=0.007, center_z=zR + 1.0)
        # rear reflectors
        patch(g, rear_fn, [s * u for u in (0.62, 0.72, 0.82)], [trim_r + 0.03, trim_r + 0.055], lambda *a: TAIL, off=0.005, center_z=zR + 1.0)
        # front air-curtain slots / fog lamps
        fy0 = (0.33 if not suv else 0.42) + dn
        patch(g, front_fn, [s * u for u in (0.70, 0.76, 0.82, 0.86)], lin_space(fy0, fy0 + 0.13, 3),
              lambda i, j, u, v: HEAD if (i == 1 and j == 1 and not suv) else GRILLE_A, off=0.006, center_z=zF - 1.0)
    # full-width rear light bar
    patch(g, rear_fn, lin_space(-0.38, 0.38, 8), [tl0 + 0.035, tl0 + 0.055], lambda *a: TAIL, off=0.007, center_z=zR + 1.0)
    # upper grille between the lamps
    gu0, gu1 = (0.785 + dn, 0.855 + dn) if suv else (0.635 + dn, 0.69 + dn)
    if closed:   # closed EV nose: full-width LED light bar instead of an upper grille
        patch(g, front_fn, lin_space(-0.50, 0.50, 10), [gu1 - 0.022, gu1 - 0.006], lambda *a: HEAD, off=0.006, center_z=zF - 1.0)
    else:
        patch(g, front_fn, lin_space(-0.50, 0.50, 10), lin_space(gu0, gu1, 3),
              lambda i, j, u, v: GRILLE_B if j == 1 else GRILLE_A, off=0.005, center_z=zF - 1.0)
    # large lower cascading grille (slats) with chrome surround (closed nose: slim lower intake)
    gl0, gl1 = (0.40 + dn * 0.5, 0.70 + dn) if suv else (0.28 + dn * 0.5, 0.54 + dn)
    if closed:
        gl1 = gl0 + 0.12
    gw = 0.56 if suv else 0.52

    NU, NV = (18, 12) if not closed else (14, 4)

    def gr_col(i, j, u, v):
        if i in (0, NU - 1) or j in (0, NV - 1):
            return CHROME if not suv else DARKMET
        return GRILLE_A

    def gr_off(u, v):                                       # diamond mesh relief (checkerboard of raised nodes)
        i = int(round((u + gw) / (2 * gw) * NU))
        j = int(round((v - gl0) / (gl1 - gl0) * NV))
        if i in (0, NU) or j in (0, NV):
            return 0.010
        return 0.011 if (i + j) % 2 else 0.002
    patch(g, lambda f, y: front_fn(f * (1.0 - 0.18 * (y - gl0) / (gl1 - gl0)), y), lin_space(-gw, gw, NU), lin_space(gl0, gl1, NV),
          gr_col, off=gr_off, center_z=zF - 1.0)
    if suv:
        patch(g, front_fn, lin_space(-0.42, 0.42, 6), [0.375, 0.425], lambda *a: SILVER, off=0.008, center_z=zF - 1.0)
        patch(g, rear_fn, lin_space(-0.45, 0.45, 6), [0.415, 0.46], lambda *a: SILVER, off=0.008, center_z=zR + 1.0)
    else:
        patch(g, rear_fn, lin_space(-0.55, 0.55, 6), [0.335, 0.37], lambda i, j, u, v: DARKMET, off=0.006, center_z=zR + 1.0)

    # ---- greenhouse
    gh_side = [(0.0, "belt"), (0.07, "side"), (0.24, "side"), (0.40, "side"), (0.56, "side"), (0.72, "side"), (0.90, "frame"), (1.0, "frame")]
    if lod < 1:
        gh_side = [(0.0, "belt"), (0.07, "side"), (0.40, "side"), (0.72, "side"), (0.90, "frame"), (1.0, "frame")]
    z_sw_end = zRR - (0.10 if not suv else 0.08)  # side glass rear end (C/D pillar starts)
    z_q = zRR + (0.12 if suv else 0.30)           # rear door / quarter glass divider

    def roof(z):
        mid = (zWS + zRR) / 2
        hl = (zWS - zRR) / 2 + 0.3
        return sp["roof_y"] - (0.035 if suv else 0.07) * ((z - mid) / hl) ** 2 - sp["gh_crown"]

    gh_base = 0.885
    sp.update(dict(zA=zA, zWS=zWS, zRR=zRR, zC=zC, n_ws=10 if lod >= 1 else 7, n_bl=(8 if not suv else 6) if lod >= 1 else 5, ws_u0=0.66 if not suv else 0.72, bl_u0=0.40 if not suv else 0.35,
                   gh_feat=[z_b - 0.045, z_b + 0.045, z_sw_end, z_q - 0.02, z_q + 0.02, zA - 0.08],
                   gh_side=gh_side, gh_base=gh_base, gh_sideh=0.80, gh_tumble=0.15 if not suv else 0.10,
                   gh_rr=0.07, gh_crown=0.025, roof=roof))
    sp["belt"] = lambda z: top(z) + sp["crown"] * (1 - gh_base ** 2) - 0.012

    def gh_col(c, tg, zm):
        ws, bl = zm > zWS, zm < zRR
        if tg == "belt":
            return CHROME if not suv else TRIM
        if tg == "roof":
            return GLASS if (ws or bl) else paint
        if tg == "edge":
            if ws:
                return BLACK if suv else paint
            if bl:
                return GLASS if not suv else paint
            return paint
        if tg == "frame":
            if ws:
                return BLACK if suv else paint
            return TRIM if zm >= z_sw_end else paint
        if abs(zm - z_b) < 0.045 or abs(zm - z_q) < 0.02:
            return BLACK
        return GLASS if zm >= z_sw_end else paint

    greenhouse(g, sp, body, gh_col)

    # ---- wheel arches, wheels
    for za in (za_f, za_r):
        for s in (-1, 1):
            arch_parts(g, sp, body, za, r, Ra, w_in, s, TRIM if suv else paint, 0.055 if suv else 0.02,
                       0.022 if suv else 0.007, px, n_seg=20 if lod >= 1 else 13)
            wheel(g, s * (W2 * px(r) - 0.035), r, za, r, sp["tw"], s, sp["rim"], seg=28 if lod >= 1 else 16, grooves=lod >= 1)

    # ---- mirrors (housing paint, black arm & glass, LED repeater)
    belt_a = sp["belt"](zA - 0.12)
    for s in (-1, 1):
        xg = W2 * gh_base
        hx, hy, hz = s * (xg + 0.16), belt_a + 0.10, zA - 0.15
        box(g, (s * (xg + 0.012), belt_a + 0.03, hz + 0.03), (0.03, 0.06, 0.15), BLACK)          # sail mount
        rbox(g, (s * (xg + 0.07), belt_a + 0.06, hz + 0.01), (0.11, 0.035, 0.05), BLACK, r=0.015, seg=2,
             rot=(0, 0, s * 0.35))                                                               # stalk
        rbox(g, (hx, hy, hz), (0.20, 0.12, 0.11), paint, r=0.045, seg=3 if lod >= 1 else 2, rot=(0, s * 0.12, 0))
        box(g, (hx + s * 0.005, hy, hz - 0.052), (0.17, 0.095, 0.01), GLASS_N, rot=(0, s * 0.12, 0))
        box(g, (hx + s * 0.06, hy - 0.035, hz + 0.02), (0.08, 0.012, 0.06), AMBER)

    # ---- door handles
    hy = (0.88 if not suv else 0.97)
    for zh in (z_b - 0.12, z_d3 + 0.13):
        for s in (-1, 1):
            xs_ = s * (W2 * px(hy) + 0.005)
            box(g, (xs_, hy, zh), (0.02, 0.03, 0.16), CHROME)
            box(g, (xs_ - s * 0.005, hy - 0.004, zh), (0.012, 0.042, 0.19), BLACK)

    # ---- side skirts: bulged rocker moulding between the arches
    for s in (-1, 1):
        def side_fn(z, y, s=s):
            return (s * W2 * px(y), y, z)
        zs0, zs1 = za_r + Ra + 0.06, za_f - Ra - 0.06
        ys = [sp["clear"] + 0.035, sp["clear"] + 0.05, trim_s - 0.045, trim_s - 0.01]
        offs = {0: 0.003, 1: 0.017, 2: 0.017, 3: 0.003}
        patch(g, side_fn, lin_space(zs0, zs1, 10), ys,
              lambda i, j, u, v: (SILVER if (suv and j == 2) else (DARKMET if suv else TRIM)),
              off=lambda u, v: offs[min(range(4), key=lambda k: abs(ys[k] - v))], center_z=(zs0 + zs1) / 2, smooth=40.0)

    # ---- plates (generic glyph blocks, no real registration)
    def plate(y, front):
        p = front_fn(0.0, y) if front else rear_fn(0.0, y)
        zc = p[2] + (0.014 if front else -0.014)
        sgn = 1 if front else -1
        box(g, (0, y, zc), (0.53, 0.125, 0.012), PLATE)
        glyphs(g, y, zc + sgn * 0.0066, sgn)
    plate((0.50 if suv else 0.40) + dn * 0.5, True)
    plate((0.74 if suv else 0.66) + dt, False)

    # ---- wipers lying on the windshield base
    for xw in (-0.30, 0.30):
        zz = zA - 0.10
        box(g, (xw, sp["belt"](zz) + 0.05, zz), (0.56, 0.012, 0.02), BLACK, rot=(0, 0, 0.10))           # blade
        box(g, (xw + 0.08, sp["belt"](zz) + 0.062, zz + 0.012), (0.42, 0.010, 0.012), BLACK, rot=(0, 0, 0.10))  # arm
        box(g, (xw + 0.30, sp["belt"](zz) + 0.035, zz + 0.03), (0.035, 0.03, 0.035), BLACK)        # pivot cap

    # ---- shark-fin antenna
    fz = zRR + 0.18
    fy = roof(fz) + sp["gh_crown"] - 0.004
    fv = [(-0.03, fy, fz - 0.10), (0.03, fy, fz - 0.10), (0.03, fy, fz + 0.10), (-0.03, fy, fz + 0.10), (0.0, fy + 0.065, fz - 0.06)]
    g.add(fv, [(0, 1, 2, 3), (0, 4, 1), (1, 4, 2), (2, 4, 3), (3, 4, 0)], BLACK, 30.0)

    if suv and sp.get("rails", True):
        for s in (-1, 1):   # roof rails
            xr = s * (W2 * gh_base - 0.10 - 0.07)
            z0, z1 = zWS - 0.10, zRR + 0.02
            n = 8
            for i in range(n):
                a0, a1 = lerp(z0, z1, i / n), lerp(z0, z1, (i + 1) / n)
                y0, y1 = roof(a0) + 0.05, roof(a1) + 0.05
                box(g, (xr, (y0 + y1) / 2, (a0 + a1) / 2), (0.035, 0.03, abs(a1 - a0) + 0.01), SILVER)
            for zz in (z0, z1):
                box(g, (xr, roof(zz) + 0.025, zz), (0.04, 0.05, 0.08), BLACK)
        box(g, (0, roof(zRR) + sp["gh_crown"] - 0.005, zRR - 0.04), (W * 0.66, 0.03, 0.16), paint)   # tailgate spoiler

    if kind == "taxi":
        # Seoul taxi roof cap (trapezoid lamp) on a black base
        zc = (zWS + zRR) / 2 + 0.05
        yb = roof(zc) + sp["gh_crown"] - 0.004
        box(g, (0, yb + 0.008, zc), (0.40, 0.018, 0.26), BLACK)
        y0, y1 = yb + 0.017, yb + 0.155
        hw0, hw1, hd0, hd1 = 0.235, 0.20, 0.12, 0.075
        v = [(-hw0, y0, -hd0), (hw0, y0, -hd0), (hw0, y0, hd0), (-hw0, y0, hd0),
             (-hw1, y1, -hd1), (hw1, y1, -hd1), (hw1, y1, hd1), (-hw1, y1, hd1)]
        v = [(p[0], p[1], p[2] + zc) for p in v]
        f = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)]
        g.add(v, f, TAXI_CAP, 30.0)
    if police:
        # generic roof light bar: black base, red (curb) / blue lens rows, amber flashing modules at |x| .14..25
        zc = (zWS + zRR) / 2 + 0.35          # keep every red lens at z > -.6 (TGLB tail-lamp class)
        yb = roof(zc) + sp["gh_crown"] - 0.004
        rbox(g, (0, yb + 0.02, zc), (1.16, 0.04, 0.26), BLACK, r=0.015, seg=1)
        for i in range(10):
            x0 = -0.55 + i * 0.11
            xm = x0 + 0.055
            col = TAXI_CAP if 0.14 < abs(xm) < 0.25 else (BLACK if abs(xm) < 0.14 else (POL_RED if xm < 0 else POL_LENS))
            rbox(g, (xm, yb + 0.075, zc), (0.104, 0.07, 0.22), col, r=0.02, seg=1)
        # push bar and dark lower bumper
        p = front_fn(0.0, 0.45 + dn)
        box(g, (0, 0.45 + dn, p[2] + 0.06), (0.62, 0.05, 0.04), BLACK)
        for xx in (-0.26, 0.26):
            box(g, (xx, 0.52 + dn, p[2] + 0.06), (0.04, 0.30, 0.04), BLACK)
    return g


# ---------------------------------------------------------------- bus
BUS_PILLAR = 1.0 / 0.58     # shader window rhythm (fract(z*.58) > .15)


def make_bus():
    L, W = 10.90, 2.49
    zF, zR = L / 2, -L / 2
    W2 = W / 2
    za_f, za_r = zF - 2.55, zF - 2.55 - 5.85
    r, Ra = 0.50, 0.585
    w_in = W2 - 0.40
    sp = dict(L=L, W=W, Rf=0.46, Rr=0.34, nf=3.0, nr=3.35, dz=0.16)
    sp["fx"] = densify([0.0, 0.12, 0.22, 0.30, 0.38, 0.46, 0.56, 0.62, 0.68, 0.75, 0.84, 0.885, 0.92, 0.95, 0.975, 0.99, 0.997], 0.035)
    # doors on the curb side (-X): front (ahead of front axle) and middle (between axles)
    door_f = (zF - 1.62, zF - 0.42)
    door_m = (-0.66, 0.66)
    pill = []
    for n in range(-3, 4):
        z0 = n * BUS_PILLAR
        pill.append((z0, z0 + 0.09 * BUS_PILLAR))
    feat = [za_f, za_r]
    BV = 0.03                                   # glazing gasket bevel width
    for a, b in pill:
        feat += [a - BV, a, b, b + BV]
    for d0, d1 in (door_f, door_m):
        dm = (d0 + d1) / 2
        feat += [d0, d0 + 0.06, d0 + 0.06 + BV, dm - 0.022 - BV, dm - 0.022, dm + 0.022, dm + 0.022 + BV,
                 d1 - 0.06 - BV, d1 - 0.06, d1]
    feat += [1.9, 3.45, -4.9, -4.55, 4.55]
    sp["zfeat"] = feat
    sp["arches"] = [(za_f, r, Ra, w_in), (za_r, r, Ra, w_in)]
    rows = [2.86, 2.84, 2.79, 2.70, 2.66, 2.555, 2.53, 2.47, 2.42, 2.39, 2.23, 2.04, 1.85, 1.69, 1.66, 1.53, 1.50, 1.45,
            1.35, 1.24, 1.13, 1.07, 1.04, 0.98, 0.95, 0.92, 0.85, 0.78, 0.70, 0.62, 0.58, 0.50, 0.45, 0.42, 0.35]

    def bshear_f(y):
        return -0.13 * ((y - 0.95) / 2.0) ** 2 if y > 0.95 else -0.03 * ((0.95 - y) / 0.6) ** 2

    def bshear_r(y):
        return 0.06 * ((y - 0.9) / 2.0) ** 2 if y > 0.9 else 0.02 * ((0.9 - y) / 0.6) ** 2

    def bus_ring(body, z):
        w = body.half_w(z)
        bot = 0.30
        right, tags = [], []
        for f in (0.15, 0.30, 0.46, 0.62, 0.74, 0.85, 0.92, 0.97):
            x = (w - 0.13) * f
            right.append((x, 3.00 - 0.06 * f * f)); tags.append("top")
        xt = w - 0.13
        for i in range(1, 7):
            a = math.radians(90 - 90 * i / 7)
            right.append((xt + 0.13 * math.cos(a), 2.86 + 0.08 * math.sin(a))); tags.append("arc")
        for y in rows:
            tum = 1.0 - 0.012 * ((y - 1.2) / 1.6) ** 2
            right.append((w * tum, y)); tags.append("side")
        right.append((w * 0.985, bot + 0.01)); tags.append("rock")
        right.append((w * 0.90, bot - 0.02)); tags.append("bot")
        right.append((w * 0.40, bot - 0.02)); tags.append("bot")

        def shear(y):
            if z > zF - sp["Rf"]:
                return ((z - (zF - sp["Rf"])) / sp["Rf"]) ** 2 * bshear_f(y)
            if z < zR + sp["Rr"]:
                return (((zR + sp["Rr"]) - z) / sp["Rr"]) ** 2 * bshear_r(y)
            return 0.0
        ring = [(0.0, 3.00, z + shear(3.0))]
        rt = ["top"]
        for (x, y), tg in zip(right, tags):
            ring.append((x, y, z + shear(y))); rt.append(tg)
        ring.append((0.0, bot - 0.02, z + shear(bot))); rt.append("bot")
        for (x, y), tg in reversed(list(zip(right, tags))):
            ring.append((-x, y, z + shear(y))); rt.append(tg)
        return ring, rt

    sp["ring"] = bus_ring
    sp["bot"] = lambda z: 0.28
    body = Body(sp)

    def in_pillar(z):
        for a, b in pill:
            if a <= z <= b:
                return True
        return False

    def door_part(z, d):
        d0, d1 = d
        dm = (d0 + d1) / 2
        if not (d0 <= z <= d1):
            return None
        if z < d0 + 0.06 or z > d1 - 0.06 or abs(z - dm) < 0.022:
            return "frame"
        return "glass"

    def col(c, n, tag, zst):
        x, y, z = c
        ax = abs(x)
        if tag == "bot" or n[1] < -0.6:
            return BLACK
        if n[1] > 0.6:
            return ROOF_WHITE
        front = z > zF - 0.30 and n[2] > 0.35
        rear = z < zR + 0.26 and n[2] < -0.35
        if tag == "arc" or y > 2.87:
            return ROOF_WHITE
        if front:
            if ax < 0.86 and 2.53 < y < 2.79:
                return LED
            if ax < 1.12 and 1.07 < y < 2.42:
                return BUS_GLASS
            if ax < 1.12 and 0.95 < y < 1.07:
                return GLASS_N
            if ax < 1.17 and 0.92 < y < 2.86:
                return BLACK
            if 0.58 < y < 0.78 and ax > 0.70:
                if ax > 1.08:
                    return AMBER
                return HEAD if y > 0.62 else CHROME
            if y < 0.50:
                if 0.35 < y < 0.42 and ax < 0.90:
                    return TRIM
                return DARKMET if y > 0.42 else TRIM
            return PAINT
        if rear:
            if ax < 0.86 and 2.53 < y < 2.79:
                return LED
            if ax < 1.05 and 1.66 < y < 2.42:
                return BUS_GLASS
            if ax < 1.10 and 1.50 < y < 2.47:
                return BLACK
            if ax > 0.96 and 0.58 < y < 1.45:
                if y > 1.24:
                    return AMBER
                if y < 0.70:
                    return REVERSE
                return TAIL
            if ax < 0.86 and 0.62 < y < 1.35:
                return GRILLE_A if int((y - 0.62) / 0.055) % 2 else GRILLE_B
            if y < 0.50:
                return TRIM if y < 0.42 else DARKMET
            return PAINT
        if abs(n[0]) > 0.45:
            # curb-side doors
            if x < 0:
                for d in (door_f, door_m):
                    p = door_part(z, d)
                    if p and 0.32 < y < 2.47:
                        if p == "frame" or y > 2.42 or 0.98 < y < 1.04 or y < 0.42:
                            return TRIM
                        return GLASS_N
                if 1.9 < z < 3.45 and 2.53 < y < 2.70:
                    return LED  # side destination sign
            if 2.42 < y < 2.47 or 1.45 < y < 1.50 or 2.47 <= y <= 2.79:
                return BLACK
            if 1.50 < y < 2.42:
                if in_pillar(z):
                    return BLACK
                return BUS_GLASS
            if 0.35 < y < 0.42:
                return TRIM
            if y < 0.35:
                return DARKMET
            return PAINT
        return PAINT

    verts, faces, cols = body.build(col)
    # recess all glazing (side windows, door leaves, wind/rear screens) by 25 mm; the faces that step down
    # become rubber gaskets. Side glass moves inward in x, front/rear screens inward in z.
    glass = (BUS_GLASS, GLASS_N)
    vc = {}
    for f, c in zip(faces, cols):
        for v in f:
            vc.setdefault(v, set()).add(c)
    inset = {v for v, cs in vc.items() if cs <= set(glass)}
    for v in inset:
        x, y, z = verts[v]
        if zR + 0.45 < z < zF - 0.45:
            verts[v] = (x - math.copysign(0.025, x), y, z)
        else:
            verts[v] = (x, y, z - math.copysign(0.025, z))
    cols = [BLACK if (c in glass and any(v in inset for v in f) and not all(v in inset for v in f)) else c
            for f, c in zip(faces, cols)]
    g = Geo()
    g.add(verts, faces, cols, smooth=30.0, dissolve=0.8)
    px = lambda y: 1.0 - 0.012 * ((y - 1.2) / 1.6) ** 2
    for za in (za_f, za_r):
        for s in (-1, 1):
            arch_parts(g, sp, body, za, r, Ra, w_in, s, TRIM, 0.05, 0.012, px)
            xo = s * (W2 * px(r) - 0.05)
            wheel(g, xo, r, za, r, 0.30 if za == za_f else 0.52, s, 0.30, style="steel", seg=36)

    # roof equipment: AC unit with fairing + battery/aux housing
    rbox(g, (0, 3.10, 0.6), (1.70, 0.22, 2.6), AC_GRAY, r=0.07, seg=2)
    v = [(-0.85, 3.0, 1.9), (0.85, 3.0, 1.9), (0.80, 3.19, 1.9), (-0.80, 3.19, 1.9), (-0.5, 3.0, 2.45), (0.5, 3.0, 2.45)]
    g.add(v, [(0, 1, 2, 3), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2)], AC_GRAY, 35.0)
    rbox(g, (0, 3.07, -3.3), (1.50, 0.16, 2.2), AC_GRAY, r=0.05, seg=2)
    box(g, (0, 3.02, 3.6), (0.7, 0.05, 0.7), DARKMET)  # roof hatch

    # rabbit-ear mirrors hanging ahead of the windshield
    for s in (-1, 1):
        x0, y0, z0 = s * 1.13, 2.84, zF - 0.10
        x1, y1, z1 = s * 1.32, 2.78, zF + 0.32
        box(g, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (0.035, 0.035, math.dist((x0, y0, z0), (x1, y1, z1))), BLACK,
            rot=(0, math.atan2(x1 - x0, z1 - z0), 0))
        box(g, (x1, (y1 + 2.30) / 2, z1), (0.03, y1 - 2.30, 0.03), BLACK)
        rbox(g, (x1, 2.12, z1 + 0.02), (0.15, 0.40, 0.07), BLACK, r=0.025, seg=1)
        box(g, (x1, 2.12, z1 - 0.018), (0.12, 0.35, 0.01), GLASS_N)

    # bumpers, plates, wipers, marker lights
    rbox(g, (0, 0.40, zF + 0.025), (2.38, 0.22, 0.12), TRIM, r=0.04, seg=2)
    rbox(g, (0, 0.40, zR - 0.02), (2.38, 0.22, 0.12), TRIM, r=0.04, seg=2)
    for zc, sgn in ((zF + 0.09, 1), (zR - 0.085, -1)):
        box(g, (0, 0.62 if sgn < 0 else 0.42, zc - sgn * 0.0), (0.53, 0.125, 0.012), PLATE)
        glyphs(g, 0.62 if sgn < 0 else 0.42, zc + sgn * 0.0066, sgn)
    for xw in (-0.48, 0.42):
        box(g, (xw, 1.02, zF + 0.012), (0.80, 0.016, 0.03), BLACK, rot=(0, 0, 0.12))
    for z in (-3.9, -1.5, 1.2, 3.4):
        for s in (-1, 1):
            if s < 0 and (door_f[0] - 0.1 < z < door_f[1] + 0.1 or door_m[0] - 0.1 < z < door_m[1] + 0.1):
                continue
            box(g, (s * (W2 * px(0.50) + 0.005), 0.50, z), (0.012, 0.035, 0.09), AMBER)
    # rear engine louvres (protruding slats)
    for i in range(6):
        y = 0.70 + i * 0.105
        box(g, (0, y, zR + 0.055 * 0 - 0.012), (1.60, 0.022, 0.03), DARKMET, rot=(math.radians(-25), 0, 0))
    # grab rails / door edge rubber on curb side
    for d0, d1 in (door_f, door_m):
        for zz in (d0 + 0.01, d1 - 0.01):
            box(g, (-(W2 * px(1.4) + 0.008), 1.40, zz), (0.016, 2.1, 0.02), BLACK)

    # ---- surface-following fascia detail (same superellipse/shear as the body loft)
    def bfront(f, y):
        t = superz(min(abs(f), 0.999), sp["nf"])
        return (f * W2 * px(y), y, zF - sp["Rf"] + sp["Rf"] * t + t * t * bshear_f(y))

    def brear(f, y):
        t = superz(min(abs(f), 0.999), sp["nr"])
        return (f * W2 * px(y), y, zR + sp["Rr"] - sp["Rr"] * t + t * t * bshear_r(y))

    for s in (-1, 1):
        # headlamp cluster: dark housing, two projector bowls, LED strip, indicator at the corner
        us = [s * u for u in lin_space(0.55, 0.95, 10)]

        def hl(i, j, u, v):
            a = abs(u)
            if j in (0, 5) or i == 0:
                return DARKMET
            if a > 0.87:
                return AMBER
            if j == 4:
                return HEAD
            return GRILLE_B
        patch(g, bfront, us, lin_space(0.56, 0.80, 6), hl, off=0.014, center_z=zF - 2.0)
        for f in (0.64, 0.77):
            cx, cy, cz = bfront(s * f, 0.665)
            revolve_z(g, cx, cy, cz + 0.016, [(0.062, 0.0, CHROME), (0.055, 0.006, CHROME), (0.040, 0.004, HEAD),
                                              (0.022, 0.012, HEAD), (0.0, 0.014, HEAD)], 20, 1, smooth=50.0)
        # rear lamp tower: indicator / segmented tail / reverse, raised housing
        def tl(i, j, u, v):
            if i == 0 or j == 0 or j == 11:
                return DARKMET
            if v > 1.24:
                return AMBER
            if v < 0.70:
                return REVERSE
            return TAIL if j % 2 else TAIL_DARK
        patch(g, brear, [s * u for u in lin_space(0.79, 0.985, 4)], lin_space(0.56, 1.47, 12), tl, off=0.016, center_z=zR + 2.0)
        # engine door side seams + hinge plates
        patch(g, brear, [s * 0.74, s * 0.75], lin_space(0.55, 1.44, 8), lambda *a: SEAM, off=0.003, center_z=zR + 2.0)
        for y in (0.75, 1.25):
            p = brear(s * 0.70, y)
            box(g, (p[0], y, p[2] - 0.006), (0.09, 0.05, 0.012), DARKMET)
    for y in (0.55, 1.44):
        patch(g, brear, lin_space(-0.75, 0.75, 12), [y - 0.006, y + 0.006], lambda *a: SEAM, off=0.003, center_z=zR + 2.0)
    p = brear(0.0, 0.585)
    box(g, (0, 0.585, p[2] - 0.01), (0.22, 0.03, 0.02), CHROME)              # engine door handle
    # door step plates (kneeling entry) + door-edge light
    for d0, d1 in (door_f, door_m):
        xs_ = -(W2 * px(0.34))
        box(g, (xs_ + 0.03, 0.335, (d0 + d1) / 2), (0.10, 0.035, d1 - d0 - 0.06), DARKMET)
        box(g, (xs_ - 0.016, 0.352, (d0 + d1) / 2), (0.012, 0.012, d1 - d0 - 0.06), AMBER)
        box(g, (xs_ - 0.012, 2.50, (d0 + d1) / 2), (0.03, 0.025, d1 - d0 - 0.10), TRIM)        # door header / rain guard
    # rain gutters along both roof edges
    for s in (-1, 1):
        box(g, (s * (W2 * px(2.87) + 0.008), 2.872, (zF + zR) / 2 + 0.1), (0.016, 0.022, L - 1.0), TRIM)
    # Light blade, recessed grille and swept lower mask follow the round nose.
    satin, pearl = (0.26, 0.36, 0.43), (0.64, 0.67, 0.68)
    for side in (-1, 1):
        def blade(f, v):
            return bfront(side * f, .79 + .116 * f ** 3 + v)
        patch(g, blade, lin_space(0, .94, 12), [-.045, 0, .024, .047],
              lambda i, j, u, v: (TRIM, HEAD if u > .32 else pearl, satin)[j], off=.026, center_z=3)
        for j in range(4):
            a = .55 + j * .051
            patch(g, bfront, [side * f for f in [0, .18, .36, .53]], [a, a+.013, a+.041],
                  lambda i, k, u, v: DARKMET if k == 0 else BLACK, off=.013, center_z=3)
        for j in range(3):
            box(g, (side * (.67 + j * .105), .412, 5.54), (.078, .026, .012), HEAD)
        # Sloping side inset, bounded by trim. Leave route number and doors clear.
        def inset(z, h):
            y = 1.345 + h - .64 * smooth01((z + 2.6) / 1.67)
            return (side * W2 * px(y), y, z)
        patch(g, inset, lin_space(-4.94, -.73, 22), [-.046, -.025, .081, .095],
              lambda i, j, u, v: (satin, pearl, DARKMET)[j], off=.009)
        def band(z, y):
            return (side * W2 * px(y), y, z)
        for z0, z1 in [(-4.93, -.71), (.71, 3.77)]:
            patch(g, band, [z0, z1], [2.76, 2.778, 2.832],
                  lambda i, j, u, v: (satin, pearl)[j], off=.014)
            patch(g, band, [z0, z1], [1.433, 1.455], lambda *a: satin, off=.011)
        for z in [-4.99, -3.68, -2.24, -.75, .75, 2.17, 3.63]:
            box(g, (side * 1.248, .896, z), (.01, 1.01, .011), SEAM)
        for j in range(7):
            box(g, (side * 1.249, .65 + j * .054, -4.34), (.012, .03, .92), TRIM)
        for z in [-4.7, -3.55, -2.15, -1.14, 1.48, 2.76, 4.65]:
            box(g, (side * 1.244, 2.815, z), (.015, .038, .11), AMBER)
        for z in [-4.36, -1.41, 1.48]:
            box(g, (side * 1.252, .495, z), (.012, .018, .18), CHROME)
        for y in [.365, .452]:
            box(g, (side * .72, y, -5.536), (.48, .027, .013), TAIL)
        # Sculpted arch caps and amber side reflectors, concentric with both axles.
        for z in [za_f, za_r]:
            def cap(a, rad):
                y = .5 + math.sin(a) * rad
                return (side * W2 * px(y), y, z + math.cos(a) * rad)
            patch(g, cap, lin_space(-.11, math.pi+.11, 24), [.618, .632, .653],
                  lambda i, j, u, v: (satin, TRIM)[j], off=.023)
    for a, b in [door_f, door_m]:
        for z in [a+.048, b-.048]:
            box(g, (-1.255, 1.32, z), (.018, 1.83, .022), satin)
        for z in [a+.29, b-.29]:
            box(g, (-1.249, 1.118, z), (.01, .024, .38), AMBER)
        box(g, (-1.253, 2.455, (a+b)*.5), (.025, .028, .76), pearl)
    # roof AC condenser: 4 fan grilles + side louvres
    for fx_ in (-0.42, 0.42):
        for fz in (0.0, 1.25):
            revolve_y(g, fx_, 3.205, fz, [(0.30, 0.0, DARKMET), (0.28, 0.006, BLACK), (0.24, 0.006, DARKMET), (0.22, 0.006, BLACK),
                                          (0.17, 0.006, DARKMET), (0.15, 0.006, BLACK), (0.07, 0.006, DARKMET), (0.05, 0.016, DARKMET),
                                          (0.0, 0.018, DARKMET)], 18, smooth=20.0)
    for s in (-1, 1):
        for i in range(4):
            box(g, (s * 0.856, 3.04 + i * 0.035, 0.6), (0.012, 0.012, 2.1), DARKMET)
        for i in range(3):
            box(g, (s * 0.756, 3.03 + i * 0.03, -3.3), (0.012, 0.010, 1.7), DARKMET)
    return g


# ---------------------------------------------------------------- 1-ton cab-over truck with a dry cargo box
def make_truck(body="van"):
    """Generic Seoul 1-ton cab-over light truck ('truck_1t' slot): tinted cab, aluminium dry-van box,
    or body="garbage": small compactor refuse truck used in alleys (green body, tail hopper, rear step, amber beacons)."""
    g = Geo()
    zF, zR = 2.60, -2.56
    cw = 1.74                      # cab width
    zc0, zc1 = zF - 1.62, zF       # cab z range
    za_f, za_r = zF - 0.92, -0.98
    r = 0.33
    # cab: upper shell + lower skirts split around the front wheel arch
    rbox(g, (0, 1.50, (zc0 + zc1) / 2), (cw, 1.10, zc1 - zc0), PAINT, r=0.12, seg=3)
    rbox(g, (0, 0.80, (zF - 0.48 + zF) / 2), (cw, 0.36, 0.48), PAINT, r=0.06, seg=2)
    rbox(g, (0, 0.80, (zc0 + za_f - 0.42) / 2), (cw, 0.36, za_f - 0.42 - zc0), PAINT, r=0.05, seg=2)
    box(g, (0, 0.84, za_f), (cw - 0.30, 0.30, 0.86), INTERIOR)                       # wheel well
    # windscreen (raked slightly via two boxes), side glass, pillars
    box(g, (0, 1.62, zF + 0.004), (cw - 0.18, 0.62, 0.012), BLACK)
    box(g, (0, 1.63, zF + 0.010), (cw - 0.26, 0.54, 0.008), GLASS)
    for s in (-1, 1):
        x = s * (cw / 2 + 0.004)
        box(g, (x, 1.62, zF - 0.52), (0.008, 0.58, 0.82), BLACK)
        box(g, (x + s * 0.004, 1.63, zF - 0.52), (0.006, 0.50, 0.74), GLASS)
        box(g, (x, 1.25, zc0 + 0.40), (0.008, 0.9, 0.012), SEAM)                       # door rear seam
        box(g, (x, 1.20, zF - 0.06), (0.008, 0.8, 0.012), SEAM)                        # door front seam
        box(g, (x + s * 0.008, 1.22, zc0 + 0.52), (0.012, 0.03, 0.14), CHROME)       # handle
        box(g, (x, 0.50, zc0 + 0.15), (0.16, 0.04, 0.26), DARKMET)                     # step behind the front wheel
        # mirror arm + head
        box(g, (s * (cw / 2 + 0.10), 1.82, zF - 0.10), (0.22, 0.025, 0.025), BLACK)
        rbox(g, (s * (cw / 2 + 0.20), 1.66, zF - 0.10), (0.06, 0.30, 0.14), BLACK, r=0.02, seg=1)
        box(g, (s * (cw / 2 + 0.20), 1.66, zF - 0.032), (0.05, 0.26, 0.008), GLASS_N)
        # headlamp unit + indicator
        xl = s * 0.66
        box(g, (xl, 0.92, zF + 0.006), (0.34, 0.16, 0.012), DARKMET)
        box(g, (xl - s * 0.03, 0.92, zF + 0.012), (0.20, 0.11, 0.008), HEAD)
        box(g, (xl + s * 0.13, 0.92, zF + 0.012), (0.06, 0.11, 0.008), AMBER)
        box(g, (s * (cw / 2 + 0.003), 0.95, zF - 0.30), (0.008, 0.05, 0.10), AMBER)    # side repeater
    # grille between the lamps
    box(g, (0, 0.92, zF + 0.006), (0.90, 0.20, 0.012), BLACK)
    for i in range(4):
        box(g, (0, 0.85 + i * 0.045, zF + 0.013), (0.86, 0.018, 0.008), GRILLE_B)
    rbox(g, (0, 0.62, zF + 0.02), (cw + 0.02, 0.18, 0.10), TRIM, r=0.03, seg=2)     # bumper
    box(g, (0, 0.62, zF + 0.075), (0.53, 0.125, 0.012), PLATE)
    glyphs(g, 0.62, zF + 0.082, 1)
    for xw in (-0.40, 0.35):
        box(g, (xw, 1.33, zF + 0.016), (0.66, 0.014, 0.014), BLACK, rot=(0, 0, 0.08))
    rbox(g, (0, 2.08, zF - 0.50), (cw - 0.2, 0.05, 0.9), PAINT, r=0.02, seg=1)        # roof visor
    # chassis, fuel tank, side guards
    for x in (-0.42, 0.42):
        box(g, (x, 0.52, (zF - 0.4 + zR) / 2), (0.08, 0.16, zF - 0.4 - zR), DARKMET)
    box(g, (0.62, 0.50, -0.05), (0.32, 0.26, 0.55), DARKMET)
    for s in (-1, 1):
        box(g, (s * 0.96, 0.58, (za_f - 0.55 + za_r + 0.55) / 2), (0.03, 0.05, za_f - za_r - 1.1 - 0.4), TRIM)
    if body == "garbage":
        _garbage_body(g, zR, zc0, za_r)
    else:
        # dry cargo box (untinted aluminium) with ribs, rear doors, markers
        bz0, bz1 = zR, zc0 - 0.06
        rbox(g, (0, 1.66, (bz0 + bz1) / 2), (2.0, 1.76, bz1 - bz0), ALU, r=0.03, seg=1)
        box(g, (0, 0.74, (bz0 + bz1) / 2), (1.96, 0.10, bz1 - bz0), DARKMET)               # floor sill
        for s in (-1, 1):
            for i in range(9):
                z = bz0 + 0.12 + i * (bz1 - bz0 - 0.24) / 8
                box(g, (s * 1.004, 1.66, z), (0.012, 1.70, 0.05), ALU_D)
            box(g, (s * 1.006, 2.52, (bz0 + bz1) / 2), (0.012, 0.03, bz1 - bz0), ALU_D)
            box(g, (s * 1.006, 0.80, (bz0 + bz1) / 2), (0.012, 0.03, bz1 - bz0), ALU_D)
            box(g, (s * 0.92, 2.50, bz1 + 0.006), (0.08, 0.04, 0.012), AMBER)               # front top markers
            box(g, (s * 0.92, 2.50, bz0 - 0.006), (0.08, 0.04, 0.012), TAIL)                # rear top markers
            # rear door leaf: hinges + locking bar
            for y in (1.05, 1.66, 2.27):
                box(g, (s * 0.94, y, bz0 - 0.012), (0.10, 0.05, 0.02), ALU_D)
            box(g, (s * 0.50, 1.66, bz0 - 0.016), (0.025, 1.62, 0.025), CHROME)
            box(g, (s * 0.50, 1.40, bz0 - 0.03), (0.08, 0.03, 0.03), DARKMET)
        box(g, (0, 1.66, bz0 - 0.004), (0.012, 1.72, 0.008), SEAM)                         # door split
    # rear underrun bar with lamps + plate
    box(g, (0, 0.46, zR - 0.02), (1.80, 0.10, 0.06), DARKMET)
    for s in (-1, 1):
        box(g, (s * 0.80, 0.60, zR - 0.03), (0.30, 0.12, 0.04), DARKMET)
        box(g, (s * 0.74, 0.60, zR - 0.052), (0.10, 0.09, 0.008), TAIL)
        box(g, (s * 0.85, 0.60, zR - 0.052), (0.08, 0.09, 0.008), AMBER)
        box(g, (s * 0.65, 0.60, zR - 0.052), (0.06, 0.09, 0.008), REVERSE)
    box(g, (0, 0.62, zR - 0.03), (0.53, 0.125, 0.012), PLATE)
    glyphs(g, 0.62, zR - 0.037, -1)
    # wheels: single front, wide (dual-look) rear with fender plates
    for s in (-1, 1):
        wheel(g, s * 0.80, r, za_f, r, 0.20, s, 0.20, style="steel", seg=24)
        wheel(g, s * 0.97, r, za_r, r, 0.36, s, 0.20, style="steel", seg=24)
        box(g, (s * 0.86, 0.80, za_r), (0.24, 0.02, 0.92), DARKMET)                   # rear mud guard
        box(g, (s * 0.97, 0.62, za_r - 0.45), (0.22, 0.30, 0.01), BLACK)              # mud flap
    return g


# ---------------------------------------------------------------- garbage truck
REFUSE = (0.10, 0.40, 0.20)    # baked municipal green: every channel < .69 (no instance tint), never a lamp class
REFUSE_D = (0.05, 0.22, 0.11)
BEACON = (0.62, 0.30, 0.01)    # amber roof beacon lens: shader class 9 (lit while hazards blink)


def _garbage_body(g, zR, zc0, za_r):
    """Compactor body on the 1-ton chassis: rounded green box, sloped tailgate with loading hopper,
    rear step and grab bars for the crew, hydraulic rams, amber beacons on cab and tail."""
    bz0, bz1 = zR + 0.78, zc0 - 0.06
    rbox(g, (0, 1.55, (bz0 + bz1) / 2), (1.86, 1.56, bz1 - bz0), REFUSE, r=0.22, seg=3)
    box(g, (0, 0.74, (bz0 + bz1) / 2), (1.80, 0.10, bz1 - bz0), DARKMET)
    for s in (-1, 1):
        for i in range(4):                                                              # side ribs
            z = bz0 + 0.25 + i * (bz1 - bz0 - 0.5) / 3
            box(g, (s * 0.935, 1.50, z), (0.02, 1.30, 0.06), REFUSE_D)
        box(g, (s * 0.94, 1.05, (bz0 + bz1) / 2), (0.012, 0.08, bz1 - bz0 - 0.2), ALU)  # reflective strip
    # tailgate: a sloped shell behind the body, hopper mouth low at the back
    rbox(g, (0, 1.62, bz0 - 0.36), (1.80, 1.30, 0.78), REFUSE_D, r=0.16, seg=2, rot=(0.22, 0, 0))
    box(g, (0, 1.02, zR + 0.02), (1.62, 0.40, 0.30), BLACK)                              # hopper mouth
    box(g, (0, 0.80, zR - 0.02), (1.70, 0.08, 0.36), DARKMET)                            # hopper sill
    for s in (-1, 1):
        box(g, (s * 0.86, 1.40, bz0 - 0.30), (0.07, 0.07, 0.95), CHROME, rot=(0.9, 0, 0))   # ram
        box(g, (s * 0.80, 1.40, zR - 0.10), (0.03, 0.70, 0.03), CHROME)                     # grab bar
        box(g, (s * 0.62, 0.46, zR - 0.16), (0.44, 0.04, 0.26), DARKMET)                    # crew step
        rbox(g, (s * 0.72, 2.30, bz0 - 0.62), (0.14, 0.10, 0.12), BEACON, r=0.03, seg=1)    # tail beacons
        box(g, (s * 0.88, 1.35, zR - 0.004), (0.06, 0.30, 0.01), AMBER)                     # tail marker
    rbox(g, (0, 2.12, zc0 + 0.95), (0.42, 0.11, 0.16), BEACON, r=0.04, seg=1)               # cab roof beacon
    box(g, (0, 2.06, zc0 + 0.95), (0.50, 0.03, 0.20), BLACK)


# ---------------------------------------------------------------- ambulance
STRIPE = (0.62, 0.05, 0.02)   # livery band: b < .6 g so it never reads as a tail lamp or a light-bar lens


def make_ambulance():
    """Generic high-roof van ambulance: white box body, red side band, red/blue roof bar and rear beacons (no text or emblem)."""
    g = Geo()
    zF, zR, W = 2.62, -2.60, 1.96
    za_f, za_r, r = zF - 0.80, -1.50, 0.34
    hw = W / 2
    # box body (y .72..2.50) back to the cab, cab upper block and hood
    rbox(g, (0, 1.61, (zR + zF - 0.95) / 2), (W, 1.78, zF - 0.95 - zR), PAINT, r=0.08, seg=2)
    rbox(g, (0, 1.80, zF - 0.95), (W - 0.04, 1.08, 0.80), PAINT, r=0.10, seg=2)
    rbox(g, (0, 1.01, zF - 0.48), (W - 0.04, 0.58, 0.96), PAINT, r=0.14, seg=3)
    # raked windscreen on a filler wedge, black frame behind the glass
    box(g, (0, 1.66, zF - 0.58), (W - 0.08, 1.0, 0.56), PAINT, rot=(-0.55, 0, 0))
    o = 0.285
    box(g, (0, 1.66 + o * 0.523, zF - 0.58 + o * 0.852), (W - 0.12, 0.96, 0.012), BLACK, rot=(-0.55, 0, 0))
    box(g, (0, 1.66 + (o + 0.006) * 0.523, zF - 0.58 + (o + 0.006) * 0.852), (W - 0.24, 0.84, 0.008), GLASS, rot=(-0.55, 0, 0))
    # lower skirts split around the wheel arches, wells behind
    for z0, z1 in ((zR, za_r - 0.42), (za_r + 0.42, za_f - 0.42)):
        rbox(g, (0, 0.56, (z0 + z1) / 2), (W, 0.32, z1 - z0), PAINT, r=0.04, seg=1)
    rbox(g, (0, 0.56, (za_f + 0.42 + zF) / 2), (W - 0.04, 0.32, zF - za_f - 0.42), TRIM, r=0.05, seg=2)
    for za in (za_f, za_r):
        box(g, (0, 0.66, za), (W - 0.36, 0.22, 0.84), INTERIOR)
        for s in (-1, 1):
            box(g, (s * (hw - 0.02), 0.74, za), (0.05, 0.05, 0.90), TRIM)                 # arch lip
    for s in (-1, 1):
        x = s * (hw + 0.004)
        # red band along the whole side, thin upper pinstripe
        box(g, (x, 1.12, (zR + zF - 0.30) / 2), (0.008, 0.16, zF - 0.30 - zR), STRIPE)
        box(g, (x, 2.22, (zR + zF - 1.35) / 2), (0.008, 0.05, zF - 1.35 - zR), STRIPE)
        # cab door glass + pillar, door seams and handle
        box(g, (x, 1.80, zF - 1.00), (0.008, 0.66, 0.74), BLACK)
        box(g, (x + s * 0.004, 1.81, zF - 0.98), (0.006, 0.58, 0.66), GLASS)
        box(g, (x, 1.45, zF - 1.38), (0.008, 1.40, 0.012), SEAM)
        box(g, (x, 1.20, zF - 0.24), (0.008, 0.70, 0.012), SEAM)
        box(g, (x + s * 0.008, 1.40, zF - 1.24), (0.012, 0.03, 0.14), CHROME)
        # sliding side door (curb side) or frosted window (street side)
        if s < 0:
            box(g, (x, 1.45, -0.15), (0.008, 1.40, 0.012), SEAM)
            box(g, (x, 1.45, -1.10), (0.008, 1.40, 0.012), SEAM)
            box(g, (x, 1.80, -0.62), (0.008, 0.52, 0.80), GLASS_N)
            box(g, (x + s * 0.008, 1.30, -0.30), (0.012, 0.03, 0.14), CHROME)
        else:
            box(g, (x, 1.86, -0.40), (0.008, 0.40, 1.00), GLASS_N)
        # mirror arm + head
        box(g, (s * (hw + 0.10), 1.68, zF - 0.62), (0.22, 0.025, 0.025), BLACK)
        rbox(g, (s * (hw + 0.20), 1.60, zF - 0.62), (0.06, 0.30, 0.14), BLACK, r=0.02, seg=1)
        # headlamp + indicator, side repeater
        xl = s * 0.66
        box(g, (xl, 1.06, zF + 0.004), (0.40, 0.16, 0.012), DARKMET)
        box(g, (xl - s * 0.04, 1.06, zF + 0.010), (0.24, 0.11, 0.008), HEAD)
        box(g, (xl + s * 0.15, 1.06, zF + 0.010), (0.07, 0.11, 0.008), AMBER)
        box(g, (s * (hw + 0.003), 1.00, zF - 0.30), (0.008, 0.05, 0.10), AMBER)
        # rear: tall lamp column (tail over indicator over reverse), beacon on the top corner
        xr = s * (hw - 0.10)
        box(g, (xr, 1.04, zR - 0.006), (0.16, 0.30, 0.012), TAIL)
        box(g, (xr, 0.80, zR - 0.006), (0.16, 0.14, 0.012), AMBER)
        box(g, (xr, 0.66, zR - 0.006), (0.16, 0.10, 0.012), REVERSE)
        rbox(g, (s * (hw - 0.12), 2.44, zR - 0.02), (0.18, 0.10, 0.06), POL_RED if s < 0 else POL_LENS, r=0.02, seg=1)
        # rear door leaf: hinge blocks, window
        for y in (1.10, 1.90):
            box(g, (s * (hw - 0.03), y, zR - 0.012), (0.06, 0.10, 0.02), DARKMET)
        box(g, (s * 0.44, 1.86, zR - 0.006), (0.66, 0.46, 0.008), GLASS_N)
        box(g, (s * 0.10, 1.40, zR - 0.016), (0.03, 0.03, 0.03), CHROME)
    box(g, (0, 1.50, zR - 0.004), (0.012, 1.80, 0.008), SEAM)                              # rear door split
    box(g, (0, 1.20, zR - 0.004), (W - 0.02, 0.16, 0.006), STRIPE)                        # rear band
    rbox(g, (0, 0.52, zR - 0.05), (W + 0.02, 0.16, 0.12), TRIM, r=0.03, seg=2)            # rear step bumper
    box(g, (0, 0.74, zR - 0.010), (0.53, 0.125, 0.012), PLATE)
    glyphs(g, 0.74, zR - 0.017, -1)
    # grille, bumper, plate
    box(g, (0, 1.06, zF + 0.006), (0.80, 0.22, 0.012), BLACK)
    for i in range(4):
        box(g, (0, 0.98 + i * 0.05, zF + 0.013), (0.76, 0.018, 0.008), GRILLE_B)
    rbox(g, (0, 0.66, zF + 0.03), (W + 0.02, 0.22, 0.12), TRIM, r=0.04, seg=2)
    box(g, (0, 0.66, zF + 0.095), (0.53, 0.125, 0.012), PLATE)
    glyphs(g, 0.66, zF + 0.102, 1)
    # roof light bar over the cab: red curb half, blue street half, clear take-down lamps in the middle
    zc = zF - 0.98
    rbox(g, (0, 2.38, zc), (1.50, 0.05, 0.30), BLACK, r=0.015, seg=1)
    for i in range(12):
        xm = -0.66 + i * 0.12
        col = HELMET if abs(xm) < 0.1 else (POL_RED if xm < 0 else POL_LENS)
        rbox(g, (xm, 2.45, zc), (0.112, 0.09, 0.26), col, r=0.02, seg=1)
    # roof AC unit on the box
    rbox(g, (0, 2.56, -1.20), (0.90, 0.12, 0.80), AC_GRAY, r=0.04, seg=1)
    # wheels
    for s in (-1, 1):
        wheel(g, s * 0.82, r, za_f, r, 0.22, s, 0.22, style="steel", seg=24)
        wheel(g, s * 0.82, r, za_r, r, 0.22, s, 0.22, style="steel", seg=24)
    return g


# ---------------------------------------------------------------- fire engine
FIRE = (0.62, 0.035, 0.01)    # baked fire-engine red: every channel < .69 (no instance tint), b < .6 g (never a tail lamp or lens)
FIRE_D = (0.30, 0.018, 0.008)


def make_firetruck():
    """Generic Korean pump fire engine: red cab-over crew cab, shuttered equipment body, roof ladder, red/blue light bar (no text or emblem)."""
    g = Geo()
    zF, zR, W = 4.45, -4.45, 2.30
    hw, r = W / 2, 0.48
    za_f, za_r = zF - 1.05, -2.10
    zc0 = zF - 2.45                                     # crew cab rear wall
    # crew cab (cab-over, tall), lower skirts split around the front arch
    rbox(g, (0, 2.02, (zc0 + zF) / 2), (W, 1.56, zF - zc0), FIRE, r=0.12, seg=3)
    rbox(g, (0, 0.98, (za_f + 0.62 + zF) / 2), (W, 0.56, zF - za_f - 0.62), FIRE, r=0.08, seg=2)
    rbox(g, (0, 0.98, (zc0 + za_f - 0.62) / 2), (W, 0.56, za_f - 0.62 - zc0), FIRE, r=0.05, seg=1)
    box(g, (0, 0.98, za_f), (W - 0.40, 0.40, 1.20), INTERIOR)
    # windscreen, side windows (two rows of doors), white band
    box(g, (0, 2.22, zF + 0.004), (W - 0.18, 0.84, 0.012), BLACK)
    box(g, (0, 2.24, zF + 0.010), (W - 0.28, 0.74, 0.008), GLASS)
    for s in (-1, 1):
        x = s * (hw + 0.004)
        for z0, z1 in ((zF - 1.05, zF - 0.10), (zc0 + 0.15, zF - 1.20)):
            box(g, (x, 2.22, (z0 + z1) / 2), (0.008, 0.70, z1 - z0), BLACK)
            box(g, (x + s * 0.004, 2.24, (z0 + z1) / 2), (0.006, 0.62, z1 - z0 - 0.08), GLASS)
            box(g, (x, 1.55, z0 - 0.03), (0.008, 1.9, 0.012), SEAM)
            box(g, (x + s * 0.008, 1.60, z1 - 0.15), (0.012, 0.03, 0.14), CHROME)
        box(g, (x, 1.40, (zR + zF) / 2), (0.008, 0.14, zF - zR - 0.1), HELMET)              # white band full length
        box(g, (x, 1.12, (zc0 + zF) / 2), (0.006, 0.05, zF - zc0 - 0.1), TAXI_CAP)          # yellow pin stripe on the cab
        # mirrors
        box(g, (s * (hw + 0.14), 2.30, zF - 0.10), (0.28, 0.03, 0.03), BLACK)
        rbox(g, (s * (hw + 0.28), 2.10, zF - 0.10), (0.07, 0.42, 0.18), BLACK, r=0.02, seg=1)
        # headlamp + indicator, step
        xl = s * 0.86
        box(g, (xl, 1.10, zF + 0.006), (0.36, 0.18, 0.012), DARKMET)
        box(g, (xl - s * 0.04, 1.10, zF + 0.012), (0.22, 0.12, 0.008), HEAD)
        box(g, (xl + s * 0.14, 1.10, zF + 0.012), (0.07, 0.12, 0.008), AMBER)
        box(g, (x, 0.62, zF - 0.55), (0.18, 0.05, 0.40), DARKMET)
    box(g, (0, 1.20, zF + 0.006), (1.00, 0.34, 0.012), BLACK)                               # grille
    for i in range(5):
        box(g, (0, 1.06 + i * 0.065, zF + 0.013), (0.96, 0.02, 0.008), GRILLE_B)
    rbox(g, (0, 0.70, zF + 0.05), (W + 0.04, 0.26, 0.16), SILVER, r=0.05, seg=2)          # bumper
    box(g, (0, 0.70, zF + 0.135), (0.53, 0.125, 0.012), PLATE)
    glyphs(g, 0.70, zF + 0.142, 1)
    # roof light bar on the cab: red curb half, blue street half
    zc = zF - 0.55
    rbox(g, (0, 2.84, zc), (1.70, 0.05, 0.30), BLACK, r=0.015, seg=1)
    for i in range(14):
        xm = -0.78 + i * 0.12
        col = HELMET if abs(xm) < 0.1 else (POL_RED if xm < 0 else POL_LENS)
        rbox(g, (xm, 2.91, zc), (0.112, 0.09, 0.26), col, r=0.02, seg=1)
    # equipment body: shutters (aluminium ribs) between red frames
    bz0, bz1 = zR, zc0 - 0.08
    rbox(g, (0, 1.95, (bz0 + bz1) / 2), (W, 2.10, bz1 - bz0), FIRE, r=0.05, seg=1)
    rbox(g, (0, 0.80, (bz0 + za_r - 0.66) / 2), (W, 0.24, za_r - 0.66 - bz0), FIRE_D, r=0.03, seg=1)
    rbox(g, (0, 0.80, (za_r + 0.66 + bz1) / 2), (W, 0.24, bz1 - za_r - 0.66), FIRE_D, r=0.03, seg=1)
    box(g, (0, 0.92, za_r), (W - 0.40, 0.30, 1.30), INTERIOR)
    for s in (-1, 1):
        x = s * (hw + 0.006)
        for z0, z1 in ((za_r + 0.75, bz1 - 0.12), (bz0 + 0.12, za_r - 0.75)):
            box(g, (x, 1.98, (z0 + z1) / 2), (0.008, 1.50, z1 - z0), ALU)
            for k in range(14):
                box(g, (x + s * 0.004, 1.28 + k * 0.105, (z0 + z1) / 2), (0.006, 0.012, z1 - z0), ALU_D)
        box(g, (x, 1.10, (za_r - 0.66 + za_r + 0.66) / 2), (0.008, 0.12, 1.30), FIRE)      # over-arch strip
        box(g, (s * (hw - 0.12), 2.86, bz0 + 0.20), (0.16, 0.10, 0.10), POL_RED if s < 0 else POL_LENS)  # rear beacons
    # roof ladder (two rails + rungs) and hose reel box
    for s in (-1, 1):
        box(g, (s * 0.42, 3.10, (bz0 + zF - 0.9) / 2), (0.06, 0.10, zF - 0.9 - bz0), ALU)
    for k in range(22):
        z = bz0 + 0.25 + k * (zF - 1.15 - bz0) / 21
        box(g, (0, 3.10, z), (0.84, 0.035, 0.035), ALU_D)
    for zz in (bz0 + 0.6, (bz0 + bz1) / 2, bz1 - 0.3):
        box(g, (0, 3.02, zz), (1.0, 0.08, 0.08), DARKMET)                                    # ladder rests
    # rear: lamp columns, step, plate
    for s in (-1, 1):
        xr = s * (hw - 0.14)
        box(g, (xr, 1.25, zR - 0.006), (0.20, 0.34, 0.012), TAIL)
        box(g, (xr, 0.98, zR - 0.006), (0.20, 0.16, 0.012), AMBER)
        box(g, (xr, 0.84, zR - 0.006), (0.20, 0.10, 0.012), REVERSE)
    box(g, (0, 1.98, zR - 0.006), (W - 0.6, 1.5, 0.008), ALU)                               # rear shutter
    rbox(g, (0, 0.62, zR - 0.08), (W, 0.16, 0.18), DARKMET, r=0.03, seg=1)
    box(g, (0, 0.84, zR - 0.010), (0.53, 0.125, 0.012), PLATE)
    glyphs(g, 0.84, zR - 0.017, -1)
    # wheels: single front, dual-look rear
    for s in (-1, 1):
        wheel(g, s * 0.98, r, za_f, r, 0.30, s, 0.28, style="steel", seg=24)
        wheel(g, s * 1.00, r, za_r, r, 0.46, s, 0.28, style="steel", seg=24)
    return g


# ---------------------------------------------------------------- delivery scooter
def make_scooter():
    """Generic 125 cc delivery scooter ('scooter_125' slot): tinted body panels + top box and a seated helmeted rider."""
    g = Geo()
    zf, zr, r = 0.62, -0.62, 0.255
    for za, w in ((zf, 0.105), (zr, 0.12)):
        wheel(g, w / 2, r, za, r, w, 1, 0.175, seg=24)
    # front fork, fender
    for x in (-0.07, 0.07):
        box(g, (x, 0.55, zf + 0.06), (0.035, 0.62, 0.035), DARKMET, rot=(math.radians(-24), 0, 0))
    revolve_x(g, 0.065, r, zf, [(0.30, 0.0, PAINT), (0.30, -0.13, PAINT)], 16, 1, smooth=40.0,
              cellfn=lambda k, i, c: c if (i <= 2 or i >= 14) else None)
    # leg shield / front cowl (tilted), headlamp, indicators
    rbox(g, (0, 0.80, zf + 0.04), (0.42, 0.62, 0.16), PAINT, r=0.06, seg=3, rot=(math.radians(-22), 0, 0))
    rbox(g, (0, 0.76, zf - 0.10), (0.36, 0.56, 0.06), BLACK, r=0.02, seg=1, rot=(math.radians(-22), 0, 0))
    box(g, (0, 0.95, zf + 0.168), (0.20, 0.07, 0.01), HEAD, rot=(math.radians(-22), 0, 0))
    box(g, (0, 0.88, zf + 0.142), (0.30, 0.025, 0.01), HEAD, rot=(math.radians(-22), 0, 0))
    for s in (-1, 1):
        box(g, (s * 0.19, 0.98, zf + 0.12), (0.05, 0.03, 0.04), AMBER)
    # floorboard + tunnel
    rbox(g, (0, 0.33, -0.05), (0.36, 0.06, 0.62), DARKMET, r=0.02, seg=1)
    rbox(g, (0, 0.45, -0.02), (0.16, 0.18, 0.50), PAINT, r=0.05, seg=2)
    # rear body, seat, grab rail
    rbox(g, (0, 0.62, zr + 0.28), (0.34, 0.36, 0.72), PAINT, r=0.08, seg=3)
    rbox(g, (0, 0.40, zr + 0.24), (0.22, 0.18, 0.55), DARKMET, r=0.04, seg=1)            # engine / CVT case
    rbox(g, (0, 0.83, zr + 0.36), (0.30, 0.08, 0.66), BLACK, r=0.035, seg=2)            # seat
    box(g, (0, 0.40, zr - 0.08), (0.06, 0.06, 0.30), CHROME)                            # exhaust
    box(g, (0.12, 0.38, zr - 0.10), (0.08, 0.08, 0.40), DARKMET)
    # handlebar, grips, mirrors
    box(g, (0, 1.06, zf - 0.04), (0.64, 0.035, 0.035), DARKMET)
    rbox(g, (0, 1.06, zf - 0.02), (0.26, 0.08, 0.12), PAINT, r=0.03, seg=1)             # bar cover
    for s in (-1, 1):
        box(g, (s * 0.30, 1.06, zf - 0.04), (0.11, 0.04, 0.04), BLACK)
        box(g, (s * 0.25, 1.11, zf - 0.04), (0.012, 0.10, 0.012), BLACK)
        rbox(g, (s * 0.31, 1.14, zf - 0.04), (0.12, 0.035, 0.07), BLACK, r=0.012, seg=1)
    # tail lamp, plate
    box(g, (0, 0.70, zr - 0.08), (0.20, 0.06, 0.02), TAIL)
    for s in (-1, 1):
        box(g, (s * 0.13, 0.70, zr - 0.07), (0.05, 0.03, 0.02), AMBER)
    box(g, (0, 0.52, zr - 0.12), (0.17, 0.10, 0.008), PLATE)
    # delivery rack + top box
    box(g, (0, 0.88, zr + 0.06), (0.36, 0.02, 0.40), DARKMET)
    rbox(g, (0, 1.015, zr + 0.06), (0.46, 0.27, 0.46), PAINT, r=0.03, seg=2)
    box(g, (0, 0.905, zr + 0.06), (0.47, 0.012, 0.47), BLACK)                           # lid seam
    box(g, (0, 0.98, zr - 0.18), (0.18, 0.03, 0.01), CHROME)                            # latch
    rider(g, zf)
    return g


def limb(g, a, b, w, col, r=0.03):
    dx, dy, dz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
    h = math.hypot(dx, dz)
    L = math.sqrt(dx * dx + dy * dy + dz * dz)
    c = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)
    rbox(g, c, (w, w, L + w * 0.6), col, r=r, seg=1, rot=(math.atan2(-dy, h), math.atan2(dx, dz), 0))


def rider(g, zf):
    """Seated rider (generic, no logos): leans to the bars, feet on the floorboard, full-face helmet."""
    rbox(g, (0, 0.95, -0.22), (0.34, 0.16, 0.30), JEANS, r=0.05, seg=1)                 # hips on the seat
    rbox(g, (0, 1.22, -0.12), (0.38, 0.52, 0.24), JACKET, r=0.07, seg=2, rot=(math.radians(18), 0, 0))
    rbox(g, (0, 1.46, 0.0), (0.10, 0.06, 0.10), SKIN, r=0.03, seg=1)                  # neck
    rbox(g, (0, 1.60, 0.04), (0.26, 0.28, 0.30), HELMET, r=0.11, seg=3)
    rbox(g, (0, 1.60, 0.165), (0.21, 0.09, 0.07), BLACK, r=0.03, seg=1)                 # visor
    for s in (-1, 1):
        sh, gr = (s * 0.19, 1.40, -0.02), (s * 0.29, 1.07, zf - 0.04)
        el = (s * 0.25, 1.17, 0.26)
        limb(g, sh, el, 0.10, JACKET)
        limb(g, el, gr, 0.085, JACKET)
        rbox(g, gr, (0.07, 0.07, 0.08), BLACK, r=0.02, seg=1)                           # glove
        hip, kn, ft = (s * 0.11, 0.94, -0.18), (s * 0.15, 0.98, 0.22), (s * 0.14, 0.40, 0.27)
        limb(g, hip, kn, 0.14, JEANS)
        limb(g, kn, ft, 0.12, JEANS)
        rbox(g, (s * 0.14, 0.40, 0.31), (0.11, 0.09, 0.24), BLACK, r=0.03, seg=1)        # shoe


# ---------------------------------------------------------------- GLB writer
def write_glb(path, meshes):
    """meshes: list of (name, positions, colors, tris)."""
    bin_ = bytearray()
    bvs, accs, gmeshes, nodes = [], [], [], []

    def align():
        while len(bin_) % 4:
            bin_.append(0)

    for mi, (name, P, C, T) in enumerate(meshes):
        # KHR_mesh_quantization: int16 positions (stride 8, node scale = q). The otherwise unused 4th
        # short holds a palette index into mesh.extras.pal (linear RGB), read by src/glb-lite.js.
        pal, pidx = [], {}
        for c in C:
            if c not in pidx:
                pidx[c] = len(pal); pal.append(c)
        q = max(abs(v) for p in P for v in p) / 32000.0
        Q = [tuple(int(round(v / q)) for v in p) for p in P]
        align()
        off = len(bin_)
        for p, c in zip(Q, C):
            bin_ += struct.pack("<4h", *p, pidx[c])
        bvs.append(dict(buffer=0, byteOffset=off, byteLength=len(bin_) - off, byteStride=8, target=34962))
        mn = [min(p[a] for p in Q) for a in range(3)]
        mx = [max(p[a] for p in Q) for a in range(3)]
        accs.append(dict(bufferView=len(bvs) - 1, componentType=5122, count=len(P), type="VEC3", min=mn, max=mx))
        ia = len(accs) - 1
        align()
        off = len(bin_)
        big = len(P) > 65535
        for t in T:
            bin_ += struct.pack("<3I" if big else "<3H", *t)
        bvs.append(dict(buffer=0, byteOffset=off, byteLength=len(bin_) - off, target=34963))
        accs.append(dict(bufferView=len(bvs) - 1, componentType=5125 if big else 5123, count=len(T) * 3, type="SCALAR"))
        ii = len(accs) - 1
        gmeshes.append(dict(name=name, primitives=[dict(attributes=dict(POSITION=ia), indices=ii, mode=4)],
                            extras=dict(q=q, pal=[round(v, 4) for c in pal for v in c])))
        nodes.append(dict(name=name, mesh=mi, translation=[0 if len(meshes) == 1 else (mi - 1.5) * 4.0, 0, 0], scale=[q, q, q]))
    align()
    js = dict(asset=dict(version="2.0", generator="seoulworld gen_seoul_traffic.py"),
              extensionsUsed=["KHR_mesh_quantization"], extensionsRequired=["KHR_mesh_quantization"],
              scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=gmeshes,
              accessors=accs, bufferViews=bvs, buffers=[dict(byteLength=len(bin_))])
    jb = json.dumps(js, separators=(",", ":")).encode()
    while len(jb) % 4:
        jb += b" "
    total = 12 + 8 + len(jb) + 8 + len(bin_)
    with open(path, "wb") as fh:
        fh.write(struct.pack("<III", 0x46546C67, 2, total))
        fh.write(struct.pack("<II", len(jb), 0x4E4F534A)); fh.write(jb)
        fh.write(struct.pack("<II", len(bin_), 0x004E4942)); fh.write(bin_)
    return total


# ---------------------------------------------------------------- Blender previews
TINTS = {"bus": [hexlin(0x1d56c4), hexlin(0x249642)], "taxi": [None], "sedan": [hexlin(0xf4f6f8), hexlin(0x325855)], "suv": [hexlin(0x1e3a8a), hexlin(0xe2e8f0)],
         "sedan_l": [hexlin(0x334155), hexlin(0xf4f6f8)], "suv_mid": [hexlin(0xcbd5e1), hexlin(0x0f766e)], "kcar_box": [hexlin(0xe2e8f0), hexlin(0x991b1b)],
         "ev": [hexlin(0xf4f6f8), hexlin(0x64748b)], "truck": [hexlin(0x2c5ea8), hexlin(0xf4f6f8)], "police": [None], "ambulance": [None], "firetruck": [None], "garbage": [hexlin(0xf4f6f8)],
         "delivery": [hexlin(0xd92b2b), hexlin(0xf0b200)]}
LINEUP = [("bus", 0, -10.6, 0.0), ("bus", 1, -7.5, 0.0), ("truck", 0, -4.6, 0.0), ("taxi", 0, -1.8, 3.0), ("sedan", 0, 0.6, 3.0),
          ("sedan_l", 0, 3.0, 3.0), ("police", 0, 5.4, 3.0), ("suv", 0, -1.8, -3.0), ("suv_mid", 0, 0.6, -3.0),
          ("ev", 0, 3.0, -3.0), ("kcar_box", 0, 5.4, -3.0), ("delivery", 0, 7.4, 0.0), ("ambulance", 0, 10.0, 0.0), ("garbage", 0, 12.6, 0.0)]


def render_previews(compiled):
    import bpy
    from mathutils import Vector
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    try:
        sc.render.engine = "BLENDER_EEVEE"
    except Exception:
        sc.render.engine = "CYCLES"
    if "--cycles" in ARGV:
        sc.render.engine = "CYCLES"
        sc.cycles.samples = 48
        sc.cycles.device = "CPU"
    sc.render.resolution_x, sc.render.resolution_y = 1280, 760
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    world = bpy.data.worlds.new("w"); sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.55, 0.62, 0.72, 1.0); bg.inputs[1].default_value = 0.9
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))
    sc.collection.objects.link(sun)
    # ground
    gm = bpy.data.meshes.new("ground")
    gm.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)])
    gobj = bpy.data.objects.new("ground", gm); sc.collection.objects.link(gobj)
    gmat = bpy.data.materials.new("ground"); gmat.use_nodes = True
    gmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.16, 0.17, 1)
    gm.materials.append(gmat)
    mat = bpy.data.materials.new("veh"); mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.38; bsdf.inputs["Metallic"].default_value = 0.17
    ca = nt.nodes.new("ShaderNodeVertexColor"); ca.layer_name = "Col"
    nt.links.new(ca.outputs["Color"], bsdf.inputs["Base Color"])
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = 50
    os.makedirs(SHOT_DIR, exist_ok=True)
    objs = {}
    for name, (P, C, T) in compiled.items():
        for ti, tint in enumerate(TINTS[name]):
            me = bpy.data.meshes.new(f"{name}{ti}")
            me.from_pydata([(p[0], -p[2], p[1]) for p in P], [], T)
            attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
            for i, c in enumerate(C):
                if tint and min(c) >= 0.69:
                    c = (c[0] * tint[0], c[1] * tint[1], c[2] * tint[2])
                elif c == LED:
                    c = (0.30, 0.13, 0.01)     # daytime dot-matrix average (shader draws dots)
                elif c == BUS_GLASS:
                    c = (0.012, 0.026, 0.038)  # shader darkens cabin glass x.35 by day
                attr.data[i].color = (c[0], c[1], c[2], 1.0)
            for poly in me.polygons:
                poly.use_smooth = True
            me.materials.append(mat)
            ob = bpy.data.objects.new(f"{name}{ti}", me)
            sc.collection.objects.link(ob)
            objs[(name, ti)] = ob
    shots = []

    def look(cam_pos, target):
        cam.location = Vector(cam_pos)
        d = Vector(target) - cam.location
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

    only = next((a.split("=")[1].split(",") for a in ARGV if a.startswith("--only=")), None)
    for (name, ti), ob in objs.items():
        if only and name not in only:
            continue
        for o in objs.values():
            o.hide_render = o is not ob
        big = name == "bus"
        dist = 15.5 if big else (4.2 if name == "delivery" else 7.2)
        h = 3.6 if big else (1.2 if name == "delivery" else 1.9)
        tz = 1.4 if big else (0.55 if name == "delivery" else 0.62)
        if name == "truck":
            dist, h, tz = 9.5, 2.8, 1.1
        views = (("front", (0.62, -0.78)), ("rear", (-0.62, 0.78)))
        if "--side" in ARGV:
            views += (("side", (1.0, 0.0)),)
        for view, (sx, sy) in views:
            # three +Z forward == blender -Y; front 3/4 view from (+x, -y)
            look((sx * dist, sy * dist, h), (0, 0, tz))
            fp = os.path.join(SHOT_DIR, f"{name}{'' if ti == 0 else '-' + str(ti)}-{view}.png")
            sc.render.filepath = fp
            bpy.ops.render.render(write_still=True)
            shots.append(fp)
    # line-up
    for o in objs.values():
        o.hide_render = True
    for name, ti, x, z in LINEUP:
        ob = objs.get((name, ti))
        if ob:
            ob.hide_render = False
            ob.location = (x, -z, 0)
    look((15, -21, 11.0), (-1.6, 0.0, 0.4))
    fp = os.path.join(SHOT_DIR, "lineup.png"); sc.render.filepath = fp
    bpy.ops.render.render(write_still=True); shots.append(fp)
    return shots


def save_bus_source(bpy, points, colors, faces):
    scene = bpy.context.scene
    mesh = bpy.data.meshes.new("City low floor 10.9 m")
    mesh.from_pydata([(x, -z, y) for x, y, z in points], [], faces)
    obj = bpy.data.objects.new("City bus", mesh)
    scene.collection.objects.link(obj)
    slots = {}
    for poly in mesh.polygons:
        rgb = colors[poly.vertices[0]]
        if rgb not in slots:
            slots[rgb] = len(slots)
            paint = min(rgb) >= .69
            col = (.02, .115, .52) if paint else (.05, .055, .052) if rgb == LED else rgb
            mat = bpy.data.materials.new("Route paint" if paint else "Destination" if rgb == LED else "Glass" if rgb == BUS_GLASS else "Trim")
            mat.diffuse_color = (*col, 1.)
            mat.roughness = .15 if rgb == BUS_GLASS else .32 if paint else .49
            mat.metallic = .75 if rgb in (CHROME, SILVER) else .17
            mat['game_linear'] = rgb
            mesh.materials.append(mat)
        poly.material_index = slots[rgb]
        poly.use_smooth = True
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    scene.unit_settings.system = 'METRIC'
    for screen in bpy.data.screens:
        for a in screen.areas:
            if a.type == 'VIEW_3D':
                v = a.spaces.active
                v.shading.color_type = 'MATERIAL'
                v.overlay.show_overlays = False
                v.region_3d.view_location = (0, 0, 1.5)
                v.region_3d.view_distance = 13
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "scripts", "blender", "city-bus.blend"), compress=True)


def main():
    files = [(OUT_GLB, [("taxi", lambda: make_car("taxi")), ("sedan", lambda: make_car("sedan")),
                        ("suv", lambda: make_car("suv"))]),
             (OUT_GLB2, [("sedan_l", lambda: make_car("sedan_l")), ("suv_mid", lambda: make_car("suv_mid")),
                         ("kcar_box", lambda: make_car("kcar_box")), ("ev", lambda: make_car("ev")), ("truck", make_truck),
                         ("police", lambda: make_car("police")), ("delivery", make_scooter),
                         ("ambulance", make_ambulance), ("firetruck", make_firetruck),
                         ("garbage", lambda: make_truck("garbage"))])]
    compiled = {}
    if "bpy" in sys.modules or "--bus" in ARGV:
        import bpy
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bus = make_bus()
        P, C, T = bus.compile()
        out = os.path.join(ROOT, "public", "models", "seoul-bus.glb")
        write_glb(out, [("bus", P, C, T)])
        save_bus_source(bpy, P, C, T)
        print("[BUS]", len(T), "triangles", len(P), "vertices")
        if "--bus" in ARGV:
            return
        compiled["bus"] = (P, C, T)
    for out, builders in files:
        meshes = []
        for name, fn in builders:
            P, C, T = fn().compile()
            compiled[name] = (P, C, T)
            mn = [min(p[a] for p in P) for a in range(3)]
            mx = [max(p[a] for p in P) for a in range(3)]
            print(f"[MESH] {name}: {len(T)} tris, {len(P)} verts, bbox min {[round(v, 3) for v in mn]} max {[round(v, 3) for v in mx]}")
            meshes.append((name, P, C, T))
        size = write_glb(out, meshes)
        print(f"[EXPORT] {out}: {size / 1024:.1f} KB")
    if "--no-render" not in ARGV:
        try:
            shots = render_previews(compiled)
            print("[SHOTS]", *shots, sep="\n  ")
        except ImportError:
            print("[SHOTS] bpy unavailable; skipped previews")


if __name__ == "__main__":
    main()
