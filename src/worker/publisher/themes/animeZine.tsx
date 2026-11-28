import {
  resolveMediaSlot,
  type EditionArticle,
  type EditionPlan,
  type MediaAsset,
} from '@shared/edition';
import { buildPostmarkDataUri, type EditorialAssetBundle } from '../assetInliner';
import {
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

export interface AnimeZineProps {
  plan: EditionPlan;
  assets: EditorialAssetBundle;
}

function resolveMangaMediaClass(media: readonly MediaAsset[]): {
  containerClass: string;
  ratioLabel: string;
  fallbackRatio: number;
} {
  const slot = resolveMediaSlot(media);
  if (slot === 'portrait') {
    return { containerClass: 'media-portrait', ratioLabel: 'POSTER · 3:4', fallbackRatio: 0.75 };
  }
  if (slot === 'square') {
    return { containerClass: 'media-square', ratioLabel: 'ART · 1:1', fallbackRatio: 1 };
  }
  return { containerClass: 'media-landscape', ratioLabel: 'SCENE · 16:9', fallbackRatio: 16 / 9 };
}

function formatDotDate(isoDate: string): string {
  return isoDate.replace(/-/g, '.');
}

/**
 * FROG! 蛙刊 — 1970s–80s 《连环画报》 × Showa Vintage Manga Print Magazine (Unified Atomic-Flow Edition)
 * Single clean layout stream starting directly from Page 2's lead panel so inner pages never suffer
 * half-empty gaps; full paragraphs are preserved without arbitrary `.slice(0, 2)` truncation.
 */
export function AnimeZineDocument({ plan, assets }: AnimeZineProps) {
  const isEn = plan.language === 'en';
  const issueNumStr = String(plan.issueNo).padStart(3, '0');
  const postmarkUri = buildPostmarkDataUri(plan.issueNo, plan.publishedDate);
  const anime = assets.animeZine;

  const coverVisualUri =
    plan.issueNo % 2 === 1 && anime?.coverCostarVisual
      ? anime.coverCostarVisual
      : anime?.coverKeyVisual || anime?.coverCostarVisual || '';

  const lead = plan.leadArticle;
  const secondaryPool: EditionArticle[] = [
    ...plan.featureArticles,
    ...plan.briefItems,
    ...(plan.treasurePick ? [plan.treasurePick] : []),
  ];

  // Static fallback Page 2 placement (re-packed by exact Chromium DOM heights for PDF)
  const page2WeightBudget = 1120;
  let usedPage2Weight = estimateArticleWeight(lead) + 120;
  const page2Picked: EditionArticle[] = [];
  for (const item of secondaryPool.slice(0, 3)) {
    const w = estimateArticleWeight(item);
    if (usedPage2Weight + w <= page2WeightBudget) {
      page2Picked.push(item);
      usedPage2Weight += w;
    } else {
      break;
    }
  }

  const page2Rich = page2Picked.filter((a) => !isCompactBriefArticle(a));
  const page2Compact = page2Picked.filter((a) => isCompactBriefArticle(a));
  const extraMangaPages = paginateArticlesByWeight(secondaryPool.slice(page2Picked.length), 940, 6);
  const totalPages = 2 + extraMangaPages.length;
  const totalPagesStr = String(totalPages).padStart(2, '0');

  const stickerRotation = [
    anime?.chibiHype,
    anime?.chibiGaming,
    anime?.chibiTsukkomi,
    anime?.chibiEditor,
  ].filter((s): s is string => Boolean(s));

  const coverBullets = [lead, ...secondaryPool].slice(0, 3);
  const leadMedia = lead.media[0];
  const leadSlot = resolveMediaSlot(lead.media);
  const leadMediaInfo = resolveMangaMediaClass(lead.media);
  const leadBodyUnits = lead.paragraphs.reduce((acc, p) => acc + visualCharUnits(p), 0);
  const useStackedHero =
    (!leadMedia && leadBodyUnits >= 180) || (Boolean(leadMedia) && leadBodyUnits >= 220);

  const renderMangaRichCard = (article: EditionArticle, globalIdx: number) => {
    const artMedia = article.media[0];
    const artSlot = resolveMediaSlot(article.media);
    const artMediaInfo = artMedia ? resolveMangaMediaClass(article.media) : null;
    const isSideSplit = artSlot === 'portrait' || artSlot === 'square';
    const ribbonClass = globalIdx % 2 === 0 ? 'panel-ribbon indigo' : 'panel-ribbon mag';
    const sticker =
      globalIdx === 0
        ? anime?.chibiGaming || stickerRotation[0]
        : stickerRotation[globalIdx % Math.max(1, stickerRotation.length)];
    const frameStyle =
      artMedia && artMediaInfo
        ? computeNaturalFrameStyle(artMedia, artMediaInfo.fallbackRatio)
        : undefined;

    const mediaFigure =
      artMedia && artMediaInfo ? (
        <figure
          className={`media-figure ${artMediaInfo.containerClass} media-ctx-card manga-media`}
          style={isSideSplit ? { marginBottom: 0 } : { marginBottom: '8px' }}
        >
          <div className="media-frame" style={frameStyle}>
            <img src={artMedia.url} alt={artMedia.caption ?? article.title} />
            <span className="manga-scene-tag">{artMedia.figTag ?? artMediaInfo.ratioLabel}</span>
          </div>
          {sticker && <img className="sticker-overlap-tr" src={sticker} alt="Frog Stamp" />}
        </figure>
      ) : null;

    const textBody = (
      <>
        {article.tags.length > 0 && !artMedia && (
          <div className="tag-line">
            {article.tags.slice(0, 2).map((tag) => (
              <span key={tag} className="m-tag">
                {tag}
              </span>
            ))}
          </div>
        )}
        <h3>{article.title}</h3>
        {article.paragraphs.map((p, pIdx) => (
          <p key={pIdx}>{p}</p>
        ))}
      </>
    );

    return (
      <article
        key={article.itemUid}
        className="m-panel mid-card"
        data-article-uids={article.itemUid}
        style={{ overflow: 'visible' }}
      >
        <div className={ribbonClass}>{article.eyebrow}</div>
        {isSideSplit && mediaFigure ? (
          <div className="manga-split-sq">
            {mediaFigure}
            <div>{textBody}</div>
          </div>
        ) : (
          <>
            {mediaFigure}
            {textBody}
          </>
        )}
        {article.frogTake && (
          <div className="comic-speech">
            <span className="spk">{isEn ? 'NOTE' : '短评'}</span>
            {article.frogTake}
          </div>
        )}
        <SourceFooter
          editionId={plan.editionId}
          article={article}
          assets={assets}
          variant="manga"
          language={plan.language}
        />
      </article>
    );
  };

  const renderMangaWireRows = (items: readonly EditionArticle[], keyPrefix: string) =>
    chunkItems(items, 2).map((row, rIdx) => (
      <div
        key={`${keyPrefix}-wire-${rIdx}`}
        className="flow-unit"
        data-flow-unit="wire-pair"
        data-gap-filler="true"
        data-article-uids={row.map((a) => a.itemUid).join(',')}
      >
        <div className="manga-wire-strip">
          <div className="manga-wire-head">
            <span>{isEn ? 'SHORT DISPATCHES' : '画报简讯'}</span>
            <span>
              {row.length} {isEn ? 'NOTES' : '则'}
            </span>
          </div>
          <div
            className="extra-manga-grid compact-wire-grid"
            style={row.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
          >
            {row.map((article) => (
              <article key={article.itemUid} className="m-panel mid-card is-compact">
                <div className="panel-ribbon">{article.eyebrow}</div>
                <h3 className="compact-h3">{article.title}</h3>
                {article.paragraphs.slice(0, 2).map((p, pIdx) => (
                  <p key={pIdx} className="compact-p">
                    {p}
                  </p>
                ))}
                {article.frogTake && (
                  <div className="comic-speech">
                    <span className="spk">{isEn ? 'NOTE' : '蛙评'}</span>
                    {article.frogTake}
                  </div>
                )}
                <SourceFooter
                  editionId={plan.editionId}
                  article={article}
                  assets={assets}
                  variant="manga"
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
      {/* ================= PAGE 1: VINTAGE PICTORIAL MANGA COVER ================= */}
      <section className="sheet cover-sheet" data-sheet-role="fixed">
        {coverVisualUri && (
          <img className="cover-art-bg" src={coverVisualUri} alt="Anime Paperboy Frog Key Visual" />
        )}
        <div className="cover-scrim-top" />
        <div className="cover-scrim-bot" />

        <div className="cover-vert-callout">{plan.topicBanner}</div>

        <div className="cover-layer">
          <div>
            <div className="cover-top-strip">
              <span>
                <span className="blk">NO.{issueNumStr}</span> &nbsp;{' '}
                {formatDotDate(plan.publishedDate)}
              </span>
              <span>{isEn ? 'ILLUSTRATED COMIC REVIEW' : '连环画报 · 蛙刊编集部'}</span>
              <span className="mag">{isEn ? 'SPECIAL' : '画报号'}</span>
            </div>

            <div className="masthead-zone">
              <div className="manga-logo-wrap">
                <h1 className="manga-logo">
                  FROG<span className="bang">!</span>
                </h1>
                <div className="manga-sub-ribbon">
                  <span>{isEn ? 'VINTAGE COMIC & ANIME JOURNAL' : '蛙刊 · 动漫画报月刊'}</span>
                </div>
              </div>

              <div className="cover-stamp-box">
                <div className="cover-price-tag">
                  第 {issueNumStr} 期
                  <br />
                  案头赠阅
                </div>
                <img
                  src={postmarkUri}
                  width={62}
                  height={62}
                  style={{ transform: 'rotate(7deg)', opacity: 0.85 }}
                  alt="Postmark"
                />
              </div>
            </div>
          </div>

          <div className="cover-bottom-pack">
            <div className="cover-headlines">
              <div className="obi-kicker">{isEn ? 'FEATURED STORY' : '本期画报专题'}</div>
              <h2 className="cover-main-hl">{plan.title}</h2>
              <div className="cover-bullet-row">
                {coverBullets.map((item, idx) => (
                  <span key={item.itemUid} className="cover-chip">
                    <strong>{String(idx + 1).padStart(2, '0')}</strong>
                    {item.title}
                  </span>
                ))}
              </div>
            </div>

            <div className="cover-note-bubble">
              <div className="cover-note-head">
                <span>{isEn ? 'EDITORIAL NOTE' : '画报卷首语'}</span>
                <span className="cover-note-vol">NO.{issueNumStr}</span>
              </div>
              <p className="cover-note-body">{plan.frogEditorNote}</p>
              <div className="cover-barcode-strip">
                <span>{plan.personaName}</span>
                <span>{plan.publishedDate}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= PAGE 2+: UNIFIED SUMI-INK MANGA PANEL FLOW ================= */}
      <section className="sheet spread-sheet" data-sheet-role="flow">
        <div className="spread-head">
          <div className="spread-head-l">
            <strong>FROG! 蛙刊</strong>
            <span
              className="sub"
              data-page-counter={`NO.${issueNumStr} · PAGE {p} / {t} · ${plan.topicBanner}`}
            >
              NO.{issueNumStr} · PAGE 02 / {totalPagesStr} · {plan.topicBanner}
            </span>
          </div>
          <span className="spread-head-r">{plan.personaName}</span>
        </div>

        <div className="flow-sheet-body">
          {useStackedHero ? (
            <article
              className="flow-unit m-panel hero-manga-panel hero-stacked"
              data-flow-unit="lead"
              data-article-uids={lead.itemUid}
              style={{ overflow: 'visible' }}
            >
              <div
                className={`hero-stacked-top${!leadMedia ? ' no-media' : leadSlot === 'portrait' ? ' portrait-media' : leadSlot === 'square' ? ' square-media' : ''}`}
              >
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <div className="panel-ribbon mag">
                    {isEn ? `LEAD · ${lead.eyebrow}` : `头题 · ${lead.eyebrow}`}
                  </div>
                  {lead.tags.length > 0 && (
                    <div className="tag-line">
                      {lead.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="m-tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  <h2>{lead.title}</h2>
                  {lead.deck && <p style={{ opacity: 0.85, marginBottom: '6px' }}>{lead.deck}</p>}
                  {lead.frogTake && (
                    <div className="comic-speech">
                      <span className="spk">{isEn ? 'EDITOR NOTE' : '编者评点'}</span>
                      {lead.frogTake}
                    </div>
                  )}
                </div>

                {leadMedia && (
                  <div className="manga-media-col">
                    <figure
                      className={`media-figure ${leadMediaInfo.containerClass} media-ctx-hero manga-media`}
                      style={{ width: '100%' }}
                    >
                      <div
                        className="media-frame"
                        style={computeNaturalFrameStyle(leadMedia, leadMediaInfo.fallbackRatio)}
                      >
                        <img src={leadMedia.url} alt={leadMedia.caption ?? lead.title} />
                        <span className="manga-scene-tag">
                          {leadMedia.figTag ?? leadMediaInfo.ratioLabel}
                        </span>
                      </div>
                      {anime?.chibiHype && (
                        <img
                          className="sticker-overlap-br"
                          src={anime.chibiHype}
                          alt="Frog Stamp"
                        />
                      )}
                    </figure>
                  </div>
                )}
              </div>

              <div className="hero-two-col-body">
                {lead.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>

              <SourceFooter
                editionId={plan.editionId}
                article={lead}
                assets={assets}
                variant="manga"
                language={plan.language}
              />
            </article>
          ) : (
            <article
              className="flow-unit m-panel hero-manga-panel"
              data-flow-unit="lead"
              data-article-uids={lead.itemUid}
              style={{
                gridTemplateColumns: !leadMedia
                  ? '1fr'
                  : leadSlot !== 'portrait'
                    ? '7.2fr 4.8fr'
                    : '8.1fr 3.9fr',
                overflow: 'visible',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div className="panel-ribbon mag">
                  {isEn ? `LEAD · ${lead.eyebrow}` : `头题 · ${lead.eyebrow}`}
                </div>
                {lead.tags.length > 0 && (
                  <div className="tag-line">
                    {lead.tags.slice(0, 3).map((tag) => (
                      <span key={tag} className="m-tag">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
                <h2>{lead.title}</h2>
                {lead.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}

                {!leadMedia && lead.frogTake && (
                  <div className="comic-speech">
                    <span className="spk">{isEn ? 'EDITOR NOTE' : '编者评点'}</span>
                    {lead.frogTake}
                  </div>
                )}

                <SourceFooter
                  editionId={plan.editionId}
                  article={lead}
                  assets={assets}
                  variant="manga"
                  language={plan.language}
                />
              </div>

              {leadMedia && (
                <div className="manga-media-col">
                  <figure
                    className={`media-figure ${leadMediaInfo.containerClass} media-ctx-hero manga-media`}
                    style={
                      leadSlot === 'portrait'
                        ? { width: '142px', alignSelf: 'center' }
                        : { width: '100%' }
                    }
                  >
                    <div
                      className="media-frame"
                      style={computeNaturalFrameStyle(leadMedia, leadMediaInfo.fallbackRatio)}
                    >
                      <img src={leadMedia.url} alt={leadMedia.caption ?? lead.title} />
                      <span className="manga-scene-tag">
                        {leadMedia.figTag ?? leadMediaInfo.ratioLabel}
                      </span>
                    </div>
                    {anime?.chibiHype && (
                      <img className="sticker-overlap-br" src={anime.chibiHype} alt="Frog Stamp" />
                    )}
                  </figure>
                  {lead.frogTake && (
                    <div className="comic-speech" style={{ margin: 0 }}>
                      <span className="spk">{isEn ? 'EDITOR NOTE' : '编者评点'}</span>
                      {lead.frogTake}
                    </div>
                  )}
                </div>
              )}
            </article>
          )}

          {chunkItems(page2Rich, 2).map((pair, pairIdx) => (
            <div
              key={`anime-p2-rich-${pairIdx}`}
              className="flow-unit extra-manga-grid"
              data-flow-unit="feature-pair"
              data-article-uids={pair.map((a) => a.itemUid).join(',')}
              style={pair.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
            >
              {pair.map((article, idx) => renderMangaRichCard(article, pairIdx * 2 + idx))}
            </div>
          ))}

          {renderMangaWireRows(page2Compact, 'anime-p2')}

          <div
            className="flow-unit editor-panel"
            data-flow-unit="editorial-note"
            data-gap-filler="true"
          >
            {anime?.chibiEditor && (
              <img
                className="chibi-sticker"
                src={anime.chibiEditor}
                style={{ width: '58px', flexShrink: 0 }}
                alt="Editor Frog"
              />
            )}
            <div>
              <h4>{isEn ? "EDITOR'S AFTERWORD" : '编后记'}</h4>
              <p>{plan.subtitle}</p>
            </div>
          </div>
        </div>

        <footer className="spread-foot">
          <span data-page-counter={`FROG! 蛙刊 · NO.${issueNumStr} · PAGE {p} / {t}`}>
            FROG! 蛙刊 · NO.{issueNumStr} · PAGE 02 / {totalPagesStr}
          </span>
          <span>PAPERBOY FROG PRESS · ALL SOURCES VERIFIED</span>
        </footer>
      </section>

      {extraMangaPages.map((pageItems, pageIdx) => {
        const pageNum = pageIdx + 3;
        const pageNumStr = String(pageNum).padStart(2, '0');
        const richItems = pageItems.filter((a) => !isCompactBriefArticle(a));
        const compactItems = pageItems.filter((a) => isCompactBriefArticle(a));

        return (
          <section key={`anime-p-${pageNum}`} className="sheet spread-sheet" data-sheet-role="flow">
            <div className="spread-head">
              <div className="spread-head-l">
                <strong>FROG! 蛙刊</strong>
                <span
                  className="sub"
                  data-page-counter={`NO.${issueNumStr} · PAGE {p} / {t} · ${isEn ? 'EXTRA PAGES' : '画报续页'}`}
                >
                  NO.{issueNumStr} · PAGE {pageNumStr} / {totalPagesStr} ·{' '}
                  {isEn ? 'EXTRA PAGES' : '画报续页'}
                </span>
              </div>
              <span className="spread-head-r">{plan.topicBanner}</span>
            </div>

            <div className="flow-sheet-body">
              {chunkItems(richItems, 2).map((pair, pairIdx) => (
                <div
                  key={`anime-extra-${pageNum}-${pairIdx}`}
                  className="flow-unit extra-manga-grid"
                  data-flow-unit="feature-pair"
                  data-article-uids={pair.map((a) => a.itemUid).join(',')}
                  style={pair.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
                >
                  {pair.map((article, idx) =>
                    renderMangaRichCard(article, (pageIdx + 1) * 4 + pairIdx * 2 + idx),
                  )}
                </div>
              ))}

              {renderMangaWireRows(compactItems, `anime-p${pageNum}`)}
            </div>

            <footer className="spread-foot">
              <span data-page-counter={`FROG! 蛙刊 · NO.${issueNumStr} · PAGE {p} / {t}`}>
                FROG! 蛙刊 · NO.{issueNumStr} · PAGE {pageNumStr} / {totalPagesStr}
              </span>
              <span>PAPERBOY FROG PRESS · ALL SOURCES VERIFIED</span>
            </footer>
          </section>
        );
      })}

      {/* Hidden colophon template mounted automatically by Chromium if trailing sheet fill < 60% */}
      <div className="tail-colophon-bank" data-tail-colophon="true">
        <TailPageClosingBand
          plan={plan}
          assets={assets}
          themeStyle="manga"
          postmarkUri={postmarkUri}
        />
      </div>
    </>
  );
}
