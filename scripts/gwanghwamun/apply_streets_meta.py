"""거리 히어로(명동 노점 거리, 강남대로 미디어폴, 여의도 한강공원 입구) 메타 반영.

제외 면은 앵커의 2 m 상자뿐이다 (거리 소품만 얹고 일반 청크 건물은 지우지 않는다).
사용: python3 scripts/gwanghwamun/apply_streets_meta.py
"""
import json, os
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
WS_PATH = os.path.join(ROOT, 'public/data/world-static.json')
LM_PATH = os.path.join(ROOT, 'public/data/landmarks-meta.json')
NAMES = {'myeongdong-street': ('명동 노점 거리', '중구'), 'gangnam-street': ('강남대로 G-LIGHT 미디어폴', '강남구'),
         'yeouido-park-street': ('여의도한강공원 여의나루 입구', '영등포구'),
         'insadong-street': ('인사동길', '종로구'), 'itaewon-street': ('이태원 세계음식거리', '용산구'), 'hongdae-street': ('홍대 걷고싶은거리', '마포구'),
         'garosugil-street': ('신사동 가로수길', '강남구'), 'seongsu-street': ('성수 연무장길', '성동구'), 'ddp-street': ('DDP 광장', '중구'), 'lotte-mall-street': ('롯데월드몰 광장', '송파구'),
         'apgujeong-street': ('압구정 로데오거리', '강남구'), 'yeonnam-street': ('연남동 경의선숲길', '마포구'), 'euljiro-street': ('을지로 노가리 골목', '중구'), 'namdaemun-street': ('남대문시장', '중구'),
         'seochon-street': ('서촌 자하문로7길', '종로구'), 'mangwon-street': ('망원시장', '마포구'), 'gwangjang-street': ('광장시장 먹자골목', '종로구'), 'gyeongnidan-street': ('경리단길', '용산구'),
         'saenae-street': ('잠실새내 먹자골목', '송파구'), 'sinchon-street': ('신촌 연세로', '서대문구'), 'konkuk-street': ('건대 맛의거리', '광진구'), 'yeonnamdong-street': ('연남동 카페 골목', '마포구'), 'ikseon-street': ('익선동 한옥 골목', '종로구'),
         'bukchon-street': ('북촌 계동길', '종로구'), 'daehakro-street': ('대학로 동숭길', '종로구'), 'mullae-street': ('문래창작촌', '영등포구'),
         'jonggak-street': ('종각 젊음의거리', '종로구'), 'sindang-street': ('신당동 떡볶이골목', '중구'), 'gangnam-alley-street': ('강남역 먹자골목', '강남구'),
         'seoul-station-street': ('서울역 광장', '중구'),
         'coex-street': ('코엑스 센트럴플라자', '강남구'),
         'haeundae-street': ('해운대 구남로', '부산 해운대구'), 'seomyeon-street': ('서면 젊음의거리', '부산 부산진구'),
         'dongseongno-street': ('대구 동성로', '대구 중구'), 'jeonju-hanok-street': ('전주 한옥마을', '전주 완산구')}
# 지방 거리 히어로: 소품이 만든 쪽 DEM 높이에 올라가 있어 소품마다 런타임 지형에 앉힘(public/props/landmark-ground.js prepareProps, gpu-a shots-1213-z 1)
# 해운대는 GLB가 한 덩어리라 빠짐
FIT_PROPS = {'dongseongno-street', 'seomyeon-street', 'jeonju-hanok-street'}
ws = json.load(open(WS_PATH)); lm = json.load(open(LM_PATH))
heroes = [h for h in ws['heroLandmarks'] if h['id'] not in NAMES]
metas = [e for e in lm['meta'] if e['id'] not in NAMES]
for k, (name, gu) in NAMES.items():
    m = json.load(open(os.path.join(ROOT, 'build/gwanghwamun', k + '.meta.json')))
    heroes.append({'id': k, 'name': name, 'gu': gu, 'lat': m['anchor']['lat'], 'lon': m['anchor']['lon'], 'h': 9, 'exclusionRadius': 1, 'exclusionPoly': m['excl']})
    ws['landmarkDemY'][k] = m['demY']
    metas.append({'id': k, 'r': m['r'], **({'fitProps': 1} if k in FIT_PROPS else {}), 'far': False, 'near': max(350, min(900, m['r'] + 250)), 'pre': 250, 'ev': 500, 'glb': f'models/heroes/{k}.glb', 'ry': 0, 'emissiveNight': 1.6, 'coll': m['coll'], **({'streetTrees': m['streetTrees']} if m.get('streetTrees') else {})})
ws['heroLandmarks'] = heroes; lm['meta'] = metas
open(WS_PATH, 'w').write(json.dumps(ws, ensure_ascii=False, indent=2) + '\n')
json.dump(lm, open(LM_PATH, 'w'), ensure_ascii=False, separators=(',', ':'))
print('street heroes', list(NAMES))

# 거리 히어로가 직접 심은 가로수 구간: 절차 가로수 제외 원 (설명 접두사로 다시 만든다)
TC_PATH = os.path.join(ROOT, 'public/data/landmark-tree-clear.json')
tc = json.load(open(TC_PATH)); PFX = '거리 히어로 '
tc['circles'] = [c for c in tc['circles'] if not str(c[3]).startswith(PFX)]
for k in NAMES:
    mp = os.path.join(ROOT, 'build/gwanghwamun', k.replace('-street', '') + '-street.meta.json')
    if os.path.exists(mp):
        for la, lo, r in json.load(open(mp)).get('tree_clear', []): tc['circles'].append([la, lo, r, PFX + k])
json.dump(tc, open(TC_PATH, 'w'), ensure_ascii=False, indent=2)
print('tree clear circles', len(tc['circles']))
