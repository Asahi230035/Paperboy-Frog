import {
  isMostlyEnglish,
  resolveMediaSlot,
  type EditionArticle,
  type EditionPlan,
} from '@shared/edition';
import {
  buildPostmarkDataUri,
  formatEnglishShortDate,
  type EditorialAssetBundle,
} from '../assetInliner';
import {
  AdaptiveMediaBlock,
  isCompactBriefArticle,
  ModularBlockRenderer,
  prepareModularInnerPages,
  SourceFooter,
  TailPageClosingBand,
} from '../components/EditorialParts';
import {
  estimateArticleWeight,
  estimateBlockWeight,
  paginateArticlesByWeight,
  visualCharUnits,
} from '../pagination';

export interface FrogZineProps {
  plan: EditionPlan;
  assets: EditorialAssetBundle;
}

function renderZineTitleClass(article: EditionArticle): string | undefined {
  const en = article.isEnglishTitle ?? isMostlyEnglish(article.title);
  return en ? 'en' : undefined;
}

function summarizeTeaser(article: EditionArticle, maxLen = 58): string {
  const raw = article.deck ?? article.paragraphs[0] ?? '';
  if (raw.length <= maxLen) return raw;
  return `${raw.slice(0, maxLen).trim()}…`;
}

/**
 * FROG.ZINE — Classic 1970s–80s Chinese Pictorial & Literary Magazine (《人民画报》《读书》× The New Yorker)
 * - Clean archival white stock (#FAF9F6), ZERO heavy color-block slabs, ZERO neon/SaaS boxes
 * - Iconic Chinese pictorial cinnabar-red (#B82925) masthead & double-hairline cover border
 * - Real lead photograph featured directly on the cover (authentic pictorial magazine structure)
 * - Weight-balanced pagination so rich long-form articles never overflow or clip on any A4 page
 */
export function FrogZineDocument({ plan, assets }: FrogZineProps) {
  const isEn = plan.language === 'en';
  const issueNumStr = String(plan.issueNo).padStart(3, '0');
  const postmarkUri = buildPostmarkDataUri(plan.issueNo, plan.publishedDate);
  const lead = plan.leadArticle;
  const galleryItems: EditionArticle[] = [
    ...plan.featureArticles,
    ...plan.briefItems,
    ...(plan.treasurePick ? [plan.treasurePick] : []),
  ];

  const allEntries: EditionArticle[] = [lead, ...galleryItems];
  const coverHighlights = allEntries.slice(0, 3);
  const uniqueSources = Array.from(
    new Set(allEntries.flatMap((a) => a.sources.map((s) => s.platform))),
  );

  const useModularBlocks = Boolean(plan.blocks && plan.blocks.length > 0);
  const page2Cards: EditionArticle[] = [];
  if (!useModularBlocks) {
    // Fit 0, 1, or 2 cards under the Page 2 lead hero based on actual combined text+media weight
    const leadWeight = estimateArticleWeight(lead);
    let page2UsedWeight = leadWeight;
    for (const candidate of galleryItems.slice(0, 2)) {
      const w = estimateArticleWeight(candidate);
      if (page2UsedWeight + w <= 960) {
        page2Cards.push(candidate);
        page2UsedWeight += w;
      } else {
        break;
      }
    }
  }
  const page2Rich = page2Cards.filter((a) => !isCompactBriefArticle(a));
  const page2Compact = page2Cards.filter((a) => isCompactBriefArticle(a));
  const modularLayout = useModularBlocks
    ? prepareModularInnerPages(plan, new Set([lead.itemUid]), 940)
    : null;
  const extraPages = useModularBlocks
    ? []
    : paginateArticlesByWeight(galleryItems.slice(page2Cards.length), 940, 6);
  const totalPages = 2 + (modularLayout ? modularLayout.pages.length : extraPages.length);
  const totalPagesStr = String(totalPages).padStart(2, '0');

  // Compute exact page number per entry for the Cover Annotated Contents
  const pageByUid = new Map<string, number>();
  pageByUid.set(lead.itemUid, 2);
  for (const item of page2Cards) pageByUid.set(item.itemUid, 2);
  if (modularLayout) {
    modularLayout.pages.forEach((blocks, idx) => {
      for (const b of blocks) {
        for (const uid of b.articleUids) pageByUid.set(uid, 3 + idx);
      }
    });
  } else {
    extraPages.forEach((cards, idx) => {
      for (const item of cards) pageByUid.set(item.itemUid, 3 + idx);
    });
  }
  const leadSlot = resolveMediaSlot(lead.media);
  const leadHasMedia = leadSlot !== 'none';
  const leadBodyUnits = lead.paragraphs.reduce((acc, p) => acc + visualCharUnits(p), 0);
  // Switch long lead copy (including portrait/square leads) to a top visual header + balanced 2-column prose
  // so text never cramps into a narrow left column while leaving dead whitespace on the right.
  const useStackedZineHero =
    (!leadHasMedia && leadBodyUnits >= 180) || (leadHasMedia && leadBodyUnits >= 220);
  const coverPhoto =
    lead.media[0] ?? galleryItems.find((a) => resolveMediaSlot(a.media) !== 'none')?.media[0];
  const tocLimit = coverPhoto ? 4 : 5;
  const tocEntries = allEntries.slice(0, tocLimit).map((item) => ({
    item,
    pageNum: pageByUid.get(item.itemUid) ?? 2,
  }));
  const estReadMins = Math.max(4, allEntries.length * 2);

  const distinctTags = (article: EditionArticle, maxCount: number): string[] => {
    const eyebrowLower = article.eyebrow.trim().toLowerCase();
    return article.tags.filter((t) => t.trim().toLowerCase() !== eyebrowLower).slice(0, maxCount);
  };

  const renderArticleCard = (article: EditionArticle, storyIndex: number, figIndex: number) => (
    <article key={article.itemUid} className="zine-card">
      <div className="z-card-top">
        <span className="z-story-num">{String(storyIndex).padStart(2, '0')}</span>
        <div className="z-kicker-row">
          <span className="z-kicker">{article.eyebrow}</span>
          {distinctTags(article, 1).map((tag) => (
            <span key={tag} className="z-kicker-tag">
              / {tag}
            </span>
          ))}
        </div>
      </div>
      <h3 className={renderZineTitleClass(article)}>{article.title}</h3>
      <AdaptiveMediaBlock media={article.media} styleMode="zine" figIndex={figIndex}>
        {article.paragraphs.map((p, pIdx) => (
          <p key={pIdx}>{p}</p>
        ))}
      </AdaptiveMediaBlock>
      {article.frogTake && (
        <div className="frog-comment">
          <strong>{isEn ? "EDITOR'S NOTE · " : '编者按 · '}</strong>
          <span>{article.frogTake}</span>
        </div>
      )}
      <SourceFooter
        editionId={plan.editionId}
        article={article}
        assets={assets}
        variant="zine"
        language={plan.language}
      />
    </article>
  );

  const renderPocketIndex = (items: readonly EditionArticle[], startNumber: number) => {
    if (items.length === 0) return null;
    return (
      <div className="zine-pocket-index">
        <div className="pocket-head">
          <span>{isEn ? 'SHORT NOTES · POCKET INDEX' : '画报简讯 · POCKET INDEX'}</span>
          <span>
            {String(items.length).padStart(2, '0')} {isEn ? 'NOTES' : '则'}
          </span>
        </div>
        <div
          className="pocket-grid"
          style={items.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
        >
          {items.map((article, idx) => (
            <article key={article.itemUid} className="pocket-item">
              <div className="pocket-item-head">
                <span className="pocket-num">{String(startNumber + idx).padStart(2, '0')}</span>
                <span className="z-kicker">{article.eyebrow}</span>
              </div>
              <h3 className={renderZineTitleClass(article)}>{article.title}</h3>
              {article.paragraphs.slice(0, 2).map((p, pIdx) => (
                <p key={pIdx}>{p}</p>
              ))}
              <SourceFooter
                editionId={plan.editionId}
                article={article}
                assets={assets}
                variant="zine"
                language={plan.language}
              />
            </article>
          ))}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* ================= PAGE 1: 1970s–80s PICTORIAL / LITERARY MAGAZINE COVER ================= */}
      <section className="sheet cover-sheet">
        <div className="pictorial-frame">
          <div className="cover-topbar">
            <span>
              <span className="issue-code">ISSUE {issueNumStr}</span>
              <span className="topbar-sep">·</span>
              {isEn ? formatEnglishShortDate(plan.publishedDate) : `${plan.publishedDate} 刊印`}
            </span>
            <span>{isEn ? 'ILLUSTRATED CULTURAL REVIEW' : '文化与独立发现画报'}</span>
            <span>{isEn ? `NO.${issueNumStr}` : `总第 ${issueNumStr} 期`}</span>
          </div>

          <div className="cover-masthead">
            <h1 className="zine-logo">
              FROG<span>.</span>ZINE
            </h1>
            <div className="cover-cn-sub">
              <span>{isEn ? 'DESK PICTORIAL' : '青蛙画报'}</span>
              <span className="cover-cn-sep">｜</span>
              <span>{plan.topicBanner}</span>
            </div>
          </div>

          {/* Centerpiece: Real Cover Photograph (like 人民画报 / The New Yorker) or Dignified Typographic Plate */}
          {coverPhoto ? (
            <div className="cover-photo-plate">
              <div className="cover-photo-frame">
                <img src={coverPhoto.url} alt={coverPhoto.caption ?? plan.title} />
              </div>
              <div className="cover-title-strip">
                <div className="cover-title-left">
                  <div className="cover-kicker">
                    {isEn ? 'COVER FEATURE' : '本期专题'} · {plan.topicBanner}
                  </div>
                  <h2 className="cover-feature-title">{plan.title}</h2>
                  <p className="cover-feature-sub">{plan.subtitle}</p>
                </div>
                <img className="cover-stamp" src={postmarkUri} alt="Postmark" />
              </div>
            </div>
          ) : (
            <div className="cover-typo-plate">
              <div className="cover-title-left">
                <div className="cover-kicker">
                  {isEn ? 'COVER FEATURE' : '本期专题'} · {plan.topicBanner}
                </div>
                <h2 className="cover-feature-title">{plan.title}</h2>
                <p className="cover-feature-sub">{plan.subtitle}</p>
              </div>
              <div className="cover-vignette">
                <img
                  className="px"
                  src={assets.frogHero}
                  width={108}
                  height={108}
                  alt="Paperboy Frog"
                />
              </div>
            </div>
          )}

          {/* Classic Magazine Teasers (adapts smoothly to 1-3 items) */}
          <div
            className="cover-highlights-grid"
            style={
              coverHighlights.length < 3
                ? { gridTemplateColumns: `repeat(${Math.max(1, coverHighlights.length)}, 1fr)` }
                : undefined
            }
          >
            {coverHighlights.map((item, idx) => (
              <div key={item.itemUid} className="cover-hl-card">
                <div className="cover-hl-top">
                  <span className="cover-hl-num">0{idx + 1}</span>
                  <span className="cover-hl-src">{item.sources[0]?.platform ?? item.eyebrow}</span>
                </div>
                <h4>{item.title}</h4>
                <p>{summarizeTeaser(item, isEn ? 72 : 36)}</p>
              </div>
            ))}
          </div>

          {/* Lower Classic Two-Column Directory & Foreword */}
          <div className="cover-bottom">
            <div className="toc-box">
              <div>
                <div className="toc-label">
                  <span>{isEn ? 'ANNOTATED CONTENTS' : '本期要目 · ANNOTATED CONTENTS'}</span>
                  <span>
                    {allEntries.length} {isEn ? 'ARTICLES' : '篇'}
                  </span>
                </div>
                <div className="toc-list">
                  {tocEntries.map(({ item, pageNum }, idx) => (
                    <div key={item.itemUid} className="toc-row">
                      <span className="toc-num">{String(idx + 1).padStart(2, '0')}</span>
                      <div className="toc-copy">
                        <strong>{item.title}</strong>
                        <span className="toc-teaser">
                          {item.eyebrow} — {summarizeTeaser(item, isEn ? 68 : 36)}
                        </span>
                      </div>
                      <span className="toc-page-pill">P.{String(pageNum).padStart(2, '0')}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="barcode-row">
                <span>
                  {isEn
                    ? `PF-${plan.publishedDate.slice(0, 4)}-${issueNumStr} · LOCAL PRINT`
                    : `刊号 PF-${plan.publishedDate.slice(0, 4)}-${issueNumStr} · 案头印制`}
                </span>
                <span>{uniqueSources.slice(0, 3).join(' · ') || 'Open Web'}</span>
              </div>
            </div>

            <div className="sticky-note">
              <div className="sticky-head">
                <span>{isEn ? 'FOREWORD' : '卷首语'}</span>
                <span className="sticky-persona">{plan.personaName}</span>
              </div>
              <p className="sticky-text">{plan.frogEditorNote}</p>
              <div className="issue-dossier">
                <div className="issue-dossier-cell">
                  <strong>{isEn ? 'STORIES' : '本期篇目'}</strong>
                  <span>
                    {allEntries.length} {isEn ? 'Verified' : '篇核验'}
                  </span>
                </div>
                <div className="issue-dossier-cell">
                  <strong>{isEn ? 'READ TIME' : '阅读耗时'}</strong>
                  <span>{isEn ? `~${estReadMins} min` : `约 ${estReadMins} 分钟`}</span>
                </div>
                <div className="issue-dossier-cell">
                  <strong>{isEn ? 'SOURCES' : '信息来源'}</strong>
                  <span>
                    {uniqueSources.length} {isEn ? 'Feeds' : '个来源'}
                  </span>
                </div>
                <div className="issue-dossier-cell">
                  <strong>{isEn ? 'LANGUAGE' : '刊物语种'}</strong>
                  <span>{isEn ? 'English' : '简体中文'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= PAGE 2: PICTORIAL FEATURE SPREAD ================= */}
      <section className="sheet inner-sheet">
        <div className="zine-head">
          <strong>FROG.ZINE · NO.{issueNumStr}</strong>
          <span>{plan.topicBanner}</span>
        </div>

        {useStackedZineHero ? (
          <article className="panel-hero hero-stacked">
            <div
              className={`zine-hero-top${!leadHasMedia ? ' no-media' : leadSlot === 'portrait' ? ' portrait-media' : leadSlot === 'square' ? ' square-media' : ''}`}
            >
              <div className="hero-text-col">
                <div className="z-kicker-row">
                  <span className="z-kicker">{isEn ? '01 · FEATURE' : '01 · 专题主打'}</span>
                  <span className="z-kicker-tag">/ {lead.eyebrow}</span>
                  {distinctTags(lead, 1).map((tag) => (
                    <span key={tag} className="z-kicker-tag">
                      / {tag}
                    </span>
                  ))}
                </div>
                <h2 className={renderZineTitleClass(lead)}>{lead.title}</h2>
                {lead.deck && <p className="hero-deck">{lead.deck}</p>}
                {lead.frogTake && (
                  <div className="frog-comment">
                    <strong>{isEn ? "EDITOR'S NOTE · " : '编者按 · '}</strong>
                    <span>{lead.frogTake}</span>
                  </div>
                )}
              </div>

              {leadHasMedia && (
                <div className="hero-media-col">
                  <AdaptiveMediaBlock media={lead.media} styleMode="zine" figIndex={1} />
                </div>
              )}
            </div>

            <div className="zine-two-col-body">
              {lead.paragraphs.slice(0, 4).map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
            </div>

            <SourceFooter
              editionId={plan.editionId}
              article={lead}
              assets={assets}
              variant="zine"
              language={plan.language}
            />
          </article>
        ) : (
          <article
            className="panel-hero"
            style={{
              gridTemplateColumns: leadHasMedia ? '6fr 6fr' : '1fr',
              alignItems: 'start',
            }}
          >
            <div className="hero-text-col">
              <div className="z-kicker-row">
                <span className="z-kicker">{isEn ? '01 · FEATURE' : '01 · 专题主打'}</span>
                <span className="z-kicker-tag">/ {lead.eyebrow}</span>
                {distinctTags(lead, 1).map((tag) => (
                  <span key={tag} className="z-kicker-tag">
                    / {tag}
                  </span>
                ))}
              </div>
              <h2 className={renderZineTitleClass(lead)}>{lead.title}</h2>
              {lead.deck && <p className="hero-deck">{lead.deck}</p>}
              {lead.paragraphs.slice(0, 3).map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}

              {!leadHasMedia && lead.frogTake && (
                <div className="frog-comment">
                  <strong>{isEn ? "EDITOR'S NOTE · " : '编者按 · '}</strong>
                  <span>{lead.frogTake}</span>
                </div>
              )}

              <SourceFooter
                editionId={plan.editionId}
                article={lead}
                assets={assets}
                variant="zine"
                language={plan.language}
              />
            </div>

            {leadHasMedia && (
              <div className="hero-media-col">
                <AdaptiveMediaBlock media={lead.media} styleMode="zine" figIndex={1} />
                {lead.frogTake && (
                  <div className="frog-comment" style={{ margin: 0 }}>
                    <strong>{isEn ? "EDITOR'S NOTE · " : '编者按 · '}</strong>
                    <span>{lead.frogTake}</span>
                  </div>
                )}
              </div>
            )}
          </article>
        )}

        {page2Rich.length > 0 && (
          <div
            className="zine-grid-2"
            style={page2Rich.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
          >
            {page2Rich.map((article, idx) => renderArticleCard(article, idx + 2, idx + 2))}
          </div>
        )}

        {renderPocketIndex(page2Compact, 2 + page2Rich.length)}

        <footer className="zine-footer">
          <span>
            FROG.ZINE · ISSUE {issueNumStr} · PAGE 02 / {totalPagesStr}
          </span>
          <span>{isEn ? 'ILLUSTRATED CULTURAL PRESS' : '青蛙画报 · 本地核验刊印'}</span>
        </footer>
      </section>

      {/* ================= PAGE 3+: AGENT MODULAR PICTORIAL PAGES ================= */}
      {modularLayout &&
        modularLayout.pages.map((pageBlocks, pageIdx) => {
          const pageNum = pageIdx + 3;
          const pageNumStr = String(pageNum).padStart(2, '0');
          const isLastPage = pageIdx === modularLayout.pages.length - 1;
          const pageWeight = pageBlocks.reduce(
            (sum, b) => sum + estimateBlockWeight(b, modularLayout.articleByUid),
            0,
          );
          return (
            <section key={`zine-mod-p-${pageNum}`} className="sheet inner-sheet">
              <div className="zine-head">
                <strong>FROG.ZINE · NO.{issueNumStr}</strong>
                <span>
                  {isEn ? 'CURATED SPREAD' : '专题编排页'} · PAGE {pageNumStr} / {totalPagesStr}
                </span>
              </div>

              <div className="mod-page-stack">
                {pageBlocks.map((block, bIdx) => (
                  <ModularBlockRenderer
                    key={block.id}
                    block={block}
                    plan={plan}
                    articleByUid={modularLayout.articleByUid}
                    assets={assets}
                    themeStyle="zine"
                    figStartIndex={2 + pageIdx * 4 + bIdx}
                  />
                ))}
              </div>

              {isLastPage && pageWeight < 560 && (
                <TailPageClosingBand
                  plan={plan}
                  assets={assets}
                  themeStyle="zine"
                  postmarkUri={postmarkUri}
                />
              )}

              <footer className="zine-footer">
                <span>
                  FROG.ZINE · ISSUE {issueNumStr} · PAGE {pageNumStr} / {totalPagesStr}
                </span>
                <span>
                  {isEn
                    ? 'Tap corner stamps to guide next issue'
                    : '点右下角印章可向桌角编辑部反馈阅读偏好'}
                </span>
              </footer>
            </section>
          );
        })}

      {/* ================= PAGE 3+: PICTORIAL ARCHIVE PAGES ================= */}
      {!modularLayout &&
        extraPages.map((pageCards, pageIdx) => {
          const pageNum = pageIdx + 3;
          const pageNumStr = String(pageNum).padStart(2, '0');
          const isLastPage = pageIdx === extraPages.length - 1;
          const priorExtraCount = extraPages
            .slice(0, pageIdx)
            .reduce((sum, page) => sum + page.length, 0);
          const baseStoryNo = 2 + page2Cards.length + priorExtraCount;
          const pageRich = pageCards.filter((a) => !isCompactBriefArticle(a));
          const pageCompact = pageCards.filter((a) => isCompactBriefArticle(a));
          const pageWeight = pageCards.reduce((sum, a) => sum + estimateArticleWeight(a), 0);

          return (
            <section key={`zine-p-${pageNum}`} className="sheet inner-sheet">
              <div className="zine-head">
                <strong>FROG.ZINE · NO.{issueNumStr}</strong>
                <span>
                  {isEn ? 'CULTURAL ARCHIVE' : '选读续页'} · PAGE {pageNumStr} / {totalPagesStr}
                </span>
              </div>

              {pageRich.length > 0 && (
                <div
                  className="zine-grid-2"
                  style={pageRich.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
                >
                  {pageRich.map((article, idx) =>
                    renderArticleCard(article, baseStoryNo + idx, baseStoryNo + idx),
                  )}
                </div>
              )}

              {renderPocketIndex(pageCompact, baseStoryNo + pageRich.length)}

              {isLastPage && pageWeight < 620 && (
                <TailPageClosingBand
                  plan={plan}
                  assets={assets}
                  themeStyle="zine"
                  postmarkUri={postmarkUri}
                />
              )}

              <footer className="zine-footer">
                <span>
                  FROG.ZINE · ISSUE {issueNumStr} · PAGE {pageNumStr} / {totalPagesStr}
                </span>
                <span>
                  {isEn
                    ? 'Tap corner stamps to guide next issue'
                    : '点右下角印章可向桌角编辑部反馈阅读偏好'}
                </span>
              </footer>
            </section>
          );
        })}
    </>
  );
}
