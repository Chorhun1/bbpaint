# bbpaint 구조 설계

- 버전: v0.2 (2026-12-05). 바뀐 점: 문서 모드(그림/애니메이션), 레이어 트리 공용 컴포넌트, 화면 색 토큰, 아이콘 레지스트리, 공용 숫자 입력칸
- 기능 정의는 `SPEC.md`를 따른다. 이 문서는 '어떻게 만들지'만 다룬다.
- **[확정 필요]**는 아직 결정되지 않은 항목이다.

---

## 1. 기술 스택 (2026-12-05 이 구성으로 개발 시작)

| 층 | 선택 | 이유 |
| --- | --- | --- |
| 앱 껍데기 | **Tauri 2** (Rust) | Windows 탐색기 파일 창 기본 제공(SPEC P1), 설치 파일이 작음, 파일/DB/외부 프로세스를 Rust에서 안전하게 처리 |
| 화면 | Windows WebView2 + **TypeScript** | 브라우저 엔진의 한글 IME 처리를 그대로 씀(SPEC P2). UI를 빠르게 만들 수 있음 |
| UI 프레임워크 | **Svelte 5** (제안) | 가볍고 반응형 상태 관리가 단순함. React도 가능하지만 번들이 더 큼 |
| 캔버스 렌더링 | **WebGL2** | 레이어 합성, 색 교체 미리보기, 효과를 GPU 셰이더로 처리 |
| 픽셀 연산 | Web Worker + TypeScript (무거운 것은 Rust 명령) | 채우기, 효과 확정, 색 줄이기를 UI 스레드 밖에서 처리 |
| 로컬 DB | **SQLite** (Rust `rusqlite`) | 팔레트, 브러시, 레이아웃, 최근 파일, 설정 |
| 패널 도킹 | 도킹 라이브러리 검토(예: dockview) 또는 직접 구현 | 도킹/탭/접기/레이아웃 저장. 라이선스와 떠 있는 창 지원 여부를 확인하고 결정 |
| 영상 | 외부 **FFmpeg** 프로세스(사용자가 경로 지정) | 설치 파일에 넣지 않아 라이선스와 용량 부담이 없음 |

**대안**
- Electron: 자료가 많지만 설치 파일이 100MB 이상이고 메모리를 더 쓴다.
- Qt(C++): 성능은 가장 좋지만 개발 속도가 느리고, 라이선스(LGPL)를 따로 관리해야 한다.

---

## 2. 전체 구조

```
┌──────────────── WebView2 (TypeScript, Svelte) ────────────────┐
│ UI 패널들 ─ 상태 저장소(store) ─ 명령(Command) 버스            │
│        │                     │                                 │
│ 입력 라우터 → 도구(Tool) → 문서 모델(Document) → 되돌리기 기록 │
│                              │                                 │
│                 렌더러(WebGL2) ← 더러운 타일 목록               │
│ Web Worker: 채우기/효과 확정/색 줄이기/썸네일                    │
└──────────────── Tauri IPC (invoke / event) ───────────────────┘
┌──────────────── Rust 코어 ────────────────────────────────────┐
│ 파일 저장/열기(.bbp zip), 자동 저장, 탐색기 파일 창          │
│ SQLite(library.db), PNG/GIF/APNG 인코드/디코드                 │
│ FFmpeg 프로세스 관리, 폰트 목록, 설정 파일                    │
└────────────────────────────────────────────────────────────────┘
```

**원칙**
- 화면에 보이는 문구는 전부 `src/i18n/ko.json`에서 키로 불러온다.
- 문서를 바꾸는 모든 동작은 '명령'을 거친다. 메뉴, 단축키, 도구, 패널 버튼이 같은 명령을 부른다. 그래야 되돌리기와 단축키 설정이 한곳에서 관리된다.

---

## 3. 문서 모델

```ts
Document {
  id, name, width, height,
  mode: 'image' | 'animation',         // 그림 모드에서는 frames[activeFrame]만 보이고 프레임 UI 전부 숨김
  activeFrame,
  colorMode: 'rgb' | 'indexed',        // indexed는 3단계
  frames: Frame[],                     // 1단계에서는 1개
  root: GroupNode,                     // 레이어 트리 루트
  paletteId,                           // library.db의 팔레트
  tags: Tag[],                         // 2단계
  guides, gridSettings, background: { mode: 'checker' | 'solid', color }
}
Frame { id, durationMs }
Node = PixelLayer | GroupNode | AdjustmentLayer(3단계)
NodeBase { id, name, visible, locked, colorLabel, opacity, blendMode, mask?: Mask(3단계) }
PixelLayer extends NodeBase { cels: Map<FrameId, Cel> }
GroupNode  extends NodeBase { children: Node[], collapsed }
AdjustmentLayer extends NodeBase { effectId, params }
Cel { id, tiles: TileGrid, linkedTo?: CelId }      // 링크된 셀은 2단계
TileGrid { tileSize: 64, tiles: Map<"tx,ty", Uint8ClampedArray(64*64*4)> } // 빈 타일은 저장 안 함
```

- 셀은 64×64 타일로 나눈다. 비어 있는 타일은 메모리에 두지 않는다. 되돌리기, GPU 업로드, 저장이 모두 바뀐 타일 단위로 움직인다.
- 레이어 트리는 그룹 중첩을 지원한다. 잠금은 상위 그룹에서 상속된다. `isEffectivelyLocked(node)`로 판단한다.
- **모드 전환:** `setDocumentMode(mode)` 명령 하나로 한다(되돌리기 가능). 애니메이션 → 그림 전환 때 프레임은 지우지 않는다. `frames`는 그대로 두고 `mode`와 레이아웃만 바뀐다. 내보내기, 메뉴, 패널은 `mode`를 보고 프레임 관련 항목을 숨긴다.
- **다중 선택:** `selection.nodeIds: Set` 하나로 관리한다. 이동 도구는 이 집합 전체에 같은 이동을 적용한다(되돌리기 1번).

---

## 4. 렌더링 (WebGL2)

- **텍스처:** 셀마다 GPU 텍스처 하나를 둔다. 그리면 '더러운 타일'만 `texSubImage2D`로 올린다.
- **합성:**
  - 트리를 아래에서 위로 훑으며 합성한다.
  - 그룹은 혼합 모드가 '표준'이 아니거나 불투명도가 100%가 아닐 때만 별도 버퍼에 그린 뒤 합친다.
  - 혼합 모드는 셰이더 하나에 분기로 넣는다.
- **화면 출력:**
  - 합성 결과를 화면에 그릴 때 최근접 샘플링을 쓴다.
  - 배경(체커/단색), 격자, 픽셀 격자, 선택 테두리, 도구 미리보기, 안내선은 별도 오버레이 패스로 그린다.
- **색 교체 미리보기:** 원래 색 → 새 색 대응표를 작은 텍스처(LUT)에 넣는다. 합성 셰이더가 픽셀을 읽을 때 LUT를 거친다. 드래그 중에는 LUT만 갱신하고, 손을 떼면 Worker가 실제 픽셀을 바꾸고 되돌리기에 1번 기록한다.
- **내비게이터:** 같은 합성 결과 텍스처를 작은 뷰포트에 다시 그린다. 추가 합성 비용이 없다.
- 화면 갱신은 `requestAnimationFrame` 한 번에 모아서 한다. 변경이 없으면 그리지 않는다.

---

## 5. 입력과 도구

### 5.1 입력 라우터
Pointer Events(마우스, 펜, 터치)를 받아 아래 순서로 판단한다.

1. Space가 눌려 있거나 가운데 버튼이면 → 손(화면 이동).
2. Alt + 우클릭 드래그 → 브러시 크기/경도 조절 모드.
3. Alt + 왼클릭 + 현재 도구가 그리는 도구 → 임시 스포이드(왼쪽 색).
4. 그 외에는 버튼에 따라 `leftTool` / `rightTool`을 고르고, `color = button === 'left' ? leftColor : rightColor`.

- 펜은 `getCoalescedEvents()`로 중간 점까지 받는다. 빠르게 그려도 끊기지 않게 하기 위해서다.
- **Pixelorama Alt 버그 방지:**
  - 스포이드 결과는 '누른 버튼의 색'에만 쓴다.
  - 컬러피커의 편집 대상(`pickerTarget`)은 별도 상태다. 사용자가 색 칸을 클릭할 때만 바뀐다.
- **키 이벤트:** Alt 단독으로 누르고 뗄 때 Windows 메뉴 포커스로 가지 않도록 `preventDefault` 한다. Alt+글자 조합은 키 맵에서 먼저 처리한다.

### 5.2 도구 인터페이스

```ts
interface Tool {
  id: ToolId; cursor(ctx): Cursor;
  onDown(ctx, p: DocPoint, mods: Modifiers): void;   // mods = 누르는 순간의 키 → 모드 결정
  onMove(ctx, p, mods): void;                        // 드래그 중 키 → 모양 결정
  onUp(ctx, p, mods): void;
  onWheel?(ctx, delta): boolean;                     // 도형 브러시 꼭짓점 수 등. true면 확대/축소를 막음
  optionsPanel: OptionsSchema;                       // 옵션 바 자동 생성
}
```

- 선택 도구의 모드(새로/더하기/빼기)는 `onDown`의 키로 정한다. 정비율/중심/위치 이동은 `onMove`의 키로 정한다(SPEC 4.5).
- 도형 브러시와 선택 도구는 같은 '드래그 사각형 계산기'를 공유한다(정비율, 중심, Alt 이동).
- 도형 래스터화: 선은 브레젠험, 원은 정수 타원 알고리즘, 다각형과 별은 꼭짓점 계산 후 변을 브레젠험으로 긋는다. 채우기는 스캔라인으로 한다.

### 5.3 브러시 엔진
- 브러시 = 알파 마스크(정사각 비트맵) + 크기 + 경도 + 모드(색 유지 / 모양만).
- 네모와 원은 크기와 경도로 마스크를 즉석에서 만들어 캐시한다. 커스텀 브러시는 DB에서 비트맵을 불러온다.
- 획을 그을 때는 이전 점과 현재 점 사이를 브레젠험으로 채우고, 각 점에 마스크를 찍는다.
- 픽셀퍼펙트는 크기 1일 때만 적용한다. 최근 3점이 L자이면 가운데 점을 원래 색으로 되돌린다.
- 왼쪽/오른쪽 버튼마다 `{presetId, size, hardness}`를 따로 가진다.
- **미러:** 브러시 엔진이 찍기 직전에 점 하나를 대칭 점 목록으로 바꾼다. 켜진 축들의 반사를 모두 조합(최대 8점)하고 중복 좌표는 한 번만 찍는다. 축 좌표는 반 픽셀 단위(`axisX2 = 2×X`)로 저장해 짝수/홀수 크기 모두 정확히 대칭이 되게 한다. 대각선 축은 (cx, cy)를 지나는 ±45° 직선이다. 도형 브러시는 확정된 픽셀 목록 전체에 같은 변환을 적용한다.
- **알파 잠금:** 찍을 때 대상 픽셀 알파가 0이면 건너뛴다.

---

## 6. 되돌리기

- 명령 패턴을 쓴다. 기록 하나 = `{label, patches: TilePatch[], structural?: TreeDiff}`.
- `TilePatch {celId, tileKey, before: Uint8ClampedArray | null, after}`: 바뀐 타일만 저장한다.
- 레이어 추가/삭제/이동/그룹은 트리 변경(`TreeDiff`)으로 저장한다.
- 획 하나, 드래그 하나, 대화상자 확인 하나가 각각 기록 1번이다.
- 메모리 상한(기본 512MB)을 넘으면 가장 오래된 기록부터 버린다.
- 작업 기록 패널은 `label`을 한글로 보여준다. 예: '브러시', '레이어 병합', '색 교체'.

---

## 7. 파일 포맷 `.bbp`

zip 컨테이너:

```
manifest.json      // 포맷 버전, 크기, 색 모드, 프레임, 레이어 트리(JSON), 태그, 가이드, 내보내기 설정
cels/<celId>.png   // 셀 이미지(빈 셀은 파일 없음)
masks/<nodeId>.png // 3단계
palette.json       // 저장 시점의 팔레트 사본(다른 PC에서도 열리게)
thumbnail.png      // 스타트 홈/탐색기 미리보기용 256px
```

- `manifest.formatVersion`으로 버전을 관리한다. 예전 버전 파일을 여는 변환 함수를 버전마다 둔다.
- **안전한 저장:** `파일.bbp.tmp`에 쓰고 디스크에 확실히 기록한 뒤 원본과 바꾼다. 실패하면 원본은 그대로다.
- 마지막 내보내기 설정(경로, 형식, 배율)은 `manifest.exportLast`에 저장한다. Ctrl+E 빠른 내보내기가 이 값을 쓴다.
- **자동 저장:** `데이터폴더/recovery/<문서id>.bbp`에 저장한다. 정상 종료하거나 저장하면 지운다.

---

## 8. 로컬 데이터 폴더와 DB

- 기본 위치: `%APPDATA%\bbpaint\` (설정 > 데이터에서 변경, 옮기기 기능 제공)

```
library.db        // SQLite
fonts/            // 사용자가 추가한 폰트
icons/            // 사용자가 그린 아이콘(같은 이름이면 내장 아이콘 대신 사용)
brushes/          // 커스텀 브러시 원본 PNG(DB에는 메타데이터)
recovery/         // 자동 저장
layouts/          // 내보낸 작업 레이아웃 백업
settings.json     // 설정(데이터 폴더 경로 자체는 고정 위치의 bootstrap.json에)
```

**library.db 스키마(초안)**

```sql
palettes(id TEXT PK, name TEXT, favorite INT, created_at, updated_at)
palette_colors(palette_id TEXT, idx INT, rgba INT, name TEXT, PRIMARY KEY(palette_id, idx))
brushes(id TEXT PK, name TEXT, kind TEXT, file TEXT, keep_color INT, sort INT)
layouts(id TEXT PK, name TEXT, json TEXT, is_default INT)
recent_files(path TEXT PK, name TEXT, width INT, height INT, thumb BLOB, opened_at)
export_presets(id TEXT PK, name TEXT, json TEXT)
themes(id TEXT PK, name TEXT, json TEXT, builtin INT)
```

- 모든 ID는 UUID다. 팔레트 색 순서를 바꾸면 트랜잭션 하나로 `idx`를 다시 매긴다. 기존 팔레트 버그(순서 꼬임, 사라짐)를 막기 위해서다.
- **DB 버전:** `PRAGMA user_version`으로 관리하고, 앱을 켤 때 마이그레이션한다.
- DB 접근은 Rust 쪽에서만 한다. UI는 `invoke('palette_list')` 같은 명령으로 요청한다.

---

## 9. 파일 창/내보내기/불러오기

- **파일 창:** Tauri dialog 플러그인으로 Windows 탐색기 창을 띄운다. 시작 폴더는 '이 프로젝트의 마지막 폴더 → 최근 폴더 → 사진 폴더' 순으로 정한다.
- **PNG:** Rust `png` 크레이트. 배율 확대는 최근접으로 한다.
- **GIF:**
  - 디코드는 Rust `gif` 크레이트로 한다. 프레임마다 겹침 처리 방식(그대로 둠, 배경으로 지움, 이전으로 복원)을 적용해 완성 프레임을 만든다. 지속시간과 투명색도 유지한다.
  - 인코드는 프레임마다 최대 256색으로 양자화한다. 팔레트가 256색 이하면 그대로 쓴다.
- **APNG:** `png` 크레이트의 APNG 지원으로 읽고 쓴다.
- **영상(FFmpeg):** Rust가 FFmpeg을 자식 프로세스로 실행한다.
  1. `ffmpeg -version`으로 경로를 검사한다.
  2. 미리보기 썸네일은 `-ss <t> -frames:v 1`로 뽑는다.
  3. 본 변환은 `-ss <start> -to <end> -vf "fps=<N>,scale=<w>:<h>:flags=<neighbor|area>" -f image2pipe -vcodec png -`로 PNG 스트림을 받아 프레임으로 만든다.
  4. 진행률은 stderr의 시간 값으로 계산한다. 취소하면 프로세스를 종료한다.
  5. 색 줄이기(16색 등)와 디더링은 받은 뒤 Worker에서 처리한다.

---

## 10. 한글 입력(IME) 규칙

1. 텍스트 입력은 반드시 실제 `<input>` / `<textarea>` / `contenteditable` 요소로 한다. 키 이벤트로 글자를 직접 조립하지 않는다.
2. 조합 중 상태를 `compositionstart` / `compositionend`로 추적한다.
3. 조합 중에는 Enter, Tab, Escape 단축키를 처리하지 않는다(`event.isComposing`이 true면 무시).
4. **값을 읽는 시점:** Enter 확정, 포커스 이동(blur), 창 닫기 직전이다. 조합 중이면 `compositionend` 뒤 다음 프레임에 읽는다.
5. **전역 단축키:** 입력칸에 포커스가 있으면 Ctrl 조합 외 도구 키(B, E 등)는 무시한다.
6. **테스트 문장:** '가나다라마', '닭', '값어치', '뷁'. 각각 입력 직후 Enter, Tab, 다른 곳 클릭, 창 닫기를 했을 때 끝 글자까지 남는지 확인한다.
7. 글자 도구 글상자는 캔버스 위에 실제 `textarea`를 겹쳐 띄워서 IME 후보창 위치가 맞게 한다.

---

## 11. 패널과 레이아웃

**레이어 트리 공용 컴포넌트**
- `LayerTree` 컴포넌트 하나를 레이어 패널과 타임라인 패널 왼쪽 열이 같이 쓴다.
- 선택, 펼침, 스크롤 위치는 문서 상태 저장소에 두어서 두 패널이 항상 같은 상태다.
- 타임라인은 `LayerTree`의 행 높이와 순서를 그대로 받아 오른쪽 프레임 칸을 그린다. 따로 계산하면 줄이 어긋난다.


- 레이아웃은 트리(JSON)로 표현한다. 가장자리 영역 → 분할 → 탭 그룹 → 패널.
- 각 패널은 `{id, minSize, collapsible}` 메타데이터를 가진 Svelte 컴포넌트다.
- 패널 잠금이 켜지면 드래그 핸들을 숨기고 분할선을 고정한다.
- 저장된 레이아웃은 `layouts` 테이블에 저장한다. 앱을 끌 때 마지막 레이아웃을 자동 저장한다.
- 떠 있는 창(3단계)은 Tauri의 새 창으로 만들고, 상태 저장소를 이벤트로 동기화한다.

---

## 11-1. 화면 색(테마)

- 화면의 모든 색은 CSS 변수 토큰으로만 쓴다. 컴포넌트 안에 색 값을 직접 쓰지 않는다.
- 토큰: `--ui-bg`, `--ui-panel`, `--ui-panel-head`, `--ui-border`, `--ui-text`, `--ui-text-dim`, `--ui-accent`, `--ui-selection`, `--ui-input-bg`, `--ui-danger`, `--ui-tool-left`, `--ui-tool-right`
- 크기 토큰: `--ui-scale`, `--ui-control-h`(24px), `--ui-tool-size`(32px), `--ui-row-h`(24px), `--ui-panel-head-h`(26px), `--ui-gap`(8px). 화면 배율은 `--ui-scale` 하나로 바꾼다.
- 테마 = 토큰 값 묶음(JSON)이다. 기본 테마 '어둡게', '밝게'는 프로그램 안에 넣고, 사용자 테마는 DB `themes` 테이블에 저장한다.
- 설정에서 색을 바꾸면 `document.documentElement.style.setProperty`로 즉시 반영한다. 캔버스 오버레이(격자 등)는 캔버스 설정 색을 따로 쓴다.

## 11-2. 아이콘 레지스트리

- 아이콘은 `icon('tool-select-rect')`처럼 ID로만 부른다. 컴포넌트 안에 SVG를 직접 넣지 않는다.
- **찾는 순서:** `데이터폴더/icons/<id>.svg` → `<id>.png`(+ `@2x`) → 앱 내장 `src/assets/icons/<id>.svg` → 임시 아이콘.
- 한 가지 색 SVG는 `currentColor`로 바꿔서 테마 글자색을 따르게 한다.
- 도구 막대 아이콘 ID = `도구.iconFor(현재 옵션)`이다. 하위 모드가 바뀌면 아이콘도 바뀐다.
- 아이콘 ID 목록은 SPEC 4.15 표와 같다. 새 아이콘이 필요하면 그 표에 먼저 추가한다.

## 11-3. 공용 입력 컴포넌트

- `NumberField {value, unit, min, max, step}` 하나로 모든 숫자 입력칸을 만든다.
- 칸은 `display:flex; align-items:center`로 값과 단위를 세로 가운데에 둔다. 단위는 오른쪽, 흐린 색이다. 글꼴 숫자는 고정폭(`tabular-nums`)이다.
- 휠, 방향키, 라벨 끌기로 값을 조절한다. 한글 IME 규칙(10장)은 텍스트 칸 공용 컴포넌트 `TextField`에서 한 번만 구현한다.
- 화면 문구는 i18n 파일에서만 온다. 문구 검사 스크립트가 `ko.json`에 가운데 점(U+00B7)이 있으면 빌드를 실패시킨다.

## 12. 효과 엔진 (효과 메뉴 = 보정 레이어)

```ts
interface Effect {
  id; nameKey;                        // i18n 키
  params: ParamSchema;                // 슬라이더/색/그라디언트 등 → 대화상자 자동 생성
  gpu?: ShaderSource;                 // 미리보기와 보정 레이어용
  cpu(input, params): output;         // 확정 적용용(Worker)
}
```

- 효과 메뉴: 대화상자에서 `gpu` 미리보기를 보여주고, 확인을 누르면 `cpu`로 실제 픽셀에 적용한다(되돌리기 1번).
- 보정 레이어(3단계): 합성 중에 같은 `gpu` 셰이더를 그 위치에서 실행한다.
- 외곽선과 그림자는 알파 채널 기반 형태 연산이다. 두께만큼 팽창한 뒤 원본을 빼고, 색이나 그라디언트를 입힌다.

---

## 13. 저장소(코드) 구조

```
/src-tauri          Rust: commands/, db/, io/(png, gif, apng, dote), ffmpeg/, fonts/
/src
  /app              시작, 라우팅(스타트 홈 ↔ 편집기)
  /i18n             ko.json (모든 문구)
  /model            Document, 트리, 타일, 명령, 되돌리기
  /render           WebGL2 합성기, 셰이더, 오버레이
  /tools            도구별 파일 + 입력 라우터 + 브러시 엔진
  /effects          효과 정의
  /panels           각 패널 컴포넌트 + 도킹 (LayerTree 공용)
  /ui               NumberField, TextField, 아이콘, 테마 토큰
  /assets/icons     내장 아이콘(임시 포함)
  /dialogs          새로 만들기, 크기, 내보내기, 설정 등
  /workers          채우기, 효과 확정, 양자화
/docs               SPEC.md, ARCHITECTURE.md
/tests              단위 테스트(모델/도구 계산), IME 체크리스트, 성능 측정 스크립트
```

---

## 14. 테스트와 성능 측정

- **단위 테스트:** 타일 패치 되돌리기, 채우기(연결 / 같은 색 전체, 알파 비교), 도형 래스터화, 선택 모드 계산, 레이어 트리 이동/그룹/병합, .bbp 저장 후 다시 열었을 때 픽셀 일치.
- **성능 스크립트:** 512×512, 레이어 20개에서 다음을 측정해 기록한다.
  - 1,000점 획 그리기의 평균 프레임 시간
  - 페인트통 Ctrl+클릭 시간
  - 색 교체 드래그 중 프레임 시간
- **수동 체크리스트:** 10장의 IME 테스트, SPEC 6장의 완료 기준.
