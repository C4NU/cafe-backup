import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

import {
  DEFAULT_OUTPUT_DIR,
  ensureDir,
  findChromeExecutable,
  guessImageExt,
  readJson,
  runWithConcurrency,
  sanitizeFilename,
  sleep,
} from './utils.mjs';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');

function parseExportArgs(argv) {
  const args = {
    output: DEFAULT_OUTPUT_DIR,
    dest: null,
    menu: null,
    ids: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-h' || a === '--help') args.help = true;
    else if (a === '--output' && argv[i + 1]) args.output = argv[++i];
    else if (a === '--dest' && argv[i + 1]) args.dest = argv[++i];
    else if (a === '--menu' && argv[i + 1]) args.menu = argv[++i];
    else if (a === '--ids' && argv[i + 1]) {
      args.ids = argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return args;
}

function decodeNaverFilename(url) {
  try {
    let seg = new URL(url).pathname.split('/').pop() || '';
    for (let i = 0; i < 2; i += 1) {
      try {
        seg = decodeURIComponent(seg);
      } catch {
        break;
      }
    }
    return seg;
  } catch {
    return '';
  }
}

async function main() {
  const args = parseExportArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`
네이버 카페 내 작성글 원본 이미지 별도 추출 도구

사용법:
  npm run export-images -- --output <백업폴더> --dest <이미지저장폴더> [--menu <게시판명>] [--ids <id1,id2>]

설명:
  먼저 npm start -- --list-only (또는 일반 백업)으로 작성글 목록과 로그인 세션을 저장한 뒤 실행하세요.
  네이버 CDN의 ?type=w... 리사이즈 파라미터를 제거해 업로드 원본 해상도 그대로 저장합니다.
`);
    return;
  }

  const outputRoot = path.isAbsolute(args.output)
    ? args.output
    : path.join(PROJECT_ROOT, args.output);
  const destDir = args.dest
    ? path.isAbsolute(args.dest)
      ? args.dest
      : path.join(PROJECT_ROOT, args.dest)
    : path.join(outputRoot, args.menu ? `${sanitizeFilename(args.menu, 30)} 이미지` : '원본 이미지');

  const articles =
    (await readJson(path.join(outputRoot, '.meta', 'articles-index.json'))) ||
    (await readJson(path.join(outputRoot, 'articles-index.json')));
  const state =
    (await readJson(path.join(outputRoot, '.meta', 'state.json'))) ||
    (await readJson(path.join(outputRoot, 'state.json')));

  if (!Array.isArray(articles) || articles.length === 0) {
    console.error(`작성글 목록(.meta/articles-index.json)을 찾지 못했습니다: ${outputRoot}`);
    process.exit(1);
  }

  const clubId = state?.clubId || articles.find((a) => a.clubId)?.clubId;
  if (!clubId) {
    console.error('카페 ID(clubId)를 찾지 못했습니다.');
    process.exit(1);
  }

  const menuFilter = args.menu ? args.menu.trim().toLowerCase() : null;
  const idFilter = args.ids ? new Set(args.ids) : null;
  const targets = articles.filter((a) => {
    if (idFilter && !idFilter.has(String(a.articleId))) return false;
    if (menuFilter) {
      const mName = String(a.menuName || '').toLowerCase();
      if (!mName.includes(menuFilter) && String(a.menuId || '') !== args.menu.trim()) return false;
    }
    return true;
  });

  if (targets.length === 0) {
    console.log('조건에 맞는 게시글이 없습니다.');
    return;
  }

  const executablePath = await findChromeExecutable();
  if (!executablePath) {
    console.error('Chrome 실행 파일을 찾지 못했습니다.');
    process.exit(1);
  }

  await ensureDir(destDir);
  const profileDir = path.join(PROJECT_ROOT, '.chrome-profile');
  const ctx = await chromium.launchPersistentContext(profileDir, {
    executablePath,
    headless: true,
    locale: 'ko-KR',
  });

  try {
    const page = ctx.pages()[0] || (await ctx.newPage());
    await page.goto(`https://cafe.naver.com/f-e/cafes/${clubId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });

    const usedNames = new Set();
    let totalSaved = 0;

    console.log(`\n원본 이미지 추출 시작: 대상 글 ${targets.length}개 → ${destDir}\n`);

    for (const post of targets) {
      const data = await page.evaluate(
        async ({ cid, aid }) => {
          const r = await fetch(
            `https://apis.naver.com/cafe-web/cafe-articleapi/v2.1/cafes/${cid}/articles/${aid}?useCafeId=true&requestFrom=A`,
            { credentials: 'include' }
          );
          if (!r.ok) return null;
          return r.json();
        },
        { cid: clubId, aid: post.articleId }
      );

      const art = data?.result?.article;
      if (!art) continue;

      const html = art.contentHtml || '';
      const writeDateObj = new Date(Number(art.writeDate || post.writeDate || Date.now()));
      const urls = [];

      for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
        const tag = m[0];
        if (/se-sticker-image|storep-phinf\.pstatic\.net/i.test(tag)) continue;
        const getAttr = (name) => {
          const am = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
          return am ? am[1] ?? am[2] ?? am[3] ?? '' : '';
        };
        const raw = (getAttr('data-lazy-src') || getAttr('data-src') || getAttr('src')).replace(/&amp;/g, '&');
        if (raw && raw.startsWith('http') && !urls.includes(raw)) {
          urls.push(raw);
        }
      }

      if (urls.length === 0) continue;
      console.log(`[#${post.articleId}] ${art.subject} (${urls.length}장)`);

      await runWithConcurrency(urls, 5, async (rawUrl, i) => {
        const origUrl = /cafeptthumb-phinf\.pstatic\.net|cafefiles\.pstatic\.net/i.test(rawUrl)
          ? rawUrl.split('?')[0]
          : rawUrl;

        let res = await ctx.request.get(origUrl, {
          headers: { Referer: 'https://cafe.naver.com/' },
          timeout: 25000,
        });
        let usedUrl = origUrl;
        if (!res.ok()) {
          res = await ctx.request.get(rawUrl, {
            headers: { Referer: 'https://cafe.naver.com/' },
            timeout: 25000,
          });
          usedUrl = rawUrl;
        }
        if (!res.ok()) return;

        const buf = await res.body();
        const ct = res.headers()['content-type'] || '';
        const rawBase = decodeNaverFilename(usedUrl);
        const ext = path.extname(rawBase) || guessImageExt(usedUrl, ct);
        const stem = sanitizeFilename(
          path.basename(rawBase, path.extname(rawBase)) || `${art.subject}_${i + 1}`,
          80
        );
        let finalName = `${stem}${ext}`;
        if (usedNames.has(finalName.toLowerCase())) {
          finalName = `${stem}_${post.articleId}_${i + 1}${ext}`;
        }
        usedNames.add(finalName.toLowerCase());

        const destPath = path.join(destDir, finalName);
        await fs.writeFile(destPath, buf);
        await fs.utimes(destPath, writeDateObj, writeDateObj).catch(() => {});
        totalSaved += 1;
        console.log(`  ✓ ${finalName} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
      });

      await sleep(300);
    }

    console.log(`\n=== 완료: 원본 이미지 ${totalSaved}장 저장됨 (${destDir}) ===\n`);
  } finally {
    await ctx.close();
  }
}

main().catch((err) => {
  console.error('이미지 추출 오류:', err);
  process.exit(1);
});
