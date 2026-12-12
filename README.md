# Korea Openworld Opensource Project (KO-OP Korea)

[![License: MIT](https://img.shields.io/badge/Code_License-MIT-2563eb.svg)](LICENSE)
[![Open Data](https://img.shields.io/badge/Data_%26_Assets-ODbL%2C_CC0%2C_CC_BY%2C_KOGL-10b981.svg)](docs/ASSETS.md)
[![PRs Welcome](https://img.shields.io/badge/PRs_%26_Local_Spots-Welcome-f59e0b.svg)](CONTRIBUTING.md)

[English](#korea-openworld-opensource-project-ko-op-korea) | [한국어](#한국어)

[Play in your browser](https://yj-yu.github.io/koreaworld-rpg/?lang=en) | [한국어로 플레이](https://yj-yu.github.io/koreaworld-rpg/?lang=ko) | [Project gallery](https://yj-yu.github.io/koreaworld-rpg/project/)

Start on a sidewalk in Seoul. Watch two pedestrians make room for each other, then open the citizen dashboard from the menu. Pick a citizen and compare what they are doing with what comes next. Who is heading home when the rest of the city goes to work?

[Explore the simulation and reproduce the checks](https://yj-yu.github.io/koreaworld-rpg/project/#street) for walking, daily routines and the roads along the Han River.

Where it is heading, in one line: a simulator pushed as far as it will go, one that helps you understand yourself and understand the world. People in this Korea work, shop, get lonely and find friends again, on top of real maps and public statistics. You step into someone's day, and as you play you learn how the country actually runs and what kind of choices you make in it. The world is made by people and AI together, and in the long run we want an AI server to run the simulation and keep it true to life as new data comes in. Wherever the game differs from reality, in how it looks or in how it plays, AI keeps finding the gap and fixing it. That is the standard for all work here: even in a game, everything should be realistic. Hardware has limits, and finding and proposing ways to stay realistic within them is part of the project's purpose too. More in [docs/VISION.md](docs/VISION.md).

You start in Seoul by default, or at your own location if your browser can share GPS. The goal is an open source, open world RPG where the terrain and roads of the whole country connect, and you can take a trip, drive a car, ride buses and the subway, and talk with citizens on the street. We hope anyone can take part, and over time we want to grow it with the latest AI models.

There is a small story under it. This Korea is a simulation, and its citizens go about their days without knowing that. You come from outside. With no body of your own, you wake up inside a random citizen's day, and while you live there you slowly pick up powers: flying in the Sky Suit, changing the sky and the hour, peeking at a neighborhood's future, reading what the world is made of. The last power, mending the world, is real: a fix you report goes into this repository. More in [docs/STORY.md](docs/STORY.md).

The game has an English UI. Press **🌐 English** at the top right of the loading screen, or pick it under Menu, Settings, Language. You can also open the game with `?lang=en`. Shop signs, place names and citizen dialogue stay in Korean.

## Goal

Keep building until the cities in the game match the real Korea: the color of the buildings in each alley, the shop signs, the bus stops and street trees, down to every crosswalk.

A matching map is only the stage. The bigger goal is a society on it that keeps living whether or not anyone is watching, close enough to the real one that playing in it teaches you something about Korea and about yourself.

We started this planning to keep going for at least five years, until it gets hard to tell from the real thing. Cities keep changing, so we will keep maintaining it together with AI, and we plan to make heavy use of open source AI models and world models. Today the headless simulator, its validation and the design for a nationwide GPU simulation are in the repository; a server that keeps the live game's simulation running all the time is the next big step.

That is why we don't want to build it alone. The people who know a neighborhood best are the people who live there, and every neighborhood holds its own stories. Just telling us the color of a building you pass every day, or which shop is on its first floor, moves the map one step closer to reality. You don't need to know how to code to help.

Everything we make is public by default. Code is MIT, and data follows the license of its source. As long as you cite us or credit the source, you are welcome to build your own city or project on top of this repository, or use it in research and teaching. What we keep as a principle is that what we build together goes back to everyone.

The [project page](https://yj-yu.github.io/koreaworld-rpg/project/) includes screenshots, social simulation results, data sources and BibTeX.

Play on Hugging Face: https://huggingface.co/spaces/yj2218/ko-op

Research dataset on Hugging Face (synthetic citizens, simulation outputs, agent benchmark):
https://huggingface.co/datasets/yj2218/koop-research

## Run it

No API keys needed.

```bash
git clone https://github.com/yj-yu/koreaworld-rpg.git
cd koreaworld-rpg
npm install
npm run dev            # http://localhost:5199
```

## How to contribute

Press the `Contribute (O)` button at the top of the game screen to report something right where you are standing. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [nationwide roadmap](docs/OPEN-SOURCE-ROADMAP.md) for details. Everyone's share of the work and our thanks are in [CONTRIBUTORS.md](CONTRIBUTORS.md).

| Way | Good for | What you do |
|---|---|---|
| Report in game | Anyone | Enter a facade color and sign under `O` and send it as a GitHub issue |
| One JSON file | Locals, first time contributors | Add one file to [`contributions/`](contributions/README.md) from a map link |
| Campuses and 3D models | Students, Blender users | Add a `.glb` prop, landmark or zone with one manifest, see the [asset guide](docs/CONTRIBUTING-ASSETS.md) |
| Engine and citizens | WebGL, frontend, AI researchers | Landmarks, streaming performance, Korean speaking citizen simulation |

Adding a 3D model or texture: follow the [asset contribution guide](docs/CONTRIBUTING-ASSETS.md) (spec, budgets, licenses, `npm run assets:check`, or skip git entirely with the [upload page](https://yj-yu.github.io/koreaworld-rpg/contribute/)). Reusable tools are listed in [tools/README.md](tools/README.md).

## Controls

- Moving and driving: `WASD` move, `Shift` run, `Space` jump, `C` descend, `F` get in a car, `B` ride a bus, `V` garage, `G` fly and enter the subway, `P` parachute, `K` avatar
- Map and search: `/` or `Ctrl+K` to search places, Korean initials or map URLs, `M` big map
- Other: `E` talk to citizens, `N` citizen dashboard, `O` contribute, `J` quests, `Y` racing, `T` time of day, `Shift+T` digital twin, `X` building X-ray, `Q` quality, `F3` performance info

## Citing

If you use or mention KO-OP (Korea World RPG) in a paper, report or another project, please cite it with the BibTeX below. The "Cite this repository" button on the right of the GitHub page shows the same information ([CITATION.cff](CITATION.cff)).

```bibtex
@software{koop2026,
  author       = {{KO-OP Contributors}},
  title        = {KO-OP: A Playable Open-Data Digital Twin of Korea},
  year         = {2026},
  version      = {0.1.0},
  url          = {https://github.com/yj-yu/koreaworld-rpg},
  note         = {Live demo: https://yj-yu.github.io/koreaworld-rpg/},
  license      = {MIT}
}
```

If you also use the map and terrain data, please credit the original providers listed below (OpenStreetMap, Overture Maps, ESA WorldCover and others).

## License and data sources

- Source code: [MIT License](LICENSE) (`src/`, `scripts/`, `tests/`)
- Maps, terrain, 3D assets: see [docs/ASSETS.md](docs/ASSETS.md)
  - Maps, buildings, roads: © OpenStreetMap contributors (ODbL-1.0), Overture Maps Foundation (ODbL-1.0), OpenFreeMap
  - Regional building footprints outside Seoul (`public/korea/m_*.bin`, Overture patch): Overture Maps Foundation buildings release 2026-11-18.0 (ODbL-1.0), with sources OpenStreetMap contributors (ODbL-1.0) and the East Asia building footprint dataset by Shi et al., doi:10.5281/zenodo.8174931 (CC BY 4.0)
  - Elevation: AWS Terrain Tiles (SRTM, GMTED2010, ETOPO1)
  - Land cover: ESA WorldCover 2021 v200 10m (CC BY 4.0, © ESA WorldCover project)
  - School and pitch ground: contains modified Copernicus Sentinel data 2024 to 2025 (Sentinel-2 L2A)
  - Materials, the outdoor AC unit model and characters: Poly Haven (CC0-1.0), Quaternius (CC0-1.0)
  - Citizen population traits: NVIDIA Nemotron-Personas-Korea (CC-BY-4.0)
  - Places and facilities: Overture Maps places and base themes (CDLA-Permissive-2.0, ODbL-1.0 for parts derived from OSM)
  - Subway stations and lines: Wikidata (CC0-1.0), OpenStreetMap (ODbL-1.0)
  - Road names: Ministry of the Interior and Safety road name address map (KOGL Type 1)
  - Building completion year and structure: V-World GIS building integrated data (AL_D010, from the building register, KOGL Type 1), used to pick era facade palettes
  - Seoul Open Data Plaza (KOGL Type 1): intersection locations, street trees (OA-22904), bus lanes (OA-22396), living population (OA-15439, for simulation comparison) and more
  - Small Enterprise and Market Service commercial district data (KOGL Type 1): shop names on signs
  - Statistics Korea KOSIS (KOGL Type 1): census, life tables, household survey, regional accounts and industry tables for the population and economy simulations; resident registration population (Ministry of the Interior and Safety) for the national governance model
  - Seoul Open Data Plaza safety centre locations (OA-21072) and senior halls (OA-15052) for the social problems lab
  - Other public data downloaded with your own keys: MOLIT V-World, Building HUB (KOGL Type 1)
  - Browser AI citizens (optional): Qwen3 0.6B ONNX (Apache-2.0), downloaded from Hugging Face the first time you turn it on, not stored in this repository
  - Real business and institution names are shown as written in public data, and trademarks and logos belong to their owners. Vehicles and the suit use generic names and are not modeled on specific products.

---

# 한국어

[한국어로 플레이](https://yj-yu.github.io/koreaworld-rpg/?lang=ko) | [프로젝트 사진 보기](https://yj-yu.github.io/koreaworld-rpg/project/)

서울의 보도에서 마주 오는 두 사람이 어떻게 길을 비켜 주는지 지켜보세요. 메뉴에서 시민 상황판을 열고 한 사람을 골라 지금 하는 일과 다음 일정을 비교해 보세요. 남들이 출근할 때 집으로 돌아가는 사람은 누구일까요?

[거리에서 확인하는 시뮬레이션](https://yj-yu.github.io/koreaworld-rpg/project/#street-ko)에서 보행과 일과, 한강변 도로를 어떻게 검증하는지 살펴볼 수 있습니다.

가려는 곳을 한 줄로 말하면, 나를 이해하고 세상을 이해하게 되는, 끝까지 밀어붙인 시뮬레이터입니다. 실제 지도와 공공 통계 위에서 이 한국의 사람들은 일하고, 장을 보고, 외로워하고, 다시 친구를 만납니다. 당신은 누군가의 하루에 깃들어 지내며 이 나라가 실제로 어떻게 돌아가는지, 그 안에서 내가 어떤 선택을 하는 사람인지 알게 됩니다. 이 세계는 사람과 AI가 함께 만들고, 길게 보면 AI 서버가 시뮬레이션을 돌리며 새 데이터에 맞춰 실제처럼 흘러가도록 지키게 하려 합니다. 게임이 실제와 다르면, 겉모습이든 플레이든, AI가 그 차이를 찾아 끊임없이 고쳐 나갑니다. 이것이 모든 작업의 기준입니다. 게임이어도 모든 것이 사실적이어야 합니다. 하드웨어 한계는 있지만, 그 안에서 사실감을 지킬 방법을 찾고 제안하는 것도 이 프로젝트의 목적입니다. 자세한 내용은 [docs/VISION.md](docs/VISION.md)에 있습니다.

일단 기본은 서울에서 시작하지만, 본인 GPS가 가능하다면, 본인 위치에서 시작할 수 있습니다. 전국 지형과 도로가 이어지고, 여행을 떠나며 차를 몰고, 버스와 지하철을 타고, 길에서 시민과 이야기할 수 있는 오픈소스 오픈월드 RPG를 지향합니다. 모두가 참여할 수 있다면 좋겠고, 장기적으로는 최신 AI 모델들을 적용해 발전시키려 합니다.

밑에 작은 이야기가 하나 있습니다. 이 한국은 시뮬레이션이고, 시민들은 그 사실을 모른 채 하루를 삽니다. 당신은 그 바깥에서 온 존재라 몸이 없어서, 무작위 시민의 하루 한가운데에 깃들어 눈을 뜹니다. 그렇게 지내다 보면 권능이 하나씩 깨어납니다. 스카이 슈트로 하늘을 날고, 하늘과 시간을 바꾸고, 동네의 몇 해 뒤를 엿보고, 이 세상이 무엇으로 짜였는지 들여다봅니다. 마지막 권능인 세상 고치기만은 진짜라서, 제보한 고침이 이 저장소에 들어갑니다. 자세한 내용은 [docs/STORY.md](docs/STORY.md)에 있습니다.

게임 화면은 영어로도 볼 수 있습니다. 로딩 화면 오른쪽 위 **🌐 English** 버튼이나 메뉴, 설정, Language에서 고르고, 주소 끝에 `?lang=en`을 붙여도 됩니다. 간판, 지명, 시민 대사는 한국어 그대로입니다.

## 프로젝트 목표는..

게임 속 도시들이 실제 한국과 똑같아질 때까지 계속 만드는 것입니다. 골목의 건물 색, 상가 간판, 정류장과 가로수, 횡단보도 하나까지요.

똑같은 지도는 무대일 뿐입니다. 더 큰 목표는 그 위에서 누가 보든 안 보든 계속 살아가는 사회, 그 안에서 놀다 보면 한국과 나 자신에 대해 무언가 알게 될 만큼 실제에 가까운 사회입니다.

적어도 5년 이상, 현실과 구분하기 어려워질 때까지 이어갈 생각으로 시작했습니다. 도시는 계속 바뀌니 AI와 함께 계속 유지보수 하고요. 오픈소스 AI 모델과 월드모델을 적극 활용하려고 합니다. 지금 저장소에는 헤드리스 시뮬레이터와 그 검증, 전국 GPU 시뮬레이션 설계가 있고, 실제 게임의 시뮬레이션을 서버가 늘 돌리는 것이 다음 큰 단계입니다.
그래서 혼자 만들지 않으려고 합니다. 자기 동네를 가장 잘 아는 사람은 그 동네에 사는 사람이고, 여러 이야기가 담겨 있다고 생각합니다. 매일 지나다니는 건물 외벽이 무슨 색인지, 1층에 어떤 가게가 있는지 알려 주는 것만으로도 지도는 한 칸씩 현실에 가까워집니다. 코드를 몰라도 참여해 주세요.

만든 것은 모두 공개를 원칙으로 합니다. 코드는 MIT, 데이터는 출처의 라이선스를 그대로 따릅니다. 인용하거나 출처만 밝힌다면, 누군가 이 저장소를 기반으로 자기 도시나 프로젝트를 만들어도 좋고, 연구나 수업에 써도 좋습니다. 함께 만든 결과가 다시 모두의 것이 되는 것이 지키고 싶은 원칙입니다.

[프로젝트 소개 페이지](https://yj-yu.github.io/koreaworld-rpg/project/)에서 게임 화면, 사회 시뮬레이션 결과, 데이터 출처와 BibTeX를 확인할 수 있습니다.

허깅페이스에서 플레이: https://huggingface.co/spaces/yj2218/ko-op

허깅페이스 연구 데이터셋 (합성 시민, 시뮬레이션 결과, 에이전트 벤치마크):
https://huggingface.co/datasets/yj2218/koop-research

## 바로 실행하기

API 키 없이 실행됩니다.

```bash
git clone https://github.com/yj-yu/koreaworld-rpg.git
cd koreaworld-rpg
npm install
npm run dev            # http://localhost:5199
```

## 참여하는 방법

게임 화면 위쪽의 `오픈소스 (O)` 버튼을 누르면 지금 서 있는 자리에서 바로 제보할 수 있습니다. 자세한 안내는 [CONTRIBUTING.md](CONTRIBUTING.md)와 [전국 확장 로드맵](docs/OPEN-SOURCE-ROADMAP.md)에 있습니다. 모두의 기여 비율과 감사 인사는 [CONTRIBUTORS.md](CONTRIBUTORS.md)에 있습니다.

| 방법 | 이런 분께 | 하는 일 |
|---|---|---|
| 게임 안에서 제보 | 누구나 | `O` 버튼에서 외벽 색과 간판을 입력하고 GitHub 이슈로 보내기 |
| JSON 파일 하나 | 동네 주민, 처음 기여하는 개발자 | 지도 링크로 [`contributions/`](contributions/README.md)에 파일 하나 추가 |
| 캠퍼스와 3D 모델 | 대학생, Blender 사용자 | 매니페스트 하나와 `.glb` 소품, 랜드마크, 구역 추가, [에셋 기여 안내](docs/CONTRIBUTING-ASSETS.md#한국어) 참고 |
| 엔진과 시민 | WebGL, 프론트엔드, AI 연구자 | 랜드마크, 스트리밍 성능, 한국어로 말하는 시민 시뮬레이션 |

3D 모델이나 텍스처는 [에셋 기여 안내](docs/CONTRIBUTING-ASSETS.md#한국어)를 따릅니다 (규격, 예산, 라이선스, `npm run assets:check`, git 없이 [업로드 페이지](https://yj-yu.github.io/koreaworld-rpg/contribute/)로 보내도 됩니다). 다시 쓸 수 있는 도구 목록은 [tools/README.md](tools/README.md)에 있습니다.

## 조작법

- 이동과 주행: `WASD` 이동, `Shift` 달리기, `Space` 점프, `C` 하강, `F` 차 타기, `B` 버스 타기, `V` 차고, `G` 비행과 지하철 출입, `P` 낙하산, `K` 아바타
- 지도와 검색: `/` 또는 `Ctrl+K`로 장소, 초성, 지도 URL 검색, `M` 큰 지도
- 그 밖에: `E` 시민과 대화, `N` 시민 상황판, `O` 참여하기, `J` 퀘스트, `Y` 레이싱, `T` 시간대, `Shift+T` 디지털 트윈, `X` 건물 투명화, `Q` 화질, `F3` 성능 정보

## 인용하기

논문, 보고서, 다른 프로젝트에서 KO-OP(Korea World RPG)를 쓰거나 언급하셨다면 아래 BibTeX로 인용해 주세요. GitHub 저장소 오른쪽의 "Cite this repository" 버튼도 같은 정보([CITATION.cff](CITATION.cff))를 보여 줍니다.

```bibtex
@software{koop2026,
  author       = {{KO-OP Contributors}},
  title        = {KO-OP: A Playable Open-Data Digital Twin of Korea},
  year         = {2026},
  version      = {0.1.0},
  url          = {https://github.com/yj-yu/koreaworld-rpg},
  note         = {Live demo: https://yj-yu.github.io/koreaworld-rpg/},
  license      = {MIT}
}
```

지도와 지형 데이터를 함께 쓰셨다면 아래 라이선스와 자료 출처의 원 제공처(OpenStreetMap, Overture Maps, ESA WorldCover 등)도 함께 표기해 주세요.

## 라이선스와 자료 출처

- 소스 코드: [MIT License](LICENSE) (`src/`, `scripts/`, `tests/`)
- 지도, 지형, 3D 에셋: 자세한 내용은 [docs/ASSETS.md](docs/ASSETS.md)
  - 지도, 건물, 도로: © OpenStreetMap contributors (ODbL-1.0), Overture Maps Foundation (ODbL-1.0), OpenFreeMap
  - 서울 밖 건물 외곽선(`public/korea/m_*.bin`, Overture 보강): Overture Maps Foundation buildings 2026-11-18.0 (ODbL-1.0), 원 출처 OpenStreetMap contributors (ODbL-1.0)와 동아시아 건물 외곽선 자료(Shi et al., doi:10.5281/zenodo.8174931, CC BY 4.0)
  - 지형 고도: AWS Terrain Tiles (SRTM, GMTED2010, ETOPO1)
  - 토지 피복: ESA WorldCover 2021 v200 10m (CC BY 4.0, © ESA WorldCover project)
  - 학교,운동장 지면: Copernicus Sentinel-2 L2A 2024~2025 위성 영상을 분류해 사용 (contains modified Copernicus Sentinel data)
  - 재질, 실외기 모델, 캐릭터: Poly Haven (CC0-1.0), Quaternius (CC0-1.0)
  - 시민 인구 특성: NVIDIA Nemotron-Personas-Korea (CC-BY-4.0)
  - 장소, 시설: Overture Maps places와 base 테마 (CDLA-Permissive-2.0, OSM 유래 부분은 ODbL-1.0)
  - 지하철역과 노선: Wikidata (CC0-1.0), OpenStreetMap (ODbL-1.0)
  - 도로 이름: 행정안전부 도로명주소 전자지도 (공공누리 제1유형)
  - 건물 준공연도와 구조: 브이월드 GIS건물통합정보 (AL_D010, 건축물대장 사용승인일자,건축물구조명, 공공누리 제1유형), 연대별 외벽 팔레트에 사용
  - 서울 열린데이터광장 (공공누리 제1유형): 교차로 위치, 가로수(OA-22904), 버스전용차로(OA-22396), 생활인구(OA-15439, 시뮬레이션 비교용) 등
  - 소상공인시장진흥공단 상가(상권)정보 (공공누리 제1유형): 간판 상호
  - 통계청 KOSIS (공공누리 제1유형): 인구, 경제 시뮬레이션의 인구총조사, 생명표, 가계동향, 지역계정, 산업 통계. 전국 시정 모형의 시군구 인구는 행정안전부 주민등록 인구
  - 서울 열린데이터광장 소방 안전센터 위치(OA-21072), 경로당 목록(OA-15052): 사회문제 실험실
  - 그 밖에 키를 연결해 내려받는 공공데이터: 국토교통부 V-World, 건축HUB (공공누리 제1유형)
  - 브라우저 AI 시민(선택 기능): Qwen3 0.6B ONNX (Apache-2.0), 처음 켤 때 Hugging Face에서 내려받으며 저장소에는 들어 있지 않음
  - 실제 상호와 기관명은 공공데이터에 적힌 그대로 표시하며, 상표와 로고는 각 권리자에게 있습니다. 차량과 슈트는 특정 상품을 본뜨지 않은 일반 명칭을 씁니다.
