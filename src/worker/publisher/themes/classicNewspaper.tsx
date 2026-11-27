import {
  isMostlyEnglish,
  resolveMediaSlot,
  type EditionArticle,
  type EditionPlan,
} from '@shared/edition';
import {
  buildPostmarkDataUri,
  formatChineseDateWithWeekday,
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
  splitFrontPageBriefs,
  visualCharUnits,
} from '../pagination';

export interface ClassicNewspaperProps {
  plan: EditionPlan;
  assets: EditorialAssetBundle;
}

function renderTitleClass(base: string, article: EditionArticle): string {
  const en = article.isEnglishTitle ?? isMostlyEnglish(article.title);
  return en ? `${base} en` : base;
}

/**
 * THE FROG POST — Authoritative Anglo-American Broadsheet (The Guardian / NYT inspired)
 * Crisp off-white newsprint (#F7F5F0), Guardian Deep Navy (#052962) & Editorial Crimson (#C70000),
 * bold pillar top-rules, razor-thin 0.5pt ink column dividers, weight-balanced zero-overlap pages.
 */
export function ClassicNewspaperDocument({ plan, assets }: ClassicNewspaperProps) {
  const isEn = plan.language === 'en';
  const issueLabel = `NO.${String(plan.issueNo).padStart(3, '0')}`;
  const postmarkUri = buildPostmarkDataUri(plan.issueNo, plan.publishedDate);
  const totalCount =
    1 + plan.briefItems.length + plan.featureArticles.length + (plan.treasurePick ? 1 : 0);

  const lead = plan.leadArticle;
  const leadWeight = estimateArticleWeight(lead);
  const { frontBriefs, overflowBriefs } = splitFrontPageBriefs(plan.briefItems, 560, 3);

  // Only keep a secondary story in the Page 1 bottom band if Page 1 has comfortable vertical headroom;
  // otherwise move it cleanly to Page 2 so Page 1 never crowds or clips.
  const firstFeature = plan.featureArticles[0];
  const firstFeatureVisualUnits = firstFeature
    ? firstFeature.paragraphs.reduce((acc, p) => acc + visualCharUnits(p), 0)
    : 0;
  const canFitBottomStory =
    Boolean(firstFeature) &&
    leadWeight <= 640 &&
    frontBriefs.length <= 3 &&
    firstFeatureVisualUnits <= 260 &&
    resolveMediaSlot(firstFeature!.media) === 'none';

  const bottomStory = canFitBottomStory ? firstFeature : undefined;
  const useModularBlocks = Boolean(plan.blocks && plan.blocks.length > 0);
  const frontShownUids = new Set<string>([
    lead.itemUid,
    ...frontBriefs.map((b) => b.itemUid),
    ...(bottomStory && !useModularBlocks ? [bottomStory.itemUid] : []),
  ]);
  const modularLayout = useModularBlocks
    ? prepareModularInnerPages(plan, frontShownUids, 930)
    : null;

  const remainingFeatures = [
    ...(canFitBottomStory ? plan.featureArticles.slice(1) : plan.featureArticles),
    ...overflowBriefs,
  ];
  const extendedPages = useModularBlocks ? [] : paginateArticlesByWeight(remainingFeatures, 940, 6);
  if (!useModularBlocks && extendedPages.length === 0 && plan.treasurePick) {
    extendedPages.push([]);
  }
  const totalPages = 1 + (modularLayout ? modularLayout.pages.length : extendedPages.length);
  const totalPagesStr = String(totalPages).padStart(2, '0');

  const leadSlot = resolveMediaSlot(lead.media);
  const leadBodyClass =
    leadSlot === 'portrait' || leadSlot === 'square' || lead.paragraphs.join('').length < 180
      ? 'single-col-body'
      : 'two-col-body';

  return (
    <>
      {/* ================= PAGE 1: BROADSHEET FRONT PAGE ================= */}
      <section className="sheet">
        <header className="masthead-top">
          <div className="meta-col">
            <div className="meta-kicker">{issueLabel} · MORNING EDITION</div>
            <div>
              {isEn ? `${totalCount} Verified Reports` : `本期收录 ${totalCount} 篇核验稿件`}
            </div>
            <div>{isEn ? 'Independent Local Press' : '独立案头铅印版'}</div>
          </div>

          <div className="masthead-brand">
            <h1 className="masthead-title">
              THE <span className="accent">FROG</span> POST
            </h1>
            <div className="masthead-motto">
              {isEn
                ? 'FACTS VERIFIED · PRINTED FOR CALM READING'
                : '求真核源 · 慢读早报 · PAPERBOY FROG PRESS'}
            </div>
          </div>

          <div className="meta-col right">
            <div className="meta-date">
              {isEn
                ? formatEnglishShortDate(plan.publishedDate)
                : formatChineseDateWithWeekday(plan.publishedDate)}
            </div>
            <div>{isEn ? `Editor: ${plan.personaName}` : `责编：${plan.personaName}`}</div>
            <div>{isEn ? 'Price: Free Desk Delivery' : '定价：免费案头投递'}</div>
          </div>
        </header>

        <div className="masthead-subbar">
          <span>
            <strong>{isEn ? 'FRONT PAGE' : '头版要闻'}</strong>
            <span className="subbar-sep">|</span>
            {plan.topicBanner}
          </span>
          <span className="subbar-right">
            <img className="masthead-seal px" src={assets.emblemInk} alt="Press Emblem" />
            <span>{isEn ? 'ESTABLISHED 2026' : '本地离线刊印'}</span>
          </span>
        </div>

        <div
          className="front-grid"
          style={frontBriefs.length === 0 ? { gridTemplateColumns: '1fr' } : undefined}
        >
          <article
            className="col-main"
            style={frontBriefs.length === 0 ? { borderRight: 'none', paddingRight: 0 } : undefined}
          >
            <div className="pillar-rule crimson" />
            <div className="eyebrow">{lead.eyebrow}</div>
            <h2 className={renderTitleClass('lead-headline', lead)}>{lead.title}</h2>
            {lead.deck && <p className="lead-deck">{lead.deck}</p>}

            <AdaptiveMediaBlock media={lead.media} styleMode="newspaper" figIndex={1}>
              <div className={leadBodyClass}>
                {lead.paragraphs.map((para, idx) => (
                  <p key={idx} className={idx === 0 && para.length >= 90 ? 'dropcap' : undefined}>
                    {para}
                  </p>
                ))}
              </div>
            </AdaptiveMediaBlock>

            {lead.pullQuote && <blockquote className="pull-quote">{lead.pullQuote}</blockquote>}
            {lead.frogTake && (
              <div className="frog-take-note">
                <strong>{isEn ? 'FROG DESK · ' : '青蛙短评 · '}</strong>
                <span>{lead.frogTake}</span>
              </div>
            )}

            <SourceFooter
              editionId={plan.editionId}
              article={lead}
              assets={assets}
              variant="newspaper"
              language={plan.language}
            />
          </article>

          {frontBriefs.length > 0 && (
            <aside className="col-side">
              <div className="pillar-rule navy" />
              <div className="side-header">
                <span>{isEn ? 'IN BRIEF' : '本报简讯'}</span>
                <span className="side-sub">MORNING WIRE</span>
              </div>

              {frontBriefs.map((item, idx) => (
                <div key={item.itemUid} className="brief-item">
                  <div className="brief-num">
                    {String(idx + 1).padStart(2, '0')} / {item.eyebrow}
                  </div>
                  <h3 className={renderTitleClass('brief-title', item)}>{item.title}</h3>
                  {item.paragraphs.slice(0, 2).map((p, pIdx) => (
                    <p key={pIdx} className="brief-desc">
                      {p}
                    </p>
                  ))}
                  <SourceFooter
                    editionId={plan.editionId}
                    article={item}
                    assets={assets}
                    variant="newspaper-compact"
                    language={plan.language}
                  />
                </div>
              ))}
            </aside>
          )}
        </div>

        <div
          className="bottom-band"
          style={!bottomStory || useModularBlocks ? { gridTemplateColumns: '1fr' } : undefined}
        >
          <div className="frog-note-box">
            <div className="frog-note-head">
              <span className="frog-note-title">
                {isEn ? 'EDITORIAL · LEADER' : '本报社评 · 编者按'}
              </span>
              <span className="frog-note-persona">{plan.personaName}</span>
            </div>
            <div className="frog-note-body">
              <div>{plan.frogEditorNote}</div>
              <img className="postmark-inline" src={postmarkUri} alt="Postmark" />
            </div>
          </div>

          {!useModularBlocks && bottomStory && (
            <article className="sub-story">
              <div className="eyebrow navy">{bottomStory.eyebrow}</div>
              <h3 className={renderTitleClass('', bottomStory).trim() || undefined}>
                {bottomStory.title}
              </h3>
              {bottomStory.paragraphs.slice(0, 2).map((p, pIdx) => (
                <p key={pIdx}>{p}</p>
              ))}
              <SourceFooter
                editionId={plan.editionId}
                article={bottomStory}
                assets={assets}
                variant="newspaper"
                language={plan.language}
              />
            </article>
          )}
        </div>

        <footer className="colophon">
          <span>
            THE FROG POST · {issueLabel} · PAGE 01 / {totalPagesStr}
          </span>
          <span>
            {isEn
              ? 'Use corner stamps to guide next issue coverage'
              : '轻点角落印章可向桌角编辑部反馈选题偏好'}
          </span>
        </footer>
      </section>

      {/* ================= PAGE 2+: AGENT MODULAR BROADSHEET PAGES ================= */}
      {modularLayout &&
        modularLayout.pages.map((pageBlocks, pageIdx) => {
          const pageNum = pageIdx + 2;
          const pageNumStr = String(pageNum).padStart(2, '0');
          const isLastPage = pageIdx === modularLayout.pages.length - 1;
          const pageWeight = pageBlocks.reduce(
            (sum, b) => sum + estimateBlockWeight(b, modularLayout.articleByUid),
            0,
          );
          return (
            <section key={`news-mod-p-${pageNum}`} className="sheet">
              <div className="running-head">
                <strong>THE FROG POST</strong>
                <span>
                  {issueLabel} · PAGE {pageNumStr} / {totalPagesStr} · {plan.topicBanner}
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
                    themeStyle="newspaper"
                    figStartIndex={2 + pageIdx * 4 + bIdx}
                  />
                ))}
              </div>

              {isLastPage && pageWeight < 560 && (
                <TailPageClosingBand
                  plan={plan}
                  assets={assets}
                  themeStyle="newspaper"
                  postmarkUri={postmarkUri}
                />
              )}

              <footer className="colophon">
                <span>
                  THE FROG POST · LOCAL BROADSHEET · {issueLabel} · PAGE {pageNumStr} /{' '}
                  {totalPagesStr}
                </span>
                <span>
                  {isEn
                    ? 'Use corner stamps to guide next issue coverage'
                    : '轻点角落印章可向桌角编辑部反馈选题偏好'}
                </span>
              </footer>
            </section>
          );
        })}

      {/* ================= PAGE 2+: BROADSHEET INSIDE PAGES ================= */}
      {!modularLayout &&
        extendedPages.map((pageArticles, pageIdx) => {
          const pageNum = pageIdx + 2;
          const pageNumStr = String(pageNum).padStart(2, '0');
          const isLastExtendedPage = pageIdx === extendedPages.length - 1;
          const richItems = pageArticles.filter((a) => !isCompactBriefArticle(a));
          const compactItems = pageArticles.filter((a) => isCompactBriefArticle(a));
          const leftCol = richItems.filter((_, idx) => idx % 2 === 0);
          const rightCol = richItems.filter((_, idx) => idx % 2 === 1);
          const hasRightColContent =
            rightCol.length > 0 || (isLastExtendedPage && Boolean(plan.treasurePick));
          const figBase = 2 + pageIdx * 4;

          return (
            <section key={`news-p-${pageNum}`} className="sheet">
              <div className="running-head">
                <strong>THE FROG POST</strong>
                <span>
                  {issueLabel} · PAGE {pageNumStr} / {totalPagesStr} · {plan.topicBanner}
                </span>
              </div>

              {(richItems.length > 0 || (isLastExtendedPage && Boolean(plan.treasurePick))) && (
                <div
                  className="p2-grid"
                  style={!hasRightColContent ? { gridTemplateColumns: '1fr' } : undefined}
                >
                  <div
                    className="p2-left"
                    style={
                      !hasRightColContent ? { borderRight: 'none', paddingRight: 0 } : undefined
                    }
                  >
                    {leftCol.map((article, idx) => (
                      <article key={article.itemUid} className="article-card">
                        <div
                          className={
                            idx % 2 === 0 ? 'pillar-rule crimson thin' : 'pillar-rule navy thin'
                          }
                        />
                        <div className={idx % 2 === 1 ? 'eyebrow navy' : 'eyebrow'}>
                          {article.eyebrow}
                        </div>
                        <h3 className={renderTitleClass('', article).trim() || undefined}>
                          {article.title}
                        </h3>
                        <AdaptiveMediaBlock
                          media={article.media}
                          styleMode="newspaper"
                          figIndex={figBase + idx}
                        >
                          {article.paragraphs.map((p, pIdx) => (
                            <p key={pIdx}>{p}</p>
                          ))}
                        </AdaptiveMediaBlock>
                        {article.frogTake && (
                          <div className="frog-take-note">
                            <strong>{isEn ? 'FROG DESK · ' : '青蛙短评 · '}</strong>
                            <span>{article.frogTake}</span>
                          </div>
                        )}
                        <SourceFooter
                          editionId={plan.editionId}
                          article={article}
                          assets={assets}
                          variant="newspaper"
                          language={plan.language}
                        />
                      </article>
                    ))}
                  </div>

                  {hasRightColContent && (
                    <div className="p2-right">
                      {rightCol.map((article, idx) => (
                        <article key={article.itemUid} className="article-card">
                          <div className="pillar-rule navy thin" />
                          <div className="eyebrow navy">{article.eyebrow}</div>
                          <h3 className={renderTitleClass('', article).trim() || undefined}>
                            {article.title}
                          </h3>
                          <AdaptiveMediaBlock
                            media={article.media}
                            styleMode="newspaper"
                            figIndex={figBase + leftCol.length + idx}
                          >
                            {article.paragraphs.map((p, pIdx) => (
                              <p key={pIdx}>{p}</p>
                            ))}
                          </AdaptiveMediaBlock>
                          {article.frogTake && (
                            <div className="frog-take-note">
                              <strong>{isEn ? 'FROG DESK · ' : '青蛙短评 · '}</strong>
                              <span>{article.frogTake}</span>
                            </div>
                          )}
                          <SourceFooter
                            editionId={plan.editionId}
                            article={article}
                            assets={assets}
                            variant="newspaper"
                            language={plan.language}
                          />
                        </article>
                      ))}

                      {isLastExtendedPage && plan.treasurePick && (
                        <div className="treasure-box">
                          <div className="pillar-rule ochre thin" />
                          <div className="treasure-head">
                            {isEn
                              ? `ARCHIVE PICK · ${plan.treasurePick.eyebrow}`
                              : `副刊拾遗 · ${plan.treasurePick.eyebrow}`}
                          </div>
                          <h4 className="treasure-title">{plan.treasurePick.title}</h4>
                          {plan.treasurePick.paragraphs.slice(0, 2).map((p, pIdx) => (
                            <p key={pIdx} className="treasure-copy">
                              {p}
                            </p>
                          ))}
                          <SourceFooter
                            editionId={plan.editionId}
                            article={plan.treasurePick}
                            assets={assets}
                            variant="newspaper"
                            language={plan.language}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {compactItems.length > 0 && (
                <div className="wire-strip">
                  <div className="wire-strip-head">
                    <span>{isEn ? 'WORLD & WEB DISPATCHES' : '电讯短评 · WIRE DISPATCHES'}</span>
                    <span>
                      {compactItems.length} {isEn ? 'BRIEFS' : '则'}
                    </span>
                  </div>
                  <div
                    className="wire-strip-grid"
                    style={compactItems.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
                  >
                    {compactItems.map((article) => (
                      <article key={article.itemUid} className="wire-item">
                        <div className="eyebrow navy">{article.eyebrow}</div>
                        <h3 className={renderTitleClass('', article).trim() || undefined}>
                          {article.title}
                        </h3>
                        {article.paragraphs.slice(0, 2).map((p, pIdx) => (
                          <p key={pIdx}>{p}</p>
                        ))}
                        <SourceFooter
                          editionId={plan.editionId}
                          article={article}
                          assets={assets}
                          variant="newspaper-compact"
                          language={plan.language}
                        />
                      </article>
                    ))}
                  </div>
                </div>
              )}

              <footer className="colophon">
                <span>
                  THE FROG POST · LOCAL BROADSHEET · {issueLabel} · PAGE {pageNumStr} /{' '}
                  {totalPagesStr}
                </span>
                <span>
                  {isEn
                    ? 'Use corner stamps to guide next issue coverage'
                    : '轻点角落印章可向桌角编辑部反馈选题偏好'}
                </span>
              </footer>
            </section>
          );
        })}
    </>
  );
}
