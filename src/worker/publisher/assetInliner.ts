import { existsSync, readFileSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import type { SpotIllustrationKind } from '@shared/edition';

export interface AnimeZineAssetBundle {
  coverKeyVisual: string;
  coverCostarVisual: string;
  chibiHype: string;
  chibiGaming: string;
  chibiTsukkomi: string;
  chibiEditor: string;
}

export interface EditorialAssetBundle {
  emblemInk: string;
  emblemColor: string;
  feedbackUp: string;
  feedbackDown: string;
  frogHero: string;
  frogAvatarHappy: string;
  spots: Record<SpotIllustrationKind, string>;
  animeZine?: AnimeZineAssetBundle;
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

const assetCache = new Map<string, string>();

export function fileToDataUri(filePath: string): string {
  const cached = assetCache.get(filePath);
  if (cached) return cached;
  if (!existsSync(filePath)) return '';
  const mime = MIME_BY_EXT[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  const base64 = readFileSync(filePath).toString('base64');
  const uri = `data:${mime};base64,${base64}`;
  assetCache.set(filePath, uri);
  return uri;
}

export function loadThemeCss(assetsDir: string, themeDir: string): string {
  const themesRoot = resolve(assetsDir, 'themes');
  const cssPath = resolve(themesRoot, themeDir, 'theme.css');
  const rel = relative(themesRoot, cssPath);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`Invalid theme stylesheet path: ${themeDir}`);
  }
  if (!existsSync(cssPath)) {
    throw new Error(`Missing theme stylesheet: ${cssPath}`);
  }
  const chunks: string[] = [];
  const printBasePath = join(themesRoot, '_shared', 'print_base.css');
  if (existsSync(printBasePath)) {
    chunks.push(readFileSync(printBasePath, 'utf8'));
  }
  chunks.push(readFileSync(cssPath, 'utf8'));
  const modularCssPath = join(themesRoot, '_shared', 'modular_blocks.css');
  if (existsSync(modularCssPath)) {
    chunks.push(readFileSync(modularCssPath, 'utf8'));
  }
  return chunks.join('\n\n');
}

export function loadEditorialAssets(assetsDir: string): EditorialAssetBundle {
  const shared = join(assetsDir, 'themes', '_shared');
  return {
    emblemInk: fileToDataUri(join(shared, 'masthead_emblem_ink.png')),
    emblemColor: fileToDataUri(join(shared, 'masthead_emblem_color.png')),
    feedbackUp: fileToDataUri(join(shared, 'feedback_up.png')),
    feedbackDown: fileToDataUri(join(shared, 'feedback_down.png')),
    frogHero: fileToDataUri(
      join(assetsDir, 'sprites', 'default-frog', 'base_frames', 'hero_34.png'),
    ),
    frogAvatarHappy: fileToDataUri(join(assetsDir, 'ui', 'icons', 'frog_avatar_happy.png')),
    spots: {
      tech: fileToDataUri(join(shared, 'spots', 'spot_tech.png')),
      game: fileToDataUri(join(shared, 'spots', 'spot_game.png')),
      book: fileToDataUri(join(shared, 'spots', 'spot_book.png')),
      creative: fileToDataUri(join(shared, 'spots', 'spot_creative.png')),
      treasure: fileToDataUri(join(shared, 'spots', 'spot_treasure.png')),
    },
  };
}

export function loadAnimeZineAssets(assetsDir: string): AnimeZineAssetBundle {
  const artDir = join(assetsDir, 'themes', 'extensions', 'anime_zine', 'art');
  return {
    coverKeyVisual: fileToDataUri(join(artDir, 'cover_key_visual.jpg')),
    coverCostarVisual: fileToDataUri(join(artDir, 'cover_costar_visual.jpg')),
    chibiHype: fileToDataUri(join(artDir, 'chibi_hype.png')),
    chibiGaming: fileToDataUri(join(artDir, 'chibi_gaming.png')),
    chibiTsukkomi: fileToDataUri(join(artDir, 'chibi_tsukkomi.png')),
    chibiEditor: fileToDataUri(join(artDir, 'chibi_editor.png')),
  };
}

const MONTH_ABBR = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

function escapeSvgText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Generates a crisp vintage red postmark SVG Data URI stamped with the exact issue number & date.
 */
export function buildPostmarkDataUri(issueNo: number, publishedDate: string): string {
  const parts = publishedDate.split('-');
  const year = parts[0] ?? '2026';
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1] ?? '1') - 1));
  const day = String(Number(parts[2] ?? '1')).padStart(2, '0');
  const monthDay = `${MONTH_ABBR[monthIdx] ?? 'JAN'} ${day}`;
  const issueLabel = `NO.${String(issueNo).padStart(3, '0')}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">
  <defs>
    <path id="topArc" d="M 18,60 A 42,42 0 1,1 102,60" />
    <path id="botArc" d="M 102,60 A 42,42 0 1,1 18,60" />
  </defs>
  <g fill="none" stroke="#B84233" opacity="0.82">
    <circle cx="60" cy="60" r="54" stroke-width="2.2" stroke-dasharray="4 1.5" />
    <circle cx="60" cy="60" r="49" stroke-width="1.2" />
    <circle cx="60" cy="60" r="32" stroke-width="1.2" />
    <line x1="29" y1="53" x2="91" y2="53" stroke-width="1.1" />
    <line x1="29" y1="67" x2="91" y2="67" stroke-width="1.1" />
  </g>
  <text font-family="Georgia, 'Times New Roman', serif" font-size="8.2" font-weight="700" letter-spacing="2.2" fill="#B84233" opacity="0.88">
    <textPath href="#topArc" startOffset="50%" text-anchor="middle">PAPERBOY FROG PRESS</textPath>
  </text>
  <text font-family="ui-monospace, Menlo, monospace" font-size="7.4" font-weight="700" letter-spacing="1.6" fill="#B84233" opacity="0.85">
    <textPath href="#botArc" startOffset="50%" text-anchor="middle">DESK DELIVERY · AIR MAIL</textPath>
  </text>
  <text x="60" y="63" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="9.5" font-weight="700" fill="#B84233" opacity="0.92">${escapeSvgText(issueLabel)}</text>
  <text x="60" y="47" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="6.8" font-weight="700" fill="#B84233" opacity="0.8">${escapeSvgText(monthDay)}</text>
  <text x="60" y="77" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="6.8" font-weight="700" fill="#B84233" opacity="0.8">${escapeSvgText(year)}</text>
</svg>`;

  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

export function formatChineseDateWithWeekday(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  const year = parts[0] ?? 2026;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  const dateObj = new Date(Date.UTC(year, month - 1, day));
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const wd = weekdays[dateObj.getUTCDay()] ?? '';
  return `${year}年${month}月${day}日 · ${wd}`;
}

export function formatEnglishShortDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  const year = parts[0] ?? 2026;
  const monthIdx = Math.max(0, Math.min(11, (parts[1] ?? 1) - 1));
  const day = String(parts[2] ?? 1).padStart(2, '0');
  return `${MONTH_ABBR[monthIdx] ?? 'JAN'} ${day}, ${year}`;
}
