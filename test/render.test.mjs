import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

import { extractExcerpt, PdfRenderer, renderArticleHtml, renderIndexHtml } from '../src/renderer.mjs';
import { findChromeExecutable, normalizeDate, sanitizeFilename } from '../src/utils.mjs';

// 1x1 PNG sample image
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function run() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'naver-cafe-backup-test-'));
  try {
    const htmlDir = path.join(tmpDir, 'html');
    const pdfDir = path.join(tmpDir, 'pdf');
    const assetsDir = path.join(tmpDir, 'assets', '999001');
    await fs.mkdir(htmlDir, { recursive: true });
    await fs.mkdir(pdfDir, { recursive: true });
    await fs.mkdir(assetsDir, { recursive: true });

    await fs.writeFile(path.join(assetsDir, 'img_001.png'), Buffer.from(SAMPLE_PNG_BASE64, 'base64'));

    const sampleArticle = {
      articleId: '999001',
      url: 'https://cafe.naver.com/f-e/cafes/12345678/articles/999001',
      title: '테스트 게시글: 사진과 댓글 백업 확인',
      menuName: '자유게시판',
      writer: '테스터',
      writeDate: 1715515200000,
      readCount: 42,
      contentHtml:
        '<p>안녕하세요! 백업 테스트 본문입니다.</p><img src="../assets/999001/img_001.png" alt="sample" /><blockquote>인용문 스타일 테스트</blockquote>',
      attachments: [{ name: '참고자료.pdf', url: 'https://example.com/sample.pdf' }],
      comments: [
        {
          id: '1',
          writer: '댓글작성자',
          isReply: false,
          isArticleWriter: false,
          isDeleted: false,
          writeDate: '2024.05.12 21:10',
          content: '좋은 글 감사합니다!',
          imageSrc: null,
          stickerSrc: null,
        },
        {
          id: '2',
          writer: '테스터',
          isReply: true,
          isArticleWriter: true,
          isDeleted: false,
          writeDate: '2024.05.12 21:15',
          content: '감사합니다 :)',
          imageSrc: '../assets/999001/img_001.png',
          stickerSrc: null,
        },
      ],
    };

    const { datePrefix, display } = normalizeDate(sampleArticle.writeDate);
    assert.match(datePrefix, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(display.includes('2024.05.12'));

    const baseName = `${datePrefix}_${sampleArticle.articleId}_${sanitizeFilename(sampleArticle.title)}`;
    const htmlPath = path.join(htmlDir, `${baseName}.html`);
    const pdfPath = path.join(pdfDir, `${baseName}.pdf`);

    const html = renderArticleHtml(sampleArticle, { cafeName: '샘플 카페' });
    assert.ok(html.includes('테스트 게시글: 사진과 댓글 백업 확인'));
    assert.ok(html.includes('댓글 2개'));
    assert.ok(html.includes('is-reply'));
    assert.ok(html.includes('../assets/999001/img_001.png'));
    await fs.writeFile(htmlPath, html, 'utf8');

    const indexHtml = renderIndexHtml({
      cafeName: '샘플 카페',
      cafeUrl: 'https://cafe.naver.com/sample',
      clubId: '12345678',
      entries: [
        {
          articleId: sampleArticle.articleId,
          title: sampleArticle.title,
          menuName: sampleArticle.menuName,
          datePrefix,
          dateDisplay: display,
          commentCount: 2,
          excerpt: extractExcerpt(sampleArticle.contentHtml),
          htmlFile: `html/${baseName}.html`,
          pdfFile: `pdf/${baseName}.pdf`,
          url: sampleArticle.url,
        },
      ],
    });
    assert.ok(indexHtml.includes('샘플 카페 — 내 작성글 백업'));
    await fs.writeFile(path.join(tmpDir, 'index.html'), indexHtml, 'utf8');

    // Real PDF generation test using local Chrome
    const executablePath = await findChromeExecutable();
    assert.ok(executablePath, 'Chrome executable should be found');
    const renderer = new PdfRenderer({ chromium, executablePath });
    try {
      await renderer.htmlFileToPdf(htmlPath, pdfPath);
    } finally {
      await renderer.close();
    }

    const pdfBuf = await fs.readFile(pdfPath);
    assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-', 'Output should be a valid PDF header');
    assert.ok(pdfBuf.length > 5000, `PDF should be non-empty (got ${pdfBuf.length} bytes)`);

    console.log(`✓ 모든 렌더링/PDF 검증 통과! (생성된 PDF 크기: ${pdfBuf.length} bytes)`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('테스트 실패:', err);
  process.exit(1);
});
