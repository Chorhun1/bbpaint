# bbpaint

Aseprite와 Pixelorama를 참고해 처음부터 새로 만드는 Windows용 도트(픽셀아트) 에디터입니다.

- 기획: [`docs/SPEC.md`](docs/SPEC.md)
- 구조 설계: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- 진행 단계: [`docs/PROMPT_관제.md`](docs/PROMPT_관제.md)의 마일스톤 표

현재 상태: **M3 완료** (그려지는 첫 버전).

- 편집 화면: 메뉴, 옵션 바, 도구 막대, 캔버스, 색/팔레트/레이어 패널, 상태 줄
- 도구: 브러시(B), 지우개(E), 페인트통(G, Ctrl+클릭은 같은 색 전부), 도형 브러시(S: 선, 사각형, 원, 다각형, 별), 스포이드(O), 손(H)
- 왼쪽/오른쪽 버튼에 도구와 색 따로 배정(Alt+도구 키), 브러시 크기 `[` `]`와 Shift, Alt+우클릭 끌기로 크기와 경도
- 미러 4방향(조합하면 8방향), 선 다듬기(픽셀퍼펙트), 알파 잠금
- 되돌리기/다시하기, 확대/이동, 픽셀 격자, 캔버스 배경
- M0 점검 화면은 도움말 > 개발 점검 화면에 있습니다.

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
