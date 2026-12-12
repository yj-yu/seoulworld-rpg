"""
scripts/blender/gen_palaces.py, Blender 4.x 헤드리스 궁궐 전각 생성기 (MIT License)

입력: build/palaces/<id>.json (scripts/palaces/prepare_palaces.py, Overture/OSM footprint 기반)
출력: public/models/heroes/palace-<id>.glb + build/palaces/<id>.meta.json (충돌, 원거리 실루엣)

한국 궁궐 건축 문법 (치수는 footprint 비례 추정, 실측 아님):
  - 기단(장대석), 월대(근정전 2단, 중화전 등), 초석과 붉은 기둥(석간주), 창방과 공포 단청 띠,
  - 정면 분합문, 측면 회벽, 대문 판문, 행각은 복랑 가운데 벽, 정자와 누각은 개방 + 계자난간,
  - 지붕: 팔작, 우진각, 맞배, 모임. 오목한 지붕 물매, 안허리곡, 추녀 앙곡, 양성 바른 흰 용마루,
    내림, 추녀마루와 잡상, 합각벽, 서까래 단청 처마 밑면, 막새 줄. 무량각(강녕전 등)은 용마루 없음,
  - 중층(근정전, 근정문, 흥례문 등)은 아래 차양 지붕 + 위층 몸체 + 위 지붕, 경회루는 돌기둥 위 누마루,
  - 백골집(건청궁, 낙선재, 연경당 등)은 단청 없이 나무색, 선정전은 청기와,
  - 궁장(city_wall)과 내부 담: 장대석 하단, 회벽 상단, 기와 지붕 담장.
재질 3종 (그리기 3회): Palace_Atlas(단청, 문살, 석재 아틀라스 + 정점색), Palace_Giwa(반복 기와 텍스처 + 정점색),
  Night_Emissive(야간 처마 조명, A25 TOD 연동). LOD: 근거리 GLB + landmarks-meta farShapes 원거리 실루엣.

사용: blender --background --python-exit-code 1 --python scripts/blender/gen_palaces.py -- gyeongbokgung [...]
     또는 python(bpy 모듈) scripts/blender/gen_palaces.py gyeongbokgung
"""
import json
import math
import os
import sys

import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BUILD = os.path.join(ROOT, 'build', 'palaces')
OUT = os.path.join(ROOT, 'public', 'models', 'heroes')

# ── 색 (sRGB hex) ─────────────────────────────────────────────────────────────
C_STONE = 0xcfc8bb
C_STONE_D = 0xb3ab9d
C_STONE_TOP = 0xd9d3c7
C_COLUMN = 0x8c3626      # 석간주 기둥
C_COLUMN_PLAIN = 0x8a6748
C_BASE = 0xc9c2b4        # 초석
C_WHITE = 0xffffff
C_RIDGE_W = 0xe9e5dc     # 양성 바름
C_RIDGE_T = 0x3e4348
C_GIWA = 0x8f949a        # 기와 텍스처 곱 (텍스처 자체가 어두움)
C_GIWA_BLUE = 0x6fa0a8
C_WALL_UP = 0xd9cdb6
C_WALL_TOP = 0x8b8f94
C_RAIL = 0x7c2c20
C_RAIL_PLAIN = 0x7a5d42
C_JAPSANG = 0x5e646b
C_FLOOR = 0x9c7a58       # 마루
C_GLOW = 0xffd08a
BLUE_V = 0x2c4f8a


def lin(h):
    c = [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255]
    return tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (1.0,)


# ── 띠 아틀라스 (1024², 아래가 v=0): 띠마다 가로 전체 폭, u는 반복(REPEAT)이라 긴 면도 사각형 하나 ──
AT = 1024
STRIPS = [  # 이름, 높이(px), u 1회 = 실제 길이(m) 의미
    ('white', 16), ('plaster', 32), ('floorwood', 32), ('plainband', 32), ('tileend', 48), ('ashlar', 80),
    ('band', 96), ('gongpo', 160), ('rafter', 96), ('wall', 128), ('gate', 96), ('gable', 48), ('doors', 160),
]
REG = {}
_y = 0
for _n, _h in STRIPS:
    REG[_n] = (0, _y, AT, _y + _h)
    _y += _h
assert _y <= AT


def make_atlas():
    rng = np.random.default_rng(7)
    img = np.ones((AT, AT, 3), np.float32)

    def rect(x0, y0, x1, y1, col):
        img[max(0, int(y0)):int(y1), max(0, int(x0)):int(x1)] = np.array(col, np.float32) / 255

    def fill(name, col):
        x0, y0, x1, y1 = REG[name]
        rect(x0, y0, x1, y1, col)

    def noise(name, amp):
        x0, y0, x1, y1 = REG[name]
        img[y0:y1, x0:x1] *= (1 + amp * (rng.random((y1 - y0, x1 - x0, 1)) - 0.5)).astype(np.float32)

    def disk(cx, cy, rr, col, clip):
        x0, y0, x1, y1 = clip
        yy, xx = np.ogrid[y0:y1, x0:x1]
        m = (xx - cx) ** 2 + (yy - cy) ** 2 <= rr * rr
        sub = img[y0:y1, x0:x1]
        sub[m] = np.array(col, np.float32) / 255

    GREEN = (64, 124, 98); DGREEN = (38, 86, 70); BLUE = (44, 78, 128); RED = (164, 52, 38)
    YEL = (214, 168, 70); WHITE = (236, 232, 220); BLACK = (34, 34, 36); PINK = (204, 120, 112)
    fill('white', (255, 255, 255))
    fill('plaster', (238, 232, 218)); noise('plaster', 0.06)
    fill('floorwood', (168, 132, 96)); noise('floorwood', 0.12)
    for gx in range(0, AT, 128): rect(gx, REG['floorwood'][1], gx + 3, REG['floorwood'][3], (120, 92, 66))
    fill('plainband', (156, 120, 84)); noise('plainband', 0.15)
    # 막새 줄 (1024 px = 4 m, 수막새 원 32개)
    x0, y0, x1, y1 = REG['tileend']
    fill('tileend', (70, 74, 78))
    for gx in range(0, AT, 32):
        disk(gx + 16, y0 + 30, 12, (118, 122, 126), REG['tileend'])
        disk(gx + 16, y0 + 30, 5, (88, 92, 96), REG['tileend'])
    rect(0, y0, AT, y0 + 12, (52, 56, 60))
    # 장대석 2켜 (1024 px = 4 m)
    x0, y0, x1, y1 = REG['ashlar']
    fill('ashlar', (206, 200, 188))
    mid = (y0 + y1) // 2
    rect(0, mid - 2, AT, mid + 2, (150, 144, 134)); rect(0, y1 - 3, AT, y1, (150, 144, 134))
    for gx in range(0, AT, 256): rect(gx, y0, gx + 3, mid, (150, 144, 134))
    for gx in range(128, AT, 256): rect(gx, mid, gx + 3, y1, (150, 144, 134))
    noise('ashlar', 0.12)
    # 창방 단청 (1024 px = 한 칸): 녹색 바탕, 양끝 머리초, 가운데 금문
    x0, y0, x1, y1 = REG['band']
    fill('band', GREEN)
    rect(0, y0, AT, y0 + 7, DGREEN); rect(0, y1 - 7, AT, y1, DGREEN)
    cy = (y0 + y1) // 2
    for ex in (0, AT - 230):
        rect(ex, y0 + 7, ex + 230, y1 - 7, BLUE)
        for k, col in enumerate((WHITE, RED, YEL, WHITE, BLUE)):
            disk(ex + 115, cy, 38 - k * 8, col, (ex, y0, ex + 230, y1))
        for k in range(5):
            rect(ex + 10 + k * 45, y0 + 10, ex + 24 + k * 45, y0 + 22, PINK)
            rect(ex + 10 + k * 45, y1 - 22, ex + 24 + k * 45, y1 - 10, PINK)
    for k in range(260, AT - 260, 44): rect(k, cy - 9, k + 26, cy + 9, YEL)
    rect(0, y0, 6, y1, BLACK); rect(AT - 6, y0, AT, y1, BLACK)
    # 다포 공포대 (1024 px = 한 칸, 공포 3조)
    x0, y0, x1, y1 = REG['gongpo']
    fill('gongpo', (30, 58, 50))
    cw = AT // 3
    for i in range(3):
        bx = i * cw + cw // 2
        for lvl, (hw, col) in enumerate(((120, GREEN), (92, BLUE), (66, GREEN), (40, RED))):
            yb = y0 + 10 + lvl * 36
            rect(bx - hw, yb, bx + hw, yb + 26, col)
            rect(bx - hw, yb, bx + hw, yb + 5, DGREEN)
            rect(bx - hw - 10, yb + 5, bx - hw, yb + 22, (200, 180, 120))
            rect(bx + hw, yb + 5, bx + hw + 10, yb + 22, (200, 180, 120))
        rect(bx - 22, y0 + 2, bx + 22, y0 + 10, YEL)
    rect(0, y1 - 12, AT, y1, DGREEN)
    noise('gongpo', 0.08)
    # 서까래 밑면 (1024 px = 4 m, 서까래 0.32 m 간격)
    x0, y0, x1, y1 = REG['rafter']
    fill('rafter', (204, 196, 176))
    for gx in range(0, AT, 80):
        rect(gx + 10, y0, gx + 58, y1, GREEN)
        rect(gx + 10, y0, gx + 58, y0 + 18, BLUE)
        rect(gx + 16, y0 + 4, gx + 52, y0 + 13, YEL)
        rect(gx + 10, y0 + 18, gx + 58, y0 + 24, RED)
    noise('rafter', 0.06)
    # 회벽 칸 (1024 px = 한 칸): 붉은 기둥선, 인방, 흰 벽, 아래 화방
    x0, y0, x1, y1 = REG['wall']
    fill('wall', (128, 46, 34))
    rect(40, y0 + 34, AT - 40, y1 - 26, (236, 230, 214))
    rect(40, y0 + 6, AT - 40, y0 + 28, (190, 174, 150))
    rect(40, (y0 + y1) // 2 + 4, AT - 40, (y0 + y1) // 2 + 12, (128, 46, 34))
    noise('wall', 0.05)
    # 판문 (1024 px = 한 칸, 두 짝)
    x0, y0, x1, y1 = REG['gate']
    fill('gate', (150, 48, 34))
    for gx in range(0, AT, 64): rect(gx, y0, gx + 4, y1, (110, 34, 26))
    for gy in (y0 + 16, y0 + 48, y0 + 80):
        for gx in range(24, AT - 16, 60): rect(gx, gy, gx + 10, gy + 6, (210, 176, 96))
    rect(AT // 2 - 5, y0, AT // 2 + 5, y1, (60, 24, 20))
    noise('gate', 0.06)
    # 합각 (1024 px = 4 m)
    x0, y0, x1, y1 = REG['gable']
    # 합각 널판: 짙은 석간주 바탕에 세로 널 이음, 아래쪽 띠만 밝은 테 (화려한 무늬 대신 실제 합각처럼 차분하게)
    fill('gable', (112, 42, 32))
    for gx in range(0, AT, 26): rect(gx, y0, gx + 2, y1, (78, 28, 22))
    rect(0, y0, AT, y0 + 4, (196, 184, 156))
    noise('gable', 0.04)
    # 분합문 (1024 px = 한 칸, 4짝 띠살 + 궁판)
    x0, y0, x1, y1 = REG['doors']
    fill('doors', (128, 46, 34))
    lw = AT // 4
    for i in range(4):
        lx0, lx1 = i * lw + 14, (i + 1) * lw - 14
        rect(lx0, y0 + 40, lx1, y1 - 8, (226, 214, 190))
        for gx in range(lx0 + 6, lx1, 14): rect(gx, y0 + 40, gx + 3, y1 - 8, (120, 44, 32))
        for gy in (y0 + 58, y0 + 64, y0 + 98, y0 + 104, y1 - 32, y1 - 26): rect(lx0, gy, lx1, gy + 3, (120, 44, 32))
        rect(lx0, y0 + 6, lx1, y0 + 34, (112, 40, 30))
        rect(lx0 + 12, y0 + 12, lx1 - 12, y0 + 28, (140, 56, 40))
    rect(0, y0, AT, y0 + 4, (70, 30, 24))
    rect(0, y0, 10, y1, (90, 34, 26)); rect(AT - 10, y0, AT, y1, (90, 34, 26))
    noise('doors', 0.05)
    a = np.ones((AT, AT, 4), np.float32)
    a[:, :, :3] = np.clip(img, 0, 1)
    return a


def make_giwa():
    """반복 기와 (256², u: 골 4줄, v: 경사 방향 4켜)."""
    S = 256
    u = (np.arange(S) + 0.5) / S
    v = (np.arange(S) + 0.5) / S
    U, V = np.meshgrid(u, v)
    ph = (U * 4) % 1.0
    ridge = np.clip(np.cos((ph - 0.5) * math.pi) ** 0.7, 0, 1)        # 수키와 볼록
    gut = np.clip(1 - np.abs(ph - 0.0) * 8, 0, 1) + np.clip(1 - np.abs(ph - 1.0) * 8, 0, 1)
    course = (V * 4) % 1.0
    lap = np.clip((course - 0.86) * 10, 0, 1)                          # 켜 이음 그림자
    base = 0.34 + 0.30 * ridge - 0.16 * gut - 0.10 * lap
    rng = np.random.default_rng(3)
    base *= 1 + 0.06 * (rng.random((S, S)) - 0.5)
    a = np.ones((S, S, 4), np.float32)
    for k, t in enumerate((1.0, 1.02, 1.06)):
        a[:, :, k] = np.clip(base * t, 0, 1)
    return a


def save_png(name, arr):
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.pixels.foreach_set(arr.ravel())
    p = os.path.join(BUILD, name + '.png')
    img.filepath_raw = p
    img.file_format = 'PNG'
    img.save()
    return img


def uvr(name, u, v):
    """u: 반복 좌표(1 = 띠 한 벌), v: 0..1 띠 안 (가장자리 2 px 여백)."""
    x0, y0, x1, y1 = REG[name]
    m = 2.0
    return (u, (y0 + m + (y1 - y0 - 2 * m) * min(1, max(0, v))) / AT)


def quad_uv(name, u0, u1):
    return [uvr(name, u0, 0), uvr(name, u1, 0), uvr(name, u1, 1), uvr(name, u0, 1)]


# ── 지오메트리 누적기 (three 좌표: X 동, Y 위, Z 남) ───────────────────────────
class Acc:
    def __init__(self):
        self.v, self.f, self.c, self.uv, self.sm = [], [], [], [], []

    def poly(self, pts, col, uvs=None, hint=None, smooth=False):
        pts = [tuple(map(float, p)) for p in pts]
        if hint is not None and len(pts) >= 3:
            n = None
            for i in range(1, len(pts) - 1):
                a = np.subtract(pts[i], pts[0]); b = np.subtract(pts[i + 1], pts[0])
                cr = np.cross(a, b)
                if np.linalg.norm(cr) > 1e-9: n = cr; break
            if n is None: return
            if np.dot(n, hint) < 0:
                pts = pts[::-1]
                if uvs: uvs = uvs[::-1]
        b = len(self.v)
        self.v.extend(pts)
        self.f.append(tuple(range(b, b + len(pts))))
        self.sm.append(smooth)
        cc = lin(col) if isinstance(col, int) else col
        self.c.extend([cc] * len(pts))
        self.uv.extend(uvs if uvs else [(0.03, 0.03)] * len(pts))


ATL, GIWA, GLOW = Acc(), Acc(), Acc()
COLL = []
FAR = []


class Frame:
    """직사각형 로컬 프레임: u 주축(용마루 방향), v 깊이, 원점 (x, z), 각 a."""

    def __init__(self, x, z, a):
        self.x, self.z, self.ca, self.sa = x, z, math.cos(a), math.sin(a)

    def p(self, u, y, v):
        return (self.x + u * self.ca - v * self.sa, y, self.z + u * self.sa + v * self.ca)

    def d(self, du, dv):
        return (du * self.ca - dv * self.sa, 0.0, du * self.sa + dv * self.ca)


def box(F, u0, u1, v0, v1, y0, y1, col, reg='white', top=True, sides=(1, 1, 1, 1), tile=0.0, topcol=None, topreg=None, bottom=False):
    """프레임 정렬 상자. tile>0이면 옆면을 tile m마다 나눠 아틀라스 영역을 반복."""
    def side(pa, pb, n):  # pa, pb: (u, v)
        L = math.hypot(pb[0] - pa[0], pb[1] - pa[1])
        ku = L / tile if tile > 0 else 1
        ATL.poly([F.p(pa[0], y0, pa[1]), F.p(pb[0], y0, pb[1]), F.p(pb[0], y1, pb[1]), F.p(pa[0], y1, pa[1])], col,
                 quad_uv(reg, 0, ku), F.d(*n))
    if sides[0]: side((u0, v1), (u1, v1), (0, 1))
    if sides[1]: side((u1, v0), (u0, v0), (0, -1))
    if sides[2]: side((u1, v1), (u1, v0), (1, 0))
    if sides[3]: side((u0, v0), (u0, v1), (-1, 0))
    if top:
        tr = topreg or 'white'
        ATL.poly([F.p(u0, y1, v0), F.p(u1, y1, v0), F.p(u1, y1, v1), F.p(u0, y1, v1)], topcol or col,
                 [uvr(tr, 0, 0), uvr(tr, 1, 0), uvr(tr, 1, 1), uvr(tr, 0, 1)], (0, 1, 0))
    if bottom:
        ATL.poly([F.p(u0, y0, v0), F.p(u1, y0, v0), F.p(u1, y0, v1), F.p(u0, y0, v1)], col, None, (0, -1, 0))


def column(F, u, v, y0, y1, r, col, n=8):
    pts = [(u + r * math.cos(2 * math.pi * (i + 0.5) / n), v + r * math.sin(2 * math.pi * (i + 0.5) / n)) for i in range(n)]
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        nm = ((a[0] + b[0]) / 2 - u, (a[1] + b[1]) / 2 - v)
        ATL.poly([F.p(a[0], y0, a[1]), F.p(b[0], y0, b[1]), F.p(b[0], y1, b[1]), F.p(a[0], y1, a[1])], col, None, F.d(*nm), smooth=True)


def grid_columns(W, D, bay_u, bay_v):
    nu = max(1, round(W / bay_u))
    nv = max(1, round(D / bay_v))
    us = [-W / 2 + W * i / nu for i in range(nu + 1)]
    vs = [-D / 2 + D * j / nv for j in range(nv + 1)]
    return us, vs


# ── 지붕 ──────────────────────────────────────────────────────────────────────
def g_prof(t):
    return 0.52 * t + 0.48 * t * t


def roof(F, W, D, ye, yr, kind, tint=C_GIWA, ridge=True, thick=0.32, soffit_to=0.3, japsang=0, plain=False, gable_inset=0.4):
    """W×D 처마 외곽, ye 처마 높이(가운데), yr 용마루 높이. kind: paljak, ujingak, matbae, pyramid."""
    lift = min(1.6, 0.045 * W + 0.15) if kind != 'matbae' else 0.12
    bowL = 0.02 * W if kind != 'matbae' else 0.0
    bowS = 0.02 * D
    if kind == 'paljak':
        tg = 0.58; xg = max(0.8, W / 2 - D * 0.5 * 0.7)
    elif kind == 'ujingak':
        tg = 1.0; xg = max(0.4, W / 2 - D / 2 * 0.9)
    elif kind == 'pyramid':
        tg = 1.0; xg = 0.0
    else:
        tg = 0.0; xg = W / 2
    zg = D / 2 * (1 - tg)
    H = yr - ye

    def Y(s, t, lifted=True):
        L = lift * abs(s) ** 2.6 * max(0.0, 1 - t / (tg if tg > 0 else 1)) ** 2 if lifted else 0
        return ye + H * g_prof(t) + L

    gcol = lin(tint)
    nsL = 1 if kind == 'matbae' else max(3, min(8, round(W / 5.5)))
    nsS = max(2, min(5, round(D / 5.0)))
    NT = 4 if kind != 'matbae' else 2
    under = lin(0xffffff)

    def emit_face(P, ns, nt, t0, t1, outward, uscale, vlen, soff=True, sreg='rafter'):
        # P(s, t) -> point; 그리드
        rows = []
        for j in range(nt + 1):
            t = t0 + (t1 - t0) * j / nt
            rows.append([P(-1 + 2 * i / ns, t) for i in range(ns + 1)])
        for j in range(nt):
            for i in range(ns):
                a, b, c, d = rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]
                ta = t0 + (t1 - t0) * j / nt; tb = t0 + (t1 - t0) * (j + 1) / nt
                sa = -1 + 2 * i / ns; sb = -1 + 2 * (i + 1) / ns
                uvs = [(sa * uscale, ta * vlen), (sb * uscale, ta * vlen), (sb * uscale, tb * vlen), (sa * uscale, tb * vlen)]
                n = np.cross(np.subtract(b, a), np.subtract(d, a))
                if np.linalg.norm(n) < 1e-8:
                    n = np.cross(np.subtract(c, b), np.subtract(a, b))
                hint = (n[0], abs(n[1]) + 1e-3, n[2])
                GIWA.poly([a, b, c, d], gcol, uvs, (outward[0] * 0.3 + hint[0] * 0, 1.0, outward[2] * 0.3))
        if soff and soffit_to > 0:
            # 처마 밑면 (서까래)
            r0 = rows[0]
            tw = t0 + (t1 - t0) * min(1, soffit_to / max(1e-3, (t1 - t0)))
            r1 = [P(-1 + 2 * i / ns, tw) for i in range(ns + 1)]
            for i in range(ns):
                a, b = r0[i], r0[i + 1]
                c, d = r1[i + 1], r1[i]
                q = [(a[0], a[1] - thick, a[2]), (b[0], b[1] - thick, b[2]), (c[0], c[1] - thick, c[2]), (d[0], d[1] - thick, d[2])]
                wl = math.dist((a[0], a[2]), (b[0], b[2])) / 4.0
                ATL.poly(q, under if not plain else lin(0xc8b49a), quad_uv(sreg, 0, wl), (0, -1, 0))
                # 막새 (처마 끝 세움면)
                f = [a, b, (b[0], b[1] - thick, b[2]), (a[0], a[1] - thick, a[2])]
                ATL.poly(f, C_WHITE, [uvr('tileend', 0, 1), uvr('tileend', wl, 1), uvr('tileend', wl, 0), uvr('tileend', 0, 0)], outward)

    for sg in (1, -1):  # 앞(+v), 뒤(-v) 긴 면
        out = F.d(0, sg)

        def PL(s, t, sg=sg):
            if tg > 0 and t <= tg:
                k = t / tg
                eu, ev = s * W / 2, sg * (D / 2 - bowL * (1 - s * s))
                tu, tv = s * xg, sg * zg
                u = eu + (tu - eu) * k; v = ev + (tv - ev) * k
            else:
                k = (t - tg) / (1 - tg) if tg < 1 else 1
                u = s * (xg if tg > 0 else W / 2); v = sg * zg * (1 - k) if tg > 0 else sg * (D / 2) * (1 - t)
            return F.p(u, Y(s, t), v)
        slope = math.hypot(D / 2, H)
        if kind == 'matbae':
            emit_face(PL, nsL, NT, 0, 1, out, W / 2 / 1.35, slope / 1.35)
        else:
            emit_face(PL, nsL, max(2, round(NT * tg)) if tg < 1 else NT, 0, tg, out, W / 2 / 1.35, slope * tg / 1.35)
            if tg < 1:
                emit_face(PL, max(2, round(nsL * xg / (W / 2))), max(2, NT - round(NT * tg)), tg, 1, out, xg / 1.35, slope * (1 - tg) / 1.35, soff=False)
    if kind != 'matbae':
        for sg in (1, -1):  # 좌우 합각/추녀 면
            out = F.d(sg, 0)

            def PS(s, t, sg=sg):
                k = t / tg
                eu, ev = sg * (W / 2 - bowS * (1 - s * s)), s * D / 2
                tu, tv = sg * xg, s * zg
                return F.p(eu + (tu - eu) * k, Y(s, t), ev + (tv - ev) * k)
            emit_face(PS, nsS, NT if tg >= 1 else max(2, round(NT * tg)), 0, tg, out, D / 2 / 1.35, math.hypot(W / 2 - xg, H * g_prof(tg)) / 1.35)
    # 합각벽 / 맞배 박공
    if kind in ('paljak', 'matbae'):
        for sg in (1, -1):
            gu = sg * (xg - gable_inset) if kind == 'paljak' else sg * (W / 2 - 0.55)
            t0 = tg
            steps = 4
            pts_l, pts_r = [], []
            for j in range(steps + 1):
                t = t0 + (1 - t0) * j / steps
                vz = zg * (1 - (t - t0) / (1 - t0)) if kind == 'paljak' else D / 2 * (1 - t)
                y = Y(1, t, False) - 0.15
                pts_l.append(F.p(gu, y, -vz)); pts_r.append(F.p(gu, y, vz))
            for j in range(steps):
                quad = [pts_l[j], pts_r[j], pts_r[j + 1], pts_l[j + 1]]
                gw = 2 * zg / 4.0 if kind == 'paljak' else D / 4.0
                vv = [(0, j / steps), (gw, j / steps), (gw, (j + 1) / steps), (0, (j + 1) / steps)]
                ATL.poly(quad, C_WHITE if not plain else lin(0xa98a68), [uvr('gable' if not plain else 'plainband', a, b) for a, b in vv], F.d(sg, 0))
    # 용마루
    hr = min(1.1, 0.35 + 0.025 * D)
    if ridge and kind != 'pyramid':
        ru = (xg if tg > 0 else W / 2) + 0.15
        wr = 0.30 + 0.01 * D
        box(F, -ru, ru, -wr, wr, yr - 0.25, yr + hr, C_RIDGE_W, topcol=C_RIDGE_T)
        for sg in ((1, -1) if japsang else ()):  # 취두: 기와색, 아래 넓고 위로 좁아지며 바깥으로 살짝 들린 2단
            th = 0.28 + 0.012 * D
            box(F, sg * ru - 0.28, sg * ru + 0.28, -wr, wr, yr + hr - 0.1, yr + hr + th, C_JAPSANG)
            box(F, sg * (ru + 0.06) - 0.17, sg * (ru + 0.06) + 0.17, -wr * 0.7, wr * 0.7, yr + hr + th, yr + hr + th * 1.7, C_JAPSANG)
    elif kind == 'pyramid':
        box(F, -0.35, 0.35, -0.35, 0.35, yr - 0.1, yr + 0.9, C_RIDGE_T)
    elif not ridge and kind != 'matbae':
        # 무량각: 둥근 마루 대신 낮은 회색 덮개
        ru = xg + 0.1
        box(F, -ru, ru, -0.4, 0.4, yr - 0.2, yr + 0.18, 0x6b7076)
    # 추녀마루 (+ 잡상)
    if kind in ('paljak', 'ujingak', 'pyramid'):
        for su in (1, -1):
            for sv in (1, -1):
                tt = tg if kind == 'paljak' else 1.0
                path = []
                nseg_h = 2 if japsang else 1
                for j in range(nseg_h + 1):
                    t = tt * j / nseg_h
                    k = t / tg if tg > 0 else 0
                    u = su * (W / 2 + (xg - W / 2) * k)
                    v = sv * (D / 2 + (zg - D / 2) * k)
                    path.append((u, Y(1, t), v))
                ridge_strip(F, path, 0.22, 0.32)
                if japsang:
                    for m in range(japsang):
                        k = (m + 1.3) / (japsang + 3) * 0.55
                        u, y, v = [path[0][q] + (path[-1][q] - path[0][q]) * k for q in range(3)]
                        if japsang == 11:  # 경회루: 꺾인 추녀마루 위에 몸통과 머리 실루엣
                            u, y, v = [path[0][q] + (path[1][q] - path[0][q]) * k * 2 for q in range(3)]
                            box(F, u - 0.14, u + 0.14, v - 0.14, v + 0.14, y + 0.2, y + 0.59, C_JAPSANG)
                            box(F, u - 0.11, u + 0.11, v - 0.11, v + 0.11, y + 0.59, y + 0.79, C_JAPSANG)
                        else:
                            box(F, u - 0.11, u + 0.11, v - 0.11, v + 0.11, y + 0.3, y + 0.62, C_JAPSANG, top=False)
        if kind == 'paljak':  # 내림마루 (합각 위 박공선)
            for su in (1, -1):
                for sv in (1, -1):
                    ng = 2 if japsang else 1
                    path = [(su * xg, Y(1, tg + (1 - tg) * j / ng, False), sv * zg * (1 - j / ng)) for j in range(ng + 1)]
                    ridge_strip(F, path, 0.2, 0.3)
    return xg, tg


def ridge_strip(F, path, hw, h):
    for j in range(len(path) - 1):
        (u0, y0, v0), (u1, y1, v1) = path[j], path[j + 1]
        du, dv = u1 - u0, v1 - v0
        L = math.hypot(du, dv) or 1
        nu, nv = -dv / L * hw, du / L * hw
        a0, a1 = F.p(u0 + nu, y0 + 0.05, v0 + nv), F.p(u1 + nu, y1 + 0.05, v1 + nv)
        b0, b1 = F.p(u0 - nu, y0 + 0.05, v0 - nv), F.p(u1 - nu, y1 + 0.05, v1 - nv)
        t0, t1 = F.p(u0, y0 + h, v0), F.p(u1, y1 + h, v1)
        ATL.poly([a0, a1, t1, t0], C_RIDGE_W, None, F.d(nu, nv))
        ATL.poly([b1, b0, t0, t1], C_RIDGE_W, None, F.d(-nu, -nv))


# ── 몸체 ──────────────────────────────────────────────────────────────────────
def bays_panels(F, us, vs, y0, y1, r, front, kind, plain):
    """둘레 기둥선 안쪽 벽, 문 (면마다 사각형 하나, u = 칸 수만큼 반복)."""
    if kind in ('pavilion', 'raised', 'corridor'): return
    inset = r * 0.4
    col = C_WHITE if not plain else 0xd9c8b0
    nb = len(us) - 1
    for sg in (1, -1):
        pv = (vs[-1] if sg > 0 else vs[0]) - sg * inset
        reg = 'doors' if kind == 'hall' or (kind == 'annex' and sg == front) else 'wall'
        spans = [(0, nb)]
        if kind == 'gate':
            reg = 'wall'
            m0 = nb // 2 if nb % 2 else nb // 2 - 1
            m1 = nb // 2 + 1
            spans = [(0, m0), (m1, nb)]
        for i0, i1 in spans:
            if i1 <= i0: continue
            ATL.poly([F.p(us[i0], y0, pv), F.p(us[i1], y0, pv), F.p(us[i1], y1, pv), F.p(us[i0], y1, pv)], col, quad_uv(reg, 0, i1 - i0), F.d(0, sg))
    for sg in (1, -1):
        pu = (us[-1] if sg > 0 else us[0]) - sg * inset
        ATL.poly([F.p(pu, y0, vs[0]), F.p(pu, y0, vs[-1]), F.p(pu, y1, vs[-1]), F.p(pu, y1, vs[0])], col, quad_uv('wall', 0, len(vs) - 1), F.d(sg, 0))


def band(F, us, vs, y0, y1, reg, out=0.12):
    """기둥 위 창방, 공포 띠 (면마다 사각형 하나, 칸마다 무늬 한 벌)."""
    u0, u1, v0, v1 = us[0] - out, us[-1] + out, vs[0] - out, vs[-1] + out
    nu, nv = len(us) - 1, len(vs) - 1
    for sg in (1, -1):
        vv = v1 if sg > 0 else v0
        ATL.poly([F.p(u0, y0, vv), F.p(u1, y0, vv), F.p(u1, y1, vv), F.p(u0, y1, vv)], C_WHITE, quad_uv(reg, 0, nu), F.d(0, sg))
        uu = u1 if sg > 0 else u0
        ATL.poly([F.p(uu, y0, v0), F.p(uu, y0, v1), F.p(uu, y1, v1), F.p(uu, y1, v0)], C_WHITE, quad_uv(reg, 0, max(1, nv)), F.d(sg, 0))
    ATL.poly([F.p(u0, y0, v0), F.p(u1, y0, v0), F.p(u1, y0, v1), F.p(u0, y0, v1)], lin(0x2f4f44), None, (0, -1, 0))


def railing(F, us, vs, y, plain, gap_front=None):
    col = C_RAIL if not plain else C_RAIL_PLAIN
    u0, u1, v0, v1 = us[0], us[-1], vs[0], vs[-1]
    edges = [((u0, v1), (u1, v1)), ((u1, v0), (u0, v0)), ((u1, v1), (u1, v0)), ((u0, v0), (u0, v1))]
    for (a, b) in edges:
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        n = max(1, round(L / 0.9))
        du, dv = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        for k in range(n + 1):
            pu, pv = a[0] + du * L * k / n, a[1] + dv * L * k / n
            box(F, pu - 0.05, pu + 0.05, pv - 0.05, pv + 0.05, y, y + 0.8, col, top=False)
        # 난간대
        for hh in (0.78, 0.3):
            pa, pb = (a[0], a[1]), (b[0], b[1])
            nu, nv = -dv * 0.06, du * 0.06
            ATL.poly([F.p(pa[0] + nu, y + hh, pa[1] + nv), F.p(pb[0] + nu, y + hh, pb[1] + nv), F.p(pb[0] + nu, y + hh + 0.1, pb[1] + nv), F.p(pa[0] + nu, y + hh + 0.1, pa[1] + nv)], col, None, F.d(nu, nv))
            ATL.poly([F.p(pa[0] - nu, y + hh, pa[1] - nv), F.p(pb[0] - nu, y + hh, pb[1] - nv), F.p(pb[0] - nu, y + hh + 0.1, pb[1] - nv), F.p(pa[0] - nu, y + hh + 0.1, pa[1] - nv)], col, None, F.d(-nu, -nv))


def stone_rail(F, u0, u1, v0, v1, y, skip_front=None):
    """월대 돌난간 (동자주 + 난간석)."""
    for (a, b, n) in (((u0, v1), (u1, v1), (0, 1)), ((u1, v0), (u0, v0), (0, -1)), ((u1, v1), (u1, v0), (1, 0)), ((u0, v0), (u0, v1), (-1, 0))):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        k = max(1, round(L / 3.0))
        du, dv = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        for i in range(k + 1):
            pu, pv = a[0] + du * L * i / k, a[1] + dv * L * i / k
            if skip_front is not None and n == (0, skip_front) and abs(pu) < 3.2: continue
            box(F, pu - 0.13, pu + 0.13, pv - 0.13, pv + 0.13, y, y + 0.95, 0xd6cfc2)
        for i in range(k):
            pu0, pv0 = a[0] + du * L * i / k, a[1] + dv * L * i / k
            pu1, pv1 = a[0] + du * L * (i + 1) / k, a[1] + dv * L * (i + 1) / k
            if skip_front is not None and n == (0, skip_front) and min(abs(pu0), abs(pu1)) < 3.2: continue
            uu0, uu1 = sorted((pu0, pu1)); vv0, vv1 = sorted((pv0, pv1))
            box(F, uu0 - 0.05 * abs(dv), uu1 + 0.05 * abs(dv), vv0 - 0.05 * abs(du) - 0.06, vv1 + 0.05 * abs(du) + 0.06, y + 0.55, y + 0.7, 0xdcd5c8) if abs(du) > 0.5 else \
                box(F, uu0 - 0.06, uu1 + 0.06, vv0, vv1, y + 0.55, y + 0.7, 0xdcd5c8)


def add_coll(F, u0, u1, v0, v1, top):
    COLL.append({'pts': [list(map(lambda q: round(q, 2), (F.p(u, 0, v)[0], F.p(u, 0, v)[2]))) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))], 'h': round(top, 2)})


def glow_strip(F, u0, u1, v, y):
    GLOW.poly([F.p(u0, y, v), F.p(u1, y, v), F.p(u1, y + 0.16, v), F.p(u0, y + 0.16, v)], lin(C_GLOW), None, F.d(0, 1 if v > 0 else -1))


def building(b, r, idx_total):
    name = b['name']
    kind = b['kind']
    W, D = r['w'], r['d']
    F = Frame(r['x'], r['z'], r['a'])
    front = r.get('f', 1)
    plain = b['plain']
    slender = min(W, D) < 7.2 and max(W, D) >= 2.4 * min(W, D)
    if kind in ('hall', 'annex') and slender and not b['woldae']: kind = 'corridor'
    if kind == 'corridor' and not slender and min(W, D) >= 7.2: kind = 'annex'
    if kind == 'pavilion' and len(b['rects']) > 1: kind = 'pavilion'
    gmin, gmax = b['g0'], b['g1']
    major = b['woldae'] > 0 or b['double'] or (kind == 'hall' and W * D > 260) or kind == 'raised'
    # 처마 내밀기와 기둥 칸
    if kind == 'corridor':
        e = min(1.1, 0.17 * D)
    elif kind in ('pavilion', 'hex'):
        e = min(2.0, max(0.8, 0.2 * min(W, D)))
    else:
        e = min(2.6, max(0.9, 0.15 * D))
    Wc, Dc = max(1.5, W - 2 * e), max(1.2, D - 2 * e)
    # 기단, 월대
    hs = 0.45 if kind == 'corridor' else min(1.1, max(0.55, 0.035 * D + 0.4))
    floor = gmax + hs
    ws, ds = Wc / 2 + 0.9, Dc / 2 + 0.9
    if b['woldae']:
        wt = b['woldae']
        for k in range(wt, 0, -1):
            ext = 2.4 * k + 1.0
            fu0, fu1 = -ws - ext * 0.6, ws + ext * 0.6
            fv0, fv1 = (-ds - ext * 0.5, ds + ext * 2.2) if front > 0 else (-ds - ext * 2.2, ds + ext * 0.5)
            ytop = gmax + 1.05 * (wt - k + 1)
            box(F, fu0, fu1, fv0, fv1, gmin - 0.6, ytop, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP)
            if wt >= 2 or k == 1:
                stone_rail(F, fu0 + 0.2, fu1 - 0.2, fv0 + 0.2, fv1 - 0.2, ytop, skip_front=front)
            sv = fv1 if front > 0 else fv0
            for s in range(3):  # 계단
                d0 = sv + front * (s * 0.35)
                box(F, -2.8, 2.8, min(d0, d0 + front * 0.35), max(d0, d0 + front * 0.35), gmin - 0.4, ytop - (s + 1) * (ytop - gmin) / 4, C_STONE_D, 'ashlar', tile=4.0)
            add_coll(F, fu0, fu1, fv0, fv1, ytop)
        floor = gmax + 1.05 * wt + hs
    fort = b.get('fort', 0)
    if fort:
        # 도성 문루 석축 (홍예 통로 하나, 위에 여장): 성곽 방향 u, 통로 방향 v
        bu, bv = W / 2 + 4.5, D / 2 + 1.7
        ytop = gmax + fort
        ow = min(2.3, W * 0.18)
        oh = gmin + min(fort - 0.9, ow + 2.6)
        yb = gmin - 3.0
        box(F, -bu, -ow, -bv, bv, yb, ytop, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP)
        box(F, ow, bu, -bv, bv, yb, ytop, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP)
        box(F, -ow, ow, -bv, bv, oh, ytop, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP, bottom=True)
        # 홍예 반원 머리: 통로 위를 얇은 조각으로 채워 반지름 ow 반원 (홍예 기석 띠는 어두운 돌)
        nsl = 10
        for i in range(nsl):
            u0, u1 = -ow + 2 * ow * i / nsl, -ow + 2 * ow * (i + 1) / nsl
            uc = (u0 + u1) / 2
            yb0 = oh - ow + math.sqrt(max(0.0, ow * ow - uc * uc))
            box(F, u0, u1, -bv, bv, yb0, oh, C_STONE, 'ashlar', tile=4.0, bottom=True, top=False, sides=(1, 1, 0, 0))
            yr = yb0 + 0.45
            for vv in (-bv - 0.04, bv - 0.01):
                box(F, u0, u1, vv, vv + 0.05, yb0, min(oh, yr), C_STONE_D, 'ashlar', tile=4.0, top=False)
        FAR.append(('b', r['x'], gmin - 0.5, r['z'], 2 * bu, ytop + 1.1 - gmin + 0.5, 2 * bv, -r['a']))
        add_coll(F, -bu, -ow, -bv, bv, ytop)
        add_coll(F, ow, bu, -bv, bv, ytop)
        # 여장 (석축 위 낮은 담): 네 변, 문루 바로 앞뒤는 비운다
        pt, ph = 0.6, 1.1
        for v0, v1 in ((-bv, -bv + pt), (bv - pt, bv)):
            box(F, -bu, -W / 2 - 0.4, v0, v1, ytop, ytop + ph, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP)
            box(F, W / 2 + 0.4, bu, v0, v1, ytop, ytop + ph, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP)
        for u0, u1 in ((-bu, -bu + pt), (bu - pt, bu)):
            box(F, u0, u1, -bv, bv, ytop, ytop + ph, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP)
        floor = ytop + 0.35
        box(F, -ws, ws, -ds, ds, ytop - 0.1, floor, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP)
    else:
        drop = floor - gmin
        if drop > 1.8 and kind != 'corridor':
            # 비탈: 높은 석축 한 덩어리 대신 계단식 축대 여러 단 (아랫단일수록 넓게, 단 높이 1.2 m 안팎)
            nt = min(4, math.ceil(drop / 1.25))
            for k in range(nt):
                m = (nt - 1 - k) * 0.7
                y1 = floor if k == nt - 1 else gmin + drop * (k + 1) / nt
                box(F, -ws - m, ws + m, -ds - m, ds + m, gmin - 0.6, y1, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP)
        else:
            box(F, -ws, ws, -ds, ds, gmin - 0.6, floor, C_STONE, 'ashlar', tile=4.0, topcol=C_STONE_TOP)
    if kind not in ('corridor',) and not fort:
        sv = ds if front > 0 else -ds
        nst = max(2, round((floor - gmin) / 0.22))
        sw = min(2.6, Wc / 6 + 0.8)
        nst = min(nst, 4)
        for s in range(nst):
            d0 = sv + front * s * 0.34
            box(F, -sw, sw, min(d0, d0 + front * 0.34), max(d0, d0 + front * 0.34), gmin - 0.3, floor - (s + 1) * (floor - gmin) / (nst + 0.5), C_STONE_D, 'ashlar', tile=4.0, sides=(1, 1, 1, 1) if s == 0 else ((1, 0, 1, 1) if front > 0 else (0, 1, 1, 1)))
    # 기둥
    colc = C_COLUMN if not plain else C_COLUMN_PLAIN
    base_frame = F
    if kind == 'raised':
        # 경회루: 돌기둥 위 누마루 (바깥 네모 기둥 + 안쪽 둥근 기둥)
        # Overture 윤곽에는 남북으로 긴 석축도 포함된다. 석축/동쪽 계단은
        # 원래대로 두고 누각만 동서 장축으로 정렬. 7×5칸 및 48주, 3단 마루는
        # 국가유산포털 ‘경복궁 경회루’ 기준. 개별 부재 치수는 비례 추정.
        F = Frame(r['x'], r['z'], r['a'] + math.pi / 2)
        front = 1
        Wc, Dc = D - 3.6, (D - 3.6) * 5 / 7
        W, D = Wc + 2 * e, Dc + 2 * e
        us, vs = grid_columns(Wc, Dc, Wc / 7, Dc / 5)
        ytop = floor + b['raise']
        for u in us:
            for v in vs:
                if u in (us[0], us[-1]) or v in (vs[0], vs[-1]):
                    box(F, u - 0.42, u + 0.42, v - 0.42, v + 0.42, floor, ytop, 0xd2cbbd, top=False)
                else:
                    column(F, u, v, floor, ytop, 0.46, 0xd2cbbd, 10)
        # 기둥머리를 잇는 가로, 세로 보와 단청을 두른 마루 끝.
        for v in vs:
            box(F, us[0] - 0.6, us[-1] + 0.6, v - 0.21, v + 0.21, ytop - 0.32, ytop, 0x654331, bottom=True, top=False)
        for u in us:
            box(F, u - 0.18, u + 0.18, vs[0] - 0.6, vs[-1] + 0.6, ytop - 0.27, ytop, 0x764c32, bottom=True, top=False)
        floor = ytop + 0.55
        for i in range(3):
            y = floor + i * 0.21
            edge = 0.6 if i == 0 else 0
            box(F, us[i] - edge, -us[i] + edge, vs[i] - edge, -vs[i] + edge,
                ytop if i == 0 else y - 0.21, y, C_WHITE if i == 0 else C_FLOOR,
                'band' if i == 0 else 'white', tile=4.6, topreg='floorwood', topcol=C_WHITE, bottom=i == 0)
        railing(F, [us[0] - 0.5, us[-1] + 0.5], [vs[0] - 0.5, vs[-1] + 0.5], floor, plain)
    r_col = 0.2 if kind == 'corridor' else min(0.38, 0.16 + 0.012 * Dc)
    bay_u = 3.8 if kind == 'corridor' else (3.6 if kind != 'gate' else Wc / 3)
    bay_v = Dc if kind == 'corridor' else 3.3
    if name == '근정전':
        bay_u, bay_v = Wc / 5, Dc / 5
    if kind != 'raised':
        us, vs = grid_columns(Wc, Dc, bay_u, bay_v)
    if kind == 'gate':
        nb = 3 if Wc < 14 else 5
        us = [-Wc / 2 + Wc * i / nb for i in range(nb + 1)]
        vs = [-Dc / 2, 0, Dc / 2] if Dc > 4.5 else [-Dc / 2, Dc / 2]
    hc = 2.6 if kind == 'corridor' else min(5.6, max(3.0, 0.24 * Dc + 2.0))
    if kind in ('pavilion', 'hex', 'raised'): hc = min(3.8, max(2.8, 0.2 * Dc + 2.2))
    if kind == 'pavilion' and not b['raise']:
        floor += 0.0
    y_band0 = floor + hc
    bandh = 0.5 if kind in ('corridor', 'annex') or plain else min(1.5, 0.45 + 0.07 * Dc)
    y_band1 = y_band0 + bandh
    perim = [(u, v) for u in us for v in vs if u in (us[0], us[-1]) or v in (vs[0], vs[-1])]
    if kind == 'raised':
        # 누마루 안쪽에도 아래 석주와 같은 축으로 목주를 세운다.
        for u in us[1:-1]:
            for v in vs[1:-1]:
                column(F, u, v, floor, y_band0, 0.32, colc)
        box(F, us[0], us[-1], vs[0], vs[-1], y_band0 - 0.03, y_band0, 0x345b4b, top=False, bottom=True)
    if kind == 'corridor':  # 단랑: 마당 쪽 기둥열 + 바깥 쪽 벽
        bv = vs[0] if front > 0 else vs[-1]
        perim = [(u, v) for (u, v) in perim if v != bv or u in (us[0], us[-1])]
    elif kind in ('hall', 'annex') and not major:  # 뒷면, 옆면은 벽 (기둥은 벽 무늬), 정면 기둥열 + 모서리만
        fv = vs[-1] if front > 0 else vs[0]
        perim = [(u, v) for (u, v) in perim if v == fv or (u in (us[0], us[-1]) and v in (vs[0], vs[-1]))]
    nseg = 8 if major else 6
    for (u, v) in perim:
        if major:
            box(F, u - r_col - 0.12, u + r_col + 0.12, v - r_col - 0.12, v + r_col + 0.12, floor - 0.05, floor + 0.12, C_BASE, top=True)
        column(F, u, v, floor + (0.12 if major else 0), y_band0 + 0.05, r_col, colc, nseg)
    if kind == 'corridor':
        # 바깥 벽 (칸마다 회벽 + 인방, 양면)
        for sg in (1, -1):
            pv = bv + sg * 0.14
            pts = [F.p(us[0], floor - 0.05, pv), F.p(us[-1], floor - 0.05, pv), F.p(us[-1], y_band0, pv), F.p(us[0], y_band0, pv)]
            ATL.poly(pts, C_WHITE if not plain else 0xd9c8b0, quad_uv('wall', 0, len(us) - 1), F.d(0, sg))
    bays_panels(F, us, vs, floor, y_band0, r_col, front, kind, plain)
    if kind in ('pavilion',) and not b['raise']:
        box(F, us[0] - 0.3, us[-1] + 0.3, vs[0] - 0.3, vs[-1] + 0.3, floor, floor + 0.45, C_FLOOR, 'white', topreg='floorwood', topcol=C_WHITE)
        railing(F, us, vs, floor + 0.45, plain)
    breg = 'plainband' if plain else ('gongpo' if major and kind != 'corridor' else 'band')
    band(F, us, vs, y_band0, y_band1, breg)
    # 지붕
    if kind == 'corridor':
        rk = 'matbae'
    elif kind == 'gate':
        rk = 'ujingak' if b['ujingak'] else ('matbae' if Wc < 9 and not b['double'] else 'paljak')
    elif kind == 'pavilion' and max(W, D) < 1.25 * min(W, D):
        rk = 'pyramid'
    elif kind == 'annex':
        rk = 'matbae' if W > 1.4 * D else 'paljak'
    else:
        rk = 'paljak'
    tint = C_GIWA_BLUE if b['blue'] else C_GIWA
    jap = 4 if (major and not plain) else (3 if kind == 'gate' and not plain else 0)
    if kind == 'raised':
        jap = 11
    top = y_band1
    y_glow = y_band0
    rw, rd = W, D
    if b['double'] and kind in ('hall', 'gate'):
        # 아래 차양 지붕
        inset = max(1.6, 0.17 * Dc)
        Wu, Du = Wc - 2 * inset, Dc - 2 * inset
        y_pent = y_band1 + 0.35 - e * 0.35
        y_pent_top = y_pent + (e + inset) * 0.55
        lift = min(1.2, 0.04 * W)
        # 차양: 바깥 처마 → 위층 벽선
        pent_skirt(F, W, D, Wu, Du, y_pent, y_pent_top, lift, plain)
        # 위층
        us2, vs2 = grid_columns(Wu, Du, Wu / 5, Du / 5) if name == '근정전' else grid_columns(Wu, Du, 3.6, 3.3)
        hc2 = max(2.4, hc * 0.62)
        f2 = y_pent_top - 0.2
        for (u, v) in [(u, v) for u in us2 for v in vs2 if u in (us2[0], us2[-1]) or v in (vs2[0], vs2[-1])]:
            column(F, u, v, f2 - 0.3, f2 + hc2, r_col * 0.85, colc, 6)
        for sg in (1, -1):
            for i in range(len(us2) - 1):
                pv = sg * (Du / 2 - 0.12)
                if i == 0:
                    ATL.poly([F.p(us2[0], f2 - 0.3, pv), F.p(us2[-1], f2 - 0.3, pv), F.p(us2[-1], f2 + hc2, pv), F.p(us2[0], f2 + hc2, pv)], C_WHITE,
                             quad_uv('doors', 0, len(us2) - 1), F.d(0, sg))
            for j in range(len(vs2) - 1):
                pu = sg * (Wu / 2 - 0.12)
                if j == 0:
                    ATL.poly([F.p(pu, f2 - 0.3, vs2[0]), F.p(pu, f2 - 0.3, vs2[-1]), F.p(pu, f2 + hc2, vs2[-1]), F.p(pu, f2 + hc2, vs2[0])], C_WHITE,
                             quad_uv('wall', 0, len(vs2) - 1), F.d(sg, 0))
        y2b0 = f2 + hc2
        y2b1 = y2b0 + bandh * 0.9
        y_glow = y2b0
        band(F, us2, vs2, y2b0, y2b1, breg)
        top = y2b1
        e2 = min(2.4, max(1.2, 0.18 * Du + 0.6))
        rw, rd = Wu + 2 * e2, Du + 2 * e2
        if kind == 'hall':
            glow_strip(F, -Wc / 2, Wc / 2, front * (Dc / 2 + 0.25), y_band1 - 0.15)
    ye = top + 0.35 - min(rd, D) * 0.16 * 0.42 - 0.2
    yr = ye + (0.44 if kind != 'corridor' else 0.42) * rd
    # 경회루의 깊은 팔작지붕에서 공포 띠가 기와 위로 삐져나오지 않게
    # 중앙 처마만 올리고 용마루 높이는 보존한다.
    if kind == 'raised':
        ye = top - 0.5
    if rk == 'pyramid': yr = ye + 0.55 * rd
    soff = min(0.45, (min(e, 2.2) + 0.4) / (rd / 2))
    roof(F, rw, rd, ye, yr, rk, tint=tint, ridge=not b['noRidge'], soffit_to=soff, japsang=jap, plain=plain)
    if major:
        glow_strip(F, -Wc / 2, Wc / 2, front * (Dc / 2 + 0.25), y_glow + 0.05)
    # 충돌
    if kind == 'gate':
        mid_w = (us[1] - us[0]) * (1 if len(us) <= 4 else 1) / 2
        add_coll(F, -ws, -mid_w, -ds, ds, yr)
        add_coll(F, mid_w, ws, -ds, ds, yr)
    else:
        add_coll(base_frame, -ws, ws, -ds, ds, yr)
    if (major or W * D > 150) and kind != 'corridor':
        far_angle = -r['a'] - (math.pi / 2 if kind == 'raised' else 0)
        FAR.append(('b', r['x'], gmin, r['z'], Wc, top - gmin, Dc, far_angle))
        FAR.append(('f', r['x'], ye, r['z'], W / 2 * 1.4142, D / 2 * 1.4142, (xg_of(rk, W, D)) * 1.4142 + 0.3, 0.6, yr - ye, far_angle))
    return yr


def xg_of(kind, W, D):
    return {'paljak': max(0.8, W / 2 - D * 0.5 * 0.62), 'ujingak': max(0.4, W / 2 - D / 2 * 0.9), 'pyramid': 0.2}.get(kind, W / 2)


def pent_skirt(F, W, D, Wu, Du, y0, y1, lift, plain):
    gcol = lin(C_GIWA)
    ns_l, ns_s, nt = 8, 6, 3

    def ring(s, side, t):
        # side 0:+v,1:-v,2:+u,3:-u ; s in [-1,1]
        if side in (0, 1):
            sg = 1 if side == 0 else -1
            eu, ev = s * W / 2, sg * (D / 2 - 0.02 * W * (1 - s * s))
            iu, iv = s * Wu / 2, sg * Du / 2
        else:
            sg = 1 if side == 2 else -1
            eu, ev = sg * (W / 2 - 0.02 * D * (1 - s * s)), s * D / 2
            iu, iv = sg * Wu / 2, s * Du / 2
        y = y0 + (y1 - y0) * g_prof(t) + lift * abs(s) ** 2.6 * (1 - t) ** 2
        return F.p(eu + (iu - eu) * t, y, ev + (iv - ev) * t)
    for side in range(4):
        ns = ns_l if side < 2 else ns_s
        out = F.d(0, 1) if side == 0 else F.d(0, -1) if side == 1 else F.d(1, 0) if side == 2 else F.d(-1, 0)
        for j in range(nt):
            for i in range(ns):
                sa, sb = -1 + 2 * i / ns, -1 + 2 * (i + 1) / ns
                ta, tb = j / nt, (j + 1) / nt
                q = [ring(sa, side, ta), ring(sb, side, ta), ring(sb, side, tb), ring(sa, side, tb)]
                GIWA.poly(q, gcol, [(sa * 3, ta * 2), (sb * 3, ta * 2), (sb * 3, tb * 2), (sa * 3, tb * 2)], (out[0] * 0.3, 1, out[2] * 0.3))
            if True:
                a, b = ring(sa if False else -1 + 2 * 0 / ns, side, 0), None
        for i in range(ns):
            sa, sb = -1 + 2 * i / ns, -1 + 2 * (i + 1) / ns
            a, b = ring(sa, side, 0), ring(sb, side, 0)
            c, d = ring(sb, side, 0.45), ring(sa, side, 0.45)
            q = [(p[0], p[1] - 0.3, p[2]) for p in (a, b, c, d)]
            wl = math.dist((a[0], a[2]), (b[0], b[2])) / 4.0
            ATL.poly(q, C_WHITE if not plain else 0xc8b49a, quad_uv('rafter', 0, wl), (0, -1, 0))
            ATL.poly([a, b, (b[0], b[1] - 0.3, b[2]), (a[0], a[1] - 0.3, a[2])], C_WHITE, [uvr('tileend', 0, 1), uvr('tileend', wl, 1), uvr('tileend', wl, 0), uvr('tileend', 0, 0)], out)
    # 차양 위 마루 (흰 띠)
    for side, (pa, pb) in enumerate((((-Wu / 2, Du / 2), (Wu / 2, Du / 2)), ((Wu / 2, -Du / 2), (-Wu / 2, -Du / 2)), ((Wu / 2, Du / 2), (Wu / 2, -Du / 2)), ((-Wu / 2, -Du / 2), (-Wu / 2, Du / 2)))):
        ridge_strip(F, [(pa[0], y1, pa[1]), (pb[0], y1, pb[1])], 0.22, 0.4)


def hex_pavilion(b):
    """향원정, 존덕정 등 다각 정자 (모임지붕, 중층 가능)."""
    pts = b['poly']
    cx = sum(p[0] for p in pts) / len(pts)
    cz = sum(p[1] for p in pts) / len(pts)
    R = max(math.hypot(p[0] - cx, p[1] - cz) for p in pts)
    n = b['hex']
    F = Frame(cx, cz, 0)
    gmin, gmax = b['g0'], b['g1']
    floor = gmax + 0.8
    Rs = R * 0.72
    poly_n = lambda rr: [(rr * math.cos(2 * math.pi * i / n + math.pi / n), rr * math.sin(2 * math.pi * i / n + math.pi / n)) for i in range(n)]
    base = poly_n(Rs + 0.4)
    for i in range(n):
        a, c = base[i], base[(i + 1) % n]
        ATL.poly([F.p(a[0], gmin - 0.5, a[1]), F.p(c[0], gmin - 0.5, c[1]), F.p(c[0], floor, c[1]), F.p(a[0], floor, a[1])], C_STONE,
                 [uvr('ashlar', 0, 0), uvr('ashlar', 1, 0), uvr('ashlar', 1, 1), uvr('ashlar', 0, 1)], ((a[0] + c[0]) / 2, 0, (a[1] + c[1]) / 2))
    ATL.poly([F.p(p[0], floor, p[1]) for p in base], C_STONE_TOP, None, (0, 1, 0))
    colc = C_COLUMN_PLAIN if b['plain'] else C_COLUMN
    cols = poly_n(Rs - 0.5)
    hc = 3.0
    y = floor
    for story in range(2 if b['double'] else 1):
        rr = Rs - 0.5 - story * 0.25
        cs = poly_n(rr)
        for (u, v) in cs:
            column(F, u, v, y, y + hc, 0.2, colc)
        # 난간
        for i in range(n):
            a, c = cs[i], cs[(i + 1) % n]
            for hh in (0.75,):
                ATL.poly([F.p(a[0], y + hh, a[1]), F.p(c[0], y + hh, c[1]), F.p(c[0], y + hh + 0.1, c[1]), F.p(a[0], y + hh + 0.1, a[1])], C_RAIL, None, ((a[0] + c[0]), 0, (a[1] + c[1])))
            mu, mv = (a[0] + c[0]) / 2, (a[1] + c[1]) / 2
            ATL.poly([F.p(a[0], y + hc - 0.6, a[1]), F.p(c[0], y + hc - 0.6, c[1]), F.p(c[0], y + hc, c[1]), F.p(a[0], y + hc, a[1])], C_WHITE,
                     [uvr('band' if not b['plain'] else 'plainband', 0, 0), uvr('band' if not b['plain'] else 'plainband', 1, 0), uvr('band' if not b['plain'] else 'plainband', 1, 1), uvr('band' if not b['plain'] else 'plainband', 0, 1)], (mu, 0, mv))
        ATL.poly([F.p(p[0], y + 0.02, p[1]) for p in cs], lin(C_FLOOR), None, (0, 1, 0))
        y += hc
        # 지붕 (아래층은 차양, 위층은 모임)
        Re = rr + 1.3
        last = story == (1 if b['double'] else 0)
        ytop = y + (Re * 0.95 if last else 0.9)
        er = poly_n(Re)
        tr = poly_n(0.35 if last else rr - 0.35)
        for i in range(n):
            a, c = er[i], er[(i + 1) % n]
            ta, tc = tr[i], tr[(i + 1) % n]
            ye = y - 0.1
            for j in range(3):
                k0, k1 = j / 3, (j + 1) / 3
                p = lambda e, t, k: F.p(e[0] + (t[0] - e[0]) * k, ye + (ytop - ye) * g_prof(k) + (0.45 * (1 - k) ** 2 if True else 0), e[1] + (t[1] - e[1]) * k)
                GIWA.poly([p(a, ta, k0), p(c, tc, k0), p(c, tc, k1), p(a, ta, k1)], lin(C_GIWA), [(0, k0 * 2), (1.5, k0 * 2), (1.5, k1 * 2), (0, k1 * 2)], ((a[0] + c[0]), 1, (a[1] + c[1])))
            q = [F.p(a[0], ye + 0.45, a[1]), F.p(c[0], ye + 0.45, c[1]), F.p(c[0], ye + 0.15, c[1]), F.p(a[0], ye + 0.15, a[1])]
            ATL.poly(q, C_WHITE, [uvr('tileend', 0, 1), uvr('tileend', 1, 1), uvr('tileend', 1, 0), uvr('tileend', 0, 0)], ((a[0] + c[0]), 0, (a[1] + c[1])))
            ridge_strip(F, [(a[0], ye + 0.45, a[1]), (ta[0], ytop, ta[1])], 0.15, 0.25)
        if last:
            box(F, -0.25, 0.25, -0.25, 0.25, ytop - 0.1, ytop + 1.0, C_RIDGE_T)
        y = ytop - 0.2
    COLL.append({'pts': [[round(F.p(p[0], 0, p[1])[0], 2), round(F.p(p[0], 0, p[1])[2], 2)] for p in base], 'h': round(y + 1, 2)})
    FAR.append(('f', cx, gmin, cz, Rs, Rs, Rs, Rs, floor + hc - gmin, 0.0))
    return y


def simplify3(pts, tol):
    """더글러스 포커 (평면 + 높이), 담장 정점 수 축소."""
    if len(pts) < 3: return pts
    a, b = np.array(pts[0], float), np.array(pts[-1], float)
    ab = b - a
    L2 = float(np.dot(ab, ab)) or 1e-9
    best, bi = -1, -1
    for i in range(1, len(pts) - 1):
        p = np.array(pts[i], float)
        t = max(0, min(1, float(np.dot(p - a, ab)) / L2))
        d = float(np.linalg.norm(p - (a + ab * t)))
        if d > best: best, bi = d, i
    if best <= tol and math.hypot(ab[0], ab[1]) < 40: return [pts[0], pts[-1]]
    if best <= tol: bi = len(pts) // 2
    return simplify3(pts[:bi + 1], tol)[:-1] + simplify3(pts[bi:], tol)


def features(data):
    """제단(altar)과 홍살문(hongsal). 사직단처럼 건물 아닌 시설."""
    top = 0
    ga = max([f.get('g', 0) for f in data.get('features', []) if f['t'] == 'altar'] or [0])
    for f in data.get('features', []):
        F = Frame(f['x'], f['z'], f['a'])
        g = ga if f['t'] == 'altar' else f.get('g', 0)
        if f['t'] == 'altar':
            hs, h = f['s'] / 2, f['h']
            box(F, -hs, hs, -hs, hs, g - 0.6, g + h, C_STONE, 'ashlar', tile=3.0, topcol=lin(0xb59b6a))
            for k in range(3):  # 사방 3단 돌계단 (폭 2.4 m)
                y1 = g + h * (k + 1) / 4
                o = hs + 0.35 * (3 - k)
                for su, sv in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                    if sv: box(F, -1.2, 1.2, *sorted((sv * hs, sv * o)), g - 0.3, y1, C_STONE_D)
                    else: box(F, *sorted((su * hs, su * o)), -1.2, 1.2, g - 0.3, y1, C_STONE_D)
            add_coll(F, -hs, hs, -hs, hs, g + h)
            FAR.append(('b', f['x'], g, f['z'], f['s'], h, f['s'], -f['a']))
            top = max(top, g + h)
        elif f['t'] == 'mound':  # 왕릉 봉분: 잔디 반구 + 병풍석 띠 + 난간석 (위치, 크기 추정)
            R, Hm = f['r'], f['h']
            nseg, nring = 20, 5
            gr = lin(0x6f8a3c)
            ring = lambda k: [(R * math.cos(math.pi / 2 * k / nring) * math.cos(2 * math.pi * j / nseg), g + 1.0 + Hm * math.sin(math.pi / 2 * k / nring), R * math.cos(math.pi / 2 * k / nring) * math.sin(2 * math.pi * j / nseg)) for j in range(nseg)]
            rings = [ring(k) for k in range(nring + 1)]
            for k in range(nring):
                for j in range(nseg):
                    q = [rings[k][j], rings[k][(j + 1) % nseg], rings[k + 1][(j + 1) % nseg], rings[k + 1][j]]
                    q = [F.p(p[0], p[1], p[2]) for p in q]
                    mid = (sum(p[0] for p in q) / 4 - f['x'], 0.6, sum(p[2] for p in q) / 4 - f['z'])
                    ATL.poly(q, gr, None, mid, smooth=True)
            for j in range(nseg):  # 병풍석 (봉분 아래 1 m 돌 띠)
                a0, a1 = 2 * math.pi * j / nseg, 2 * math.pi * (j + 1) / nseg
                p0, p1 = (R * math.cos(a0), R * math.sin(a0)), (R * math.cos(a1), R * math.sin(a1))
                ATL.poly([F.p(p0[0], g - 0.6, p0[1]), F.p(p1[0], g - 0.6, p1[1]), F.p(p1[0], g + 1.0, p1[1]), F.p(p0[0], g + 1.0, p0[1])], C_STONE,
                         quad_uv('ashlar', 0, 2 * math.pi * R / nseg / 4.0), F.d(math.cos((a0 + a1) / 2), math.sin((a0 + a1) / 2)))
            for j in range(12):  # 난간석 기둥 (반지름 R + 2)
                a = 2 * math.pi * j / 12
                u, v = (R + 2) * math.cos(a), (R + 2) * math.sin(a)
                box(F, u - 0.15, u + 0.15, v - 0.15, v + 0.15, g - 0.3, g + 1.1, C_STONE_TOP)
            for sv in (1, -1):  # 문인석, 무인석 (앞쪽 좌우, 사각 기둥으로 단순화)
                for du in (5.0, 8.0):
                    box(F, -R - du - 0.35, -R - du + 0.35, sv * 4.5 - 0.3, sv * 4.5 + 0.3, g - 0.3, g + 2.4, C_STONE_D)
            add_coll(F, -R, R, -R, R, g + 1.0 + Hm * 0.7)
            FAR.append(('b', f['x'], g, f['z'], 2 * R, Hm + 1.0, 2 * R, -f['a']))
            top = max(top, g + 1 + Hm)
        elif f['t'] == 'hongsal':
            hw, H = f['w'] / 2, f['h']
            for su in (1, -1):
                column(F, su * hw, 0, g - 0.3, g + H, 0.17, C_COLUMN, n=8)
                box(F, su * hw - 0.3, su * hw + 0.3, -0.3, 0.3, g - 0.3, g + 0.35, C_BASE)  # 받침돌
                add_coll(F, su * hw - 0.2, su * hw + 0.2, -0.2, 0.2, g + H)
            yb = g + H - 1.55
            box(F, -hw - 0.35, hw + 0.35, -0.12, 0.12, yb, yb + 0.26, C_COLUMN)
            box(F, -hw, hw, -0.1, 0.1, yb + 0.95, yb + 1.12, C_COLUMN)
            n = 11
            for k in range(n):  # 붉은 살
                u = -hw + 0.3 + (2 * hw - 0.6) * k / (n - 1)
                box(F, u - 0.035, u + 0.035, -0.035, 0.035, yb + 0.26, yb + 1.45 + (0.12 if k % 2 == 0 else 0), C_COLUMN, top=False)
            # 가운데 태극 판 (빨강, 파랑 반원 대신 두 색 판)
            box(F, -0.3, 0, -0.13, 0.13, yb + 0.35, yb + 0.85, lin(0xb8302a))
            box(F, 0, 0.3, -0.13, 0.13, yb + 0.35, yb + 0.85, BLUE_V)
            top = max(top, g + H)
    return top


def walls(data):
    for wl in data['walls']:
        city = wl['cls'] == 'city_wall'
        H = 4.2 if city else (data.get('wallH') or 2.9)
        T = 1.1 if city else 0.6
        ST = 1.5 if city else min(0.9, H * 0.35)
        CW = T / 2 + (0.45 if city else 0.32)
        pts = simplify3(wl['pts'], 0.45)
        # 직선 구간 병합 (충돌용)
        seg_start = 0
        for i in range(len(pts) - 1):
            (x0, z0, g0), (x1, z1, g1) = pts[i], pts[i + 1]
            L = math.hypot(x1 - x0, z1 - z0)
            if L < 0.3: continue
            a = math.atan2(z1 - z0, x1 - x0)
            F = Frame((x0 + x1) / 2, (z0 + z1) / 2, a)
            hl = L / 2 + T * 0.25
            # 지형 따라 기울어진 벽: 양끝 높이 다름 → 사각형 4점 직접
            def wp(u, y_rel, v):
                g = g0 + (g1 - g0) * (u + hl) / (2 * hl)
                return F.p(u, g + y_rel, v)
            for sg in (1, -1):
                v = sg * T / 2
                ATL.poly([wp(-hl, -0.6, v), wp(hl, -0.6, v), wp(hl, ST, v), wp(-hl, ST, v)], C_STONE, quad_uv('ashlar', 0, 2 * hl / 4.0), F.d(0, sg))
                ATL.poly([wp(-hl, ST, v), wp(hl, ST, v), wp(hl, H - 0.45, v), wp(-hl, H - 0.45, v)], C_WALL_UP, quad_uv('plaster', 0, 2 * hl / 4.0), F.d(0, sg))
                # 기와 덮개
                q = [wp(-hl, H - 0.5, sg * CW), wp(hl, H - 0.5, sg * CW), wp(hl, H + 0.05, 0), wp(-hl, H + 0.05, 0)]
                GIWA.poly(q, lin(C_GIWA), [(0, 0), (L / 1.3, 0), (L / 1.3, 0.6), (0, 0.6)], (F.d(0, sg)[0] * 0.4, 1, F.d(0, sg)[2] * 0.4))
                tl = 2 * hl / 4.0
                ATL.poly([wp(-hl, H - 0.5, sg * CW), wp(hl, H - 0.5, sg * CW), wp(hl, H - 0.68, sg * CW), wp(-hl, H - 0.68, sg * CW)], C_WHITE, [uvr('tileend', 0, 1), uvr('tileend', tl, 1), uvr('tileend', tl, 0), uvr('tileend', 0, 0)], F.d(0, sg))
                ATL.poly([wp(-hl, H - 0.68, sg * CW), wp(hl, H - 0.68, sg * CW), wp(hl, H - 0.45, sg * T / 2), wp(-hl, H - 0.45, sg * T / 2)], lin(0x5a5e62), None, (0, -1, 0))
            ATL.poly([wp(-hl, H + 0.02, -0.2), wp(hl, H + 0.02, -0.2), wp(hl, H + 0.3, 0), wp(-hl, H + 0.3, 0)], C_RIDGE_W, None, F.d(0, -1))
            ATL.poly([wp(-hl, H + 0.02, 0.2), wp(hl, H + 0.02, 0.2), wp(hl, H + 0.3, 0), wp(-hl, H + 0.3, 0)], C_RIDGE_W, None, F.d(0, 1))
        # 충돌: 거의 곧은 구간끼리 묶음
        i0 = 0
        while i0 < len(pts) - 1:
            i1 = i0 + 1
            a0 = math.atan2(pts[i1][1] - pts[i0][1], pts[i1][0] - pts[i0][0])
            while i1 + 1 < len(pts):
                a1 = math.atan2(pts[i1 + 1][1] - pts[i1][1], pts[i1 + 1][0] - pts[i1][0])
                if abs((a1 - a0 + math.pi) % (2 * math.pi) - math.pi) > 0.12: break
                i1 += 1
            (x0, z0, _), (x1, z1, _) = pts[i0], pts[i1]
            L = math.hypot(x1 - x0, z1 - z0)
            if L > 0.5:
                F = Frame((x0 + x1) / 2, (z0 + z1) / 2, math.atan2(z1 - z0, x1 - x0))
                add_coll(F, -L / 2, L / 2, -T / 2, T / 2, max(p[2] for p in pts[i0:i1 + 1]) + H)
            i0 = i1


# ── Blender 조립, 내보내기 ─────────────────────────────────────────────────────
def to_b(p):
    return (p[0], -p[2], p[1])


def make_obj(name, acc, mat, smooth=False):
    if not acc.f: return None
    me = bpy.data.meshes.new(name)
    me.from_pydata([to_b(p) for p in acc.v], [], acc.f)
    me.update()
    col = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    uv = me.uv_layers.new(name='UVMap')
    loops_v = np.zeros(len(me.loops), np.int64)
    me.loops.foreach_get('vertex_index', loops_v)
    C = np.array(acc.c, np.float32)[loops_v]
    U = np.array(acc.uv, np.float32)[loops_v]
    col.data.foreach_set('color', C.ravel())
    uv.data.foreach_set('uv', U.ravel())
    me.polygons.foreach_set('use_smooth', [bool(smooth or q) for q in acc.sm])
    me.materials.append(mat)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def material(name, img=None, rough=0.8, emissive=None, repeat=True):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = 0.0
    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    if img is not None:
        tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = img
        tx.extension = 'REPEAT' if repeat else 'EXTEND'
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0
        nt.links.new(tx.outputs['Color'], mix.inputs[6])
        nt.links.new(vc.outputs['Color'], mix.inputs[7])
        nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    else:
        nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    if emissive:
        bsdf.inputs['Emission Color'].default_value = lin(emissive)
        bsdf.inputs['Emission Strength'].default_value = 1.0
    return m


def run(pid, atlas_img, giwa_img):
    global ATL, GIWA, GLOW, COLL, FAR
    ATL, GIWA, GLOW, COLL, FAR = Acc(), Acc(), Acc(), [], []
    data = json.load(open(os.path.join(BUILD, pid + '.json')))
    top = 0
    for b in data['buildings']:
        try:
            if b['kind'] == 'hex':
                top = max(top, hex_pavilion(b))
                continue
            rects = b['rects']
            if b['kind'] == 'raised':
                rects = [max(rects, key=lambda r: r['w'] * r['d'])]
            for r in rects:
                top = max(top, building(b, r, len(rects)))
        except Exception as ex:  # 한 동 실패가 전체를 막지 않게
            print('skip', b['name'], ex)
    walls(data)
    top = max(top, features(data))
    for ob in list(bpy.context.scene.objects): bpy.data.objects.remove(ob)
    mA = material('Palace_Atlas', atlas_img, 0.78, repeat=True)
    mG = material('Palace_Giwa', giwa_img, 0.72)
    mE = material('Night_Emissive', None, 0.4, emissive=C_GLOW)
    obs = [make_obj('palace_atlas', ATL, mA), make_obj('palace_giwa', GIWA, mG, smooth=True), make_obj('palace_glow', GLOW, mE)]
    out = os.path.join(OUT, f'palace-{pid}.glb')
    bpy.ops.object.select_all(action='DESELECT')
    for ob in obs:
        if ob: ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                              export_normals=True, export_texcoords=True, export_materials='EXPORT', export_image_format='JPEG', export_jpeg_quality=86, export_image_quality=86,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False)
    tri = sum(len(a.f) for a in (ATL, GIWA, GLOW))
    meta = {'id': pid, 'coll': COLL, 'far': FAR, 'top': round(top, 2), 'faces': tri, 'verts': len(ATL.v) + len(GIWA.v) + len(GLOW.v)}
    json.dump(meta, open(os.path.join(BUILD, pid + '.meta.json'), 'w'))
    print(pid, 'faces', tri, 'verts', meta['verts'], 'coll', len(COLL), 'far', len(FAR), '->', out)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    ids = argv or [f[:-5] for f in sorted(os.listdir(BUILD)) if f.endswith('.json') and not f.endswith('.meta.json')]
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    atlas = save_png('palace-atlas', make_atlas())
    giwa = save_png('palace-giwa', make_giwa())
    for pid in ids:
        run(pid, atlas, giwa)
