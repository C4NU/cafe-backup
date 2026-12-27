import { sleep } from './utils.mjs';

function extractClubIdFromText(text) {
  if (!text) return null;
  const patterns = [
    /\/cafes\/(\d+)/i,
    /[?&](?:search\.)?clubid=(\d+)/i,
    /[?&]cafeId=(\d+)/i,
  ];
  for (const re of patterns) {
    const m = String(text).match(re);
    if (m) return m[1];
  }
  return null;
}

function extractArticleIdFromUrl(url) {
  if (!url) return null;
  const patterns = [
    /\/articles\/(\d+)/i,
    /[?&]articleid=(\d+)/i,
    /ArticleRead\.nhn[^#]*articleid=(\d+)/i,
  ];
  for (const re of patterns) {
    const m = String(url).match(re);
    if (m) return m[1];
  }
  return null;
}

function pickArrayFromResponse(json) {
  if (!json || typeof json !== 'object') return null;
  const candidates = [
    json?.message?.result?.articleList,
    json?.result?.articleList,
    json?.result?.articles,
    json?.result?.items,
    json?.articleList,
    json?.articles,
    json?.items,
    json?.data?.articleList,
    json?.data?.items,
  ];
  for (const arr of candidates) {
    if (Array.isArray(arr) && arr.length > 0) {
      const sample = arr[0];
      if (sample && (sample.articleId || sample.articleid || sample.id)) {
        return arr;
      }
    }
  }
  return null;
}

function normalizeArticleItem(raw, clubId) {
  const articleId = String(raw.articleId ?? raw.articleid ?? raw.id ?? '').trim();
  if (!articleId || !/^\d+$/.test(articleId)) return null;

  const resolvedClubId = String(raw.cafeId ?? raw.clubid ?? raw.clubId ?? clubId ?? '').trim();
  const title = raw.subject ?? raw.title ?? raw.articleSubject ?? '';
  const menuName =
    raw.clubMenu?.menuname ??
    raw.menuName ??
    raw.menuname ??
    raw.boardName ??
    raw.menu?.name ??
    '';
  const menuId = raw.menuid ?? raw.menuId ?? raw.clubMenu?.menuid ?? raw.menu?.id ?? null;
  const writeDate =
    raw.writeDateTimestamp ??
    raw.writeDate ??
    raw.rawWriteDate ??
    raw.formattedWriteDate ??
    '';

  let url = raw.url || '';
  if (!url && resolvedClubId) {
    url = `https://cafe.naver.com/f-e/cafes/${resolvedClubId}/articles/${articleId}`;
  }

  return {
    articleId,
    clubId: resolvedClubId || null,
    menuId: menuId !== null && menuId !== undefined ? String(menuId) : null,
    title: String(title || '').trim(),
    menuName: String(menuName || '').trim(),
    writeDate,
    url,
  };
}

export function createContextNetworkTracker(context) {
  const state = {
    clubId: null,
    cafeName: null,
    cafeUrl: null,
    memberKey: null,
    listApiUrl: null,
    listApiSampleCount: 0,
    seenApis: [],
    byPage: new WeakMap(),
  };

  const getPageState = (page) => {
    if (!state.byPage.has(page)) {
      state.byPage.set(page, {
        clubId: null,
        cafeName: null,
        cafeUrl: null,
        memberKey: null,
        listApiUrl: null,
        listApiSampleCount: 0,
        seenApis: [],
      });
    }
    return state.byPage.get(page);
  };

  const listeners = new Map();

  const attachPage = (page) => {
    if (listeners.has(page)) return;
    const pState = getPageState(page);

    const onResponse = async (response) => {
      try {
        const url = response.url();
        if (!url.includes('naver.com')) return;

        const foundClubId = extractClubIdFromText(url);
        if (foundClubId) {
          pState.clubId = foundClubId;
          state.clubId = foundClubId;
        }

        const memberMatch = url.match(/\/members\/([^/?#]+)/i) || url.match(/[?&]memberKey=([^&]+)/i);
        if (memberMatch && memberMatch[1] && memberMatch[1] !== 'me') {
          const mk = decodeURIComponent(memberMatch[1]);
          pState.memberKey = mk;
          state.memberKey = mk;
        }

        if (!url.includes('apis.naver.com/cafe-web/')) return;
        const contentType = response.headers()['content-type'] || '';
        if (!contentType.includes('json')) return;
        if (response.status() !== 200) return;

        if (pState.seenApis.length < 40 && !pState.seenApis.includes(url)) {
          pState.seenApis.push(url);
        }
        if (state.seenApis.length < 60 && !state.seenApis.includes(url)) {
          state.seenApis.push(url);
        }

        const lower = url.toLowerCase();
        const looksLikeMemberArticles =
          (lower.includes('member') || lower.includes('activity') || lower.includes('my')) &&
          lower.includes('article') &&
          !lower.includes('comment') &&
          !lower.includes('like');

        const json = await response.json().catch(() => null);
        if (!json) return;

        const cafeNameCandidate =
          json?.message?.result?.cafeName ||
          json?.result?.cafeName ||
          json?.result?.cafe?.name ||
          json?.cafeName;
        if (cafeNameCandidate && typeof cafeNameCandidate === 'string') {
          pState.cafeName = cafeNameCandidate.trim();
          state.cafeName = cafeNameCandidate.trim();
        }
        const cafeIdCandidate =
          json?.message?.result?.cafeId ||
          json?.result?.cafeId ||
          json?.result?.cafe?.id;
        if (cafeIdCandidate && /^\d+$/.test(String(cafeIdCandidate))) {
          pState.clubId = String(cafeIdCandidate);
          state.clubId = String(cafeIdCandidate);
        }

        if (looksLikeMemberArticles) {
          const arr = pickArrayFromResponse(json);
          if (arr && arr.length > 0) {
            pState.listApiUrl = url;
            pState.listApiSampleCount = arr.length;
            state.listApiUrl = url;
            state.listApiSampleCount = arr.length;
          }
        }
      } catch {
        // Ignore non-JSON or closed responses
      }
    };

    page.on('response', onResponse);
    listeners.set(page, onResponse);
  };

  for (const existingPage of context.pages()) {
    attachPage(existingPage);
  }
  const onNewPage = (newPage) => attachPage(newPage);
  context.on('page', onNewPage);

  return {
    state,
    getPageState,
    detach() {
      context.off('page', onNewPage);
      for (const [page, fn] of listeners.entries()) {
        page.off('response', fn);
      }
      listeners.clear();
    },
  };
}

export async function pickActiveCafePage(context, tracker) {
  const pages = context.pages().filter((p) => !p.isClosed());
  if (pages.length === 0) return null;
  if (pages.length === 1) return pages[0];

  const scored = [];
  for (let idx = 0; idx < pages.length; idx += 1) {
    const p = pages[idx];
    const url = p.url();
    const pState = tracker.getPageState(p);
    let score = idx; // slightly prefer newer tabs
    if (url.includes('cafe.naver.com') && !url.includes('section.cafe.naver.com')) score += 100;
    if (pState.listApiUrl) score += 200;
    if (/member|articles|my|activity/i.test(url)) score += 50;
    const hasCafeMainFrame = Boolean(p.frame({ name: 'cafe_main' }));
    if (hasCafeMainFrame) score += 40;
    try {
      const visible = await p.evaluate(() => document.visibilityState === 'visible');
      if (visible) score += 30;
    } catch {
      // ignore
    }
    scored.push({ page: p, score, url });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored[0].page;
}

async function detectCafeMetadataFromPage(page, trackerState) {
  const urls = [page.url(), ...page.frames().map((f) => f.url())];
  for (const u of urls) {
    const cid = extractClubIdFromText(u);
    if (cid && !trackerState.clubId) trackerState.clubId = cid;
  }

  // Try to read clubId and cafe name from DOM globals
  for (const frame of page.frames()) {
    try {
      const info = await frame.evaluate(() => {
        const gClubId =
          window.g_sClubId ||
          window.clubid ||
          document.querySelector('input[name="clubid"]')?.value ||
          document.querySelector('meta[property="og:url"]')?.content ||
          '';
        const title =
          document.querySelector('.cafe_name, .tit_cafe, h1.d-none, .cafe-name')?.textContent?.trim() ||
          document.title ||
          '';
        return { gClubId, title, href: location.href };
      });
      const cid = extractClubIdFromText(info.gClubId) || (/^\d+$/.test(String(info.gClubId)) ? String(info.gClubId) : null);
      if (cid && !trackerState.clubId) trackerState.clubId = cid;
      if (!trackerState.cafeName && info.title && !info.title.includes('네이버 로그인')) {
        const cleaned = info.title.replace(/\s*:\s*네이버\s*카페.*$/i, '').trim();
        if (cleaned) trackerState.cafeName = cleaned;
      }
    } catch {
      // Cross-origin frame
    }
  }

  // Derive cafe URL
  try {
    const current = new URL(page.url());
    if (current.hostname.includes('cafe.naver.com')) {
      const seg = current.pathname.split('/').filter(Boolean)[0];
      if (seg && seg !== 'f-e' && seg !== 'ca-fe') {
        trackerState.cafeUrl = `https://cafe.naver.com/${seg}`;
      } else if (trackerState.clubId) {
        trackerState.cafeUrl = `https://cafe.naver.com/f-e/cafes/${trackerState.clubId}`;
      }
    }
  } catch {
    // ignore
  }
}

async function collectViaCapturedApi(page, trackerState) {
  if (!trackerState.listApiUrl) return [];

  console.log('  → 감지된 작성글 목록 API를 통해 전체 목록을 수집합니다...');
  const collected = new Map();

  const buildPageUrl = (baseUrl, pageNum) => {
    const u = new URL(baseUrl);
    const pageKeys = ['page', 'search.page', 'pageNum', 'pageIndex'];
    let replaced = false;
    for (const k of pageKeys) {
      if (u.searchParams.has(k)) {
        u.searchParams.set(k, String(pageNum));
        replaced = true;
        break;
      }
    }
    if (!replaced) {
      // Check path-based /pages/1
      if (/\/pages\/\d+/.test(u.pathname)) {
        u.pathname = u.pathname.replace(/\/pages\/\d+/, `/pages/${pageNum}`);
      } else {
        u.searchParams.set('page', String(pageNum));
      }
    }
    return u.toString();
  };

  for (let pageNum = 1; pageNum <= 300; pageNum += 1) {
    const reqUrl = buildPageUrl(trackerState.listApiUrl, pageNum);
    const res = await page.evaluate(async (targetUrl) => {
      try {
        const r = await fetch(targetUrl, {
          credentials: 'include',
          headers: { Accept: 'application/json, text/plain, */*' },
        });
        if (!r.ok) return { ok: false, status: r.status };
        const data = await r.json();
        return { ok: true, data };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }, reqUrl);

    if (!res.ok) {
      if (pageNum === 1) return [];
      break;
    }

    const arr = pickArrayFromResponse(res.data);
    if (!arr || arr.length === 0) break;

    let addedThisPage = 0;
    for (const raw of arr) {
      const item = normalizeArticleItem(raw, trackerState.clubId);
      if (item && !collected.has(item.articleId)) {
        collected.set(item.articleId, item);
        addedThisPage += 1;
      }
    }

    process.stdout.write(`\r  → API 페이지 ${pageNum} 수집 완료 (누적 ${collected.size}개)`);

    // Check explicit hasNext === false
    const hasNext =
      res.data?.message?.result?.hasNext ??
      res.data?.result?.hasNext ??
      res.data?.hasNext;
    if (hasNext === false || addedThisPage === 0) break;

    await sleep(350);
  }

  if (collected.size > 0) console.log('');
  return [...collected.values()];
}

async function extractArticlesFromFrame(frame, clubId) {
  return frame.evaluate((fallbackClubId) => {
    const items = [];
    const seen = new Set();

    const links = Array.from(
      document.querySelectorAll(
        'a[href*="/articles/"], a[href*="articleid="], a[href*="ArticleRead"]'
      )
    );

    for (const a of links) {
      const href = a.href || a.getAttribute('href') || '';
      if (!href || href.startsWith('javascript:')) continue;

      const m = href.match(/\/articles\/(\d+)/i) || href.match(/[?&]articleid=(\d+)/i);
      if (!m) continue;
      const articleId = m[1];
      if (seen.has(articleId)) continue;

      const titleText = (a.textContent || '').replace(/\s+/g, ' ').trim();
      // Skip pure comment-count links like "[3]" or "3"
      if (!titleText || /^\[?\d+\]?$/.test(titleText)) continue;

      const row = a.closest('tr, li, .article_item, .board_list_item, [class*="ArticleItem"]');
      let dateText = '';
      let menuName = '';
      if (row) {
        const dateEl = row.querySelector(
          '.td_date, .date, time, [class*="date"], [class*="Date"]'
        );
        if (dateEl) dateText = dateEl.textContent.trim();
        const menuEl = row.querySelector(
          '.link_name, .board_name, .menu_name, [class*="board"], [class*="menu"]'
        );
        if (menuEl && menuEl !== a) menuName = menuEl.textContent.trim();
      }

      const clubMatch = href.match(/\/cafes\/(\d+)/i) || href.match(/[?&]clubid=(\d+)/i);
      const resolvedClubId = clubMatch ? clubMatch[1] : fallbackClubId;

      seen.add(articleId);
      items.push({
        articleId,
        clubId: resolvedClubId || null,
        title: titleText,
        menuName,
        writeDate: dateText,
        url: href.startsWith('http')
          ? href
          : resolvedClubId
            ? `https://cafe.naver.com/f-e/cafes/${resolvedClubId}/articles/${articleId}`
            : href,
      });
    }
    return items;
  }, clubId);
}

async function clickNextPagination(frame) {
  return frame.evaluate(() => {
    const containers = Array.from(
      document.querySelectorAll(
        '.prev-next, .Pagination, .pagination, .paginate, [class*="Pagination"], [class*="paging"]'
      )
    );

    for (const box of containers) {
      // 1) Find active/current page button and click the next sibling numeric button
      const current = box.querySelector(
        'a.on, button.on, a[aria-current="page"], button[aria-current="page"], strong, .btn.number[aria-pressed="true"], [class*="active"]'
      );
      if (current) {
        let nextEl = current.nextElementSibling;
        while (nextEl) {
          const text = (nextEl.textContent || '').trim();
          const isBtn = nextEl.tagName === 'A' || nextEl.tagName === 'BUTTON';
          const innerBtn = isBtn ? nextEl : nextEl.querySelector('a, button');
          if (innerBtn && !innerBtn.disabled && (/^\d+$/.test(text) || /다음/.test(text))) {
            innerBtn.click();
            return { clicked: true, label: text || 'next' };
          }
          nextEl = nextEl.nextElementSibling;
        }
      }

      // 2) Explicit next button
      const nextBtn = box.querySelector(
        'a.pgR, button.btn_next, a.btn_next, button[aria-label*="다음"], a[aria-label*="다음"], [class*="next"]'
      );
      if (nextBtn && !nextBtn.disabled && nextBtn.getAttribute('aria-disabled') !== 'true') {
        nextBtn.click();
        return { clicked: true, label: 'next-btn' };
      }
    }

    // 3) "더보기" / Load more button (mobile/infinite list)
    const moreBtns = Array.from(document.querySelectorAll('button, a')).filter((el) =>
      /더보기|더 보기/.test((el.textContent || '').trim())
    );
    if (moreBtns.length > 0 && !moreBtns[0].disabled) {
      moreBtns[0].click();
      return { clicked: true, label: 'more' };
    }

    return { clicked: false };
  });
}

async function collectViaDomPagination(page, trackerState) {
  console.log('  → 화면의 작성글 목록과 페이지 버튼을 순회하며 수집합니다...');
  const collected = new Map();

  // Pick the frame that actually contains article links
  const pickTargetFrame = async () => {
    const cafeMain = page.frame({ name: 'cafe_main' });
    const frames = cafeMain ? [cafeMain, page.mainFrame(), ...page.frames()] : [page.mainFrame(), ...page.frames()];
    const checked = new Set();
    for (const f of frames) {
      if (!f || checked.has(f)) continue;
      checked.add(f);
      try {
        const items = await extractArticlesFromFrame(f, trackerState.clubId);
        if (items.length > 0) return { frame: f, items };
      } catch {
        // ignore
      }
    }
    return { frame: null, items: [] };
  };

  let { frame, items } = await pickTargetFrame();
  if (!frame || items.length === 0) return [];

  for (let pageStep = 1; pageStep <= 300; pageStep += 1) {
    let added = 0;
    for (const item of items) {
      if (!collected.has(item.articleId)) {
        collected.set(item.articleId, item);
        added += 1;
      }
    }
    process.stdout.write(`\r  → 화면 ${pageStep}페이지 수집 완료 (누적 ${collected.size}개)`);

    const prevSig = items.map((i) => i.articleId).join(',');
    const nav = await clickNextPagination(frame);
    if (!nav.clicked) break;

    // Wait for list to update
    let updated = false;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await sleep(350);
      try {
        const nextItems = await extractArticlesFromFrame(frame, trackerState.clubId);
        const nextSig = nextItems.map((i) => i.articleId).join(',');
        if (nextItems.length > 0 && nextSig !== prevSig) {
          items = nextItems;
          updated = true;
          break;
        }
      } catch {
        // Frame might have reloaded; re-acquire
        const picked = await pickTargetFrame();
        if (picked.frame && picked.items.length > 0) {
          const nextSig = picked.items.map((i) => i.articleId).join(',');
          if (nextSig !== prevSig) {
            frame = picked.frame;
            items = picked.items;
            updated = true;
            break;
          }
        }
      }
    }

    if (!updated && added === 0) break;
    if (!updated) break;
  }

  if (collected.size > 0) console.log('');
  return [...collected.values()];
}

export async function collectMyArticles(page, tracker) {
  const pState = tracker.getPageState ? tracker.getPageState(page) : tracker.state;
  const activeState = {
    clubId: pState.clubId || null,
    cafeName: pState.cafeName || null,
    cafeUrl: pState.cafeUrl || null,
    memberKey: pState.memberKey || tracker.state.memberKey || null,
    listApiUrl: pState.listApiUrl || tracker.state.listApiUrl || null,
    seenApis: pState.seenApis?.length ? pState.seenApis : tracker.state.seenApis,
  };

  await detectCafeMetadataFromPage(page, activeState);

  let articles = await collectViaCapturedApi(page, activeState);
  if (articles.length === 0) {
    articles = await collectViaDomPagination(page, activeState);
  }

  // Backfill clubId from collected items if still missing
  if (!activeState.clubId) {
    const withClub = articles.find((a) => a.clubId);
    if (withClub) activeState.clubId = withClub.clubId;
  }

  // Ensure every item has a clean canonical URL when clubId is known
  const normalized = articles.map((a) => {
    const cid = a.clubId || activeState.clubId;
    return {
      ...a,
      clubId: cid,
      url: cid
        ? `https://cafe.naver.com/f-e/cafes/${cid}/articles/${a.articleId}`
        : a.url,
    };
  });

  // Sort newest first by articleId descending
  normalized.sort((a, b) => Number(b.articleId) - Number(a.articleId));

  return {
    clubId: activeState.clubId,
    cafeName: activeState.cafeName || (activeState.clubId ? `NaverCafe_${activeState.clubId}` : 'NaverCafe'),
    cafeUrl: activeState.cafeUrl || page.url(),
    articles: normalized,
  };
}
