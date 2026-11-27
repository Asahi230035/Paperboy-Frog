import { resolveMediaSlot, type EditionArticle, type EditorialBlock } from '@shared/edition';

/**
 * Computes visual horizontal length accounting for full-width CJK glyphs (~1.8x Latin width)
 * so Chinese and English articles receive accurate vertical line-wrap weight estimates.
 */
export function visualCharUnits(text: string): number {
  const cjk = (text.match(/[\u3000-\u9fff\uff00-\uffef]/g) ?? []).length;
  return cjk * 1.8 + (text.length - cjk);
}

/**
 * Estimates the vertical print height weight of an editorial article in single-column A4 units
 * (where ~940 units ≈ one comfortable column height on an A4 page, leaving clean breathing room).
 */
export function estimateArticleWeight(article: EditionArticle): number {
  const titleUnits = visualCharUnits(article.title);
  const deckUnits = visualCharUnits(article.deck ?? '');
  const bodyUnits = article.paragraphs.reduce((sum, p) => sum + visualCharUnits(p), 0);
  const highlightUnits = (article.highlights ?? []).reduce(
    (sum, h) => sum + 24 + visualCharUnits(h) * 0.36,
    0,
  );
  const quoteUnits = visualCharUnits(article.pullQuote ?? '');
  const takeUnits = visualCharUnits(article.frogTake ?? '');
  const mediaSlot = resolveMediaSlot(article.media);

  const mediaWeight =
    mediaSlot === 'none' ? 0 : mediaSlot === 'landscape' || mediaSlot === 'gallery_2' ? 185 : 120;

  return Math.round(
    95 +
      titleUnits * 0.72 +
      deckUnits * 0.36 +
      bodyUnits * 0.4 +
      highlightUnits +
      quoteUnits * 0.42 +
      (takeUnits > 0 ? 45 + takeUnits * 0.36 : 0) +
      mediaWeight,
  );
}

/**
 * Packs articles into 2-column A4 pages based on balanced column heights (tracking left & right
 * column loads independently rather than summing linearly as a single column), preventing short
 * articles from needlessly spawning lonely 1-card pages while keeping pages overflow-free.
 */
export function paginateArticlesByWeight(
  articles: readonly EditionArticle[],
  maxColumnWeight = 860,
  maxItemsPerPage = 6,
): EditionArticle[][] {
  if (articles.length === 0) return [];

  const pages: Array<{ items: EditionArticle[]; left: number; right: number }> = [];
  let currentItems: EditionArticle[] = [];
  let leftWeight = 0;
  let rightWeight = 0;

  for (const article of articles) {
    const weight = estimateArticleWeight(article);
    const targetCol = leftWeight <= rightWeight ? 'left' : 'right';
    const nextColWeight = (targetCol === 'left' ? leftWeight : rightWeight) + weight;

    const exceedsColumn = currentItems.length > 0 && nextColWeight > maxColumnWeight;
    const exceedsCount = currentItems.length >= maxItemsPerPage;

    if (exceedsColumn || exceedsCount) {
      pages.push({ items: currentItems, left: leftWeight, right: rightWeight });
      currentItems = [article];
      leftWeight = weight;
      rightWeight = 0;
    } else {
      currentItems.push(article);
      if (targetCol === 'left') {
        leftWeight += weight;
      } else {
        rightWeight += weight;
      }
    }
  }

  if (currentItems.length > 0) {
    pages.push({ items: currentItems, left: leftWeight, right: rightWeight });
  }

  // Prevent a tiny lonely 1-article orphan tail page when the preceding page still has headroom
  if (pages.length >= 2) {
    const last = pages[pages.length - 1]!;
    const prev = pages[pages.length - 2]!;
    if (last.items.length === 1 && prev.items.length < maxItemsPerPage) {
      const orphanWeight = estimateArticleWeight(last.items[0]!);
      const minPrevCol = Math.min(prev.left, prev.right);
      if (orphanWeight <= 380 && minPrevCol + orphanWeight <= maxColumnWeight * 1.12) {
        prev.items.push(last.items[0]!);
        pages.pop();
      }
    }
  }

  return pages.map((p) => p.items);
}

/**
 * Estimates the vertical print height weight of a modular EditorialBlock on an A4 sheet.
 */
export function estimateBlockWeight(
  block: EditorialBlock,
  articleByUid: ReadonlyMap<string, EditionArticle>,
): number {
  const headerWeight =
    (block.heading ? 38 : 0) +
    (block.transitionNote ? 26 + visualCharUnits(block.transitionNote) * 0.32 : 0);

  if (block.kind === 'quote_callout') {
    const qUnits =
      visualCharUnits(block.quoteText ?? '') + visualCharUnits(block.frogComment ?? '');
    return Math.round(120 + headerWeight + qUnits * 0.4);
  }

  if (block.kind === 'frog_column') {
    const cUnits = visualCharUnits(block.frogComment ?? '');
    return Math.round(115 + headerWeight + cUnits * 0.4);
  }

  const resolvedArticles = block.articleUids
    .map((uid) => articleByUid.get(uid))
    .filter((a): a is EditionArticle => Boolean(a));

  if (resolvedArticles.length === 0) {
    return Math.max(90, Math.round(80 + headerWeight));
  }

  const weights = resolvedArticles.map((art) => estimateArticleWeight(art));
  const useTwoCols =
    block.columns === 2 ||
    (block.columns === undefined &&
      resolvedArticles.length >= 2 &&
      (block.kind === 'feature_spread' ||
        block.kind === 'comparison_panel' ||
        block.kind === 'brief_wire'));

  if (block.kind === 'brief_wire') {
    const compactWeights = weights.map((w) => Math.min(w, 240));
    if (useTwoCols) {
      let rowSum = 0;
      for (let i = 0; i < compactWeights.length; i += 2) {
        rowSum += Math.max(compactWeights[i] ?? 0, compactWeights[i + 1] ?? 0);
      }
      return Math.round(68 + headerWeight + rowSum * 0.86);
    }
    return Math.round(68 + headerWeight + compactWeights.reduce((a, b) => a + b, 0) * 0.78);
  }

  if (useTwoCols) {
    let rowSum = 0;
    for (let i = 0; i < weights.length; i += 2) {
      rowSum += Math.max(weights[i] ?? 0, weights[i + 1] ?? 0);
    }
    return Math.round(52 + headerWeight + rowSum * 0.88);
  }

  const total = weights.reduce((acc, w) => acc + w, 0);
  return Math.round(50 + headerWeight + total * 0.82);
}

/**
 * Packs modular EditorialBlocks onto A4 pages by visual height weight, automatically splitting
 * large multi-article blocks and avoiding lonely tiny tail pages.
 */
export function paginateEditorialBlocks(
  blocks: readonly EditorialBlock[],
  articleByUid: ReadonlyMap<string, EditionArticle>,
  maxPageWeight = 880,
): EditorialBlock[][] {
  if (blocks.length === 0) return [];

  const normalized: EditorialBlock[] = [];
  for (const block of blocks) {
    const weight = estimateBlockWeight(block, articleByUid);
    if (
      weight > maxPageWeight &&
      block.articleUids.length > 2 &&
      (block.kind === 'feature_spread' ||
        block.kind === 'comparison_panel' ||
        block.kind === 'brief_wire')
    ) {
      const chunkSize = block.kind === 'brief_wire' ? 4 : 2;
      for (let i = 0; i < block.articleUids.length; i += chunkSize) {
        normalized.push({
          ...block,
          id: i === 0 ? block.id : `${block.id}_p${Math.floor(i / chunkSize) + 1}`,
          heading: i === 0 ? block.heading : block.heading ? `${block.heading} (Cont.)` : undefined,
          transitionNote: i === 0 ? block.transitionNote : undefined,
          articleUids: block.articleUids.slice(i, i + chunkSize),
        });
      }
    } else {
      normalized.push(block);
    }
  }

  const pages: Array<{ blocks: EditorialBlock[]; weight: number }> = [];
  let currentPage: EditorialBlock[] = [];
  let currentWeight = 0;

  for (const block of normalized) {
    const weight = estimateBlockWeight(block, articleByUid);
    const exceedsWeight = currentPage.length > 0 && currentWeight + weight > maxPageWeight;
    const exceedsBlocks = currentPage.length >= 4;

    if (exceedsWeight || exceedsBlocks) {
      pages.push({ blocks: currentPage, weight: currentWeight });
      currentPage = [block];
      currentWeight = weight;
    } else {
      currentPage.push(block);
      currentWeight += weight;
    }
  }

  if (currentPage.length > 0) {
    pages.push({ blocks: currentPage, weight: currentWeight });
  }

  // Fold a tiny lonely trailing block onto the previous page when comfortably within margin
  if (pages.length >= 2) {
    const last = pages[pages.length - 1]!;
    const prev = pages[pages.length - 2]!;
    if (
      last.blocks.length === 1 &&
      last.weight <= 240 &&
      prev.blocks.length < 4 &&
      prev.weight + last.weight <= maxPageWeight * 1.1
    ) {
      prev.blocks.push(last.blocks[0]!);
      pages.pop();
    }
  }

  return pages.map((p) => p.blocks);
}

/**
 * Selects how many right-column briefs safely fit on Page 1 of THE FROG POST without spilling
 * downward into the bottom editorial band, overflowing excess briefs cleanly onto Page 2+.
 */
export function splitFrontPageBriefs(
  briefs: readonly EditionArticle[],
  maxColumnWeight = 520,
  maxCount = 3,
): { frontBriefs: EditionArticle[]; overflowBriefs: EditionArticle[] } {
  const frontBriefs: EditionArticle[] = [];
  const overflowBriefs: EditionArticle[] = [];
  let usedWeight = 0;

  for (const item of briefs) {
    const bodyUnits = item.paragraphs.slice(0, 2).reduce((sum, p) => sum + visualCharUnits(p), 0);
    const titleUnits = visualCharUnits(item.title);
    const itemWeight = 85 + titleUnits * 1.1 + bodyUnits * 0.78;

    const canFit =
      frontBriefs.length < maxCount &&
      (frontBriefs.length === 0 || usedWeight + itemWeight <= maxColumnWeight);

    if (canFit) {
      frontBriefs.push(item);
      usedWeight += itemWeight;
    } else {
      overflowBriefs.push(item);
    }
  }

  return { frontBriefs, overflowBriefs };
}
