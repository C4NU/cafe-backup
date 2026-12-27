# 네이버 카페 내 작성글 백업 도구 (`naver-cafe-backup`)

특정 네이버 카페에 **내가 작성한 글(본문 + 원본 해상도 이미지 + 동영상 썸네일 + 댓글/대댓글·스티커)**을 오프라인 열람 가능한 **HTML**과 **PDF**로 백업하는 로컬 도구입니다.

---

## 가장 쉬운 사용법 (AI 에이전트에게 맡기기)

이 저장소를 내려받은 뒤, **Antigravity · Claude Code · Cursor · Codex** 등 사용 중인 AI 에이전트에서 이 폴더를 열고 한 마디만 입력하세요:

> **"실행시켜줘"**

에이전트가 `AGENTS.md` 지침에 따라 패키지 설치 → 저장 위치·형식 확인 → 로그인 안내 → 게시판별 글 수 확인 → 백업 진행까지 대화형으로 알아서 처리해 줍니다.

---

## 주요 기능
- **안전한 수동 로그인**: 설치된 로컬 Google Chrome을 열어 직접 로그인합니다. (비밀번호 입력·저장 없음, 로그인 세션은 `.chrome-profile/`에 로컬 유지)
- **원본 해상도 이미지 저장**: 네이버 카페 본문의 `?type=w1600` 리사이즈를 제거하고 업로드 원본 화질로 내려받습니다.
- **깔끔한 독립 폴더 구조**:
  ```text
  <저장폴더>/
  ├── index.html          # 전체 목차 (제목·게시판·본문 검색 + HTML/PDF 바로 열기)
  ├── pdf/                # A4 PDF 파일 모음
  └── html/               # HTML 독립 폴더 (이 폴더만 옮겨도 이미지 깨짐 없음)
      ├── pages/          # 개별 .html 파일
      └── assets/         # 본문 이미지 · 동영상 썸네일 · 댓글 이미지/스티커
  ```
- **게시판별 자동 폴더 분리 (`--split-by-menu`)**: 게시판별로 폴더를 나누고 최상위 통합 `index.html`을 자동 생성합니다.
- **원본 이미지만 별도 추출 (`npm run export-images`)**: 팬아트 등 특정 게시판의 원본 이미지 파일만 원래 파일명·작성일 그대로 별도 폴더에 모아 저장합니다.
- **자동 이어받기(Resume)**: 5개마다 진행 상태가 저장되어 중간에 `Ctrl + C`로 멈춰도 다음 실행 시 남은 글부터 이어서 백업합니다.

---

## 직접 터미널로 실행하기

### 준비 사항
- **Node.js 18 이상** ([nodejs.org](https://nodejs.org))
- **Google Chrome** (또는 Chromium / Brave / Edge)

```bash
npm install
```

### 1. 먼저 작성글 목록과 게시판 분포 확인
```bash
npm start -- --list-only --output ./output
```
1. 열린 Chrome 창에서 **네이버 로그인**을 합니다.
2. 백업할 카페로 들어가 **나의 활동 → 작성글** 화면을 엽니다. (새 탭으로 열려도 자동 감지)
3. 글 목록이 보이면 터미널에서 **Enter**를 누릅니다.

### 2. 백업 실행 (브라우저 창 없이 자동 진행)
```bash
# 먼저 3개만 시험 백업해 보기 (추천)
npm start -- --output ./output --resume-saved --headless --limit 3

# 전체 글 백업 (게시판별 폴더 자동 분리)
npm start -- --output ./output --resume-saved --headless --split-by-menu

# 특정 게시판만 백업
npm start -- --output ./output --resume-saved --headless --menu "방송후기"

# 용량을 줄이고 싶을 때 (HTML만 저장, PDF 생략)
npm start -- --output ./output --resume-saved --headless --split-by-menu --skip-pdf
```

### 3. 특정 게시판 원본 이미지만 따로 모으기
```bash
npm run export-images -- --output ./output --dest "./output/팬아트 이미지" --menu "팬아트"
```

---

## 전체 옵션

| 옵션 | 설명 |
| --- | --- |
| `--output <dir>` | 저장 폴더 경로 (기본값: `./output`) |
| `--url <URL>` | 시작 시 열 카페 URL (기본값: `https://cafe.naver.com`) |
| `--list-only` | 작성글 목록과 게시판별 글 수만 수집·출력하고 종료 |
| `--split-by-menu` | 게시판별 폴더로 자동 분리 저장 + 최상위 통합 `index.html` 생성 |
| `--menu <이름>` | 특정 게시판(부분 일치) 글만 백업 |
| `--ids <id1,id2>` | 지정한 게시글 번호만 백업 |
| `--limit <N>` | 이번 실행에서 최대 N개 글만 백업 |
| `--delay <ms>` | 글 사이 기본 대기 시간(ms) (기본 `1500` + 최대 1초 랜덤 추가) |
| `--resume-saved` | 저장된 목록(`.meta/articles-index.json`)과 로그인 세션으로 바로 이어받기 |
| `--headless` | 브라우저 창 없이 실행 (`--resume-saved`와 함께 사용) |
| `--skip-pdf` | HTML만 저장 (PDF 생략, 용량 약 절반 절약) |
| `--skip-html` | PDF만 저장 |
| `--retry-failed` | 이전 실패 글 재시도 |
| `--fresh-list` | 저장된 목록 캐시를 무시하고 처음부터 다시 수집 |
| `--rebuild-index` | 브라우저 없이 `index.html` 목차만 다시 생성 |

---

## 주의사항 / 면책
- 이 도구는 **본인이 작성한 글의 개인 소장 백업 목적**으로 제작되었습니다. 타인의 게시물 대량 수집이나 무단 재배포에 사용하지 마세요.
- 네이버 카페 내부 웹 인터페이스를 사용하므로 네이버 측 구조 변경 시 일부 동작이 달라질 수 있습니다.
- 너무 짧은 `--delay` 설정은 일시적인 접근 제한이나 보안 확인(캡차)을 유발할 수 있습니다. 보안 확인이 뜨면 열린 Chrome 창에서 직접 해결 후 이어서 진행하세요.
- **절대 `.chrome-profile/` 폴더를 타인과 공유하거나 Git에 올리지 마세요.** (본인 네이버 로그인 세션이 저장되어 있습니다.)
