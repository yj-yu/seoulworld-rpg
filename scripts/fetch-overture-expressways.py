# Overture Maps transportation/segment motorway, trunk and their links in Seoul, with names, bridge/tunnel ranges and levels
# -> raw/overture/expressways.json {segments: [{id, cls, name, pts, br, tn, lv}]}. Reference for scripts/audit-expressways.mjs.
# Source: Overture Maps Foundation, OpenStreetMap contributors (ODbL). Anonymous pyarrow S3 read.
# Usage: python3 scripts/fetch-overture-expressways.py [release]
import json, sys, time, os
import pyarrow.fs as pafs, pyarrow.dataset as ds
import shapely.wkb as wkb

REL = sys.argv[1] if len(sys.argv) > 1 else '2026-11-18.0'
W, S, E, N = 126.755, 37.405, 127.235, 37.71
CLS = ('motorway', 'trunk', 'primary')
s3 = pafs.S3FileSystem(anonymous=True, region='us-west-2')
bb = (ds.field('bbox', 'xmin') < E) & (ds.field('bbox', 'xmax') > W) & (ds.field('bbox', 'ymin') < N) & (ds.field('bbox', 'ymax') > S)
t0 = time.time()
seg = ds.dataset(f'overturemaps-us-west-2/release/{REL}/theme=transportation/type=segment/', filesystem=s3, format='parquet')
tb = seg.to_table(filter=bb & (ds.field('subtype') == 'road') & ds.field('class').isin(CLS), columns=['id', 'class', 'subclass', 'names', 'geometry', 'road_flags', 'level_rules', 'connectors'])

def ranges(lst, keys):
    out = []
    for f in lst or []:
        if any(v in keys for v in f.get('values') or []):
            b = f.get('between') or [0, 1]
            out.append([round(b[0], 4), round(b[1], 4)])
    return out

out = []
for r in tb.to_pylist():
    g = wkb.loads(r['geometry'])
    nm = (r['names'] or {}).get('primary') or ''
    lv = [[(l.get('between') or [0, 1])[0], (l.get('between') or [0, 1])[1], l.get('value')] for l in r['level_rules'] or []]
    out.append({'id': r['id'], 'cls': r['class'], 'sub': r['subclass'] or '', 'name': nm,
                'pts': [[round(x, 6), round(y, 6)] for x, y in g.coords],
                'br': ranges(r['road_flags'], ('is_bridge',)), 'tn': ranges(r['road_flags'], ('is_tunnel', 'is_covered')), 'lv': lv,
                'cn': [[c['connector_id'], round(c.get('at') or 0, 4)] for c in r['connectors'] or []]})
os.makedirs('raw/overture', exist_ok=True)
json.dump({'release': REL, 'segments': out}, open('raw/overture/expressways.json', 'w'), ensure_ascii=False)
print(len(out), 'segments', round(time.time() - t0), 's')
