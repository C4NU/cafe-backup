import { escapeHtml, normalizeDate, stripHtmlTags } from './utils.mjs';

const ARTICLE_STYLES = `
  :root {
    --text: #1f2328;
    --muted: #656d76;
    --border: #d0d7de;
    --bg: #ffffff;
    --subtle-bg: #f6f8fa;
    --accent: #03c75a;
    --reply-bg: #f9fbfd;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 32px 20px 64px;
    background: #f4f5f7;
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", "Malgun Gothic", "Noto Sans KR", sans-serif;
    line-height: 1.75;
    word-break: break-word;
  }
  .container {
    max-width: 860px;
    margin: 0 auto;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 40px 44px;
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04);
  }
  .article-header {
    border-bottom: 1px solid var(--border);
    padding-bottom: 18px;
    margin-bottom: 28px;
  }
  .breadcrumb {
    font-size: 13px;
    color: var(--accent);
    font-weight: 600;
    margin-bottom: 8px;
  }
  .article-title {
    margin: 0 0 14px;
    font-size: 26px;
    line-height: 1.35;
    font-weight: 700;
  }
  .article-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 18px;
    font-size: 13px;
    color: var(--muted);
  }
  .article-meta a {
    color: var(--muted);
    text-decoration: underline;
  }
  .article-body {
    font-size: 15.5px;
    min-height: 80px;
  }
  .article-body img {
    max-width: 100%;
    height: auto !important;
    display: block;
    margin: 14px auto;
    border-radius: 4px;
  }
  .article-body p {
    margin: 0.6em 0;
  }
  .article-body blockquote {
    margin: 16px 0;
    padding: 10px 16px;
    border-left: 4px solid var(--accent);
    background: var(--subtle-bg);
    color: #333;
  }
  .article-body pre, .article-body code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 13.5px;
  }
  .article-body pre {
    background: var(--subtle-bg);
    padding: 14px;
    border-radius: 8px;
    overflow-x: auto;
    border: 1px solid var(--border);
  }
  .article-body table {
    width: 100%;
    border-collapse: collapse;
    margin: 16px 0;
    font-size: 14px;
  }
  .article-body th, .article-body td {
    border: 1px solid var(--border);
    padding: 8px 10px;
  }
  .article-body iframe {
    max-width: 100%;
  }
  .article-body .se-text-paragraph-align-center,
  .article-body .se-section-align-center {
    text-align: center;
  }
  .article-body .se-text-paragraph-align-right,
  .article-body .se-section-align-right {
    text-align: right;
  }
  .article-body .se-caption {
    font-size: 13px;
    color: var(--muted);
    text-align: center;
    margin-top: 4px;
    margin-bottom: 14px;
  }
  .article-body .se-fs-fs11 { font-size: 11px; }
  .article-body .se-fs-fs13 { font-size: 13px; }
  .article-body .se-fs-fs15 { font-size: 15px; }
  .article-body .se-fs-fs16 { font-size: 16px; }
  .article-body .se-fs-fs19 { font-size: 19px; }
  .article-body .se-fs-fs24 { font-size: 24px; }
  .article-body .se-fs-fs28 { font-size: 28px; }
  .article-body .se-oglink-box,
  .article-body .se-module-oglink {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 12px 14px;
    margin: 12px 0;
    background: var(--subtle-bg);
  }
  .article-body .video-placeholder {
    position: relative;
    max-width: 640px;
    margin: 14px auto;
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
    background: #111;
    break-inside: avoid;
  }
  .article-body .video-placeholder img {
    margin: 0;
    width: 100%;
    border-radius: 0;
    opacity: 0.92;
  }
  .article-body .video-badge {
    padding: 8px 12px;
    background: #1f2328;
    color: #fff;
    font-size: 12.5px;
    font-weight: 600;
    text-align: center;
  }
  .article-body .video-placeholder-empty {
    background: var(--subtle-bg);
  }
  .attachments {
    margin-top: 28px;
    padding: 14px 18px;
    background: var(--subtle-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    font-size: 13.5px;
  }
  .attachments h3 {
    margin: 0 0 8px;
    font-size: 14px;
  }
  .attachments ul {
    margin: 0;
    padding-left: 18px;
  }
  .comments-section {
    margin-top: 40px;
    padding-top: 24px;
    border-top: 2px solid var(--border);
  }
  .comments-heading {
    margin: 0 0 18px;
    font-size: 17px;
    font-weight: 700;
  }
  .comment-item {
    padding: 14px 0;
    border-bottom: 1px solid #eaeef2;
    break-inside: avoid;
  }
  .comment-item:last-child {
    border-bottom: none;
  }
  .comment-item.is-reply {
    margin-left: 28px;
    padding: 12px 14px;
    background: var(--reply-bg);
    border-left: 3px solid var(--border);
    border-radius: 0 6px 6px 0;
    margin-top: 6px;
    margin-bottom: 6px;
  }
  .comment-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    margin-bottom: 6px;
  }
  .comment-author {
    font-weight: 700;
    color: var(--text);
  }
  .badge-writer {
    font-size: 11px;
    padding: 1px 6px;
    border-radius: 999px;
    background: #e6f9ee;
    color: #028a3e;
    border: 1px solid #b5eccd;
    font-weight: 600;
  }
  .comment-date {
    color: var(--muted);
    font-size: 12px;
  }
  .comment-content {
    font-size: 14.5px;
    white-space: pre-wrap;
  }
  .comment-deleted {
    color: var(--muted);
    font-style: italic;
  }
  .comment-media {
    margin-top: 8px;
  }
  .comment-media img {
    max-width: 320px;
    max-height: 320px;
    height: auto;
    border-radius: 6px;
    display: block;
    margin-top: 6px;
  }
  .comment-sticker img {
    max-width: 140px;
    max-height: 140px;
  }
  .footer-note {
    margin-top: 32px;
    padding-top: 16px;
    border-top: 1px dashed var(--border);
    font-size: 12px;
    color: var(--muted);
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }
  @media print {
    body {
      background: #ffffff;
      padding: 0;
    }
    .container {
      max-width: none;
      border: none;
      border-radius: 0;
      box-shadow: none;
      padding: 0;
    }
    .article-body img,
    .comment-item,
    .attachments {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    a {
      color: inherit;
      text-decoration: none;
    }
  }
`;

export function renderArticleHtml(article, { cafeName = '네이버 카페' } = {}) {
  const { display: dateDisplay } = normalizeDate(article.writeDate);
  const title = article.title || `(제목 없음 #${article.articleId})`;
  const menuName = article.menuName || '';
  const writer = article.writer || '';
  const readCount = article.readCount ?? '';
  const comments = Array.isArray(article.comments) ? article.comments : [];
  const attachments = Array.isArray(article.attachments) ? article.attachments : [];

  const breadcrumbText = menuName ? `${cafeName} › ${menuName}` : cafeName;

  const attachmentsHtml =
    attachments.length > 0
      ? `
    <section class="attachments">
      <h3>첨부파일 (${attachments.length})</h3>
      <ul>
        ${attachments
          .map((att) => {
            const name = escapeHtml(att.name || att.fileName || '첨부파일');
            const url = att.url ? ` — <a href="${escapeHtml(att.url)}" target="_blank" rel="noreferrer">원본 링크</a>` : '';
            return `<li>${name}${url}</li>`;
          })
          .join('\n')}
      </ul>
    </section>`
      : '';

  const commentsHtml =
    comments.length > 0
      ? `
    <section class="comments-section">
      <h2 class="comments-heading">댓글 ${comments.length}개</h2>
      ${comments
        .map((c) => {
          const cDate = normalizeDate(c.writeDate).display;
          const isReply = Boolean(c.isReply);
          const isWriter = Boolean(c.isArticleWriter);
          const isDeleted = Boolean(c.isDeleted);
          const contentBlock = isDeleted
            ? `<div class="comment-content comment-deleted">${escapeHtml(c.content || '삭제된 댓글입니다.')}</div>`
            : `<div class="comment-content">${escapeHtml(c.content || '')}</div>`;

          const imageBlock = c.imageSrc
            ? `<div class="comment-media"><img src="${escapeHtml(c.imageSrc)}" alt="댓글 이미지" /></div>`
            : '';
          const stickerBlock = c.stickerSrc
            ? `<div class="comment-media comment-sticker"><img src="${escapeHtml(c.stickerSrc)}" alt="스티커" /></div>`
            : '';

          return `
        <article class="comment-item${isReply ? ' is-reply' : ''}">
          <div class="comment-meta">
            <span class="comment-author">${escapeHtml(c.writer || '알 수 없음')}</span>
            ${isWriter ? '<span class="badge-writer">작성자</span>' : ''}
            ${cDate ? `<span class="comment-date">${escapeHtml(cDate)}</span>` : ''}
          </div>
          ${contentBlock}
          ${imageBlock}
          ${stickerBlock}
        </article>`;
        })
        .join('\n')}
    </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} - ${escapeHtml(cafeName)}</title>
  <style>${ARTICLE_STYLES}</style>
</head>
<body>
  <main class="container">
    <header class="article-header">
      <div class="breadcrumb">${escapeHtml(breadcrumbText)}</div>
      <h1 class="article-title">${escapeHtml(title)}</h1>
      <div class="article-meta">
        ${writer ? `<span>작성자: <strong>${escapeHtml(writer)}</strong></span>` : ''}
        ${dateDisplay ? `<span>작성일: ${escapeHtml(dateDisplay)}</span>` : ''}
        ${readCount !== '' ? `<span>조회 ${escapeHtml(readCount)}</span>` : ''}
        <span>글번호: #${escapeHtml(article.articleId)}</span>
        ${article.url ? `<a href="${escapeHtml(article.url)}" target="_blank" rel="noreferrer">원본 게시글 보기</a>` : ''}
      </div>
    </header>

    <section class="article-body">
      ${article.contentHtml || '<p>(본문 내용이 비어 있습니다.)</p>'}
    </section>

    ${attachmentsHtml}
    ${commentsHtml}

    <footer class="footer-note">
      <span>백업 일시: ${escapeHtml(normalizeDate(Date.now()).display)}</span>
      <span>Naver Cafe Personal Backup</span>
    </footer>
  </main>
</body>
</html>`;
}

export function renderIndexHtml({ cafeName, cafeUrl, clubId, entries, failedCount = 0 }) {
  const safeEntries = entries.map((e) => ({
    articleId: String(e.articleId),
    title: e.title || `(제목 없음 #${e.articleId})`,
    menuName: e.menuName || '기타',
    datePrefix: e.datePrefix || '0000-00-00',
    dateDisplay: e.dateDisplay || e.datePrefix || '',
    commentCount: e.commentCount ?? 0,
    excerpt: (e.excerpt || '').slice(0, 140),
    htmlFile: e.htmlFile || null,
    pdfFile: e.pdfFile || null,
    url: e.url || '',
  }));

  const menus = [...new Set(safeEntries.map((e) => e.menuName))].sort();
  const dataJson = JSON.stringify(safeEntries).replace(/<\//g, '<\\/');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(cafeName)} - 내 작성글 백업 목차</title>
  <style>
    :root {
      --text: #1f2328;
      --muted: #656d76;
      --border: #d0d7de;
      --bg: #f6f8fa;
      --card: #ffffff;
      --accent: #03c75a;
      --accent-dark: #02a349;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 20px 64px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", "Malgun Gothic", sans-serif;
    }
    .wrap { max-width: 1040px; margin: 0 auto; }
    header {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 24px 28px;
      margin-bottom: 18px;
    }
    h1 { margin: 0 0 8px; font-size: 24px; }
    .sub { color: var(--muted); font-size: 13.5px; display: flex; flex-wrap: wrap; gap: 14px; }
    .sub a { color: var(--accent-dark); }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 16px;
    }
    .toolbar input, .toolbar select {
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--card);
      font-size: 14px;
      color: var(--text);
    }
    .toolbar input { flex: 1 1 260px; }
    .count { font-size: 13px; color: var(--muted); margin: 0 0 10px 2px; }
    .list { display: flex; flex-direction: column; gap: 10px; }
    .item {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .item-main { flex: 1 1 420px; min-width: 0; }
    .item-top {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .tag {
      background: #eef6f0;
      color: #027a36;
      padding: 2px 8px;
      border-radius: 999px;
      font-weight: 600;
    }
    .item-title {
      font-size: 16px;
      font-weight: 700;
      margin: 0 0 4px;
      color: var(--text);
    }
    .item-title a { color: inherit; text-decoration: none; }
    .item-title a:hover { text-decoration: underline; }
    .excerpt {
      font-size: 13px;
      color: var(--muted);
      margin: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .actions { display: flex; gap: 8px; flex-shrink: 0; }
    .btn {
      display: inline-block;
      padding: 7px 12px;
      border-radius: 7px;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--text);
    }
    .btn-primary {
      background: var(--accent);
      border-color: var(--accent);
      color: #fff;
    }
    .btn-primary:hover { background: var(--accent-dark); }
    .btn:hover:not(.btn-primary) { background: var(--bg); }
    .empty {
      text-align: center;
      padding: 48px;
      color: var(--muted);
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>${escapeHtml(cafeName)} — 내 작성글 백업</h1>
      <div class="sub">
        <span>백업 완료: <strong>${safeEntries.length}개</strong></span>
        ${failedCount > 0 ? `<span>실패: <strong>${failedCount}개</strong></span>` : ''}
        ${clubId ? `<span>카페 ID: ${escapeHtml(clubId)}</span>` : ''}
        <span>생성 시각: ${escapeHtml(normalizeDate(Date.now()).display)}</span>
        ${cafeUrl ? `<a href="${escapeHtml(cafeUrl)}" target="_blank" rel="noreferrer">원본 카페 열기</a>` : ''}
      </div>
    </header>

    <div class="toolbar">
      <input id="q" type="search" placeholder="제목, 게시판, 본문 내용으로 검색..." />
      <select id="menu">
        <option value="">전체 게시판 (${menus.length})</option>
        ${menus.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('')}
      </select>
      <select id="sort">
        <option value="desc">최신순</option>
        <option value="asc">오래된순</option>
      </select>
    </div>

    <div id="count" class="count"></div>
    <div id="list" class="list"></div>
  </div>

  <script>
    const ENTRIES = ${dataJson};
    const qEl = document.getElementById('q');
    const menuEl = document.getElementById('menu');
    const sortEl = document.getElementById('sort');
    const countEl = document.getElementById('count');
    const listEl = document.getElementById('list');

    function esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function render() {
      const q = qEl.value.trim().toLowerCase();
      const menu = menuEl.value;
      const sort = sortEl.value;

      let filtered = ENTRIES.filter((e) => {
        if (menu && e.menuName !== menu) return false;
        if (!q) return true;
        return (
          e.title.toLowerCase().includes(q) ||
          e.menuName.toLowerCase().includes(q) ||
          e.excerpt.toLowerCase().includes(q) ||
          e.articleId.includes(q)
        );
      });

      filtered.sort((a, b) => {
        const keyA = a.datePrefix + '_' + a.articleId.padStart(12, '0');
        const keyB = b.datePrefix + '_' + b.articleId.padStart(12, '0');
        return sort === 'asc' ? keyA.localeCompare(keyB) : keyB.localeCompare(keyA);
      });

      countEl.textContent = filtered.length + '개 글 표시 중 (전체 ' + ENTRIES.length + '개)';

      if (filtered.length === 0) {
        listEl.innerHTML = '<div class="empty">조건에 맞는 글이 없습니다.</div>';
        return;
      }

      listEl.innerHTML = filtered
        .map((e) => {
          const primaryHref = e.htmlFile || e.pdfFile || e.url || '#';
          const btns = [];
          if (e.htmlFile) btns.push('<a class="btn btn-primary" href="' + encodeURI(e.htmlFile) + '" target="_blank">HTML</a>');
          if (e.pdfFile) btns.push('<a class="btn" href="' + encodeURI(e.pdfFile) + '" target="_blank">PDF</a>');
          if (e.url) btns.push('<a class="btn" href="' + esc(e.url) + '" target="_blank" rel="noreferrer">원본</a>');

          return (
            '<article class="item">' +
              '<div class="item-main">' +
                '<div class="item-top">' +
                  '<span class="tag">' + esc(e.menuName) + '</span>' +
                  '<span>' + esc(e.dateDisplay) + '</span>' +
                  '<span>댓글 ' + e.commentCount + '</span>' +
                  '<span>#' + esc(e.articleId) + '</span>' +
                '</div>' +
                '<h2 class="item-title"><a href="' + encodeURI(primaryHref) + '" target="_blank">' + esc(e.title) + '</a></h2>' +
                (e.excerpt ? '<p class="excerpt">' + esc(e.excerpt) + '</p>' : '') +
              '</div>' +
              '<div class="actions">' + btns.join('') + '</div>' +
            '</article>'
          );
        })
        .join('');
    }

    qEl.addEventListener('input', render);
    menuEl.addEventListener('change', render);
    sortEl.addEventListener('change', render);
    render();
  </script>
</body>
</html>`;
}

export function renderMasterIndexHtml({ cafeName, cafeUrl, clubId, folders, entries }) {
  const safeEntries = entries.map((e) => ({
    folder: e.folder || '',
    articleId: String(e.articleId),
    title: e.title || `(제목 없음 #${e.articleId})`,
    menuName: e.menuName || e.folder || '기타',
    datePrefix: e.datePrefix || '0000-00-00',
    dateDisplay: e.dateDisplay || e.datePrefix || '',
    commentCount: e.commentCount ?? 0,
    excerpt: (e.excerpt || '').slice(0, 140),
    htmlFile: e.htmlFile || null,
    pdfFile: e.pdfFile || null,
    url: e.url || '',
  }));

  const dataJson = JSON.stringify(safeEntries).replace(/<\//g, '<\\/');
  const cardsHtml = folders
    .map(
      (f) => `
    <a class="card" href="${encodeURI(f.folderName)}/index.html">
      <div class="card-top">
        <span class="card-title">${escapeHtml(f.label || f.folderName)}</span>
        <span class="card-count">${f.count}개</span>
      </div>
    </a>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(cafeName)} — 내 작성글 전체 아카이브</title>
  <style>
    :root { --text:#1f2328; --muted:#656d76; --border:#d0d7de; --bg:#f6f8fa; --card:#fff; --accent:#03c75a; --accent-dark:#029e47; }
    * { box-sizing:border-box; }
    body { margin:0; padding:32px 20px 64px; background:var(--bg); color:var(--text); font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Pretendard","Malgun Gothic",sans-serif; }
    .wrap { max-width:1080px; margin:0 auto; }
    header { background:var(--card); border:1px solid var(--border); border-radius:14px; padding:26px 30px; margin-bottom:20px; }
    h1 { margin:0 0 8px; font-size:25px; }
    .sub { color:var(--muted); font-size:13.5px; display:flex; flex-wrap:wrap; gap:14px; }
    .sub a { color:var(--accent-dark); }
    .grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:10px; margin-bottom:24px; }
    .card { display:block; text-decoration:none; color:inherit; background:var(--card); border:1px solid var(--border); border-radius:11px; padding:16px 18px; }
    .card:hover { border-color:var(--accent); }
    .card-top { display:flex; justify-content:space-between; align-items:center; gap:8px; }
    .card-title { font-size:15.5px; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .card-count { background:#eef6f0; color:#027a36; font-weight:700; font-size:12.5px; padding:2px 9px; border-radius:999px; flex-shrink:0; }
    .toolbar { display:flex; flex-wrap:wrap; gap:10px; margin-bottom:14px; }
    .toolbar input, .toolbar select { padding:10px 12px; border:1px solid var(--border); border-radius:8px; background:var(--card); font-size:14px; }
    .toolbar input { flex:1 1 260px; }
    .count { font-size:13px; color:var(--muted); margin-bottom:10px; }
    .list { display:flex; flex-direction:column; gap:9px; }
    .item { background:var(--card); border:1px solid var(--border); border-radius:10px; padding:14px 18px; display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap; }
    .item-main { flex:1 1 420px; min-width:0; }
    .item-top { display:flex; gap:8px; flex-wrap:wrap; font-size:12px; color:var(--muted); margin-bottom:4px; align-items:center; }
    .folder-tag { background:#edf2ff; color:#2b4ec9; padding:2px 8px; border-radius:999px; font-weight:600; }
    .tag { background:#eef6f0; color:#027a36; padding:2px 8px; border-radius:999px; font-weight:600; }
    .item-title { font-size:15.5px; font-weight:700; margin:0 0 3px; }
    .item-title a { color:inherit; text-decoration:none; }
    .item-title a:hover { text-decoration:underline; }
    .excerpt { font-size:13px; color:var(--muted); margin:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .actions { display:flex; gap:7px; flex-shrink:0; }
    .btn { padding:6px 11px; border-radius:7px; font-size:12.5px; font-weight:600; text-decoration:none; border:1px solid var(--border); background:var(--card); color:var(--text); }
    .btn-primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>${escapeHtml(cafeName)} — 내 작성글 전체 아카이브</h1>
      <div class="sub">
        <span>총 <strong>${safeEntries.length}개</strong> 글 백업 완료</span>
        ${clubId ? `<span>카페 ID: ${escapeHtml(clubId)}</span>` : ''}
        <span>생성 시각: ${escapeHtml(normalizeDate(Date.now()).display)}</span>
        ${cafeUrl ? `<a href="${escapeHtml(cafeUrl)}" target="_blank" rel="noreferrer">원본 카페 열기</a>` : ''}
      </div>
    </header>
    <div class="grid">${cardsHtml}</div>
    <div class="toolbar">
      <input id="q" type="search" placeholder="전체 글 제목, 게시판, 본문 내용으로 검색..." />
      <select id="folder">
        <option value="">전체 폴더 (${folders.length})</option>
        ${folders.map((f) => `<option value="${escapeHtml(f.folderName)}">${escapeHtml(f.label || f.folderName)} (${f.count})</option>`).join('')}
      </select>
      <select id="sort">
        <option value="desc">최신순</option>
        <option value="asc">오래된순</option>
      </select>
    </div>
    <div id="count" class="count"></div>
    <div id="list" class="list"></div>
  </div>
  <script>
    const ENTRIES = ${dataJson};
    const qEl = document.getElementById('q');
    const folderEl = document.getElementById('folder');
    const sortEl = document.getElementById('sort');
    const countEl = document.getElementById('count');
    const listEl = document.getElementById('list');
    function esc(s) { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    function render() {
      const q = qEl.value.trim().toLowerCase();
      const folder = folderEl.value;
      const sort = sortEl.value;
      const filtered = ENTRIES.filter((e) => {
        if (folder && e.folder !== folder) return false;
        if (!q) return true;
        return e.title.toLowerCase().includes(q) || e.menuName.toLowerCase().includes(q) || e.excerpt.toLowerCase().includes(q) || e.articleId.includes(q);
      });
      filtered.sort((a, b) => {
        const ka = a.datePrefix + '_' + a.articleId.padStart(12, '0');
        const kb = b.datePrefix + '_' + b.articleId.padStart(12, '0');
        return sort === 'asc' ? ka.localeCompare(kb) : kb.localeCompare(ka);
      });
      countEl.textContent = filtered.length + '개 글 표시 중 (전체 ' + ENTRIES.length + '개)';
      listEl.innerHTML = filtered.map((e) => {
        const btns = [];
        if (e.htmlFile) btns.push('<a class="btn btn-primary" href="' + encodeURI(e.htmlFile) + '" target="_blank">HTML</a>');
        if (e.pdfFile) btns.push('<a class="btn" href="' + encodeURI(e.pdfFile) + '" target="_blank">PDF</a>');
        if (e.url) btns.push('<a class="btn" href="' + esc(e.url) + '" target="_blank" rel="noreferrer">원본</a>');
        return '<article class="item"><div class="item-main"><div class="item-top"><span class="folder-tag">' + esc(e.folder) + '</span><span class="tag">' + esc(e.menuName) + '</span><span>' + esc(e.dateDisplay) + '</span><span>댓글 ' + e.commentCount + '</span><span>#' + esc(e.articleId) + '</span></div><h3 class="item-title"><a href="' + encodeURI(e.htmlFile || e.pdfFile || '#') + '" target="_blank">' + esc(e.title) + '</a></h3>' + (e.excerpt ? '<p class="excerpt">' + esc(e.excerpt) + '</p>' : '') + '</div><div class="actions">' + btns.join('') + '</div></article>';
      }).join('');
    }
    qEl.addEventListener('input', render);
    folderEl.addEventListener('change', render);
    sortEl.addEventListener('change', render);
    render();
  </script>
</body>
</html>`;
}

export class PdfRenderer {
  constructor({ chromium, executablePath }) {
    this.chromium = chromium;
    this.executablePath = executablePath;
    this.browser = null;
    this.page = null;
    this.renderCount = 0;
  }

  async init() {
    if (this.browser) return;
    const launchOptions = { headless: true };
    if (this.executablePath) {
      launchOptions.executablePath = this.executablePath;
    } else {
      launchOptions.channel = 'chrome';
    }
    this.browser = await this.chromium.launch(launchOptions);
    this.page = await this.browser.newPage();
  }

  async htmlFileToPdf(htmlFilePath, pdfFilePath) {
    await this.init();
    if (this.renderCount > 0 && this.renderCount % 40 === 0) {
      await this.page.close().catch(() => {});
      this.page = await this.browser.newPage();
    }

    const fileUrl = `file://${encodeURI(htmlFilePath)}`;
    await this.page.goto(fileUrl, { waitUntil: 'load', timeout: 30000 });
    await this.page.evaluate(async () => {
      const imgs = Array.from(document.images);
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((resolve) => {
                img.addEventListener('load', resolve, { once: true });
                img.addEventListener('error', resolve, { once: true });
                setTimeout(resolve, 4000);
              })
        )
      );
    });

    await this.page.pdf({
      path: pdfFilePath,
      format: 'A4',
      printBackground: true,
      margin: {
        top: '16mm',
        right: '14mm',
        bottom: '16mm',
        left: '14mm',
      },
    });
    this.renderCount += 1;
  }

  async close() {
    if (this.page) {
      await this.page.close().catch(() => {});
      this.page = null;
    }
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
}

export function extractExcerpt(contentHtml) {
  return stripHtmlTags(contentHtml).slice(0, 160);
}
