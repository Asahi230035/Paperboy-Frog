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
  const jobs = JSON.parse(readFileSync(jobsPath, 'utf8'));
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
          code: `(async () => {
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        const imgs = Array.from(document.querySelectorAll('img'));
        await Promise.all(imgs.map((img) => img.complete ? Promise.resolve() : new Promise((r) => {
          img.addEventListener('load', r, { once: true });
          img.addEventListener('error', r, { once: true });
          setTimeout(r, 2500);
        })));
        let brokenImagesCount = 0;
        for (const img of imgs) {
          if (img.naturalWidth === 0) brokenImagesCount += 1;
        }
        const sheets = Array.from(document.querySelectorAll('.sheet'));
        const overflowDetails = [];
        for (let i = 0; i < sheets.length; i += 1) {
          if (sheets[i].scrollWidth > sheets[i].clientWidth + 2) {
            overflowDetails.push('sheet[' + i + '] overflow ' + sheets[i].scrollWidth + '/' + sheets[i].clientWidth);
          }
        }
        const links = Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href') || '');
        const invalidLinks = links.filter((h) =>
          !h.startsWith('https://') &&
          !h.startsWith('http://') &&
          !h.startsWith('paperboyfrog://feedback?')
        );
        return {
          sheetCount: sheets.length,
          imageCount: imgs.length,
          brokenImagesCount,
          horizontalOverflow: overflowDetails.length > 0,
          overflowDetails,
          linkCount: links.length,
          feedbackLinkCount: links.filter((h) => h.startsWith('paperboyfrog://feedback?')).length,
          invalidLinks,
        };
      })()`,
        },
      ]);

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
        domQa.brokenImagesCount === 0 &&
        domQa.invalidLinks.length === 0 &&
        pageCount === domQa.sheetCount &&
        pdfBuffer.byteLength > 1024;

      if (!passed) allPassed = false;

      results.push({
        id: job.id,
        outputPath,
        passed,
        pageCount,
        byteSize: pdfBuffer.byteLength,
        ...domQa,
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
