import {
  resolveMediaSlot,
  type EditionArticle,
  type EditionPlan,
  type MediaAsset,
} from '@shared/edition';
import { buildPostmarkDataUri, type EditorialAssetBundle } from '../assetInliner';
import {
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

export interface AnimeZineProps {
  plan: EditionPlan;
  assets: EditorialAssetBundle;
}

function resolveMangaMediaClass(media: readonly MediaAsset[]): {
  containerClass: string;
  ratioLabel: string;
} {
  const slot = resolveMediaSlot(media);
  if (slot === 'portrait') {
    return { containerClass: 'media-portrait', ratioLabel: 'POSTER · 3:4' };
  }
  if (slot === 'square') {
    return { containerClass: 'media-square', ratioLabel: 'ART · 1:1' };
  }
  return { containerClass: 'media-landscape', ratioLabel: 'SCENE · 16:9' };
}

function formatDotDate(isoDate: string): string {
  return isoDate.replace(/-/g, '.');
}

/**
 * FROG! 蛙刊 — 1970s–80s 《连环画报》 × Showa Vintage Manga Print Magazine (A4 Portrait)
 * Warm vintage comic paper (#F5F0E3), pure sumi-ink panel borders (zero neon CSS drop-shadows),
 * disciplined two-color cinnabar (#C83E2B) & vintage indigo (#234E5E) offset print accents.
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

  const useModularBlocks = Boolean(plan.blocks && plan.blocks.length > 0);
  // Weight-aware Page 2 placement so rich articles automatically flow to Page 3+ without crowding
  const page2WeightBudget = 1120;
  let usedPage2Weight = estimateArticleWeight(lead) + 120; // lead + editor afterword
  const page2Picked: EditionArticle[] = [];
  if (!useModularBlocks) {
    for (const item of secondaryPool.slice(0, 3)) {
      const w = estimateArticleWeight(item);
      if (usedPage2Weight + w <= page2WeightBudget) {
        page2Picked.push(item);
        usedPage2Weight += w;
      } else {
        break;
      }
    }
  }

  const midLeft = page2Picked[0];
  const midRight = page2Picked[1];
  const botArticle = page2Picked[2];
  const modularLayout = useModularBlocks
    ? prepareModularInnerPages(plan, new Set([lead.itemUid]), 940)
    : null;
  const extraMangaPages = useModularBlocks
    ? []
    : paginateArticlesByWeight(secondaryPool.slice(page2Picked.length), 940, 6);
  const totalPages = 2 + (modularLayout ? modularLayout.pages.length : extraMangaPages.length);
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

  const midLeftMedia = midLeft?.media[0];
  const midLeftMediaInfo = midLeft ? resolveMangaMediaClass(midLeft.media) : null;

  const botMedia = botArticle?.media[0];

  return (
    <>
      {/* ================= PAGE 1: VINTAGE PICTORIAL MANGA COVER ================= */}
      <section className="sheet cover-sheet">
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

      {/* ================= PAGE 2: CLEAN SUMI-INK MANGA PANEL SPREAD ================= */}
      <section className="sheet spread-sheet">
        <div className="spread-head">
          <div className="spread-head-l">
            <strong>FROG! 蛙刊</strong>
            <span className="sub">
              NO.{issueNumStr} · PAGE 02 / {totalPagesStr} · {plan.topicBanner}
            </span>
          </div>
          <span className="spread-head-r">{plan.personaName}</span>
        </div>

        {/* TOP HERO MANGA PANEL — adaptive stacked 2-col prose for landscape+long copy to eliminate dead right-column whitespace */}
        {useStackedHero ? (
          <article
            className="m-panel hero-manga-panel hero-stacked"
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
                    className={`media-figure ${leadMediaInfo.containerClass} manga-media`}
                    style={{ width: '100%' }}
                  >
                    <div className="media-frame">
                      <img src={leadMedia.url} alt={leadMedia.caption ?? lead.title} />
                      <span className="manga-scene-tag">
                        {leadMedia.figTag ?? leadMediaInfo.ratioLabel}
                      </span>
                    </div>
                    {anime?.chibiHype && (
                      <img className="sticker-overlap-br" src={anime.chibiHype} alt="Frog Stamp" />
                    )}
                  </figure>
                </div>
              )}
            </div>

            <div className="hero-two-col-body">
              {lead.paragraphs.slice(0, 4).map((p, idx) => (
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
            className="m-panel hero-manga-panel"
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
              {lead.paragraphs.slice(0, 3).map((p, idx) => (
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
                  className={`media-figure ${leadMediaInfo.containerClass} manga-media`}
                  style={
                    leadSlot === 'portrait'
                      ? { width: '142px', alignSelf: 'center' }
                      : { width: '100%' }
                  }
                >
                  <div className="media-frame">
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

        {/* MIDDLE PANELS */}
        {(midLeft || midRight) && (
          <div
            className="mid-panels"
            style={!midRight ? { gridTemplateColumns: '1fr' } : undefined}
          >
            {midLeft && (
              <article
                className={`m-panel mid-card ${isCompactBriefArticle(midLeft) ? 'is-compact' : ''}`}
                style={{ overflow: 'visible' }}
              >
                <div className="panel-ribbon indigo">{midLeft.eyebrow}</div>
                {midLeftMedia && midLeftMediaInfo && (
                  <figure
                    className={`media-figure ${midLeftMediaInfo.containerClass} manga-media`}
                    style={{ marginBottom: '8px' }}
                  >
                    <div className="media-frame">
                      <img src={midLeftMedia.url} alt={midLeftMedia.caption ?? midLeft.title} />
                      <span className="manga-scene-tag">
                        {midLeftMedia.figTag ?? midLeftMediaInfo.ratioLabel}
                      </span>
                    </div>
                    {anime?.chibiGaming && (
                      <img
                        className="sticker-overlap-tr"
                        src={anime.chibiGaming}
                        alt="Frog Stamp"
                      />
                    )}
                  </figure>
                )}
                <h3>{midLeft.title}</h3>
                {midLeft.paragraphs.slice(0, 2).map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
                {!midLeftMedia && midLeft.frogTake && (
                  <div className="comic-speech">
                    <span className="spk">{isEn ? 'NOTE' : '手记'}</span>
                    {midLeft.frogTake}
                  </div>
                )}
                <SourceFooter
                  editionId={plan.editionId}
                  article={midLeft}
                  assets={assets}
                  variant="manga"
                  language={plan.language}
                />
              </article>
            )}

            {midRight && (
              <article
                className={`m-panel mid-card ${isCompactBriefArticle(midRight) ? 'is-compact' : ''}`}
              >
                <div className="panel-ribbon">{midRight.eyebrow}</div>
                {midRight.tags.length > 0 && (
                  <div className="tag-line">
                    {midRight.tags.slice(0, 2).map((tag) => (
                      <span key={tag} className="m-tag">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
                <h3>{midRight.title}</h3>
                {midRight.paragraphs.slice(0, 2).map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}

                {midRight.frogTake && (
                  <div className="comic-speech">
                    <span className="spk">{isEn ? 'CRITIQUE' : '短评'}</span>
                    {midRight.frogTake}
                  </div>
                )}

                <SourceFooter
                  editionId={plan.editionId}
                  article={midRight}
                  assets={assets}
                  variant="manga"
                  language={plan.language}
                />
              </article>
            )}
          </div>
        )}

        {/* BOTTOM ROW: SECONDARY PICK + VINTAGE PAPER AFTERWORD */}
        <div
          className="bot-panels"
          style={!botArticle ? { gridTemplateColumns: '1fr' } : undefined}
        >
          {botArticle && (
            <article className="m-panel mid-card is-compact">
              <div className="panel-ribbon indigo">{botArticle.eyebrow}</div>
              {botMedia ? (
                <div className="manga-split-sq">
                  <figure className="media-figure media-square manga-media">
                    <div className="media-frame">
                      <img src={botMedia.url} alt={botMedia.caption ?? botArticle.title} />
                    </div>
                  </figure>
                  <div>
                    <h3 className="compact-h3">{botArticle.title}</h3>
                    <p className="compact-p">{botArticle.paragraphs[0]}</p>
                  </div>
                </div>
              ) : (
                <div>
                  <h3 className="compact-h3">{botArticle.title}</h3>
                  <p className="compact-p">{botArticle.paragraphs[0]}</p>
                </div>
              )}
              <SourceFooter
                editionId={plan.editionId}
                article={botArticle}
                assets={assets}
                variant="manga"
                language={plan.language}
              />
            </article>
          )}

          <div className="editor-panel">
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
          <span>FROG! 蛙刊 · NO.{issueNumStr}</span>
          <span>PAPERBOY FROG PRESS · ALL SOURCES VERIFIED</span>
        </footer>
      </section>

      {/* ================= PAGE 3+: AGENT MODULAR MANGA SPREADS ================= */}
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
            <section key={`anime-mod-p-${pageNum}`} className="sheet spread-sheet">
              <div className="spread-head">
                <div className="spread-head-l">
                  <strong>FROG! 蛙刊</strong>
                  <span className="sub">
                    NO.{issueNumStr} · PAGE {pageNumStr} / {totalPagesStr} ·{' '}
                    {isEn ? 'FEATURE SPREAD' : '特辑编排页'}
                  </span>
                </div>
                <span className="spread-head-r">{plan.topicBanner}</span>
              </div>

              <div className="mod-page-stack">
                {pageBlocks.map((block, bIdx) => (
                  <ModularBlockRenderer
                    key={block.id}
                    block={block}
                    plan={plan}
                    articleByUid={modularLayout.articleByUid}
                    assets={assets}
                    themeStyle="manga"
                    figStartIndex={2 + pageIdx * 4 + bIdx}
                  />
                ))}
              </div>

              {isLastPage && pageWeight < 560 && (
                <TailPageClosingBand
                  plan={plan}
                  assets={assets}
                  themeStyle="manga"
                  postmarkUri={postmarkUri}
                />
              )}

              <footer className="spread-foot">
                <span>
                  FROG! 蛙刊 · NO.{issueNumStr} · PAGE {pageNumStr} / {totalPagesStr}
                </span>
                <span>PAPERBOY FROG PRESS · ALL SOURCES VERIFIED</span>
              </footer>
            </section>
          );
        })}

      {/* ================= PAGE 3+: EXTRA MANGA SPREADS ================= */}
      {!modularLayout &&
        extraMangaPages.map((pageItems, pageIdx) => {
          const pageNum = pageIdx + 3;
          const pageNumStr = String(pageNum).padStart(2, '0');
          const isLastPage = pageIdx === extraMangaPages.length - 1;
          const richItems = pageItems.filter((a) => !isCompactBriefArticle(a));
          const compactItems = pageItems.filter((a) => isCompactBriefArticle(a));
          const pageWeight = pageItems.reduce((sum, a) => sum + estimateArticleWeight(a), 0);

          return (
            <section key={`anime-p-${pageNum}`} className="sheet spread-sheet">
              <div className="spread-head">
                <div className="spread-head-l">
                  <strong>FROG! 蛙刊</strong>
                  <span className="sub">
                    NO.{issueNumStr} · PAGE {pageNumStr} / {totalPagesStr} ·{' '}
                    {isEn ? 'EXTRA PAGES' : '画报续页'}
                  </span>
                </div>
                <span className="spread-head-r">{plan.topicBanner}</span>
              </div>

              {richItems.length > 0 && (
                <div
                  className="extra-manga-grid"
                  style={richItems.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
                >
                  {richItems.map((article, idx) => {
                    const artMedia = article.media[0];
                    const artMediaInfo = artMedia ? resolveMangaMediaClass(article.media) : null;
                    const ribbonClass = idx % 2 === 0 ? 'panel-ribbon indigo' : 'panel-ribbon mag';
                    const sticker = stickerRotation[(pageIdx * 4 + idx) % stickerRotation.length];

                    return (
                      <article
                        key={article.itemUid}
                        className="m-panel mid-card"
                        style={{ overflow: 'visible' }}
                      >
                        <div className={ribbonClass}>{article.eyebrow}</div>
                        {artMedia && artMediaInfo && (
                          <figure
                            className={`media-figure ${artMediaInfo.containerClass} manga-media`}
                            style={{ marginBottom: '7px' }}
                          >
                            <div className="media-frame">
                              <img src={artMedia.url} alt={artMedia.caption ?? article.title} />
                              <span className="manga-scene-tag">
                                {artMedia.figTag ?? artMediaInfo.ratioLabel}
                              </span>
                            </div>
                            {sticker && (
                              <img className="sticker-overlap-tr" src={sticker} alt="Frog Stamp" />
                            )}
                          </figure>
                        )}
                        <h3>{article.title}</h3>
                        {article.paragraphs.slice(0, 2).map((p, pIdx) => (
                          <p key={pIdx}>{p}</p>
                        ))}
                        {!artMedia && article.frogTake && (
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
                  })}
                </div>
              )}

              {compactItems.length > 0 && (
                <div className="manga-wire-strip">
                  <div className="manga-wire-head">
                    <span>{isEn ? 'SHORT DISPATCHES' : '画报简讯'}</span>
                    <span>
                      {compactItems.length} {isEn ? 'NOTES' : '则'}
                    </span>
                  </div>
                  <div
                    className="extra-manga-grid compact-wire-grid"
                    style={compactItems.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
                  >
                    {compactItems.map((article) => (
                      <article key={article.itemUid} className="m-panel mid-card is-compact">
                        <div className="panel-ribbon">{article.eyebrow}</div>
                        <h3 className="compact-h3">{article.title}</h3>
                        {article.paragraphs.slice(0, 2).map((p, pIdx) => (
                          <p key={pIdx} className="compact-p">
                            {p}
                          </p>
                        ))}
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
              )}

              {isLastPage && pageWeight < 620 && (
                <TailPageClosingBand
                  plan={plan}
                  assets={assets}
                  themeStyle="manga"
                  postmarkUri={postmarkUri}
                />
              )}

              <footer className="spread-foot">
                <span>
                  FROG! 蛙刊 · NO.{issueNumStr} · PAGE {pageNumStr} / {totalPagesStr}
                </span>
                <span>PAPERBOY FROG PRESS · ALL SOURCES VERIFIED</span>
              </footer>
            </section>
          );
        })}
    </>
  );
}
