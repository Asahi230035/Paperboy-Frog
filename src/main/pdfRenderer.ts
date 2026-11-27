import { randomUUID } from 'node:crypto';
import { realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, session } from 'electron';
import {
  isPublicHttpUrl,
  PAPERBOY_PROTOCOL_SCHEME,
  parsePaperboyProtocolUrl,
  type PdfQaReport,
} from '@shared/index';
import { countPdfPages } from './fileDelivery';

export interface RenderPdfResult {
  pdfBuffer: Buffer;
  qaReport: PdfQaReport;
}

interface DomQaSnapshot {
  sheetCount: number;
  horizontalOverflow: boolean;
  verticalOverflow: boolean;
  autoCompactedSheets: number;
  overflowDetails: string[];
  brokenImagesCount: number;
  brokenImagesHidden: number;
  hrefs: string[];
}

export function validateExtractedLinks(hrefs: readonly string[]): string[] {
  const invalid: string[] = [];
  for (const href of hrefs) {
    if (href.startsWith('https://') || href.startsWith('http://')) {
      try {
        new URL(href);
        continue;
      } catch {
        invalid.push(href);
        continue;
      }
    }
    if (href.startsWith(`${PAPERBOY_PROTOCOL_SCHEME}://`)) {
      if (!parsePaperboyProtocolUrl(href).ok) {
        invalid.push(href);
      }
      continue;
    }
    invalid.push(href);
  }
  return invalid;
}

/**
 * Enforces strict request filtering inside the offscreen Chromium PDF renderer:
 *   - Only the exact temporary editorial HTML file may load as mainFrame via `file://`
 *   - Inline `data:` URIs are allowed
 *   - Public `http(s)://` URLs are allowed ONLY for `image` requests (blocking SSRF & redirects to private IPs)
 *   - All other requests (`file://` reads, XHR/fetch, subframes, scripts, loopback/RFC1918) are cancelled.
 */
export function isAllowedPdfRenderRequest(
  requestUrl: string,
  resourceType: string,
  allowedMainFrameFileUrls: ReadonlySet<string>,
): boolean {
  if (requestUrl.startsWith('data:')) {
    return true;
  }
  if (resourceType === 'mainFrame' && allowedMainFrameFileUrls.has(requestUrl)) {
    return true;
  }
  if (resourceType === 'image' && isPublicHttpUrl(requestUrl)) {
    return true;
  }
  return false;
}

const DISALLOWED_EDITORIAL_HTML_PATTERNS = [
  /<script[\s>]/i,
  /<iframe[\s>]/i,
  /<object[\s>]/i,
  /<embed[\s>]/i,
  /<meta[^>]+http-equiv\s*=\s*["']?refresh/i,
];

/**
 * Renders self-contained editorial HTML into an A4 print-ready PDF using an offscreen sandboxed
 * Electron BrowserWindow with an isolated ephemeral session & SSRF-blocking request filter,
 * running pre-print DOM QA (overflow, broken images, link whitelist) and post-print validation.
 */
export async function renderHtmlToPdf(html: string): Promise<RenderPdfResult> {
  if (DISALLOWED_EDITORIAL_HTML_PATTERNS.some((pattern) => pattern.test(html))) {
    throw new Error('Refusing to render editorial HTML containing active or embedded tags');
  }

  const renderId = randomUUID();
  const tempHtmlPath = join(tmpdir(), `paperboy-edition-${renderId}.html`);
  writeFileSync(tempHtmlPath, html, { encoding: 'utf8', mode: 0o600 });

  const allowedMainFrameFileUrls = new Set<string>([pathToFileURL(tempHtmlPath).toString()]);
  try {
    allowedMainFrameFileUrls.add(pathToFileURL(realpathSync(tempHtmlPath)).toString());
  } catch {
    // ignore if realpath unavailable
  }

  // Non-persistent ephemeral partition isolates cookies, storage, and request filtering per render
  const pdfSession = session.fromPartition(`paperboy-pdf-ephemeral-${renderId}`);
  pdfSession.webRequest.onBeforeRequest((details, callback) => {
    const allowed = isAllowedPdfRenderRequest(
      details.url,
      details.resourceType,
      allowedMainFrameFileUrls,
    );
    callback({ cancel: !allowed });
  });

  const win = new BrowserWindow({
    show: false,
    width: 794,
    height: 1123,
    backgroundColor: '#F5F0E6',
    webPreferences: {
      session: pdfSession,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!allowedMainFrameFileUrls.has(targetUrl)) {
      event.preventDefault();
    }
  });

  try {
    await win.loadFile(tempHtmlPath);

    // Wait for fonts + all images to finish decoding (isolated world bypasses page script-src 'none')
    const domQa = (await win.webContents.executeJavaScriptInIsolatedWorld(999, [
      {
        code: `(async () => {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      // Match @media print geometry inside the 794px offscreen window so screen-preview body padding
      // does not trigger false horizontal overflow (e.g. 809 > 794) before printToPDF runs.
      document.body.style.padding = '0';
      document.body.style.margin = '0';
      for (const sh of Array.from(document.querySelectorAll('.sheet'))) {
        sh.style.margin = '0';
      }
      const imgs = Array.from(document.querySelectorAll('img'));
      await Promise.all(imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((res) => {
          img.addEventListener('load', res, { once: true });
          img.addEventListener('error', res, { once: true });
          setTimeout(res, 2500);
        });
      }));

      let brokenImagesCount = 0;
      let brokenImagesHidden = 0;
      for (const img of imgs) {
        if (img.naturalWidth === 0) {
          brokenImagesCount += 1;
          const fig = img.closest('.media-figure');
          if (fig) {
            const mediaCol = fig.closest('.hero-media-col, .manga-media-col');
            const heroGrid = fig.closest('.panel-hero, .hero-manga-panel');
            const splitGrid = fig.closest('.news-split-portrait, .news-split-square, .zine-split-portrait, .zine-split-square, .manga-split-sq');
            fig.style.display = 'none';
            if (mediaCol) {
              mediaCol.style.display = 'none';
            }
            if (heroGrid) {
              heroGrid.style.gridTemplateColumns = '1fr';
            }
            if (splitGrid) {
              splitGrid.style.gridTemplateColumns = '1fr';
            }
          } else {
            img.style.display = 'none';
          }
          brokenImagesHidden += 1;
        }
      }

      const overflowDetails = [];
      let horizontalOverflow = false;
      let verticalOverflow = false;
      let autoCompactedSheets = 0;

      const sheets = Array.from(document.querySelectorAll('.sheet'));
      const hasVerticalOverlap = (sheetEl) => {
        const blocks = Array.from(sheetEl.children).filter((el) => {
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.position !== 'absolute' && style.position !== 'fixed';
        });
        for (let a = 0; a < blocks.length - 1; a += 1) {
          const rA = blocks[a].getBoundingClientRect();
          const rB = blocks[a + 1].getBoundingClientRect();
          if (rA.bottom > rB.top + 2) {
            return true;
          }
        }
        return false;
      };

      const sheetOverflows = (sheetEl) => {
        if (sheetEl.scrollHeight > sheetEl.clientHeight + 3 || hasVerticalOverlap(sheetEl)) {
          return true;
        }
        const framed = sheetEl.querySelector('.pictorial-frame, .cover-layer');
        if (framed && framed.scrollHeight > framed.clientHeight + 2) {
          return true;
        }
        return false;
      };

      const DENSITY_TIERS = ['compact', 'tight', 'ultra', 'micro'];
      for (let i = 0; i < sheets.length; i += 1) {
        const s = sheets[i];
        // Strictly stay within fixed 297mm A4 sheet height (zero ghost spillover pages, 100% footer page match)
        if (sheetOverflows(s)) {
          autoCompactedSheets += 1;
          for (const tier of DENSITY_TIERS) {
            s.setAttribute('data-density', tier);
            if (!sheetOverflows(s)) break;
          }
        }
        if (s.scrollWidth > s.clientWidth + 2) {
          horizontalOverflow = true;
          overflowDetails.push('sheet[' + i + '] scrollWidth=' + s.scrollWidth + ' > clientWidth=' + s.clientWidth);
        }
        const framed = s.querySelector('.pictorial-frame, .cover-layer');
        if (s.scrollHeight > s.clientHeight + 3 || (framed && framed.scrollHeight > framed.clientHeight + 2)) {
          verticalOverflow = true;
          overflowDetails.push('sheet[' + i + '] scrollHeight=' + s.scrollHeight + ' > clientHeight=' + s.clientHeight);
        }
        if (hasVerticalOverlap(s)) {
          verticalOverflow = true;
          overflowDetails.push('sheet[' + i + '] sibling vertical overlap detected');
        }
      }
      if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 2) {
        horizontalOverflow = true;
        overflowDetails.push('doc scrollWidth=' + document.documentElement.scrollWidth + ' > clientWidth=' + document.documentElement.clientWidth);
      }

      const hrefs = Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href') || '');
      return {
        sheetCount: sheets.length,
        horizontalOverflow,
        verticalOverflow,
        autoCompactedSheets,
        overflowDetails,
        brokenImagesCount,
        brokenImagesHidden,
        hrefs,
      };
    })()`,
      },
    ])) as DomQaSnapshot;

    const invalidLinks = validateExtractedLinks(domQa.hrefs);
    const pdfBuffer = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: 'A4',
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });

    const pageCount = countPdfPages(pdfBuffer);
    const warnings: string[] = [...domQa.overflowDetails];
    if (domQa.autoCompactedSheets > 0) {
      warnings.push(`Auto-compacted ${domQa.autoCompactedSheets} dense sheet(s) to fit A4 bounds`);
    }
    if (domQa.brokenImagesCount > 0) {
      warnings.push(
        `Degraded ${domQa.brokenImagesHidden}/${domQa.brokenImagesCount} broken image(s)`,
      );
    }
    if (pageCount < 1) {
      warnings.push('PDF page count is 0');
    } else if (domQa.sheetCount > 0 && pageCount !== domQa.sheetCount) {
      warnings.push(
        `PDF page count (${pageCount}) differs from planned sheet count (${domQa.sheetCount})`,
      );
    }

    const passed =
      !domQa.horizontalOverflow &&
      !domQa.verticalOverflow &&
      invalidLinks.length === 0 &&
      pdfBuffer.byteLength > 1024 &&
      pageCount >= 1 &&
      (domQa.sheetCount === 0 || pageCount === domQa.sheetCount);

    return {
      pdfBuffer,
      qaReport: {
        passed,
        horizontalOverflow: domQa.horizontalOverflow,
        verticalOverflow: domQa.verticalOverflow,
        autoCompactedSheets: domQa.autoCompactedSheets,
        brokenImagesCount: domQa.brokenImagesCount,
        brokenImagesHidden: domQa.brokenImagesHidden,
        invalidLinks,
        pageCount,
        byteSize: pdfBuffer.byteLength,
        warnings,
      },
    };
  } finally {
    pdfSession.webRequest.onBeforeRequest(null);
    if (!win.isDestroyed()) {
      win.destroy();
    }
    rmSync(tempHtmlPath, { force: true });
  }
}
