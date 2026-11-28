import {
  isMostlyEnglish,
  resolveMediaSlot,
  type EditionArticle,
  type EditionPlan,
  type MediaAsset,
} from '@shared/edition';
import {
  buildPostmarkDataUri,
  formatEnglishShortDate,
  type EditorialAssetBundle,
} from '../assetInliner';
import {
  AdaptiveMediaBlock,
  computeNaturalFrameStyle,
  isCompactBriefArticle,
  SourceFooter,
  TailPageClosingBand,
} from '../components/EditorialParts';
import {
  chunkItems,
  estimateArticleWeight,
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

function pickCoverPhoto(allEntries: readonly EditionArticle[]): MediaAsset | undefined {
  for (const entry of allEntries) {
    const first = entry.media[0];
    if (first && first.tier !== 'thumbnail') {
      return first;
    }
  }
  return undefined;
}

/**
 * FROG.ZINE — Classic 1970s–80s Chinese Pictorial & Literary Magazine (Unified Atomic-Flow Edition)
 * - Adaptive cover plate (wide landscape OR portrait split; skips blurry thumbnails)
 * - Single unified flow stream starting right under Page 2's lead hero (zero half-empty Page 2!)
 * - Chromium DOM-measured paginator packs all units & syncs exact Cover TOC P.XX numbers.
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

  // Static fallback grouping for HTML preview & tests (re-packed by exact Chromium DOM heights for PDF)
  const page2Cards: EditionArticle[] = [];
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
  const page2Rich = page2Cards.filter((a) => !isCompactBriefArticle(a));
  const page2Compact = page2Cards.filter((a) => isCompactBriefArticle(a));
  const extraPages = paginateArticlesByWeight(galleryItems.slice(page2Cards.length), 940, 6);
  const totalPages = 2 + extraPages.length;
  const totalPagesStr = String(totalPages).padStart(2, '0');

  const pageByUid = new Map<string, number>();
  pageByUid.set(lead.itemUid, 2);
  for (const item of page2Cards) pageByUid.set(item.itemUid, 2);
  extraPages.forEach((cards, idx) => {
    for (const item of cards) pageByUid.set(item.itemUid, 3 + idx);
  });

  const leadSlot = resolveMediaSlot(lead.media);
  const leadHasMedia = leadSlot !== 'none';
  const leadBodyUnits = lead.paragraphs.reduce((acc, p) => acc + visualCharUnits(p), 0);
  const useStackedZineHero =
    (!leadHasMedia && leadBodyUnits >= 180) || (leadHasMedia && leadBodyUnits >= 220);

  const coverPhoto = pickCoverPhoto(allEntries);
  const coverIsPortrait = Boolean(
    coverPhoto && coverPhoto.width && coverPhoto.height && coverPhoto.width / coverPhoto.height < 1.15,
  );
  const coverFrameStyle = coverPhoto
    ? computeNaturalFrameStyle(
        coverPhoto,
        coverIsPortrait ? 0.78 : 16 / 9,
        coverIsPortrait ? 0.65 : 1.25,
        coverIsPortrait ? 1.15 : 2.1,
      )
    : undefined;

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
    <article key={article.itemUid} className="zine-card" data-article-uids={article.itemUid}>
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
      {article.deck && <p className="hero-deck">{article.deck}</p>}
      <AdaptiveMediaBlock
        media={article.media}
        styleMode="zine"
        figIndex={figIndex}
        slotContext="card"
      >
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

  const renderPocketRows = (items: readonly EditionArticle[], startNumber: number, keyPrefix: string) =>
    chunkItems(items, 2).map((row, rIdx) => (
      <div
        key={`${keyPrefix}-pocket-${rIdx}`}
        className="flow-unit"
        data-flow-unit="wire-pair"
        data-gap-filler="true"
        data-article-uids={row.map((a) => a.itemUid).join(',')}
      >
        <div className="zine-pocket-index">
          <div className="pocket-head">
            <span>{isEn ? 'SHORT NOTES · POCKET INDEX' : '画报简讯 · POCKET INDEX'}</span>
            <span>
              {String(row.length).padStart(2, '0')} {isEn ? 'NOTES' : '则'}
            </span>
          </div>
          <div
            className="pocket-grid"
            style={row.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
          >
            {row.map((article, idx) => (
              <article key={article.itemUid} className="pocket-item">
                <div className="pocket-item-head">
                  <span className="pocket-num">
                    {String(startNumber + rIdx * 2 + idx).padStart(2, '0')}
                  </span>
                  <span className="z-kicker">{article.eyebrow}</span>
                </div>
                <h3 className={renderZineTitleClass(article)}>{article.title}</h3>
                {article.paragraphs.slice(0, 2).map((p, pIdx) => (
                  <p key={pIdx}>{p}</p>
                ))}
                {article.frogTake && (
                  <div className="frog-comment">
                    <strong>{isEn ? 'NOTE · ' : '蛙评 · '}</strong>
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
            ))}
          </div>
        </div>
      </div>
    ));

  return (
    <>
      {/* ================= PAGE 1: 1970s–80s PICTORIAL / LITERARY MAGAZINE COVER ================= */}
      <section className="sheet cover-sheet" data-sheet-role="fixed">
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

          {coverPhoto ? (
            <div className={`cover-photo-plate${coverIsPortrait ? ' is-portrait' : ''}`}>
              <div className="cover-photo-frame" style={coverFrameStyle}>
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
                    <div key={item.itemUid} className="toc-row" data-toc-uid={item.itemUid}>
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

      {/* ================= PAGE 2+: UNIFIED PICTORIAL FLOW SPREADS ================= */}
      <section className="sheet inner-sheet" data-sheet-role="flow">
        <div className="zine-head">
          <strong>FROG.ZINE · NO.{issueNumStr}</strong>
          <span data-page-counter={`${plan.topicBanner} · PAGE {p} / {t}`}>
            {plan.topicBanner} · PAGE 02 / {totalPagesStr}
          </span>
        </div>

        <div className="flow-sheet-body">
          {useStackedZineHero ? (
            <article
              className="flow-unit panel-hero hero-stacked"
              data-flow-unit="lead"
              data-article-uids={lead.itemUid}
            >
              <div
                className={`zine-hero-top${!leadHasMedia ? ' no-media' : leadSlot === 'portrait' ? ' portrait-media' : leadSlot === 'square' ? ' square-media' : ''}`}
                style={!leadHasMedia ? { gridTemplateColumns: '1fr' } : undefined}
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
                    <AdaptiveMediaBlock
                      media={lead.media}
                      styleMode="zine"
                      figIndex={1}
                      slotContext="hero"
                    />
                  </div>
                )}
              </div>

              <div className="zine-two-col-body">
                {lead.paragraphs.map((p, idx) => (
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
              className="flow-unit panel-hero"
              data-flow-unit="lead"
              data-article-uids={lead.itemUid}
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
                {lead.paragraphs.map((p, idx) => (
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
                  <AdaptiveMediaBlock
                    media={lead.media}
                    styleMode="zine"
                    figIndex={1}
                    slotContext="hero"
                  />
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

          {chunkItems(page2Rich, 2).map((pair, pIdx) => (
            <div
              key={`p2-rich-${pIdx}`}
              className="flow-unit zine-grid-2"
              data-flow-unit="feature-pair"
              data-article-uids={pair.map((a) => a.itemUid).join(',')}
              style={pair.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
            >
              {pair.map((article, idx) =>
                renderArticleCard(article, 2 + pIdx * 2 + idx, 2 + pIdx * 2 + idx),
              )}
            </div>
          ))}

          {renderPocketRows(page2Compact, 2 + page2Rich.length, 'p2')}
        </div>

        <footer className="zine-footer">
          <span data-page-counter={`FROG.ZINE · ISSUE ${issueNumStr} · PAGE {p} / {t}`}>
            FROG.ZINE · ISSUE {issueNumStr} · PAGE 02 / {totalPagesStr}
          </span>
          <span>{isEn ? 'ILLUSTRATED CULTURAL PRESS' : '青蛙画报 · 本地核验刊印'}</span>
        </footer>
      </section>

      {extraPages.map((pageCards, pageIdx) => {
        const pageNum = pageIdx + 3;
        const pageNumStr = String(pageNum).padStart(2, '0');
        const priorExtraCount = extraPages
          .slice(0, pageIdx)
          .reduce((sum, page) => sum + page.length, 0);
        const baseStoryNo = 2 + page2Cards.length + priorExtraCount;
        const pageRich = pageCards.filter((a) => !isCompactBriefArticle(a));
        const pageCompact = pageCards.filter((a) => isCompactBriefArticle(a));

        return (
          <section key={`zine-p-${pageNum}`} className="sheet inner-sheet" data-sheet-role="flow">
            <div className="zine-head">
              <strong>FROG.ZINE · NO.{issueNumStr}</strong>
              <span
                data-page-counter={`${isEn ? 'CULTURAL ARCHIVE' : '选读续页'} · PAGE {p} / {t}`}
              >
                {isEn ? 'CULTURAL ARCHIVE' : '选读续页'} · PAGE {pageNumStr} / {totalPagesStr}
              </span>
            </div>

            <div className="flow-sheet-body">
              {chunkItems(pageRich, 2).map((pair, pairIdx) => (
                <div
                  key={`zine-pair-${pageNum}-${pairIdx}`}
                  className="flow-unit zine-grid-2"
                  data-flow-unit="feature-pair"
                  data-article-uids={pair.map((a) => a.itemUid).join(',')}
                  style={pair.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
                >
                  {pair.map((article, idx) =>
                    renderArticleCard(
                      article,
                      baseStoryNo + pairIdx * 2 + idx,
                      baseStoryNo + pairIdx * 2 + idx,
                    ),
                  )}
                </div>
              ))}

              {renderPocketRows(pageCompact, baseStoryNo + pageRich.length, `p${pageNum}`)}
            </div>

            <footer className="zine-footer">
              <span data-page-counter={`FROG.ZINE · ISSUE ${issueNumStr} · PAGE {p} / {t}`}>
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

      {/* Hidden colophon template mounted automatically by Chromium if trailing sheet fill < 60% */}
      <div className="tail-colophon-bank" data-tail-colophon="true">
        <TailPageClosingBand
          plan={plan}
          assets={assets}
          themeStyle="zine"
          postmarkUri={postmarkUri}
        />
      </div>
    </>
  );
}
