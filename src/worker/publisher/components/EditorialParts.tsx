import { Children, type CSSProperties, type ReactNode } from 'react';
import {
  collectAllEditionArticles,
  resolveMediaSlot,
  type EditionArticle,
  type EditionPlan,
  type MediaAsset,
} from '@shared/edition';
import { buildFeedbackProtocolUrl } from '@shared/protocol';
import type { EditorialAssetBundle } from '../assetInliner';

/**
 * Determines whether an article is a short/metadata-only brief without imagery
 * so themes pack it tightly into a dense 2-column wire strip instead of stretching a short stub.
 */
export function isCompactBriefArticle(article: EditionArticle): boolean {
  if (article.layoutVariant === 'compact' || article.layoutVariant === 'digest') return true;
  if (article.layoutVariant === 'hero' || article.layoutVariant === 'spotlight') return false;
  const hasMedia = resolveMediaSlot(article.media) !== 'none';
  if (hasMedia) return false;
  const totalTextLen = article.paragraphs.reduce((acc, p) => acc + p.trim().length, 0);
  return article.evidenceLevel === 'metadata_only' || totalTextLen < 190;
}

/**
 * Computes a gentle, natural aspect-ratio style for a media frame so 4:3, 3:4, 1:1, 16:10, and 16:9
 * photos render true to their composition without forced cropping.
 */
export function computeNaturalFrameStyle(
  asset: MediaAsset | undefined,
  fallbackRatio: number,
  minRatio = 0.62,
  maxRatio = 2.15,
): CSSProperties {
  if (!asset || !asset.width || !asset.height) {
    return { aspectRatio: String(fallbackRatio) };
  }
  const natural = asset.width / asset.height;
  const clamped = Math.max(minRatio, Math.min(maxRatio, natural));
  return { aspectRatio: clamped.toFixed(3) };
}

export interface FeedbackStampsProps {
  editionId: string;
  itemUid: string;
  assets: EditorialAssetBundle;
  language?: 'zh' | 'en';
}

export function FeedbackStamps({
  editionId,
  itemUid,
  assets,
  language = 'zh',
}: FeedbackStampsProps) {
  const upHref = buildFeedbackProtocolUrl({ edition: editionId, item: itemUid, vote: 'up' });
  const downHref = buildFeedbackProtocolUrl({ edition: editionId, item: itemUid, vote: 'down' });
  const isEn = language === 'en';

  return (
    <div className="fb-stamps">
      <a href={upHref} title={isEn ? 'More like this' : '喜欢这类'}>
        <img className="px" src={assets.feedbackUp} alt={isEn ? 'Like' : '喜欢'} />
      </a>
      <a href={downHref} title={isEn ? 'Less like this' : '少推这类'}>
        <img className="px" src={assets.feedbackDown} alt={isEn ? 'Less' : '少推'} />
      </a>
    </div>
  );
}

export interface SourceFooterProps {
  editionId: string;
  article: EditionArticle;
  assets: EditorialAssetBundle;
  variant: 'newspaper' | 'newspaper-compact' | 'zine' | 'manga';
  language?: 'zh' | 'en';
}

export function SourceFooter({
  editionId,
  article,
  assets,
  variant,
  language = 'zh',
}: SourceFooterProps) {
  const primary = article.sources[0];
  const secondarySources = article.sources.slice(1);
  const isEn = language === 'en';
  const defaultLinkLabel = isEn ? 'Read Source' : '阅读原文';

  if (variant === 'manga') {
    return (
      <div className="m-meta">
        <div className="m-meta-l">
          {primary && <span className="m-src">{primary.platform}</span>}
          {primary?.author && <span>{primary.author}</span>}
          {!primary?.author && primary?.publishedAt && <span>{primary.publishedAt}</span>}
          {primary && <a href={primary.url}>{primary.label ?? defaultLinkLabel} ↗</a>}
          {secondarySources.map((src, idx) => (
            <a key={`${src.platform}-${idx}`} href={src.url} className="m-src-link">
              {src.platform} ↗
            </a>
          ))}
        </div>
        <FeedbackStamps
          editionId={editionId}
          itemUid={article.itemUid}
          assets={assets}
          language={language}
        />
      </div>
    );
  }

  if (variant === 'zine') {
    return (
      <div className="z-meta-bar">
        <div className="z-meta-l">
          {primary && <span className="z-src">{primary.platform}</span>}
          {primary?.author && <span>{primary.author}</span>}
          {!primary?.author && primary?.publishedAt && <span>{primary.publishedAt}</span>}
          {primary && <a href={primary.url}>{primary.label ?? defaultLinkLabel} ↗</a>}
          {secondarySources.map((src, idx) => (
            <a key={`${src.platform}-${idx}`} href={src.url} className="z-src-link">
              {src.platform} ↗
            </a>
          ))}
        </div>
        <FeedbackStamps
          editionId={editionId}
          itemUid={article.itemUid}
          assets={assets}
          language={language}
        />
      </div>
    );
  }

  return (
    <div
      className="source-bar"
      style={variant === 'newspaper-compact' ? { borderTop: 'none', paddingTop: 0 } : undefined}
    >
      <div className="source-meta">
        {primary && <span className="src-badge">{primary.platform}</span>}
        {primary?.author && (
          <span>
            {primary.author}
            {primary.publishedAt ? ` · ${primary.publishedAt}` : ''}
          </span>
        )}
        {!primary?.author && primary?.publishedAt && <span>{primary.publishedAt}</span>}
        {primary && <a href={primary.url}>{primary.label ?? defaultLinkLabel} ↗</a>}
        {secondarySources.map((src, idx) => (
          <a key={`${src.platform}-${idx}`} href={src.url} className="src-badge-link">
            {src.platform} ↗
          </a>
        ))}
      </div>
      <FeedbackStamps
        editionId={editionId}
        itemUid={article.itemUid}
        assets={assets}
        language={language}
      />
    </div>
  );
}

export interface AdaptiveMediaBlockProps {
  media: readonly MediaAsset[];
  styleMode: 'newspaper' | 'zine';
  accentClass?: string;
  figIndex?: number;
  slotContext?: 'hero' | 'card';
  children?: ReactNode;
}

/**
 * Renders external web imagery respecting its natural aspect ratio (with gentle extreme clamping)
 * and slot-aware height caps so images are never stretched blurry or destructively sliced.
 */
export function AdaptiveMediaBlock({
  media,
  styleMode,
  accentClass = '',
  figIndex = 1,
  slotContext = 'card',
  children,
}: AdaptiveMediaBlockProps) {
  const slot = resolveMediaSlot(media);
  const first = media[0];
  const second = media[1];
  const themeClass = styleMode === 'newspaper' ? 'news-media' : `zine-media ${accentClass}`.trim();
  const contextClass = slotContext === 'hero' ? 'media-ctx-hero' : 'media-ctx-card';
  const figTag = first?.figTag ?? `FIG.${String(figIndex).padStart(2, '0')}`;

  if (slot === 'none' || !first) {
    return <>{children}</>;
  }

  const hasChildren = Children.toArray(children).some((child) => child !== '');

  if (slot === 'portrait') {
    const frameStyle = computeNaturalFrameStyle(first, 0.75, 0.62, 0.9);
    const figure = (
      <figure className={`media-figure media-portrait ${contextClass} ${themeClass}`}>
        <div className="media-frame" style={frameStyle}>
          <img src={first.url} alt={first.caption ?? ''} />
        </div>
        {!hasChildren && first.caption && (
          <figcaption className="media-caption">
            <span>
              <span className="media-fig-tag">{figTag}</span> {first.caption}
            </span>
          </figcaption>
        )}
      </figure>
    );
    if (!hasChildren) {
      return figure;
    }
    const splitClass = styleMode === 'newspaper' ? 'news-split-portrait' : 'zine-split-portrait';
    return (
      <div className={splitClass}>
        {figure}
        <div>{children}</div>
      </div>
    );
  }

  if (slot === 'square') {
    const frameStyle = computeNaturalFrameStyle(first, 1.0, 0.85, 1.35);
    const figure = (
      <figure className={`media-figure media-square ${contextClass} ${themeClass}`}>
        <div className="media-frame" style={frameStyle}>
          <img src={first.url} alt={first.caption ?? ''} />
        </div>
        {!hasChildren && first.caption && (
          <figcaption className="media-caption">
            <span>
              <span className="media-fig-tag">{figTag}</span> {first.caption}
            </span>
          </figcaption>
        )}
      </figure>
    );
    if (!hasChildren) {
      return figure;
    }
    const splitClass = styleMode === 'newspaper' ? 'news-split-square' : 'zine-split-square';
    return (
      <div className={splitClass}>
        {figure}
        <div>{children}</div>
      </div>
    );
  }

  if (slot === 'gallery_2' && second) {
    return (
      <>
        <figure
          className={`media-figure ${contextClass} ${themeClass}`}
          style={{ marginBottom: '7px' }}
        >
          <div className="media-gallery-2">
            <div className="media-frame">
              <img src={first.url} alt={first.caption ?? ''} />
            </div>
            <div className="media-frame">
              <img src={second.url} alt={second.caption ?? ''} />
            </div>
          </div>
          {(first.caption || second.caption) && (
            <figcaption className="media-caption">
              <span>
                <span className="media-fig-tag">{figTag}</span> {first.caption ?? second.caption}
              </span>
            </figcaption>
          )}
        </figure>
        {children}
      </>
    );
  }

  // Landscape editorial plate preserving natural aspect ratio (4:3, 3:2, 16:10, 16:9, up to 2.15:1)
  const frameStyle = computeNaturalFrameStyle(first, 16 / 9, 1.25, 2.15);
  return (
    <>
      <figure className={`media-figure media-landscape ${contextClass} ${themeClass}`}>
        <div className="media-frame" style={frameStyle}>
          <img src={first.url} alt={first.caption ?? ''} />
        </div>
        {first.caption && (
          <figcaption className="media-caption">
            <span>
              <span className="media-fig-tag">{figTag}</span> {first.caption}
            </span>
          </figcaption>
        )}
      </figure>
      {children}
    </>
  );
}

export interface TailPageClosingBandProps {
  plan: EditionPlan;
  assets: EditorialAssetBundle;
  themeStyle: 'newspaper' | 'zine' | 'manga';
  postmarkUri?: string;
}

/**
 * Renders a tasteful closing colophon + issue source index on the final A4 sheet whenever
 * Chromium measures the trailing page as under-filled (< 60%), eliminating awkward bottom whitespace.
 */
export function TailPageClosingBand({
  plan,
  assets,
  themeStyle,
  postmarkUri,
}: TailPageClosingBandProps) {
  const isEn = plan.language === 'en';
  const allArticles = collectAllEditionArticles(plan).slice(0, 8);
  const spotSrc = assets.spots[plan.leadArticle.spotKind ?? 'book'] || assets.frogAvatarHappy;

  return (
    <div className={`tail-closing-band mod-theme-${themeStyle}`}>
      <div>
        <div className="tail-closing-head">
          <img
            className="px"
            src={spotSrc}
            alt="Frog Colophon"
            style={{ width: '26px', height: '26px', objectFit: 'contain' }}
          />
          <span>
            {isEn
              ? `CLOSING DESK NOTE · ${plan.personaName}`
              : `本期卷尾手记 · ${plan.personaName}`}
          </span>
        </div>
        <p className="tail-closing-note">
          {plan.editorialRationale ||
            (isEn
              ? `Every item in Issue #${plan.issueNo} is bound to a verified public source. Tap any corner stamp or open the desktop frog bubble to steer next issue's topics and pace.`
              : `本期第 ${plan.issueNo} 期所录条目均核验自公开来源。轻点页角像素印章，或直接点开桌角小青蛙气泡聊两句，下期就会按你的口味继续调整选题与节奏。`)}
        </p>
      </div>

      <div className="tail-closing-index">
        <div className="tail-closing-index-title">
          {isEn ? 'ISSUE SOURCE INDEX' : '本期篇目速查索引'}
          {postmarkUri && (
            <img
              src={postmarkUri}
              alt="Postmark"
              style={{ width: '26px', height: '26px', float: 'right', opacity: 0.72 }}
            />
          )}
        </div>
        {allArticles.map((art, idx) => (
          <div key={art.itemUid} className="tail-closing-row">
            <span className="tail-closing-row-title">
              {String(idx + 1).padStart(2, '0')}. {art.title}
            </span>
            <span className="tail-closing-row-src">{art.sources[0]?.platform ?? art.eyebrow}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
