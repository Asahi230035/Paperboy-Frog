import { z } from 'zod';

export const EvidenceLevelSchema = z.enum(['full_content', 'snippet', 'metadata_only']);
export type EvidenceLevel = z.infer<typeof EvidenceLevelSchema>;

export const SpotIllustrationKindSchema = z.enum(['tech', 'game', 'book', 'creative', 'treasure']);
export type SpotIllustrationKind = z.infer<typeof SpotIllustrationKindSchema>;

export const ArticleLayoutVariantSchema = z.enum([
  'hero',
  'feature',
  'compact',
  'spotlight',
  'digest',
]);
export type ArticleLayoutVariant = z.infer<typeof ArticleLayoutVariantSchema>;

export const EditorialBlockKindSchema = z.enum([
  'hero_lead',
  'brief_wire',
  'feature_spread',
  'comparison_panel',
  'quote_callout',
  'frog_column',
  'treasure_corner',
]);
export type EditorialBlockKind = z.infer<typeof EditorialBlockKindSchema>;

const SafeIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9._-]+$/, 'Identifier must be alphanumeric with . _ -');

const HttpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine(
    (val) => val.startsWith('https://') || val.startsWith('http://'),
    'Source URL must use http:// or https://',
  );

const ImageSrcSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (val) =>
      val.startsWith('https://') || val.startsWith('http://') || val.startsWith('data:image/'),
    'Media URL must be http(s):// or data:image/*',
  );

export const MediaAssetSchema = z.object({
  url: ImageSrcSchema,
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  caption: z.string().trim().max(200).optional(),
  figTag: z.string().trim().max(32).optional(),
});
export type MediaAsset = z.infer<typeof MediaAssetSchema>;

export type MediaSlotLayout = 'landscape' | 'portrait' | 'square' | 'gallery_2' | 'none';

/**
 * Automatically routes third-party media into editorial containers without awkward cropping:
 *   0 images -> none
 *   2+ images -> gallery_2
 *   ratio >= 1.35 -> landscape (16:9)
 *   ratio < 0.85  -> portrait (3:4 split)
 *   0.85 <= ratio < 1.35 -> square (1:1 split)
 */
export function resolveMediaSlot(media: readonly MediaAsset[]): MediaSlotLayout {
  if (media.length === 0) return 'none';
  if (media.length >= 2) return 'gallery_2';
  const first = media[0];
  if (!first || !first.width || !first.height) return 'landscape';
  const ratio = first.width / first.height;
  if (ratio >= 1.35) return 'landscape';
  if (ratio < 0.85) return 'portrait';
  return 'square';
}

export const EditionSourceSchema = z.object({
  platform: z.string().trim().min(1).max(40),
  url: HttpUrlSchema,
  author: z.string().trim().max(80).optional(),
  publishedAt: z.string().trim().max(40).optional(),
  label: z.string().trim().max(60).optional(),
});
export type EditionSource = z.infer<typeof EditionSourceSchema>;

export const EditionArticleSchema = z.object({
  itemUid: SafeIdSchema,
  /** Optional multi-source verified UIDs when the editorial agent synthesizes multiple articles */
  sourceUids: z.array(SafeIdSchema).max(6).optional(),
  eyebrow: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160),
  deck: z.string().trim().max(320).optional(),
  paragraphs: z.array(z.string().trim().min(1).max(1400)).min(1).max(6),
  highlights: z.array(z.string().trim().min(1).max(220)).max(5).optional(),
  pullQuote: z.string().trim().max(320).optional(),
  frogTake: z.string().trim().max(260).optional(),
  sectionNote: z.string().trim().max(260).optional(),
  layoutVariant: ArticleLayoutVariantSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(5).default([]),
  evidenceLevel: EvidenceLevelSchema.default('full_content'),
  sources: z.array(EditionSourceSchema).min(1).max(6),
  media: z.array(MediaAssetSchema).max(2).default([]),
  spotKind: SpotIllustrationKindSchema.optional(),
  isEnglishTitle: z.boolean().optional(),
});
export type EditionArticle = z.infer<typeof EditionArticleSchema>;

export const EditorialBlockSchema = z.object({
  id: SafeIdSchema,
  kind: EditorialBlockKindSchema,
  heading: z.string().trim().max(90).optional(),
  kicker: z.string().trim().max(60).optional(),
  transitionNote: z.string().trim().max(320).optional(),
  articleUids: z.array(SafeIdSchema).max(10).default([]),
  quoteText: z.string().trim().max(360).optional(),
  quoteAttribution: z.string().trim().max(120).optional(),
  frogComment: z.string().trim().max(360).optional(),
  accent: z.enum(['crimson', 'navy', 'ochre', 'indigo', 'forest']).optional(),
  columns: z.union([z.literal(1), z.literal(2)]).optional(),
  spotKind: SpotIllustrationKindSchema.optional(),
});
export type EditorialBlock = z.infer<typeof EditorialBlockSchema>;

export const EditionPlanSchema = z.object({
  editionId: SafeIdSchema,
  issueNo: z.number().int().positive(),
  issueType: z.enum(['newspaper', 'magazine']),
  themeId: z.string().trim().min(1).default('classic_newspaper'),
  language: z.enum(['zh', 'en']).default('zh'),
  title: z.string().trim().min(1).max(140),
  subtitle: z.string().trim().min(1).max(320),
  topicBanner: z.string().trim().min(1).max(120),
  publishedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
  exploreDurationLabel: z.string().trim().min(1).max(40),
  weatherLine: z.string().trim().max(60).default('微晴 · 宜读慢报'),
  personaName: z.string().trim().min(1).max(40).default('治愈系小旅人'),
  frogEditorNote: z.string().trim().min(10).max(480),
  leadArticle: EditionArticleSchema,
  briefItems: z.array(EditionArticleSchema).max(6).default([]),
  featureArticles: z.array(EditionArticleSchema).max(18).default([]),
  treasurePick: EditionArticleSchema.optional(),
  /** Optional agent-authored modular layout sequence overriding fixed inner-page layouts */
  blocks: z.array(EditorialBlockSchema).max(20).optional(),
  editorialRationale: z.string().trim().max(400).optional(),
});
export type EditionPlan = z.infer<typeof EditionPlanSchema>;

export interface AllowedSourceReference {
  uid: string;
  canonicalUrl: string;
  evidenceLevel: EvidenceLevel;
}

export interface EditionValidationResult {
  valid: boolean;
  errors: string[];
}

export function collectAllEditionArticles(plan: EditionPlan): EditionArticle[] {
  const list: EditionArticle[] = [
    plan.leadArticle,
    ...plan.briefItems,
    ...plan.featureArticles,
    ...(plan.treasurePick ? [plan.treasurePick] : []),
  ];
  const seen = new Set<string>();
  return list.filter((art) => {
    if (seen.has(art.itemUid)) return false;
    seen.add(art.itemUid);
    return true;
  });
}

/**
 * Programmatically enforces that every article in EditionPlan binds to one or more real verified
 * ContentItems (supporting both 1:1 articles and multi-source synthesized features) and never
 * invents sources or fabricates deep multi-paragraph summaries from metadata_only items.
 */
export function validateEditionPlanBindings(
  plan: EditionPlan,
  allowedPool: readonly AllowedSourceReference[],
): EditionValidationResult {
  const poolByUid = new Map(allowedPool.map((item) => [item.uid, item]));
  const errors: string[] = [];
  const allArticles = collectAllEditionArticles(plan);

  for (const article of allArticles) {
    const candidateUids =
      article.sourceUids && article.sourceUids.length > 0 ? article.sourceUids : [article.itemUid];

    const matchedRefs: AllowedSourceReference[] = [];
    for (const uid of candidateUids) {
      const ref = poolByUid.get(uid);
      if (!ref) {
        errors.push(`Article "${article.title}" references unknown source UID "${uid}"`);
      } else {
        matchedRefs.push(ref);
      }
    }

    if (matchedRefs.length === 0) continue;

    const boundUrlSet = new Set(article.sources.map((s) => s.url));
    const hasAtLeastOneVerifiedUrl = matchedRefs.some((ref) => boundUrlSet.has(ref.canonicalUrl));
    if (!hasAtLeastOneVerifiedUrl) {
      errors.push(
        `Article "${article.itemUid}" is missing its verified canonical URL (${matchedRefs[0]!.canonicalUrl})`,
      );
    }

    const allMetadataOnly = matchedRefs.every((ref) => ref.evidenceLevel === 'metadata_only');
    if (allMetadataOnly) {
      const totalChars = article.paragraphs.reduce((sum, p) => sum + p.length, 0);
      if (article.paragraphs.length > 1 || totalChars > 180) {
        errors.push(
          `Article "${article.itemUid}" has metadata_only evidence and must stay a brief cue (<=180 chars, 1 paragraph)`,
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export const PdfQaReportSchema = z.object({
  passed: z.boolean(),
  horizontalOverflow: z.boolean(),
  verticalOverflow: z.boolean().default(false),
  autoCompactedSheets: z.number().int().nonnegative().default(0),
  brokenImagesCount: z.number().int().nonnegative(),
  brokenImagesHidden: z.number().int().nonnegative(),
  invalidLinks: z.array(z.string()),
  pageCount: z.number().int().nonnegative(),
  byteSize: z.number().int().nonnegative(),
  warnings: z.array(z.string()),
});
export type PdfQaReport = z.infer<typeof PdfQaReportSchema>;

export function isMostlyEnglish(text: string): boolean {
  const asciiLetters = (text.match(/[A-Za-z]/g) ?? []).length;
  const cjkChars = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  return asciiLetters > 8 && asciiLetters > cjkChars * 2;
}
