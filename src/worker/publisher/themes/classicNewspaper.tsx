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
  SourceFooter,
  TailPageClosingBand,
} from '../components/EditorialParts';
import {
  chunkItems,
  estimateArticleWeight,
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
 * THE FROG POST — Authoritative Anglo-American Broadsheet (Unified Atomic-Flow Edition)
 * Single clean layout path for both online & offline runs; Chromium's DOM-measured paginator
 * packs all inner flow units into balanced, overflow-free, gap-filled A4 sheets.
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
  const remainingFeatures = [
    ...(canFitBottomStory ? plan.featureArticles.slice(1) : plan.featureArticles),
    ...overflowBriefs,
  ];

  // Static fallback page grouping for HTML preview & unit tests (re-packed by Chromium DOM heights for PDF)
  const extendedPages = paginateArticlesByWeight(remainingFeatures, 940, 6);
  if (extendedPages.length === 0 && plan.treasurePick) {
    extendedPages.push([]);
  }
  const totalPages = 1 + extendedPages.length;
  const totalPagesStr = String(totalPages).padStart(2, '0');

  const leadSlot = resolveMediaSlot(lead.media);
  const leadBodyClass =
    leadSlot === 'portrait' || leadSlot === 'square' || lead.paragraphs.join('').length < 180
      ? 'single-col-body'
      : 'two-col-body';

  const renderFeatureCard = (article: EditionArticle, accentNavy: boolean, figIndex: number) => (
    <article key={article.itemUid} className="article-card" data-article-uids={article.itemUid}>
      <div className={accentNavy ? 'pillar-rule navy thin' : 'pillar-rule crimson thin'} />
      <div className={accentNavy ? 'eyebrow navy' : 'eyebrow'}>{article.eyebrow}</div>
      <h3 className={renderTitleClass('', article).trim() || undefined}>{article.title}</h3>
      {article.deck && <p className="lead-deck">{article.deck}</p>}
      <AdaptiveMediaBlock
        media={article.media}
        styleMode="newspaper"
        figIndex={figIndex}
        slotContext="card"
      >
        {article.paragraphs.map((p, pIdx) => (
          <p key={pIdx}>{p}</p>
        ))}
      </AdaptiveMediaBlock>
      {article.pullQuote && <blockquote className="pull-quote">{article.pullQuote}</blockquote>}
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
  );

  return (
    <>
      {/* ================= PAGE 1: BROADSHEET FRONT PAGE ================= */}
      <section className="sheet" data-sheet-role="front">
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
            data-article-uids={lead.itemUid}
            style={frontBriefs.length === 0 ? { borderRight: 'none', paddingRight: 0 } : undefined}
          >
            <div className="pillar-rule crimson" />
            <div className="eyebrow">{lead.eyebrow}</div>
            <h2 className={renderTitleClass('lead-headline', lead)}>{lead.title}</h2>
            {lead.deck && <p className="lead-deck">{lead.deck}</p>}

            <AdaptiveMediaBlock
              media={lead.media}
              styleMode="newspaper"
              figIndex={1}
              slotContext="hero"
            >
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
                <div key={item.itemUid} className="brief-item" data-article-uids={item.itemUid}>
                  <div className="brief-num">
                    {String(idx + 1).padStart(2, '0')} / {item.eyebrow}
                  </div>
                  <h3 className={renderTitleClass('brief-title', item)}>{item.title}</h3>
                  {item.paragraphs.slice(0, 2).map((p, pIdx) => (
                    <p key={pIdx} className="brief-desc">
                      {p}
                    </p>
                  ))}
                  {item.frogTake && (
                    <div className="frog-take-note">
                      <strong>{isEn ? 'Frog · ' : '蛙评 · '}</strong>
                      <span>{item.frogTake}</span>
                    </div>
                  )}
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
          style={!bottomStory ? { gridTemplateColumns: '1fr' } : undefined}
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

          {bottomStory && (
            <article className="sub-story" data-article-uids={bottomStory.itemUid}>
              <div className="eyebrow navy">{bottomStory.eyebrow}</div>
              <h3 className={renderTitleClass('', bottomStory).trim() || undefined}>
                {bottomStory.title}
              </h3>
              {bottomStory.paragraphs.map((p, pIdx) => (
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
          <span data-page-counter={`THE FROG POST · ${issueLabel} · PAGE {p} / {t}`}>
            THE FROG POST · {issueLabel} · PAGE 01 / {totalPagesStr}
          </span>
          <span>
            {isEn
              ? 'Use corner stamps to guide next issue coverage'
              : '轻点角落印章可向桌角编辑部反馈选题偏好'}
          </span>
        </footer>
      </section>

      {/* ================= PAGE 2+: UNIFIED ATOMIC-FLOW BROADSHEET PAGES ================= */}
      {extendedPages.map((pageArticles, pageIdx) => {
        const pageNum = pageIdx + 2;
        const pageNumStr = String(pageNum).padStart(2, '0');
        const isLastPage = pageIdx === extendedPages.length - 1;
        const richItems = pageArticles.filter((a) => !isCompactBriefArticle(a));
        const compactItems = pageArticles.filter((a) => isCompactBriefArticle(a));
        const richPairs = chunkItems(richItems, 2);
        const wirePairs = chunkItems(compactItems, 2);
        const figBase = 2 + pageIdx * 4;

        return (
          <section key={`news-p-${pageNum}`} className="sheet" data-sheet-role="flow">
            <div className="running-head">
              <strong>THE FROG POST</strong>
              <span data-page-counter={`${issueLabel} · PAGE {p} / {t} · ${plan.topicBanner}`}>
                {issueLabel} · PAGE {pageNumStr} / {totalPagesStr} · {plan.topicBanner}
              </span>
            </div>

            <div className="flow-sheet-body">
              {richPairs.map((pair, pairIdx) => (
                <div
                  key={`pair-${pageNum}-${pairIdx}`}
                  className={`flow-unit news-card-pair${pair.length === 1 ? ' is-single' : ''}`}
                  data-flow-unit="feature-pair"
                  data-article-uids={pair.map((a) => a.itemUid).join(',')}
                >
                  {pair.map((article, colIdx) =>
                    renderFeatureCard(
                      article,
                      (pairIdx + colIdx) % 2 === 1,
                      figBase + pairIdx * 2 + colIdx,
                    ),
                  )}
                </div>
              ))}

              {wirePairs.map((wireRow, wIdx) => (
                <div
                  key={`wire-${pageNum}-${wIdx}`}
                  className="flow-unit"
                  data-flow-unit="wire-pair"
                  data-gap-filler="true"
                  data-article-uids={wireRow.map((a) => a.itemUid).join(',')}
                >
                  <div className="wire-strip">
                    <div className="wire-strip-head">
                      <span>{isEn ? 'WORLD & WEB DISPATCHES' : '电讯短评 · WIRE DISPATCHES'}</span>
                      <span>
                        {wireRow.length} {isEn ? 'BRIEFS' : '则'}
                      </span>
                    </div>
                    <div
                      className="wire-strip-grid"
                      style={wireRow.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
                    >
                      {wireRow.map((article) => (
                        <article key={article.itemUid} className="wire-item">
                          <div className="eyebrow navy">{article.eyebrow}</div>
                          <h3 className={renderTitleClass('', article).trim() || undefined}>
                            {article.title}
                          </h3>
                          {article.paragraphs.slice(0, 2).map((p, pIdx) => (
                            <p key={pIdx}>{p}</p>
                          ))}
                          {article.frogTake && (
                            <div className="frog-take-note">
                              <strong>{isEn ? 'Frog · ' : '蛙评 · '}</strong>
                              <span>{article.frogTake}</span>
                            </div>
                          )}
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
                </div>
              ))}

              {isLastPage && plan.treasurePick && (
                <div
                  className="flow-unit treasure-box"
                  data-flow-unit="treasure"
                  data-gap-filler="true"
                  data-article-uids={plan.treasurePick.itemUid}
                >
                  <div className="pillar-rule ochre thin" />
                  <div className="treasure-head">
                    {isEn
                      ? `ARCHIVE PICK · ${plan.treasurePick.eyebrow}`
                      : `副刊拾遗 · ${plan.treasurePick.eyebrow}`}
                  </div>
                  <h4 className="treasure-title">{plan.treasurePick.title}</h4>
                  {plan.treasurePick.paragraphs.map((p, pIdx) => (
                    <p key={pIdx} className="treasure-copy">
                      {p}
                    </p>
                  ))}
                  {plan.treasurePick.frogTake && (
                    <div className="frog-take-note">
                      <strong>{isEn ? 'FROG DESK · ' : '青蛙短评 · '}</strong>
                      <span>{plan.treasurePick.frogTake}</span>
                    </div>
                  )}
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

            <footer className="colophon">
              <span
                data-page-counter={`THE FROG POST · LOCAL BROADSHEET · ${issueLabel} · PAGE {p} / {t}`}
              >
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

      {/* Hidden colophon template mounted automatically by Chromium if trailing sheet fill < 60% */}
      <div className="tail-colophon-bank" data-tail-colophon="true">
        <TailPageClosingBand
          plan={plan}
          assets={assets}
          themeStyle="newspaper"
          postmarkUri={postmarkUri}
        />
      </div>
    </>
  );
}
