import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureDir, guessImageExt, runWithConcurrency, sleep } from './utils.mjs';

function buildStickerUrl(sticker) {
  if (!sticker?.url) return null;
  if (sticker.type && !sticker.url.includes('type=')) {
    return `${sticker.url}${sticker.url.includes('?') ? '&' : '?'}type=${encodeURIComponent(sticker.type)}`;
  }
  return sticker.url;
}

function normalizeCommentFromApi(raw) {
  return {
    id: String(raw.id ?? raw.commentId ?? ''),
    writer: raw.writer?.nick ?? raw.writerNick ?? raw.writer?.id ?? '알 수 없음',
    isReply: Boolean(raw.isRef || (raw.refId && raw.refId !== raw.id)),
    isArticleWriter: Boolean(raw.isArticleWriter || raw.writer?.isArticleWriter),
    isDeleted: Boolean(raw.isDeleted),
    writeDate: raw.updateDate ?? raw.writeDate ?? '',
    content: raw.content ?? '',
    imageUrl: raw.image?.url || raw.imageUrl || null,
    stickerUrl: buildStickerUrl(raw.sticker) || raw.stickerUrl || null,
    imageSrc: null,
    stickerSrc: null,
  };
}

async function detectPageBlockOrStatus(page) {
  const url = page.url();
  if (url.includes('nid.naver.com/nidlogin')) {
    return { blocked: true, reason: '네이버 로그인이 만료되었거나 로그인 페이지로 이동했습니다.' };
  }

  for (const frame of page.frames()) {
    try {
      const check = await frame.evaluate(() => {
        const text = (document.body?.innerText || '').slice(0, 2000);
        if (
          text.includes('자동입력 방지') ||
          text.includes('보안 확인') ||
          text.includes('비정상적인 접근') ||
          document.querySelector('#captcha, .captcha_wrap, iframe[src*="captcha"]')
        ) {
          return { blocked: true, reason: '보안 확인(캡차) 또는 일시적 접근 제한이 감지되었습니다.' };
        }
        if (
          text.includes('삭제되었거나 없는 게시글') ||
          text.includes('존재하지 않는 게시글') ||
          text.includes('게시글이 삭제')
        ) {
          return { skipped: true, reason: '삭제되었거나 존재하지 않는 게시글' };
        }
        if (
          text.includes('읽기 권한이 없습니다') ||
          text.includes('등급이 되어야 읽을 수')
        ) {
          return { skipped: true, reason: '열람 권한 없음' };
        }
        return null;
      });
      if (check) return check;
    } catch {
      // Cross-origin frame
    }
  }
  return null;
}

async function fetchRemainingCommentsViaApi(page, { clubId, articleId, firstComments, totalCount, capturedCommentApiUrl }) {
  const byId = new Map();
  for (const c of firstComments) {
    const key = c.id || `${c.writer}_${c.writeDate}_${c.content.slice(0, 20)}`;
    byId.set(key, c);
  }

  if (totalCount && byId.size >= totalCount) {
    return [...byId.values()];
  }

  // If comment count <= 100 and we already got all of them, skip extra fetch
  if (!totalCount && byId.size < 100) {
    return [...byId.values()];
  }

  const buildCommentPageUrl = (pageNum) => {
    if (capturedCommentApiUrl) {
      if (/\/comments\/pages\/\d+/.test(capturedCommentApiUrl)) {
        return capturedCommentApiUrl.replace(/\/comments\/pages\/\d+/, `/comments/pages/${pageNum}`);
      }
      const u = new URL(capturedCommentApiUrl);
      u.searchParams.set('page', String(pageNum));
      return u.toString();
    }
    return `https://apis.naver.com/cafe-web/cafe-articleapi/v2/cafes/${clubId}/articles/${articleId}/comments/pages/${pageNum}?requestFrom=A&orderBy=asc`;
  };

  for (let p = 1; p <= 50; p += 1) {
    const reqUrl = buildCommentPageUrl(p);
    const res = await page.evaluate(async (targetUrl) => {
      try {
        const r = await fetch(targetUrl, {
          credentials: 'include',
          headers: { Accept: 'application/json, text/plain, */*' },
        });
        if (!r.ok) return { ok: false, status: r.status };
        const data = await r.json();
        return { ok: true, data };
      } catch {
        return { ok: false };
      }
    }, reqUrl);

    if (!res.ok) break;
    const items =
      res.data?.comments?.items ??
      res.data?.result?.comments?.items ??
      res.data?.items ??
      [];
    if (!Array.isArray(items) || items.length === 0) break;

    let added = 0;
    for (const raw of items) {
      const normalized = normalizeCommentFromApi(raw);
      const key = normalized.id || `${normalized.writer}_${normalized.writeDate}_${normalized.content.slice(0, 20)}`;
      if (!byId.has(key)) {
        byId.set(key, normalized);
        added += 1;
      }
    }

    const hasNext =
      res.data?.hasNext ??
      res.data?.comments?.hasNext ??
      res.data?.result?.comments?.hasNext;
    if (hasNext === false || (p > 1 && added === 0)) break;
    if (totalCount && byId.size >= totalCount) break;
    await sleep(250);
  }

  return [...byId.values()];
}

async function extractArticleFromDom(page, fallbackItem) {
  const cafeMain = page.frame({ name: 'cafe_main' });
  const frames = cafeMain ? [cafeMain, page.mainFrame(), ...page.frames()] : [page.mainFrame(), ...page.frames()];

  for (const frame of frames) {
    if (!frame) continue;
    try {
      const data = await frame.evaluate(() => {
        const bodyEl =
          document.querySelector('.se-main-container') ||
          document.querySelector('.ContentRenderer') ||
          document.querySelector('.article_viewer') ||
          document.querySelector('.ArticleContentBox .article_container') ||
          document.querySelector('#tbody');

        if (!bodyEl) return null;

        // Clean scripts/styles inside body clone
        const clone = bodyEl.cloneNode(true);
        clone.querySelectorAll('script, noscript, .se-oglink-thumbnail-cover').forEach((el) => el.remove());

        const title =
          document.querySelector('.title_text, h3.title_text, .ArticleTitle .title_text, .tit_area h3')?.textContent?.trim() ||
          '';
        const menuName =
          document.querySelector('.link_board, .ArticleTitle .link_board')?.textContent?.trim() ||
          '';
        const writer =
          document.querySelector('.WriterInfo .nickname, .profile_info .nick, .nick_box .nickname')?.textContent?.trim() ||
          '';
        const writeDate =
          document.querySelector('.article_info .date, .WriterInfo .date')?.textContent?.trim() ||
          '';
        const readCount =
          document.querySelector('.article_info .count')?.textContent?.replace(/[^\d]/g, '') || '';

        const comments = [];
        const commentNodes = document.querySelectorAll(
          '.CommentBox .comment_list > li.CommentItem, .comment_list > li'
        );
        for (const li of commentNodes) {
          const isReply = li.classList.contains('CommentItem--reply') || li.classList.contains('reply');
          const cWriter = li.querySelector('.comment_nickname, .nickname')?.textContent?.trim() || '알 수 없음';
          const isArticleWriter = Boolean(li.querySelector('.comment_badge_writer, .badge_writer'));
          const cDate = li.querySelector('.comment_info_date, .date')?.textContent?.trim() || '';
          const cText = li.querySelector('.text_comment, .comment_text_view')?.textContent?.trim() || '';
          const isDeleted = li.classList.contains('CommentItem--deleted') || (!cText && !li.querySelector('img'));
          const cImg = li.querySelector('.comment_image img, .comment_attach img');
          const cSticker = li.querySelector('.comment_sticker img, .sticker img');

          comments.push({
            id: li.id || '',
            writer: cWriter,
            isReply,
            isArticleWriter,
            isDeleted,
            writeDate: cDate,
            content: cText,
            imageUrl: cImg?.getAttribute('data-lazy-src') || cImg?.src || null,
            stickerUrl: cSticker?.getAttribute('data-lazy-src') || cSticker?.src || null,
            imageSrc: null,
            stickerSrc: null,
          });
        }

        return {
          title,
          menuName,
          writer,
          writeDate,
          readCount,
          contentHtml: clone.innerHTML,
          comments,
          attachments: [],
        };
      });

      if (data && data.contentHtml) {
        return {
          articleId: fallbackItem.articleId,
          url: fallbackItem.url,
          title: data.title || fallbackItem.title,
          menuName: data.menuName || fallbackItem.menuName,
          writer: data.writer,
          writeDate: data.writeDate || fallbackItem.writeDate,
          readCount: data.readCount,
          contentHtml: data.contentHtml,
          comments: data.comments || [],
          attachments: data.attachments || [],
          source: 'dom',
        };
      }
    } catch {
      // ignore cross-origin frames
    }
  }
  return null;
}

export async function scrapeArticle(page, { clubId, articleItem, debug = false }) {
  const targetUrl =
    articleItem.url ||
    `https://cafe.naver.com/f-e/cafes/${clubId}/articles/${articleItem.articleId}`;

  // Strategy 1: Direct internal API fetch inside authenticated cafe.naver.com page context
  if (clubId) {
    const apiRes = await fetchArticleViaApi(page, { clubId, articleId: articleItem.articleId });
    if (debug) {
      console.log(
        `\n  [debug api #${articleItem.articleId}] status=${apiRes.status}, ok=${apiRes.ok}, hasArticle=${Boolean(apiRes.data?.result?.article)}, comments=${apiRes.data?.result?.comments?.items?.length ?? 0}`
      );
    }

    if (apiRes.ok && (apiRes.data?.result?.article || apiRes.data?.article)) {
      const result = apiRes.data.result || apiRes.data;
      const art = result.article || {};

      let contentHtml = preprocessSmartEditorHtml(art.contentHtml || '');
      if (!contentHtml || contentHtml.trim().length < 5) {
        const domRes = await scrapeArticleViaNavigation(page, { clubId, articleItem, targetUrl });
        if (domRes?.article?.contentHtml) {
          contentHtml = domRes.article.contentHtml;
        }
      }

      const initialCommentItems = result.comments?.items ?? art.comments?.items ?? [];
      const firstComments = Array.isArray(initialCommentItems)
        ? initialCommentItems.map(normalizeCommentFromApi)
        : [];
      const totalCommentCount =
        art.commentCount ?? result.comments?.count ?? firstComments.length;

      const allComments = await fetchRemainingCommentsViaApi(page, {
        clubId: clubId || art.cafeId || result.cafe?.id,
        articleId: articleItem.articleId,
        firstComments,
        totalCount: totalCommentCount,
        capturedCommentApiUrl: null,
      });

      const rawAttaches = result.attaches || art.attaches || [];
      const attachments = Array.isArray(rawAttaches)
        ? rawAttaches.map((att) => ({
            name: att.name || att.fileName || '첨부파일',
            url: att.url || att.downloadUrl || '',
          }))
        : [];

      return {
        article: {
          articleId: String(articleItem.articleId),
          url: targetUrl,
          title: art.subject || articleItem.title,
          menuName: art.menu?.name || result.menu?.name || articleItem.menuName,
          writer: art.writer?.nick || art.writer?.memberKey || '',
          writeDate: art.writeDate ?? articleItem.writeDate,
          readCount: art.readCount ?? '',
          contentHtml,
          comments: allComments,
          attachments,
          source: 'api',
        },
      };
    }

    if (apiRes.status === 401) {
      return { blocked: true, reason: '네이버 로그인 세션이 만료되었습니다 (HTTP 401).' };
    }
    if (apiRes.status === 403 || apiRes.status === 404) {
      const errCode = apiRes.data?.errorCode || apiRes.data?.result?.errorCode || '';
      const errMsg = apiRes.data?.errorMessage || apiRes.data?.result?.message || '';
      if (/NOT_FOUND|DELETED|삭제|존재하지/i.test(`${errCode} ${errMsg}`)) {
        return { skipped: true, reason: errMsg || '삭제되었거나 존재하지 않는 게시글' };
      }
      if (/NO_AUTH|권한|등급/i.test(`${errCode} ${errMsg}`)) {
        return { skipped: true, reason: errMsg || '열람 권한 없음' };
      }
    }
    if (apiRes.status === 429) {
      return { blocked: true, reason: '요청이 일시적으로 제한되었습니다 (HTTP 429). 잠시 후 다시 진행해 주세요.' };
    }
  }

  // Strategy 2: Full page navigation + DOM fallback
  return scrapeArticleViaNavigation(page, { clubId, articleItem, targetUrl });
}

async function fetchArticleViaApi(page, { clubId, articleId }) {
  const apiUrl = `https://apis.naver.com/cafe-web/cafe-articleapi/v2.1/cafes/${clubId}/articles/${articleId}?useCafeId=true&requestFrom=A`;
  return page.evaluate(async (url) => {
    try {
      const r = await fetch(url, {
        credentials: 'include',
        headers: { Accept: 'application/json, text/plain, */*' },
      });
      const text = await r.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        // non-JSON response
      }
      return { ok: r.ok, status: r.status, data };
    } catch (err) {
      return { ok: false, status: 0, error: String(err) };
    }
  }, apiUrl);
}

function preprocessSmartEditorHtml(html) {
  if (!html) return '';
  let out = String(html);

  // Extract video thumbnail metadata from SmartEditor v2_video script blocks and inject into empty video container
  const videoThumbById = new Map();
  const moduleRegex =
    /<script\b[^>]*class="[^"]*__se_module_data[^"]*"[^>]*data-module(?:-v2)?=(?:'([^']*)'|"([^"]*)")[^>]*><\/script>/gi;

  for (const m of out.matchAll(moduleRegex)) {
    const rawJson = (m[1] || m[2] || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    if (!rawJson.includes('v2_video')) continue;
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed?.type === 'v2_video' && parsed?.id) {
        videoThumbById.set(parsed.id, {
          thumbnail: parsed.data?.thumbnail || '',
          title: parsed.data?.mediaMeta?.title || '첨부 동영상',
        });
      }
    } catch {
      // ignore malformed JSON
    }
  }

  for (const [vidId, meta] of videoThumbById.entries()) {
    const escapedId = vidId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const divRegex = new RegExp(
      `(<div\\b[^>]*id="${escapedId}"[^>]*>)\\s*(</div>)`,
      'i'
    );
    const thumbHtml = meta.thumbnail
      ? `<div class="video-placeholder"><img src="${meta.thumbnail}" alt="동영상 썸네일" /><div class="video-badge">▶ 동영상 (원본 게시글에서 재생)</div></div>`
      : `<div class="video-placeholder video-placeholder-empty"><div class="video-badge">▶ 동영상 (원본 게시글에서 재생)</div></div>`;
    out = out.replace(divRegex, `$1${thumbHtml}$2`);
  }

  // Strip embedded <script> tags so raw SmartEditor metadata doesn't pollute HTML
  out = out.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  return out;
}

async function scrapeArticleViaNavigation(page, { clubId, articleItem, targetUrl }) {
  try {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

    for (let i = 0; i < 25; i += 1) {
      const status = await detectPageBlockOrStatus(page);
      if (status) return status;

      const hasDomBody = await Promise.any(
        page.frames().map(async (f) => {
          const ok = await f
            .evaluate(() =>
              Boolean(
                document.querySelector(
                  '.se-main-container, .ContentRenderer, .article_viewer, #tbody'
                )
              )
            )
            .catch(() => false);
          if (!ok) throw new Error('not-ready');
          return true;
        })
      ).catch(() => false);

      if (hasDomBody && i >= 4) break;
      await sleep(350);
    }

    const status = await detectPageBlockOrStatus(page);
    if (status) return status;

    const domArticle = await extractArticleFromDom(page, articleItem);
    if (domArticle) {
      return { article: domArticle };
    }
    return { error: '게시글 본문을 찾을 수 없습니다 (비공개/삭제/로딩 지연).' };
  } catch (err) {
    return { error: `페이지 이동 오류: ${err.message}` };
  }
}

function normalizeImageUrl(rawUrl) {
  if (!rawUrl) return null;
  let url = rawUrl.trim().replace(/&amp;/g, '&');
  if (url.startsWith('//')) url = `https:${url}`;
  if (!/^https?:\/\//i.test(url)) return null;
  return url;
}

function buildOriginalImageCandidates(url) {
  const candidates = [];
  // Prefer full original resolution by stripping ?type=w... on Naver Cafe CDN
  if (/cafeptthumb-phinf\.pstatic\.net|cafefiles\.pstatic\.net/i.test(url) && /[?&]type=w\d+/i.test(url)) {
    const stripped = url.split('?')[0];
    if (stripped) candidates.push(stripped);
  }
  candidates.push(url);
  return [...new Set(candidates)];
}

async function downloadSingleImage(context, rawUrl, destDir, baseName) {
  const url = normalizeImageUrl(rawUrl);
  if (!url) return null;

  const urlCandidates = buildOriginalImageCandidates(url);
  const headerVariants = [{ Referer: 'https://cafe.naver.com/' }, {}];
  for (const targetUrl of urlCandidates) {
    for (const headers of headerVariants) {
      try {
        const res = await context.request.get(targetUrl, { headers, timeout: 20000 });
        if (!res.ok()) continue;

        const buffer = await res.body();
        if (!buffer || buffer.length < 20) continue;

        const contentType = res.headers()['content-type'] || '';
        if (contentType.toLowerCase().includes('text/html')) continue;

        const ext = guessImageExt(targetUrl, contentType);
        const filename = `${baseName}${ext}`;
        await ensureDir(destDir);
        await fs.writeFile(path.join(destDir, filename), buffer);
        return filename;
      } catch {
        // try next variant
      }
    }
  }
  return null;
}

export async function localizeArticleMedia(context, article, { cafeOutDir }) {
  const articleAssetsDir = path.join(cafeOutDir, 'html', 'assets', String(article.articleId));
  const relPrefix = `../assets/${article.articleId}`;

  const downloadedMap = new Map();
  const pendingJobs = [];
  const queuedUrls = new Set();
  let imgCounter = 0;

  // 1. Collect unique <img> URLs inside contentHtml
  const imgTagRegex = /<img\b[^>]*>/gi;
  const matches = [...String(article.contentHtml || '').matchAll(imgTagRegex)];
  const matchUrls = [];

  for (const match of matches) {
    const tag = match[0];
    const getAttr = (name) => {
      const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
      return m ? m[1] ?? m[2] ?? m[3] ?? '' : '';
    };
    const candidateUrl =
      getAttr('data-lazy-src') ||
      getAttr('data-src') ||
      getAttr('data-original') ||
      getAttr('src');
    const normalized = normalizeImageUrl(candidateUrl);
    matchUrls.push(normalized);

    if (normalized && !queuedUrls.has(normalized)) {
      queuedUrls.add(normalized);
      imgCounter += 1;
      pendingJobs.push({
        url: normalized,
        baseName: `img_${String(imgCounter).padStart(3, '0')}`,
      });
    }
  }

  // 2. Collect unique comment images & stickers
  let commentMediaCounter = 0;
  for (const c of article.comments || []) {
    for (const [rawUrl, prefix] of [
      [c.imageUrl, 'comment'],
      [c.stickerUrl, 'sticker'],
    ]) {
      const normalized = normalizeImageUrl(rawUrl);
      if (normalized && !queuedUrls.has(normalized)) {
        queuedUrls.add(normalized);
        commentMediaCounter += 1;
        pendingJobs.push({
          url: normalized,
          baseName: `${prefix}_${String(commentMediaCounter).padStart(3, '0')}`,
        });
      }
    }
  }

  // 3. Download all images for this article in parallel (up to 6 concurrent CDN requests)
  await runWithConcurrency(pendingJobs, 6, async (job) => {
    const localFilename = await downloadSingleImage(context, job.url, articleAssetsDir, job.baseName);
    if (localFilename) {
      downloadedMap.set(job.url, localFilename);
    }
  });

  // 4. Rewrite <img> tags in contentHtml from end to start
  let updatedHtml = String(article.contentHtml || '');
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const match = matches[i];
    const normalized = matchUrls[i];
    const localFilename = normalized ? downloadedMap.get(normalized) : null;
    if (!localFilename) continue;

    const tag = match[0];
    const localSrc = `${relPrefix}/${localFilename}`;
    let cleanedTag = tag.replace(
      /\s+(?:data-lazy-src|data-src|data-original|srcset|loading)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
      ''
    );
    if (/\bsrc\s*=/i.test(cleanedTag)) {
      cleanedTag = cleanedTag.replace(
        /\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
        `src="${localSrc}"`
      );
    } else {
      cleanedTag = cleanedTag.replace(/<img\b/i, `<img src="${localSrc}"`);
    }

    updatedHtml =
      updatedHtml.slice(0, match.index) +
      cleanedTag +
      updatedHtml.slice(match.index + tag.length);
  }

  // 5. Rewrite comment media paths
  const updatedComments = (article.comments || []).map((c) => {
    const nextComment = { ...c };
    if (c.imageUrl) {
      const normalized = normalizeImageUrl(c.imageUrl);
      const localFilename = normalized ? downloadedMap.get(normalized) : null;
      nextComment.imageSrc = localFilename ? `${relPrefix}/${localFilename}` : c.imageUrl;
    }
    if (c.stickerUrl) {
      const normalized = normalizeImageUrl(c.stickerUrl);
      const localFilename = normalized ? downloadedMap.get(normalized) : null;
      nextComment.stickerSrc = localFilename ? `${relPrefix}/${localFilename}` : c.stickerUrl;
    }
    return nextComment;
  });

  return {
    ...article,
    contentHtml: updatedHtml,
    comments: updatedComments,
    downloadedImageCount: downloadedMap.size,
  };
}
