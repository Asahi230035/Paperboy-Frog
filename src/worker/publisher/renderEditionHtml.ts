import { renderToStaticMarkup } from 'react-dom/server';
import { EditionPlanSchema, type EditionPlan } from '@shared/edition';
import { loadAnimeZineAssets, loadEditorialAssets } from './assetInliner';
import { loadThemeStylesheet, resolveEditorialTheme } from './themeRegistry';

function escapeHtmlTitle(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 4-Layer Decoupled Static Editorial Renderer:
 *   Validates EditionPlan via Zod -> Renders static TSX markup (auto-escaped, zero JS)
 *   -> Inlines theme.css & shared pixel assets -> Returns self-contained print-ready HTML.
 */
export function renderEditionHtml(rawPlan: EditionPlan, assetsDir: string): string {
  const plan = EditionPlanSchema.parse(rawPlan);
  const theme = resolveEditorialTheme(plan.themeId, plan.issueType);
  const themeCss = loadThemeStylesheet(assetsDir, theme);
  const assets = loadEditorialAssets(assetsDir);
  if (theme.id === 'anime_zine') {
    assets.animeZine = loadAnimeZineAssets(assetsDir);
  }

  const bodyMarkup = renderToStaticMarkup(theme.render(plan, assets));
  const safeTitle = escapeHtmlTitle(
    `${theme.name} · No.${String(plan.issueNo).padStart(3, '0')} — ${plan.title}`,
  );

  const htmlLang = plan.language === 'en' ? 'en' : 'zh-CN';

  const safeThemeCss = themeCss.replace(/<\/style>/gi, '<\\/style>');

  // Enforce script-src 'none' at document level as defense-in-depth alongside Electron sandbox
  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https: http:; style-src 'unsafe-inline'; font-src data:;" />
<title>${safeTitle}</title>
<style>
${safeThemeCss}
</style>
</head>
<body>
${bodyMarkup}
</body>
</html>`;
}
