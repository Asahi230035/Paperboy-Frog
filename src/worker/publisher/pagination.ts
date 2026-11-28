import { resolveMediaSlot, type EditionArticle } from '@shared/edition';

/**
 * Computes visual horizontal length accounting for full-width CJK glyphs (~1.8x Latin width)
 * so Chinese and English articles receive balanced estimates for static HTML fallback layout.
 */
export function visualCharUnits(text: string): number {
  const cjk = (text.match(/[\u3000-\u9fff\uff00-\uffef]/g) ?? []).length;
  return cjk * 1.8 + (text.length - cjk);
}

/**
 * Lightweight static height estimate used only for initial HTML grouping (real A4 pagination
 * and gap-filling are executed against measured Chromium DOM heights inside pdfRenderer.ts).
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
    mediaSlot === 'none' ? 0 : mediaSlot === 'landscape' || mediaSlot === 'gallery_2' ? 185 : 125;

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
 * Pure Best-Fit gap-filling bin packer shared by tests and mirrored in Chromium's DOM paginator.
 * Preserves primary reading order while allowing compact gap-fillers (brief wires, treasure picks)
 * to slot into bottom page headroom rather than leaving 25%-40% whitespace.
 */
export interface PackableUnit {
  id: string;
  height: number;
  gapFiller?: boolean;
}

export function packFlowUnitsBestFit<T extends PackableUnit>(
  units: readonly T[],
  maxPageHeight: number,
  gapPx = 12,
): T[][] {
  if (units.length === 0) return [];
  const remaining = [...units];
  const pages: T[][] = [];

  while (remaining.length > 0) {
    const page: T[] = [];
    let used = 0;

    // Always place the next primary unit on a fresh page
    const first = remaining.shift()!;
    page.push(first);
    used = first.height;

    while (remaining.length > 0) {
      const next = remaining[0]!;
      if (used + gapPx + next.height <= maxPageHeight) {
        page.push(remaining.shift()!);
        used += gapPx + next.height;
        continue;
      }

      // Primary unit didn't fit — scan ahead for a gap-filler that fits cleanly into remaining space
      const fillerIdx = remaining.findIndex(
        (cand) => Boolean(cand.gapFiller) && used + gapPx + cand.height <= maxPageHeight,
      );
      if (fillerIdx >= 0) {
        const [filler] = remaining.splice(fillerIdx, 1);
        page.push(filler!);
        used += gapPx + filler!.height;
      } else {
        break;
      }
    }

    pages.push(page);
  }

  return pages;
}

/**
 * Static fallback 2-column article grouper for standalone HTML preview & unit tests
 * (overridden by exact Chromium DOM measurement during PDF printing).
 */
export function paginateArticlesByWeight(
  articles: readonly EditionArticle[],
  maxColumnWeight = 900,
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
 * Splits right-column front-page briefs for THE FROG POST so Page 1 stays balanced without crowding,
 * sending excess briefs cleanly into the inner flow queue.
 */
export function splitFrontPageBriefs(
  briefs: readonly EditionArticle[],
  maxColumnWeight = 560,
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

/**
 * Chunks an array into clean rows of `size` (e.g. 2-column card pairs or wire pairs).
 */
export function chunkItems<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}
