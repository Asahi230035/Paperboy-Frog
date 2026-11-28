/**
 * Single source of truth for the isolated-world Chromium DOM-Measured Paginator & Stage 3 QA Gate.
 * Shared by both Electron's production `renderHtmlToPdf()` and the `pnpm render:sample` harness.
 *
 * Responsibilities:
 *  1. Wait for webfont & image decoding, gracefully hide broken images and collapse empty media columns.
 *  2. Measure exact rendered pixel heights of every `[data-flow-unit]` at true A4 print width.
 *  3. Pack flow units onto cloned A4 `.sheet`s with Best-Fit gap-filling (slotting compact wire/treasure
 *     units into bottom gaps, pulling a fitting gap-filler onto under-filled newspaper front pages).
 *  4. Anti-sparsity tail pass: pull a lone tail unit into the preceding sheet via gentle `compact`
 *     density when it fits without overflow, or anchor the closing colophon band when fill < 62%.
 *  5. Synchronize exact `PAGE XX / YY` counters and Cover TOC `P.XX` page pills.
 *  6. Enforce readable 2-tier (`compact` -> `tight`) zero-overflow guard and return full QA telemetry.
 */
export const DOM_PAGINATOR_AND_QA_SCRIPT = `(async () => {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  // Match @media print geometry inside the 794x1123 offscreen A4 viewport
  document.body.style.padding = '0';
  document.body.style.margin = '0';
  for (const sh of Array.from(document.querySelectorAll('.sheet'))) {
    sh.style.margin = '0';
  }

  // 1. Decode all images & gracefully degrade any unreachable/broken image before height measurement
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
      const coverFrame = img.closest('.cover-photo-frame');
      if (fig) {
        const mediaCol = fig.closest('.hero-media-col, .manga-media-col');
        const heroGrid = fig.closest('.panel-hero, .hero-manga-panel');
        const stackedTop = fig.closest('.zine-hero-top, .hero-stacked-top');
        const splitGrid = fig.closest('.news-split-portrait, .news-split-square, .zine-split-portrait, .zine-split-square, .manga-split-sq');
        fig.style.display = 'none';
        if (mediaCol) mediaCol.style.display = 'none';
        if (heroGrid && !heroGrid.classList.contains('hero-stacked')) {
          heroGrid.style.gridTemplateColumns = '1fr';
        }
        if (stackedTop) stackedTop.style.gridTemplateColumns = '1fr';
        if (splitGrid) splitGrid.style.gridTemplateColumns = '1fr';
      } else if (coverFrame) {
        coverFrame.style.display = 'none';
        const plate = coverFrame.closest('.cover-photo-plate');
        if (plate) plate.classList.remove('is-portrait');
      } else {
        img.style.display = 'none';
      }
      brokenImagesHidden += 1;
    }
  }

  const hasVerticalOverlap = (sheetEl) => {
    const blocks = Array.from(sheetEl.children).filter((el) => {
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.position !== 'absolute' && style.position !== 'fixed';
    });
    for (let a = 0; a < blocks.length - 1; a += 1) {
      const rA = blocks[a].getBoundingClientRect();
      const rB = blocks[a + 1].getBoundingClientRect();
      if (rA.bottom > rB.top + 2) return true;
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

  // 2. Real Chromium DOM-Measured Pagination for all [data-sheet-role="flow"] sheets
  const initialFlowSheets = Array.from(document.querySelectorAll('.sheet[data-sheet-role="flow"]'));
  const colophonBank = document.querySelector('[data-tail-colophon="true"]');
  const colophonBand = colophonBank ? colophonBank.firstElementChild : null;

  if (initialFlowSheets.length > 0) {
    const firstFlow = initialFlowSheets[0];
    const shellTemplate = firstFlow.cloneNode(true);
    const tplBody = shellTemplate.querySelector('.flow-sheet-body');
    if (tplBody) tplBody.innerHTML = '';

    // Collect every atomic flow unit in reading order across all initial flow sheets
    const unitEls = [];
    for (const fs of initialFlowSheets) {
      const body = fs.querySelector('.flow-sheet-body');
      if (!body) continue;
      for (const child of Array.from(body.children)) {
        if (child.hasAttribute('data-flow-unit')) {
          unitEls.push(child);
        }
      }
    }

    if (unitEls.length > 0 && tplBody) {
      // Measure true available vertical budget of an empty .flow-sheet-body on an A4 sheet
      const probeSheet = shellTemplate.cloneNode(true);
      probeSheet.style.margin = '0';
      document.body.appendChild(probeSheet);
      const probeBody = probeSheet.querySelector('.flow-sheet-body');
      const gapPx = parseFloat(window.getComputedStyle(probeBody).rowGap || window.getComputedStyle(probeBody).gap) || 13;
      const availHeight = Math.max(400, Math.floor(probeBody.getBoundingClientRect().height) - 6);
      probeSheet.remove();

      // Measure exact rendered height of every flow unit inside a full-width, unclipped staging sheet
      const stageSheet = shellTemplate.cloneNode(true);
      stageSheet.style.height = 'auto';
      stageSheet.style.overflow = 'visible';
      stageSheet.style.margin = '0';
      const stageBody = stageSheet.querySelector('.flow-sheet-body');
      for (const u of unitEls) {
        stageBody.appendChild(u);
      }
      document.body.appendChild(stageSheet);

      const measured = unitEls.map((el) => ({
        el,
        height: Math.ceil(el.getBoundingClientRect().height),
        gapFiller: el.getAttribute('data-gap-filler') === 'true',
      }));

      let colophonHeight = 0;
      if (colophonBand) {
        stageBody.appendChild(colophonBand);
        colophonHeight = Math.ceil(colophonBand.getBoundingClientRect().height);
        colophonBank.appendChild(colophonBand);
      }
      stageSheet.remove();

      // Remove old flow sheets (we'll insert freshly measured sheets right before colophonBank or at end)
      const anchorNode = initialFlowSheets[0];
      const parentContainer = anchorNode.parentNode;
      const insertBeforeNode = initialFlowSheets[initialFlowSheets.length - 1].nextSibling;
      for (const fs of initialFlowSheets) {
        fs.remove();
      }

      // Bonus: if Newspaper Page 1 (data-sheet-role="front") has generous bottom whitespace (>=150px),
      // pull one fitting gap-filler unit (e.g. overflow brief wire / treasure) cleanly onto Page 1.
      const frontSheet = document.querySelector('.sheet[data-sheet-role="front"]');
      if (frontSheet && measured.length > 0) {
        const colophonFooter = frontSheet.querySelector('.colophon');
        if (colophonFooter && colophonFooter.previousElementSibling) {
          const freeSpace = Math.floor(
            colophonFooter.getBoundingClientRect().top -
            colophonFooter.previousElementSibling.getBoundingClientRect().bottom
          );
          if (freeSpace >= 150) {
            const fitIdx = measured.findIndex((m) => m.gapFiller && m.height <= freeSpace - 18);
            if (fitIdx >= 0) {
              const cand = measured[fitIdx];
              cand.el.style.marginTop = '10px';
              frontSheet.insertBefore(cand.el, colophonFooter);
              if (sheetOverflows(frontSheet)) {
                cand.el.style.marginTop = '';
                cand.el.remove();
              } else {
                measured.splice(fitIdx, 1);
              }
            }
          }
        }
      }

      // Best-Fit Gap-Filling Packing
      const remaining = [...measured];
      const packedGroups = [];
      while (remaining.length > 0) {
        const group = [];
        const first = remaining.shift();
        group.push(first);
        let used = first.height;

        while (remaining.length > 0) {
          const next = remaining[0];
          if (used + gapPx + next.height <= availHeight) {
            group.push(remaining.shift());
            used += gapPx + next.height;
            continue;
          }
          const fillerIdx = remaining.findIndex(
            (cand) => cand.gapFiller && used + gapPx + cand.height <= availHeight
          );
          if (fillerIdx >= 0) {
            const [filler] = remaining.splice(fillerIdx, 1);
            group.push(filler);
            used += gapPx + filler.height;
          } else {
            break;
          }
        }
        packedGroups.push({ items: group, used });
      }

      // Mount newly packed A4 flow sheets
      const builtFlowSheets = [];
      for (const grp of packedGroups) {
        const sh = shellTemplate.cloneNode(true);
        sh.style.margin = '0';
        const body = sh.querySelector('.flow-sheet-body');
        for (const item of grp.items) {
          body.appendChild(item.el);
        }
        parentContainer.insertBefore(sh, insertBeforeNode);
        builtFlowSheets.push({ sheet: sh, body, items: grp.items, used: grp.used });
      }

      // Tail-Page Anti-Sparsity Pass 1: try pulling a lone small tail unit onto previous sheet with gentle compact density
      if (builtFlowSheets.length >= 2) {
        const last = builtFlowSheets[builtFlowSheets.length - 1];
        const prev = builtFlowSheets[builtFlowSheets.length - 2];
        if (last.items.length === 1 && last.used / availHeight < 0.50) {
          const loneItem = last.items[0];
          const prevDensityBefore = prev.sheet.getAttribute('data-density');
          prev.sheet.setAttribute('data-density', 'compact');
          prev.body.appendChild(loneItem.el);
          if (!sheetOverflows(prev.sheet)) {
            prev.items.push(loneItem);
            prev.used += gapPx + loneItem.height;
            last.sheet.remove();
            builtFlowSheets.pop();
          } else {
            last.body.appendChild(loneItem.el);
            if (prevDensityBefore) prev.sheet.setAttribute('data-density', prevDensityBefore);
            else prev.sheet.removeAttribute('data-density');
          }
        }
      }

      // Tail-Page Anti-Sparsity Pass 2: if final flow sheet fill < 72%, anchor the closing colophon band
      if (builtFlowSheets.length > 0 && colophonBand) {
        const last = builtFlowSheets[builtFlowSheets.length - 1];
        const actualUsed = Array.from(last.body.children).reduce(
          (sum, el, idx) => sum + Math.ceil(el.getBoundingClientRect().height) + (idx > 0 ? gapPx : 0),
          0
        );
        if (actualUsed / availHeight < 0.72 && actualUsed + gapPx + colophonHeight <= availHeight) {
          last.body.appendChild(colophonBand);
          if (sheetOverflows(last.sheet)) {
            colophonBank.appendChild(colophonBand);
          }
        }
      }

      // Gentle vertical breathing balance for comfortable 62%-86% filled pages with >= 2 units
      for (const entry of builtFlowSheets) {
        const children = Array.from(entry.body.children).filter(
          (el) => !el.classList.contains('tail-closing-band')
        );
        if (children.length >= 2 && !entry.body.querySelector('.tail-closing-band')) {
          const usedH = children.reduce(
            (sum, el, idx) => sum + Math.ceil(el.getBoundingClientRect().height) + (idx > 0 ? gapPx : 0),
            0
          );
          const ratio = usedH / availHeight;
          if (ratio >= 0.62 && ratio <= 0.86) {
            const extraGap = Math.min(24, Math.floor(gapPx + (availHeight - usedH) / (children.length * 2)));
            entry.body.style.gap = extraGap + 'px';
          }
        }
      }
    }
  }

  // 3. Final Readable 2-Tier Overflow Safety Check (compact -> tight) + Page/TOC Renumbering
  const sheets = Array.from(document.querySelectorAll('.sheet'));
  const totalPagesStr = String(sheets.length).padStart(2, '0');
  const articlePageMap = new Map();

  let horizontalOverflow = false;
  let verticalOverflow = false;
  let autoCompactedSheets = 0;
  const overflowDetails = [];
  const pageFillRatios = [];
  let sparseSheets = 0;

  const DENSITY_TIERS = ['compact', 'tight'];
  for (let i = 0; i < sheets.length; i += 1) {
    const s = sheets[i];
    const pageNum = i + 1;
    const pageNumStr = String(pageNum).padStart(2, '0');

    // Sync exact PAGE XX / YY counters
    for (const el of Array.from(s.querySelectorAll('[data-page-counter]'))) {
      const tpl = el.getAttribute('data-page-counter') || '';
      if (tpl) {
        el.textContent = tpl.replace('{p}', pageNumStr).replace('{t}', totalPagesStr);
      }
    }

    // Track exact final page of each article for Cover TOC sync
    for (const el of Array.from(s.querySelectorAll('[data-article-uids]'))) {
      const uids = (el.getAttribute('data-article-uids') || '').split(',').map((u) => u.trim()).filter(Boolean);
      for (const uid of uids) {
        if (!articlePageMap.has(uid)) articlePageMap.set(uid, pageNum);
      }
    }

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

    // Compute real visual fill ratio for Stage 3 QA gate
    const role = s.getAttribute('data-sheet-role') || 'flow';
    let fillRatio = 1.0;
    if (role === 'flow') {
      const body = s.querySelector('.flow-sheet-body');
      if (body) {
        const bodyH = Math.max(1, body.getBoundingClientRect().height);
        const kids = Array.from(body.children);
        const bodyGap = parseFloat(window.getComputedStyle(body).rowGap || window.getComputedStyle(body).gap) || 12;
        const kidsH = kids.reduce((sum, el, idx) => sum + el.getBoundingClientRect().height + (idx > 0 ? bodyGap : 0), 0);
        fillRatio = Math.min(1, Number((kidsH / bodyH).toFixed(2)));
      }
    } else if (role === 'front') {
      const colophonFooter = s.querySelector('.colophon');
      if (colophonFooter && colophonFooter.previousElementSibling) {
        const sRect = s.getBoundingClientRect();
        const usedBottom = colophonFooter.previousElementSibling.getBoundingClientRect().bottom - sRect.top;
        const availBottom = colophonFooter.getBoundingClientRect().top - sRect.top;
        fillRatio = Math.min(1, Number((usedBottom / Math.max(1, availBottom)).toFixed(2)));
      }
    }
    pageFillRatios.push(fillRatio);
    if (role !== 'fixed' && sheets.length > 1 && fillRatio < 0.50) {
      sparseSheets += 1;
    }
  }

  // Sync exact Cover TOC P.XX page numbers after real pagination
  for (const row of Array.from(document.querySelectorAll('[data-toc-uid]'))) {
    const uid = row.getAttribute('data-toc-uid');
    const pill = row.querySelector('.toc-page-pill');
    if (uid && pill && articlePageMap.has(uid)) {
      pill.textContent = 'P.' + String(articlePageMap.get(uid)).padStart(2, '0');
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
    sparseSheets,
    pageFillRatios,
    overflowDetails,
    brokenImagesCount,
    brokenImagesHidden,
    hrefs,
  };
})()`;
