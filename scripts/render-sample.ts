import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  createSampleAnimeZinePlan,
  createSampleNewspaperPlan,
  createSampleZinePlan,
  renderEditionHtml,
} from '../src/worker/publisher';
import { DOM_PAGINATOR_AND_QA_SCRIPT } from '../src/shared/domPaginatorScript';

/**
 * Development visual-regression script:
 *   1. Renders all TSX templates (THE FROG POST, FROG ZINE, FROG! 蛙刊) into self-contained HTML.
 *   2. Invokes local Electron Chromium printToPDF + DOM QA + atomic delivery into docs/showcase/.
 */
function main(): void {
  const rootDir = process.cwd();
  const assetsDir = resolve(rootDir, 'assets');
  const showcaseDir = resolve(rootDir, 'docs', 'showcase');
  mkdirSync(showcaseDir, { recursive: true });

  const newspaperPlan = createSampleNewspaperPlan(assetsDir);
  const zinePlan = createSampleZinePlan(assetsDir);
  const animeZinePlan = createSampleAnimeZinePlan(assetsDir);

  const newspaperHtml = renderEditionHtml(newspaperPlan, assetsDir);
  const zineHtml = renderEditionHtml(zinePlan, assetsDir);
  const animeZineHtml = renderEditionHtml(animeZinePlan, assetsDir);

  const stageDir = join(tmpdir(), `paperboy-sample-${Date.now()}`);
  mkdirSync(stageDir, { recursive: true });

  const jobsPath = join(stageDir, 'jobs.json');
  const newsHtmlPath = join(stageDir, 'classic_newspaper.html');
  const zineHtmlPath = join(stageDir, 'frog_zine.html');
  const animeZineHtmlPath = join(stageDir, 'anime_zine.html');

  writeFileSync(newsHtmlPath, newspaperHtml, 'utf8');
  writeFileSync(zineHtmlPath, zineHtml, 'utf8');
  writeFileSync(animeZineHtmlPath, animeZineHtml, 'utf8');
  writeFileSync(
    jobsPath,
    JSON.stringify(
      {
        domPaginatorScript: DOM_PAGINATOR_AND_QA_SCRIPT,
        jobs: [
          {
            id: 'classic_newspaper',
            htmlPath: newsHtmlPath,
            outputDir: showcaseDir,
            fileName: 'THE_FROG_POST_No.012_sample.pdf',
          },
          {
            id: 'frog_zine',
            htmlPath: zineHtmlPath,
            outputDir: showcaseDir,
            fileName: 'FROG_ZINE_No.012_sample.pdf',
          },
          {
            id: 'anime_zine',
            htmlPath: animeZineHtmlPath,
            outputDir: showcaseDir,
            fileName: 'FROG_ANIME_ZINE_No.012_sample.pdf',
          },
        ],
      },
      null,
      2,
    ),
    'utf8',
  );

  const electronBin = resolve(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'electron.cmd' : 'electron',
  );
  const runnerScript = resolve(rootDir, 'scripts', 'render-sample-electron.mjs');

  try {
    execFileSync(electronBin, [runnerScript, jobsPath], {
      stdio: 'inherit',
    });
  } finally {
    rmSync(stageDir, { recursive: true, force: true });
  }
}

main();
