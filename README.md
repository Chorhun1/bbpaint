# bbpaint

Aseprite와 Pixelorama를 참고해 처음부터 새로 만드는 Windows용 도트(픽셀아트) 에디터입니다.

- 기획: [`docs/SPEC.md`](docs/SPEC.md)
- 구조 설계: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- 진행 단계: [`docs/PROMPT_관제.md`](docs/PROMPT_관제.md)의 마일스톤 표

현재 상태: **M9 완료** (1단계 기능 대부분).

- 시작: 스타트 홈(새로 만들기 16/32/64/직접 입력, 열기, 최근 프로젝트, 복구 목록), 문서 탭, 종료 확인
- 도구: 브러시(B), 지우개(E), 페인트통(G), 도형 브러시(S), 스포이드(O), 마술봉(Q), 선택(R, 사각/원), 올가미(F, 자유/다각형), 이동(M), 손(H)
- 도구마다 맞는 마우스 커서. Alt를 누르면 스포이드 커서로 바뀝니다
- 도구 옵션은 '왼쪽 도구'(파랑), '오른쪽 도구'(주황) 패널에 따로 있습니다. 위쪽 바에는 미러, 선 다듬기, 알파 잠금과 선택 정보만 둡니다
- 선택: 누르기 전 Shift 더하기, Ctrl 빼기, 끄는 중 Shift 정비율, Ctrl 가운데, Alt 옮기기. 잘라내기/복사/붙여넣기/새 레이어로 붙여넣기, 뒤집기, 확장/축소/테두리
- 레이어(아래쪽 가로형, Pixelorama 구조): 그룹 중첩(Ctrl+G), 잠금 상속, 색 라벨, 다중 선택, 끌어서 순서와 그룹 옮기기, 병합, 불투명도, 혼합 모드 8종
- 색: HSV 사각형/휠, RGB/HSV/선형 슬라이더, 최근 색, 팔레트 DB(.gpl/.pal/.hex/.png 불러오기와 내보내기)
- 메뉴와 창: 프로젝트 속성, 캔버스 크기, 이미지 크기(배수, 보간), 이미지 회전/뒤집기, 보기(타일, 흑백, 좌우 반전, 격자, 눈금자, 안내선, 맞추기), 내비게이터, 작업 기록
- 파일: .bbp 저장/열기, PNG 내보내기(×1~×20, 여백 자르기), PNG/JPG/WebP 열기, 끌어다 놓기, 클립보드, 자동 저장과 복구
- 패널: 끌어서 다른 곳에 붙이기/탭으로 합치기, 접기, 크기 조절, 잠금, 도구 막대 위치, 작업 레이아웃 저장
- 설정: 검색, 화면 색과 테마 저장, 배율과 글꼴, 캔버스, 단축키 바꾸기(겹침 표시), 데이터 폴더 옮기기
- 아직: cleanEdge/OmniScale 보간, 애니메이션 모드와 효과 메뉴(2단계)

---

## 설치 파일만 받아서 실행하기 (개발 환경 없이)

저장소에 코드가 올라갈 때마다 GitHub가 Windows 설치 파일을 자동으로 만듭니다.

1. 저장소의 **Actions** 탭 → 가장 위의 초록색 체크 표시가 있는 실행을 누릅니다.
2. 아래쪽 **Artifacts**에서 `bbpaint-windows`를 내려받아 압축을 풉니다.
3. `bbpaint_0.1.0_x64-setup.exe`를 실행해 설치합니다.

> 서명되지 않은 개발판이라 Windows SmartScreen이 경고를 띄울 수 있어요. '추가 정보' → '실행'을 누르면 됩니다.

## PC에서 직접 개발하기

### 1. 필요한 프로그램 (처음 한 번)

| 프로그램 | 받는 곳 | 확인 명령 |
| --- | --- | --- |
| Node.js 22 LTS | https://nodejs.org | `node -v` |
| Rust | https://rustup.rs 에서 `rustup-init.exe` | `cargo --version` |
| Microsoft C++ Build Tools | https://visualstudio.microsoft.com/visual-cpp-build-tools/ 설치 중 'C++를 사용한 데스크톱 개발' 체크 | Rust 설치 시 자동 확인 |
| WebView2 | Windows 10/11에는 이미 들어 있음 | |

Rust를 설치할 때 C++ Build Tools가 없으면 설치 프로그램이 먼저 깔라고 안내합니다. 안내대로 설치한 뒤 Rust 설치를 계속하세요.

### 2. 실행

```powershell
git clone <저장소 주소>
cd bbpaint
npm install
npm run tauri dev
```

처음 실행은 Rust 라이브러리를 내려받고 컴파일하느라 몇 분 걸립니다. 두 번째부터는 빠릅니다.

### 3. 설치 파일 만들기

```powershell
npm run tauri build
```

결과물: `src-tauri/target/release/bundle/nsis/` (setup.exe), `src-tauri/target/release/bundle/msi/` (.msi)

### 자주 쓰는 명령

| 명령 | 하는 일 |
| --- | --- |
| `npm run tauri dev` | 앱 실행(코드 고치면 바로 반영) |
| `npm run dev` | 브라우저에서 화면만 보기(데스크톱 기능은 흉내만 냄) |
| `npm test` | 화면 쪽 단위 테스트 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust 쪽 단위 테스트 |
| `npm run check` | 타입 검사 |
| `npm run lint:text` | 문구 규칙 검사(가운데 점, 코드에 직접 쓴 한글, 없는 문구 키) |

---

## 데이터 폴더

프로그램이 처음 켜질 때 `%APPDATA%\bbpaint\`를 만듭니다.

```
library.db      팔레트, 브러시, 레이아웃, 최근 파일, 내보내기 프리셋, 테마
settings.json   설정
icons\          직접 그린 아이콘 (아래 참고)
fonts\  brushes\  layouts\  recovery\
```

## 아이콘 바꾸기

`%APPDATA%\bbpaint\icons\`에 기본 아이콘과 **같은 이름**의 파일을 넣고 프로그램을 다시 켜면 그 아이콘으로 바뀝니다.

- 형식: SVG(권장) 또는 PNG. PNG는 `tool-brush.png`(24×24)와 `tool-brush@2x.png`(48×48).
- 한 가지 색으로 그린 SVG는 테마 글자색으로 자동으로 칠해집니다.
- 아이콘 이름 목록: `docs/SPEC.md` 4.15, 또는 점검 화면의 '아이콘' 목록.
- 기본(임시) 아이콘을 프로그램에 아예 넣으려면 `src/assets/icons/`의 같은 이름 파일을 바꾸면 됩니다.

## 폴더 구조

```
src/                화면(Svelte + TypeScript)
  i18n/ko.json      화면에 보이는 모든 문구
  ui/               공용 부품: 테마, 아이콘, NumberField, TextField, 도구 막대
  lib/ipc.ts        Rust 코어 호출
  assets/icons/     기본 아이콘
src-tauri/          Rust 코어
  src/datadir.rs    데이터 폴더, 안전한 저장
  src/db.rs         library.db와 마이그레이션
  src/settings.rs   settings.json
  src/icons.rs      사용자 아이콘 읽기
scripts/            문구 검사, 임시 아이콘 생성
docs/               기획 문서
```
