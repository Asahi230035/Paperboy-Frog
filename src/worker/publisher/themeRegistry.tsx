import type { ReactElement } from 'react';
import type { EditionPlan } from '@shared/edition';
import { loadThemeCss, type EditorialAssetBundle } from './assetInliner';
import { AnimeZineDocument } from './themes/animeZine';
import { ClassicNewspaperDocument } from './themes/classicNewspaper';
import { FrogZineDocument } from './themes/frogZine';

export interface EditorialThemeDefinition {
  id: string;
  name: string;
  issueType: 'newspaper' | 'magazine';
  cssDir: string;
  render: (plan: EditionPlan, assets: EditorialAssetBundle) => ReactElement;
}

const themeRegistry = new Map<string, EditorialThemeDefinition>();

export function registerEditorialTheme(def: EditorialThemeDefinition): void {
  themeRegistry.set(def.id, def);
}

// Locked flagship themes for v1.0
registerEditorialTheme({
  id: 'classic_newspaper',
  name: 'THE FROG POST 经典晨报',
  issueType: 'newspaper',
  cssDir: 'classic_newspaper',
  render: (plan, assets) => <ClassicNewspaperDocument plan={plan} assets={assets} />,
});

registerEditorialTheme({
  id: 'frog_zine',
  name: 'FROG ZINE 青蛙画报',
  issueType: 'magazine',
  cssDir: 'frog_zine',
  render: (plan, assets) => <FrogZineDocument plan={plan} assets={assets} />,
});

registerEditorialTheme({
  id: 'anime_zine',
  name: 'FROG! 蛙刊（连环蛙刊）',
  issueType: 'magazine',
  cssDir: 'extensions/anime_zine',
  render: (plan, assets) => <AnimeZineDocument plan={plan} assets={assets} />,
});

export function resolveEditorialTheme(
  themeId: string,
  issueType: 'newspaper' | 'magazine',
): EditorialThemeDefinition {
  const direct = themeRegistry.get(themeId);
  if (direct) return direct;
  const fallbackId = issueType === 'magazine' ? 'frog_zine' : 'classic_newspaper';
  return themeRegistry.get(fallbackId)!;
}

export function listEditorialThemes(): EditorialThemeDefinition[] {
  return Array.from(themeRegistry.values());
}

export function loadThemeStylesheet(assetsDir: string, theme: EditorialThemeDefinition): string {
  return loadThemeCss(assetsDir, theme.cssDir);
}
