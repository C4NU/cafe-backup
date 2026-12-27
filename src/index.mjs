import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { chromium } from 'playwright-core';

import { collectMyArticles, createContextNetworkTracker, pickActiveCafePage } from './collector.mjs';
import {
  extractExcerpt,
  PdfRenderer,
  renderArticleHtml,
  renderIndexHtml,
  renderMasterIndexHtml,
} from './renderer.mjs';
import { localizeArticleMedia, scrapeArticle } from './scraper.mjs';
import {
  ensureDir,
  fileExists,
  findChromeExecutable,
  normalizeDate,
  parseArgs,
  printHelp,
  randomDelay,
  readJson,
  sanitizeFilename,
  writeJson,
} from './utils.mjs';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');

async function waitForEnter(rl, promptText) {
  await rl.question(promptText);
}

function printMenuBreakdown(articles) {
  const counts = new Map();
  for (const a of articles) {
    const label = a.menuName || '기타';
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  console.log('\n[게시판별 작성글 분포]');
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  for (const [name, cnt] of sorted) {
    console.log(`  - ${name}: ${cnt}개`);
  }
  console.log('');
}

async function saveFolderIndex(dir, state, titleSuffix = '') {
  const entries = Object.values(state.completed || {});
  const failedCount = Object.keys(state.failed || {}).length;
  const html = renderIndexHtml({
    cafeName: titleSuffix ? `${state.cafeName} (${titleSuffix})` : state.cafeName,
    cafeUrl: state.cafeUrl,
    clubId: state.clubId,
    entries,
    failedCount,
  });
  await fs.writeFile(path.join(dir, 'index.html'), html, 'utf8');
}

async function saveMasterIndex(rootDir, { cafeName, cafeUrl, clubId, folderMap }) {
  const folders = [];
  const allEntries = [];
  for (const [folderName, { label, state }] of folderMap.entries()) {
    const items = Object.values(state.completed || {});
    if (items.length === 0) continue;
    folders.push({ folderName, label, count: items.length });
    for (const item of items) {
      allEntries.push({
        ...item,
        folder: folderName,
        htmlFile: item.htmlFile ? `${folderName}/${item.htmlFile}` : null,
        pdfFile: item.pdfFile ? `${folderName}/${item.pdfFile}` : null,
      });
    }
  }
  folders.sort((a, b) => b.count - a.count);
  const html = renderMasterIndexHtml({
    cafeName,
    cafeUrl,
    clubId,
    folders,
    entries: allEntries,
  });
  await fs.writeFile(path.join(rootDir, 'index.html'), html, 'utf8');
}

async function rebuildAllIndexes(outputRoot) {
  if (!(await fileExists(outputRoot))) {
    console.log(`출력 폴더가 아직 없습니다: ${outputRoot}`);
    return;
  }

  const candidateDirs = [outputRoot];
  const dirs = await fs.readdir(outputRoot, { withFileTypes: true });
  for (const d of dirs) {
    if (d.isDirectory() && !d.name.startsWith('.')) {
      candidateDirs.push(path.join(outputRoot, d.name));
    }
  }

  let count = 0;
  const subFolderMap = new Map();
  let masterMeta = { cafeName: '네이버 카페', cafeUrl: '', clubId: '' };

  for (const dir of candidateDirs) {
    const state =
      (await readJson(path.join(dir, '.meta', 'state.json'))) ||
      (await readJson(path.join(dir, 'state.json')));
    if (!state) continue;

    const isChild = dir !== outputRoot;
    const folderName = path.basename(dir);
    await saveFolderIndex(dir, state, isChild ? folderName : '');
    const entriesCount = Object.keys(state.completed || {}).length;
    console.log(`✓ 목차 재생성 완료: ${path.join(dir, 'index.html')} (${entriesCount}개 글)`);
    count += 1;

    if (isChild) {
      masterMeta = {
        cafeName: state.cafeName || masterMeta.cafeName,
        cafeUrl: state.cafeUrl || masterMeta.cafeUrl,
        clubId: state.clubId || masterMeta.clubId,
      };
      subFolderMap.set(folderName, { label: folderName, state });
    }
  }

  if (subFolderMap.size > 0) {
    await saveMasterIndex(outputRoot, { ...masterMeta, folderMap: subFolderMap });
    console.log(`✓ 통합 목차 재생성 완료: ${path.join(outputRoot, 'index.html')}`);
  }

  if (count === 0) {
    console.log('재생성할 백업 폴더(state.json)를 찾지 못했습니다.');
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const outputRoot = path.isAbsolute(args.output)
    ? args.output
    : path.join(PROJECT_ROOT, args.output);

  if (args.rebuildIndex) {
    await rebuildAllIndexes(outputRoot);
    return;
  }

  const executablePath = await findChromeExecutable();
  if (!executablePath) {
    console.error(
      'Google Chrome(또는 Chromium/Edge/Brave) 실행 파일을 찾지 못했습니다.\n' +
        'Chrome을 설치하거나 CHROME_PATH 환경변수로 브라우저 경로를 지정해 주세요.'
    );
    process.exit(1);
  }

  const profileDir = path.join(PROJECT_ROOT, '.chrome-profile');
  await ensureDir(profileDir);

  console.log('\n=== 네이버 카페 내 작성글 백업 도구 ===');
  console.log(`브라우저: ${executablePath}`);
  console.log(`저장 경로: ${outputRoot}`);
  if (args.listOnly) {
    console.log('실행 모드: 작성글 목록·게시판 분포만 조회 (--list-only)');
  } else {
    console.log(
      `저장 형식: ${!args.skipHtml ? 'HTML(원본 이미지 포함)' : ''}${!args.skipHtml && !args.skipPdf ? ' + ' : ''}${!args.skipPdf ? 'PDF' : ''}`
    );
    if (args.splitByMenu) console.log('폴더 구성: 게시판별 자동 분리 (--split-by-menu)');
  }
  if (args.limit) console.log(`이번 실행 제한: 최대 ${args.limit}개 글`);
  console.log('');

  const context = await chromium.launchPersistentContext(profileDir, {
    executablePath,
    headless: Boolean(args.headless && args.resumeSaved),
    viewport: { width: 1360, height: 900 },
    locale: 'ko-KR',
  });

  const initialPage = context.pages()[0] || (await context.newPage());
  const tracker = createContextNetworkTracker(context);
  const rl = readline.createInterface({ input, output });
  let pdfRenderer = null;
  let shuttingDown = false;
  let checkpointFn = null;

  const handleSigint = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\n\n중단 요청을 받았습니다. 현재까지 백업한 진행 상태를 저장하는 중...');
    try {
      if (checkpointFn) {
        await checkpointFn();
        console.log('✓ 진행 상태 저장 완료 (다음 실행 시 자동 이어받기 됩니다.)');
      }
    } finally {
      if (pdfRenderer) await pdfRenderer.close();
      await context.close().catch(() => {});
      rl.close();
      process.exit(0);
    }
  };

  process.on('SIGINT', handleSigint);

  try {
    let page = initialPage;
    let collected = null;

    if (args.resumeSaved) {
      const savedIndex =
        (await readJson(path.join(outputRoot, '.meta', 'articles-index.json'))) ||
        (await readJson(path.join(outputRoot, 'articles-index.json')));
      const savedState =
        (await readJson(path.join(outputRoot, '.meta', 'state.json'))) ||
        (await readJson(path.join(outputRoot, 'state.json')));
      if (!Array.isArray(savedIndex) || savedIndex.length === 0) {
        console.error(`저장된 목록(.meta/articles-index.json)을 찾지 못했습니다: ${outputRoot}`);
        return;
      }
      const clubId = savedState?.clubId || savedIndex.find((a) => a.clubId)?.clubId;
      const cafeUrl =
        savedState?.cafeUrl || (clubId ? `https://cafe.naver.com/f-e/cafes/${clubId}` : args.url);
      console.log(`저장된 목록(${savedIndex.length}개)과 로그인 세션으로 바로 이어받기를 시작합니다...`);
      await page.goto(cafeUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      collected = {
        clubId,
        cafeName: savedState?.cafeName || (clubId ? `NaverCafe_${clubId}` : 'NaverCafe'),
        cafeUrl,
        articles: savedIndex,
      };
      tracker.detach();
    } else {
      await initialPage.goto(args.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});

      console.log('1) 열린 Chrome 창에서 네이버에 로그인해 주세요.');
      console.log('2) 백업할 카페로 이동한 뒤 [나의 활동 → 작성글] 화면을 열어 주세요.');
      console.log('3) 내가 쓴 글 목록이 화면에 보이면 아래에서 Enter를 눌러 주세요.\n');

      await waitForEnter(rl, '준비되었으면 Enter를 누르세요... ');

      page = (await pickActiveCafePage(context, tracker)) || initialPage;
      console.log('\n[1/2단계] 내 작성글 목록을 수집하는 중...');
      console.log(`  → 대상 탭: ${page.url()}`);
      if (args.debug) {
        console.log('  [debug] all tabs:', context.pages().map((p) => p.url()));
        console.log('  [debug] frames:', page.frames().map((f) => `${f.name() || '(main)'}: ${f.url()}`));
        const pState = tracker.getPageState(page);
        console.log('  [debug] page.listApiUrl:', pState.listApiUrl);
        console.log('  [debug] page.seenApis:', pState.seenApis);
      }
      collected = await collectMyArticles(page, tracker);
      tracker.detach();

      if (collected.articles.length === 0) {
        console.error(
          '\n작성글을 찾지 못했습니다.\n' +
            '열린 브라우저가 해당 카페의 [나의 활동 → 작성글] 목록 페이지에 있는지 확인한 뒤 다시 실행해 주세요.'
        );
        if (!args.debug) {
          console.error('  [진단] 현재 URL:', page.url());
          console.error('  [진단] 감지된 API 수:', tracker.state.seenApis.length);
          for (const u of tracker.state.seenApis.slice(-10)) {
            console.error('   -', u);
          }
        }
        return;
      }
    }

    const folderSlug = sanitizeFilename(
      collected.clubId ? `${collected.cafeName}_${collected.clubId}` : collected.cafeName,
      50
    );
    const baseOutDir = args.subfolder ? path.join(outputRoot, folderSlug) : outputRoot;
    const rootMetaDir = path.join(baseOutDir, '.meta');
    await ensureDir(rootMetaDir);

    // Merge with existing index if present (unless --fresh-list)
    const rootIndexPath = path.join(rootMetaDir, 'articles-index.json');
    let articles = collected.articles;
    if (!args.freshList) {
      const prevList =
        (await readJson(rootIndexPath)) ||
        (await readJson(path.join(baseOutDir, 'articles-index.json'), []));
      if (Array.isArray(prevList) && prevList.length > 0) {
        const merged = new Map(prevList.map((a) => [String(a.articleId), a]));
        for (const a of collected.articles) {
          merged.set(String(a.articleId), { ...merged.get(String(a.articleId)), ...a });
        }
        articles = [...merged.values()].sort((a, b) => Number(b.articleId) - Number(a.articleId));
      }
    }
    await writeJson(rootIndexPath, articles);

    const rootStatePath = path.join(rootMetaDir, 'state.json');
    const rootState =
      (await readJson(rootStatePath)) ||
      (await readJson(path.join(baseOutDir, 'state.json'))) || {
        cafeName: collected.cafeName,
        cafeUrl: collected.cafeUrl,
        clubId: collected.clubId,
        completed: {},
        failed: {},
      };
    rootState.cafeName = collected.cafeName || rootState.cafeName;
    rootState.cafeUrl = collected.cafeUrl || rootState.cafeUrl;
    rootState.clubId = collected.clubId || rootState.clubId;
    rootState.completed = rootState.completed || {};
    rootState.failed = rootState.failed || {};
    await writeJson(rootStatePath, rootState);

    console.log(`✓ 카페: ${rootState.cafeName} (ID: ${rootState.clubId || '미확인'})`);
    console.log(`✓ 수집된 작성글: 총 ${articles.length}개`);
    console.log(`✓ 저장 위치: ${baseOutDir}`);
    printMenuBreakdown(articles);

    if (args.listOnly) {
      console.log(`목록 저장 완료: ${rootIndexPath}`);
      console.log('이후 --resume-saved --headless 옵션으로 브라우저 조작 없이 바로 백업할 수 있습니다.');
      return;
    }

    // Prepare destination folder state resolver (single folder OR per-menu folders)
    const folderContexts = new Map();
    const getDestContext = async (item) => {
      const rawMenu = (item.menuName || '기타').trim();
      const folderKey = args.splitByMenu ? sanitizeFilename(rawMenu, 40) : '__single__';
      if (folderContexts.has(folderKey)) return folderContexts.get(folderKey);

      const dir = args.splitByMenu ? path.join(baseOutDir, folderKey) : baseOutDir;
      const metaDir = path.join(dir, '.meta');
      const statePath = path.join(metaDir, 'state.json');
      await ensureDir(metaDir);
      if (!args.skipHtml) await ensureDir(path.join(dir, 'html', 'pages'));
      if (!args.skipPdf) await ensureDir(path.join(dir, 'pdf'));

      let state;
      if (!args.splitByMenu) {
        state = rootState;
      } else {
        state = (await readJson(statePath)) || {
          cafeName: rootState.cafeName,
          cafeUrl: rootState.cafeUrl,
          clubId: rootState.clubId,
          completed: {},
          failed: {},
        };
        state.completed = state.completed || {};
        state.failed = state.failed || {};
        await writeJson(path.join(metaDir, 'articles-index.json'), articles);
      }

      const ctxObj = {
        folderName: args.splitByMenu ? folderKey : '',
        label: rawMenu,
        dir,
        statePath,
        state,
      };
      folderContexts.set(folderKey, ctxObj);
      return ctxObj;
    };

    const saveAllCheckpoints = async () => {
      for (const fc of folderContexts.values()) {
        await writeJson(fc.statePath, fc.state);
        await saveFolderIndex(fc.dir, fc.state, args.splitByMenu ? fc.label : '');
      }
      if (args.splitByMenu && folderContexts.size > 0) {
        await saveMasterIndex(baseOutDir, {
          cafeName: rootState.cafeName,
          cafeUrl: rootState.cafeUrl,
          clubId: rootState.clubId,
          folderMap: new Map(
            [...folderContexts.values()].map((fc) => [fc.folderName, { label: fc.label, state: fc.state }])
          ),
        });
      }
    };
    checkpointFn = saveAllCheckpoints;

    // Filter queue
    const menuFilter = args.menu ? args.menu.trim().toLowerCase() : null;
    const idFilter = Array.isArray(args.ids) && args.ids.length > 0 ? new Set(args.ids) : null;
    const queue = [];
    let skippedAlreadyDone = 0;
    let skippedByFilter = 0;

    for (const item of articles) {
      if (idFilter && !idFilter.has(String(item.articleId))) {
        skippedByFilter += 1;
        continue;
      }
      if (menuFilter) {
        const mName = String(item.menuName || '').toLowerCase();
        const mId = String(item.menuId || '');
        if (!mName.includes(menuFilter) && mId !== args.menu.trim()) {
          skippedByFilter += 1;
          continue;
        }
      }

      const dest = await getDestContext(item);
      const done = dest.state.completed[item.articleId];
      if (done) {
        const htmlOk = args.skipHtml || (done.htmlFile && (await fileExists(path.join(dest.dir, done.htmlFile))));
        const pdfOk = args.skipPdf || (done.pdfFile && (await fileExists(path.join(dest.dir, done.pdfFile))));
        if (htmlOk && pdfOk) {
          skippedAlreadyDone += 1;
          continue;
        }
      }
      const prevFail = dest.state.failed[item.articleId];
      if (prevFail && prevFail.permanent && !args.retryFailed) {
        continue;
      }
      queue.push({ item, dest });
    }

    const targets = args.limit ? queue.slice(0, args.limit) : queue;
    const menuNote = args.menu ? ` | 게시판 필터: "${args.menu}"` : '';
    console.log(
      `[2/2단계] 백업 대상: ${targets.length}개 (이미 완료: ${skippedAlreadyDone}개${skippedByFilter ? `, 필터 제외: ${skippedByFilter}개` : ''}${menuNote})\n`
    );

    if (targets.length === 0) {
      await saveAllCheckpoints();
      console.log(`모든 대상 글이 이미 백업되어 있습니다!\n목차 열기: ${path.join(baseOutDir, 'index.html')}`);
      return;
    }

    if (!args.skipPdf) {
      pdfRenderer = new PdfRenderer({ chromium, executablePath });
    }

    let successCount = 0;
    let failCount = 0;

    for (let idx = 0; idx < targets.length; idx += 1) {
      if (shuttingDown) break;
      const { item, dest } = targets[idx];
      const prefix = `[${idx + 1}/${targets.length}]`;
      const shortTitle = (item.title || `#${item.articleId}`).slice(0, 38);
      process.stdout.write(`${prefix} #${item.articleId} "${shortTitle}" ... `);

      let scrapeRes = await scrapeArticle(page, {
        clubId: rootState.clubId,
        articleItem: item,
        debug: args.debug,
      });

      while (scrapeRes?.blocked) {
        console.log(`\n\n⚠️  ${scrapeRes.reason}`);
        console.log('   열린 Chrome 창에서 직접 로그인 또는 보안 확인을 완료해 주세요.');
        console.log('   (지금 멈추려면 Ctrl+C를 누르세요 — 다음 실행 시 자동으로 이어받기 됩니다.)');
        await waitForEnter(rl, '   해결 후 Enter를 누르면 이 글부터 이어서 진행합니다... ');
        process.stdout.write(`${prefix} #${item.articleId} 재시도 중 ... `);
        scrapeRes = await scrapeArticle(page, {
          clubId: rootState.clubId,
          articleItem: item,
          debug: args.debug,
        });
      }

      if (scrapeRes?.skipped) {
        console.log(`건너뜀 (${scrapeRes.reason})`);
        dest.state.failed[item.articleId] = {
          title: item.title,
          reason: scrapeRes.reason,
          permanent: true,
          updatedAt: new Date().toISOString(),
        };
        failCount += 1;
        await writeJson(dest.statePath, dest.state);
        continue;
      }

      if (scrapeRes?.error || !scrapeRes?.article) {
        console.log(`실패 (${scrapeRes?.error || '알 수 없는 오류'})`);
        dest.state.failed[item.articleId] = {
          title: item.title,
          reason: scrapeRes?.error || '알 수 없는 오류',
          permanent: false,
          updatedAt: new Date().toISOString(),
        };
        failCount += 1;
        await writeJson(dest.statePath, dest.state);
        await randomDelay(args.delay);
        continue;
      }

      const localized = await localizeArticleMedia(context, scrapeRes.article, {
        cafeOutDir: dest.dir,
      });

      const { datePrefix, display: dateDisplay } = normalizeDate(localized.writeDate);
      const baseFilename = `${datePrefix}_${localized.articleId}_${sanitizeFilename(localized.title, 48)}`;

      const htmlRelPath = `html/pages/${baseFilename}.html`;
      const htmlAbsPath = path.join(dest.dir, htmlRelPath);
      const pdfRelPath = `pdf/${baseFilename}.pdf`;
      const pdfAbsPath = path.join(dest.dir, pdfRelPath);

      const htmlContent = renderArticleHtml(localized, { cafeName: rootState.cafeName });

      const tempHtmlPath = args.skipHtml
        ? path.join(dest.dir, `.tmp_${localized.articleId}.html`)
        : htmlAbsPath;
      if (args.skipHtml) {
        await fs.writeFile(
          tempHtmlPath,
          htmlContent.replaceAll(`../assets/${localized.articleId}/`, `html/assets/${localized.articleId}/`),
          'utf8'
        );
      } else {
        await fs.writeFile(htmlAbsPath, htmlContent, 'utf8');
      }

      let pdfSaved = false;
      if (!args.skipPdf) {
        try {
          await pdfRenderer.htmlFileToPdf(tempHtmlPath, pdfAbsPath);
          pdfSaved = true;
        } catch (err) {
          console.log(`(PDF 변환 오류: ${err.message})`);
        }
      }

      if (args.skipHtml) {
        await fs.unlink(tempHtmlPath).catch(() => {});
      }

      delete dest.state.failed[localized.articleId];
      dest.state.completed[localized.articleId] = {
        articleId: localized.articleId,
        title: localized.title,
        menuName: localized.menuName || item.menuName || '기타',
        datePrefix,
        dateDisplay,
        commentCount: localized.comments?.length || 0,
        imageCount: localized.downloadedImageCount || 0,
        excerpt: extractExcerpt(localized.contentHtml),
        htmlFile: args.skipHtml ? null : htmlRelPath,
        pdfFile: pdfSaved ? pdfRelPath : null,
        url: localized.url,
        savedAt: new Date().toISOString(),
      };

      successCount += 1;
      const tags = [
        !args.skipHtml ? 'HTML' : null,
        pdfSaved ? 'PDF' : null,
        `이미지 ${localized.downloadedImageCount}`,
        `댓글 ${localized.comments?.length || 0}`,
      ]
        .filter(Boolean)
        .join(' · ');
      console.log(`✓ (${tags})`);

      if (successCount % 5 === 0) {
        await saveAllCheckpoints();
      }

      if (idx < targets.length - 1) {
        await randomDelay(args.delay);
      }
    }

    await saveAllCheckpoints();

    const totalDone = [...folderContexts.values()].reduce(
      (sum, fc) => sum + Object.keys(fc.state.completed || {}).length,
      0
    );

    console.log('\n=== 백업 완료 ===');
    console.log(`• 이번 실행 성공: ${successCount}개`);
    console.log(`• 이번 실행 실패/건너뜀: ${failCount}개`);
    console.log(`• 누적 백업 완료: ${totalDone}개 / 전체 ${articles.length}개`);
    console.log(`• 목차 파일(브라우저로 열기): ${path.join(baseOutDir, 'index.html')}\n`);
  } finally {
    process.off('SIGINT', handleSigint);
    if (pdfRenderer) await pdfRenderer.close();
    await context.close().catch(() => {});
    rl.close();
  }
}

main().catch((err) => {
  console.error('\n실행 중 오류가 발생했습니다:', err);
  process.exit(1);
});
