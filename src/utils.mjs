import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_OUTPUT_DIR = 'output';

export function parseArgs(argv) {
  const args = {
    limit: null,
    delay: 1500,
    output: DEFAULT_OUTPUT_DIR,
    menu: null,
    ids: null,
    splitByMenu: false,
    listOnly: false,
    subfolder: false,
    debug: false,
    resumeSaved: false,
    headless: false,
    retryFailed: false,
    skipPdf: false,
    skipHtml: false,
    rebuildIndex: false,
    freshList: false,
    url: 'https://cafe.naver.com',
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg === '--limit' && argv[i + 1]) {
      args.limit = Math.max(1, Number.parseInt(argv[++i], 10) || 0) || null;
    } else if (arg === '--delay' && argv[i + 1]) {
      args.delay = Math.max(500, Number.parseInt(argv[++i], 10) || 1500);
    } else if (arg === '--output' && argv[i + 1]) {
      args.output = argv[++i];
    } else if (arg === '--url' && argv[i + 1]) {
      args.url = argv[++i];
    } else if (arg === '--menu' && argv[i + 1]) {
      args.menu = argv[++i];
    } else if (arg === '--ids' && argv[i + 1]) {
      args.ids = argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === '--split-by-menu') {
      args.splitByMenu = true;
    } else if (arg === '--list-only') {
      args.listOnly = true;
    } else if (arg === '--subfolder') {
      args.subfolder = true;
    } else if (arg === '--debug') {
      args.debug = true;
    } else if (arg === '--resume-saved') {
      args.resumeSaved = true;
    } else if (arg === '--headless') {
      args.headless = true;
    } else if (arg === '--retry-failed') {
      args.retryFailed = true;
    } else if (arg === '--skip-pdf') {
      args.skipPdf = true;
    } else if (arg === '--skip-html') {
      args.skipHtml = true;
    } else if (arg === '--rebuild-index') {
      args.rebuildIndex = true;
    } else if (arg === '--fresh-list') {
      args.freshList = true;
    }
  }
  return args;
}

export function printHelp() {
  console.log(`
네이버 카페 내 작성글 백업 도구 (HTML + PDF + 원본 이미지 + 댓글)

사용법:
  npm start -- [옵션]
  npm run export-images -- --output <저장경로> --dest <이미지폴더> [--menu <게시판명>]

옵션:
  --url <URL>       시작할 카페 URL (기본값: https://cafe.naver.com)
  --output <dir>    저장 폴더 경로 (기본값: ./output)
  --list-only       작성글 목록과 게시판별 글 수만 수집·출력하고 종료
  --split-by-menu   게시판별 폴더로 자동 분리 저장 + 최상위 통합 index.html 생성
  --menu <이름>     특정 게시판(부분 일치) 글만 백업 (예: --menu "방송후기")
  --ids <id1,id2>   지정한 게시글 번호만 백업
  --limit <N>       이번 실행에서 최대 N개 글만 백업 (처음 테스트 시 --limit 3 추천)
  --delay <ms>      글 사이 기본 대기 시간(ms) (기본값: 1500, +최대 1000ms 랜덤 추가)
  --resume-saved    저장된 목록(.meta/articles-index.json)과 로그인 세션으로 바로 이어받기
  --headless        브라우저 창 없이 실행 (--resume-saved와 함께 사용)
  --skip-pdf        PDF 생성을 건너뛰고 HTML만 저장 (용량 약 절반 절약)
  --skip-html       HTML 저장을 건너뛰고 PDF만 저장
  --retry-failed    이전에 실패한 글까지 다시 시도
  --fresh-list      저장된 목록 캐시를 무시하고 작성글 목록을 처음부터 다시 수집
  --rebuild-index   저장된 결과로 목차(index.html)만 다시 생성
  --subfolder       저장 폴더 아래에 <카페이름>_<clubId> 하위 폴더를 한 번 더 생성
  --debug           감지된 API/프레임 진단 로그 출력
  -h, --help        도움말 출력
`);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function randomDelay(baseMs) {
  const jitter = Math.floor(Math.random() * 1000);
  await sleep(baseMs + jitter);
}

export function sanitizeFilename(text, maxLength = 60) {
  const cleaned = String(text || 'untitled')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'untitled';
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength).trim() : cleaned;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeDate(input) {
  if (input === null || input === undefined || input === '') {
    return { datePrefix: '0000-00-00', display: '' };
  }

  if (typeof input === 'number' || /^\d{10,13}$/.test(String(input).trim())) {
    const num = Number(input);
    const ms = num < 1e12 ? num * 1000 : num;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      return formatDateObject(d);
    }
  }

  const text = String(input).trim();
  const match = text.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:\.?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (match) {
    const [, y, m, day, hh, mm] = match;
    const pad = (v) => String(v).padStart(2, '0');
    const datePrefix = `${y}-${pad(m)}-${pad(day)}`;
    const display = hh ? `${y}.${pad(m)}.${pad(day)} ${pad(hh)}:${mm}` : `${y}.${pad(m)}.${pad(day)}`;
    return { datePrefix, display };
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateObject(parsed);
  }

  return { datePrefix: '0000-00-00', display: text };
}

function formatDateObject(d) {
  const pad = (v) => String(v).padStart(2, '0');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const datePrefix = `${map.year}-${map.month}-${map.day}`;
  const display = `${map.year}.${map.month}.${map.day} ${pad(map.hour)}:${pad(map.minute)}`;
  return { datePrefix, display };
}

export async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

export async function readJson(filePath, fallback = null) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function writeJson(filePath, data) {
  await ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

export async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function stripHtmlTags(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function guessImageExt(url, contentType = '') {
  const ct = contentType.toLowerCase();
  if (ct.includes('png')) return '.png';
  if (ct.includes('gif')) return '.gif';
  if (ct.includes('webp')) return '.webp';
  if (ct.includes('svg')) return '.svg';
  if (ct.includes('bmp')) return '.bmp';
  if (ct.includes('jpeg') || ct.includes('jpg')) return '.jpg';

  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const match = pathname.match(/\.(png|jpe?g|gif|webp|bmp|svg)$/);
    if (match) return match[0] === '.jpeg' ? '.jpg' : match[0];
  } catch {
    // ignore
  }
  return '.jpg';
}

export async function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')
      : null,
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return null;
}

export async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}
