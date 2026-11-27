import { Children, type ReactNode } from 'react';
import {
  collectAllEditionArticles,
  resolveMediaSlot,
  type EditionArticle,
  type EditionPlan,
  type EditorialBlock,
  type MediaAsset,
} from '@shared/edition';
import { buildFeedbackProtocolUrl } from '@shared/protocol';
import type { EditorialAssetBundle } from '../assetInliner';
import { paginateEditorialBlocks } from '../pagination';

/**
 * Determines whether an article is a short/metadata-only brief without imagery
 * so themes pack it tightly into a dense 2-column wire strip (6-8 items/page) instead of
 * stretching a short stub into a lonely oversized card.
 */
export function isCompactBriefArticle(article: EditionArticle): boolean {
  if (article.layoutVariant === 'compact' || article.layoutVariant === 'digest') return true;
  if (article.layoutVariant === 'hero' || article.layoutVariant === 'spotlight') return false;
  const hasMedia = resolveMediaSlot(article.media) !== 'none';
  if (hasMedia) return false;
  const totalTextLen = article.paragraphs.reduce((acc, p) => acc + p.trim().length, 0);
  return article.evidenceLevel === 'metadata_only' || totalTextLen < 200;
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
  children?: ReactNode;
}

/**
 * Renders external web imagery using the 5-slot aspect-ratio routing specification:
 *   landscape (16:9), portrait (3:4 side split), square (1:1 side split), gallery_2 (2-up), or none.
 */
export function AdaptiveMediaBlock({
  media,
  styleMode,
  accentClass = '',
  figIndex = 1,
  children,
}: AdaptiveMediaBlockProps) {
  const slot = resolveMediaSlot(media);
  const first = media[0];
  const second = media[1];
  const themeClass = styleMode === 'newspaper' ? 'news-media' : `zine-media ${accentClass}`.trim();
  const figTag = first?.figTag ?? `FIG.${String(figIndex).padStart(2, '0')}`;

  if (slot === 'none' || !first) {
    return <>{children}</>;
  }

  const hasChildren = Children.toArray(children).some((child) => child !== '');

  if (slot === 'portrait') {
    const figure = (
      <figure className={`media-figure media-portrait ${themeClass}`}>
        <div className="media-frame">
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
    const figure = (
      <figure className={`media-figure media-square ${themeClass}`}>
        <div className="media-frame">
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
        <figure className={`media-figure ${themeClass}`} style={{ marginBottom: '7px' }}>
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

  // Default: 16:9 landscape editorial plate
  return (
    <>
      <figure className={`media-figure media-landscape ${themeClass}`}>
        <div className="media-frame">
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

/**
 * Prepares modular inner-page blocks excluding articles already shown on the front/lead page,
 * ensuring every remaining article appears exactly once even if a block omitted one.
 */
export function prepareModularInnerPages(
  plan: EditionPlan,
  alreadyDisplayedUids: ReadonlySet<string>,
  maxPageWeight = 930,
): {
  articleByUid: Map<string, EditionArticle>;
  pages: EditorialBlock[][];
} {
  const allArticles = collectAllEditionArticles(plan);
  const articleByUid = new Map(allArticles.map((a) => [a.itemUid, a]));
  const rawBlocks = plan.blocks ?? [];
  const referenced = new Set<string>(alreadyDisplayedUids);
  const innerBlocks: EditorialBlock[] = [];

  for (const block of rawBlocks) {
    if (block.kind === 'hero_lead') continue;

    if (block.kind === 'quote_callout' || block.kind === 'frog_column') {
      innerBlocks.push(block);
      continue;
    }

    const keptUids = block.articleUids.filter(
      (uid) => articleByUid.has(uid) && !referenced.has(uid),
    );
    if (keptUids.length === 0) continue;
    for (const uid of keptUids) referenced.add(uid);
    innerBlocks.push({ ...block, articleUids: keptUids });
  }

  // Catch any unreferenced articles so no curated story is ever silently dropped
  const leftovers = allArticles.filter((a) => !referenced.has(a.itemUid));
  if (leftovers.length > 0) {
    innerBlocks.push({
      id: 'auto_more_stories',
      kind: 'feature_spread',
      heading: plan.language === 'en' ? 'MORE SELECTED STORIES' : '更多精选选读',
      kicker: plan.language === 'en' ? 'CURATED' : '选读',
      articleUids: leftovers.map((a) => a.itemUid),
      columns: leftovers.length > 1 ? 2 : 1,
    });
  }

  const pages = paginateEditorialBlocks(innerBlocks, articleByUid, maxPageWeight);
  return { articleByUid, pages };
}

export interface TailPageClosingBandProps {
  plan: EditionPlan;
  assets: EditorialAssetBundle;
  themeStyle: 'newspaper' | 'zine' | 'manga';
  postmarkUri?: string;
}

/**
 * Renders a tasteful closing colophon + issue source index on the final A4 sheet whenever
 * the trailing page has less than ~55% vertical fill, eliminating awkward bottom whitespace.
 */
export function TailPageClosingBand({
  plan,
  assets,
  themeStyle,
  postmarkUri,
}: TailPageClosingBandProps) {
  const isEn = plan.language === 'en';
  const allArticles = collectAllEditionArticles(plan).slice(0, 6);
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

export interface ModularBlockRendererProps {
  block: EditorialBlock;
  plan: EditionPlan;
  articleByUid: ReadonlyMap<string, EditionArticle>;
  assets: EditorialAssetBundle;
  themeStyle: 'newspaper' | 'zine' | 'manga';
  figStartIndex?: number;
}

export function ModularBlockRenderer({
  block,
  plan,
  articleByUid,
  assets,
  themeStyle,
  figStartIndex = 2,
}: ModularBlockRendererProps) {
  const isEn = plan.language === 'en';
  const sourceVariant: SourceFooterProps['variant'] =
    themeStyle === 'manga' ? 'manga' : themeStyle === 'zine' ? 'zine' : 'newspaper';
  const mediaMode: 'newspaper' | 'zine' = themeStyle === 'newspaper' ? 'newspaper' : 'zine';
  const accentClass = block.accent ? `mod-accent-${block.accent}` : '';

  const articles = block.articleUids
    .map((uid) => articleByUid.get(uid))
    .filter((a): a is EditionArticle => Boolean(a));

  const spotSrc = block.spotKind ? assets.spots[block.spotKind] : undefined;

  if (block.kind === 'quote_callout') {
    return (
      <div className={`mod-block mod-theme-${themeStyle} ${accentClass}`}>
        {block.heading && (
          <div className="mod-block-head">
            <div className="mod-block-head-left">
              {block.kicker && <span className="mod-block-kicker">{block.kicker}</span>}
              <h3 className="mod-block-heading">{block.heading}</h3>
            </div>
          </div>
        )}
        <div className="mod-quote-box">
          {spotSrc && <img className="mod-spot-img" src={spotSrc} alt="Spot Illustration" />}
          <div>
            {block.quoteText && <p className="mod-quote-text">“{block.quoteText}”</p>}
            {block.quoteAttribution && (
              <div className="mod-quote-attr">— {block.quoteAttribution}</div>
            )}
            {block.frogComment && (
              <p className="mod-quote-comment">
                <strong>{isEn ? 'Frog Desk · ' : '青蛙批注 · '}</strong>
                {block.frogComment}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (block.kind === 'frog_column') {
    return (
      <div className={`mod-block mod-theme-${themeStyle} ${accentClass}`}>
        <div className="mod-frog-column">
          <img className="mod-spot-img" src={spotSrc || assets.frogAvatarHappy} alt="Frog Editor" />
          <div>
            <h4 className="mod-frog-col-title">
              {block.heading ?? (isEn ? 'FROG EDITOR COLUMN' : '青蛙编辑部随笔')} ·{' '}
              {plan.personaName}
            </h4>
            <p className="mod-frog-col-text">{block.frogComment ?? block.transitionNote ?? ''}</p>
          </div>
        </div>
      </div>
    );
  }

  if (block.kind === 'comparison_panel') {
    return (
      <div className={`mod-block mod-theme-${themeStyle} ${accentClass}`}>
        <div className="mod-compare-wrap">
          <div className="mod-block-head">
            <div className="mod-block-head-left">
              <span className="mod-block-kicker">
                {block.kicker ?? (isEn ? 'SYNTHESIS' : '多源横评')}
              </span>
              <h3 className="mod-block-heading">
                {block.heading ?? (isEn ? 'Side-by-Side Comparison' : '专题纵览与对比')}
              </h3>
            </div>
          </div>
          {block.transitionNote && <p className="mod-block-transition">{block.transitionNote}</p>}
          <div
            className="mod-compare-grid"
            style={articles.length <= 1 ? { gridTemplateColumns: '1fr' } : undefined}
          >
            {articles.map((article, idx) => (
              <article key={article.itemUid} className="mod-compare-col">
                <span className="mod-compare-badge">
                  {String(idx + 1).padStart(2, '0')} · {article.eyebrow}
                </span>
                <h4 className="mod-card-title">{article.title}</h4>
                <AdaptiveMediaBlock
                  media={article.media}
                  styleMode={mediaMode}
                  figIndex={figStartIndex + idx}
                >
                  <div className="mod-card-body">
                    {article.paragraphs.map((p, pIdx) => (
                      <p key={pIdx}>{p}</p>
                    ))}
                  </div>
                </AdaptiveMediaBlock>
                {article.highlights && article.highlights.length > 0 && (
                  <ul className="mod-highlights">
                    {article.highlights.map((h, hIdx) => (
                      <li key={hIdx}>{h}</li>
                    ))}
                  </ul>
                )}
                {article.frogTake && (
                  <div className="mod-frog-take">
                    <strong>{isEn ? 'Frog Take · ' : '青蛙短评 · '}</strong>
                    <span>{article.frogTake}</span>
                  </div>
                )}
                <SourceFooter
                  editionId={plan.editionId}
                  article={article}
                  assets={assets}
                  variant={sourceVariant}
                  language={plan.language}
                />
              </article>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (block.kind === 'brief_wire') {
    return (
      <div className={`mod-block mod-theme-${themeStyle} ${accentClass}`}>
        <div className="mod-block-head">
          <div className="mod-block-head-left">
            <span className="mod-block-kicker">{block.kicker ?? (isEn ? 'WIRE' : '电讯速览')}</span>
            <h3 className="mod-block-heading">
              {block.heading ?? (isEn ? 'Quick Dispatches' : '简讯速览')}
            </h3>
          </div>
          <span className="mod-block-kicker">
            {articles.length} {isEn ? 'ITEMS' : '则'}
          </span>
        </div>
        {block.transitionNote && <p className="mod-block-transition">{block.transitionNote}</p>}
        <div
          className="mod-wire-grid"
          style={articles.length <= 1 ? { gridTemplateColumns: '1fr' } : undefined}
        >
          {articles.map((article) => (
            <article key={article.itemUid} className="mod-wire-card">
              <div className="mod-card-eyebrow">{article.eyebrow}</div>
              <h4>{article.title}</h4>
              {article.paragraphs.slice(0, 2).map((p, pIdx) => (
                <p key={pIdx}>{p}</p>
              ))}
              {article.frogTake && (
                <div className="mod-frog-take">
                  <strong>{isEn ? 'Frog · ' : '蛙评 · '}</strong>
                  <span>{article.frogTake}</span>
                </div>
              )}
              <SourceFooter
                editionId={plan.editionId}
                article={article}
                assets={assets}
                variant={sourceVariant === 'newspaper' ? 'newspaper-compact' : sourceVariant}
                language={plan.language}
              />
            </article>
          ))}
        </div>
      </div>
    );
  }

  if (block.kind === 'treasure_corner') {
    const treasure = articles[0];
    if (!treasure) return null;
    const tSpot = assets.spots[block.spotKind ?? treasure.spotKind ?? 'treasure'];
    return (
      <div className={`mod-block mod-theme-${themeStyle} ${accentClass}`}>
        <div className="mod-treasure-card">
          {tSpot && <img className="mod-spot-img" src={tSpot} alt="Treasure Pick" />}
          <div style={{ flex: 1 }}>
            <div className="mod-card-eyebrow">
              {block.heading ?? (isEn ? 'TREASURE CORNER' : '青蛙拾遗角')} · {treasure.eyebrow}
            </div>
            <h4 className="mod-card-title">{treasure.title}</h4>
            <div className="mod-card-body">
              {treasure.paragraphs.map((p, pIdx) => (
                <p key={pIdx}>{p}</p>
              ))}
            </div>
            {treasure.frogTake && (
              <div className="mod-frog-take">
                <strong>{isEn ? 'Why Picked · ' : '私藏理由 · '}</strong>
                <span>{treasure.frogTake}</span>
              </div>
            )}
            <SourceFooter
              editionId={plan.editionId}
              article={treasure}
              assets={assets}
              variant={sourceVariant}
              language={plan.language}
            />
          </div>
        </div>
      </div>
    );
  }

  // Default: feature_spread (1-column spotlight or 2-column magazine/broadsheet spread)
  const useTwoCols = block.columns === 2 || (block.columns === undefined && articles.length >= 2);
  return (
    <div className={`mod-block mod-theme-${themeStyle} ${accentClass}`}>
      {block.heading && (
        <div className="mod-block-head">
          <div className="mod-block-head-left">
            {block.kicker && <span className="mod-block-kicker">{block.kicker}</span>}
            <h3 className="mod-block-heading">{block.heading}</h3>
          </div>
        </div>
      )}
      {block.transitionNote && <p className="mod-block-transition">{block.transitionNote}</p>}
      <div className={useTwoCols ? 'mod-grid-2' : 'mod-grid-1'}>
        {articles.map((article, idx) => (
          <article
            key={article.itemUid}
            className={`mod-card ${article.layoutVariant === 'spotlight' || !useTwoCols ? 'is-spotlight' : ''}`}
          >
            <div className="mod-card-eyebrow">{article.eyebrow}</div>
            <h3 className="mod-card-title">{article.title}</h3>
            {article.deck && <p className="mod-card-deck">{article.deck}</p>}
            <AdaptiveMediaBlock
              media={article.media}
              styleMode={mediaMode}
              figIndex={figStartIndex + idx}
            >
              <div className="mod-card-body">
                {article.paragraphs.map((p, pIdx) => (
                  <p key={pIdx}>{p}</p>
                ))}
              </div>
            </AdaptiveMediaBlock>
            {article.highlights && article.highlights.length > 0 && (
              <ul className="mod-highlights">
                {article.highlights.map((h, hIdx) => (
                  <li key={hIdx}>{h}</li>
                ))}
              </ul>
            )}
            {article.pullQuote && (
              <blockquote className="pull-quote">{article.pullQuote}</blockquote>
            )}
            {article.frogTake && (
              <div className="mod-frog-take">
                <strong>{isEn ? 'FROG DESK · ' : '青蛙短评 · '}</strong>
                <span>{article.frogTake}</span>
              </div>
            )}
            <SourceFooter
              editionId={plan.editionId}
              article={article}
              assets={assets}
              variant={sourceVariant}
              language={plan.language}
            />
          </article>
        ))}
      </div>
    </div>
  );
}
