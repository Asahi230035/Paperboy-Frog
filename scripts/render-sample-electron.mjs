import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';

const jobsPath = process.argv[2];
if (!jobsPath) {
  console.error('Usage: electron scripts/render-sample-electron.mjs <jobs.json>');
  app.exit(1);
}

function countPdfPages(buf) {
  const matches = buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}

function atomicWrite(dir, fileName, buf) {
  mkdirSync(dir, { recursive: true });
  const finalPath = join(dir, fileName);
  const tmpPath = join(dir, `.${fileName}.${process.pid}.${Date.now()}.tmp`);
  const fd = openSync(tmpPath, 'w', 0o644);
  try {
    writeSync(fd, buf);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmpPath, finalPath);
  return finalPath;
}

app.on('window-all-closed', (e) => {
  e.preventDefault();
});

app.whenReady().then(async () => {
  const manifest = JSON.parse(readFileSync(jobsPath, 'utf8'));
  const jobs = Array.isArray(manifest) ? manifest : manifest.jobs;
  const domPaginatorScript = manifest.domPaginatorScript;
  const results = [];
  let allPassed = true;

  for (const job of jobs) {
    const win = new BrowserWindow({
      show: false,
      width: 794,
      height: 1123,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    try {
      await win.loadFile(job.htmlPath);
      const domQa = await win.webContents.executeJavaScriptInIsolatedWorld(999, [
        {
          code: domPaginatorScript,
        },
      ]);

      const invalidLinks = (domQa.hrefs || []).filter(
        (h) =>
          !h.startsWith('https://') &&
          !h.startsWith('http://') &&
          !h.startsWith('paperboyfrog://feedback?'),
      );

      const pdfBuffer = await win.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        pageSize: 'A4',
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const pageCount = countPdfPages(pdfBuffer);
      const outputPath = atomicWrite(job.outputDir, job.fileName, pdfBuffer);
      const passed =
        !domQa.horizontalOverflow &&
        !domQa.verticalOverflow &&
        domQa.brokenImagesCount === 0 &&
        invalidLinks.length === 0 &&
        pageCount === domQa.sheetCount &&
        pdfBuffer.byteLength > 1024;

      if (!passed) allPassed = false;

      results.push({
        id: job.id,
        outputPath,
        passed,
        pageCount,
        byteSize: pdfBuffer.byteLength,
        sheetCount: domQa.sheetCount,
        pageFillRatios: domQa.pageFillRatios,
        sparseSheets: domQa.sparseSheets,
        autoCompactedSheets: domQa.autoCompactedSheets,
        brokenImagesCount: domQa.brokenImagesCount,
        horizontalOverflow: domQa.horizontalOverflow,
        verticalOverflow: domQa.verticalOverflow,
        overflowDetails: domQa.overflowDetails,
        invalidLinks,
      });
    } finally {
      if (!win.isDestroyed()) win.destroy();
    }
  }

  console.log(JSON.stringify(results, null, 2));
  app.exit(allPassed ? 0 : 1);
}).catch((err) => {
  console.error('RENDER_SAMPLE_ERROR:', err);
  app.exit(1);
});
