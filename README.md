# bbpaint

Windows에서 픽셀 아트를 그리고 프레임 애니메이션을 만드는 무료 오픈소스 편집기입니다. Aseprite와 Pixelorama를 참고해 개발했습니다.

**[Windows x64 다운로드](https://github.com/Chorhun1/bbpaint/releases/latest)** · [버그 신고 및 기능 제안](https://github.com/Chorhun1/bbpaint/issues) · [라이선스](LICENSE)

## 설치와 첫 작업

1. 최신 정식 릴리스의 **Assets**에서 이름이 `_x64-setup.exe`로 끝나는 파일을 내려받아 설치하세요. 설치 파일에는 디지털 서명이 없을 수 있습니다.
2. 시작 화면에서 **새로 만들기**를 선택하고 그림 또는 애니메이션을 만드세요.
3. 레이어와 프레임을 유지하려면 `.bbp`로 저장하세요. 완성한 그림은 PNG로, 애니메이션은 GIF나 APNG로 내보낼 수 있습니다.

## English

bbpaint is a free, open-source pixel art and animation editor for Windows. Draw with pixel-perfect brushes, animate with onion skinning, and export sprite sheets with JSON metadata. You can also open Aseprite and Pixelorama files.

[Download the latest Windows x64 installer](https://github.com/Chorhun1/bbpaint/releases/latest) and choose the file ending in `_x64-setup.exe` under **Assets**. Video import and export require FFmpeg.

## 주요 기능

- 시작: 스타트 홈(새로 만들기 16/32/64/직접 입력, 그림 또는 애니메이션, 열기, 최근 프로젝트, 복구 목록), 문서 탭, 종료 확인
- 도구: 선택 화살표(V), 브러시(P), 지우개(E), 페인트통(B), 도형(S), 셰이딩(U), 그라디언트, 스포이드(O), 마술봉(Q), 선택(R), 올가미(F), 이동(M), 손(H), 글자(T). Alt+도구 키는 오른쪽 버튼에 배정
- 브러시: 크기(Alt+오른쪽 끌기), 경도(직접 입력, 기본 100), 사용자 브러시 모양(Ctrl+B, 색 유지 가능), 선 다듬기, 픽셀 퍼펙트, 미러, 타일 그리기
- 선택: Ctrl+A 한 번 더 누르면 해제, 바깥 클릭 해제, 확장/축소/테두리/가운데로, 클립보드, 제자리 붙여넣기
- 레이어: 0개부터 시작 가능, 그룹, 색 마커 16색(프리셋 저장), 가로/세로 모드, 혼합 모드 8종, **조정 레이어 6종**(색조/채도/명도, 밝기/대비, 반전, 포스터화, 색 입히기, 흑백 경계), **클리핑 마스크**(Ctrl+Alt+G)
- 애니메이션: 프레임 추가/복제/삭제/끌어서 이동, 프레임별 길이, 재생(반복/왕복/한 번, Enter), 이전/다음(, .), 어니언 스킨(F3), 태그, 프레임 그림 연결
- 효과 메뉴: 이동, 뒤집기, 회전(도트용), 아이소메트릭, 반전, HSV, 밝기/대비, 커브, 팔레트화, 포스터화(디더링), 그라디언트 맵, 외곽선, 그림자, 원형 그림자
- 색: HSV 사각형/휠, VHS 원, OK 색조/채도, OK 색조/밝기, OK 휠, 선택 영역 색 실시간 바꾸기, 팔레트 Alt+끌기로 그림 속 색 교체, **인덱스 색 모드**(팔레트 색만)
- 파일: .bbp 저장/열기, 백업과 자동 저장, **Aseprite(.aseprite/.ase)와 Pixelorama(.pxo) 열기**
- 내보내기: PNG, GIF, APNG, 스프라이트 시트+JSON, 프레임별 PNG, 영상 MP4/WebM(FFmpeg 필요), 배율 ×1~×20, 여백 자르기, 태그별
- 불러오기: GIF, 번호 붙은 PNG들, 스프라이트 시트 자르기, 영상(FFmpeg 필요)
- 이미지 크기 보간: 근접, 이중선형, Cubic, Lanczos, Scale3X, cleanEdge, OmniScale
- 패널: After Effects처럼 창 가장자리에 붙이기, 탭으로 합치기, 다른 모니터로 떼어 내기, 워크스페이스 저장, 테마 프리셋 11종
- 영상 기능은 FFmpeg가 PC에 있어야 해요. 설정 > 외부 프로그램에서 ffmpeg.exe 위치를 정하거나, 데이터 폴더 안 `ffmpeg` 폴더에 넣으면 돼요

## 개발 문서

- 기획: [`docs/SPEC.md`](docs/SPEC.md)
- 구조 설계: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- 진행 단계: [`docs/PROMPT_관제.md`](docs/PROMPT_관제.md)의 마일스톤 표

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
git clone https://github.com/Chorhun1/bbpaint.git
cd bbpaint
npm ci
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

## 기여와 오류 제보

[Issues](https://github.com/Chorhun1/bbpaint/issues)에 Windows 버전, bbpaint 버전, 재현 순서와 예상한 결과를 적어 주세요. 예제 파일이나 화면 캡처를 올릴 때는 개인 정보가 보이지 않는지 확인해 주세요.

## 라이선스 / License

Copyright © 2026 Chorhun1

bbpaint는 [GNU GPL 버전 3](LICENSE)으로 배포합니다. 상업적 이용이 가능하며, 수정한 프로그램을 배포할 때는 GPLv3 조건에 따라 해당 소스 코드도 제공해야 합니다.

bbpaint is licensed under the [GNU General Public License, version 3 only](LICENSE) (SPDX: `GPL-3.0-only`). It comes without warranty.

- [Tabler Icons](licenses/tabler-icons.txt) — MIT
- [Galmuri](src/assets/fonts/OFL.md) — SIL Open Font License
