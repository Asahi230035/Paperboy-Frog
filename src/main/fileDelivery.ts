import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';

/**
 * Sanitizes edition metadata into a clean cross-platform filename:
 *   e.g. 2026-11-26_No.012_独立游戏与开源拾遗.pdf
 */
export function buildEditionFileName(
  publishedDate: string,
  issueNo: number,
  title: string,
): string {
  const safeDate = publishedDate.replace(/[^0-9-]/g, '') || '2026-01-01';
  const paddedNo = String(Math.max(1, Math.floor(issueNo))).padStart(3, '0');
  const cleanedTitle = Array.from(title)
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('')
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 48)
    .replace(/^_+|_+$/g, '');
  const titlePart = cleanedTitle || 'PaperboyFrog_Issue';
  return `${safeDate}_No.${paddedNo}_${titlePart}.pdf`;
}

/**
 * Verifies that an edition PDF path points to an existing regular `.pdf` file strictly contained
 * inside one of the allowed root directories (resolving symlinks to prevent directory escape).
 */
export function resolveAllowedEditionPdfPath(
  rawPath: string | null | undefined,
  allowedRoots: readonly string[],
): string | null {
  if (!rawPath || rawPath.includes('\0')) return null;
  if (extname(rawPath).toLowerCase() !== '.pdf') return null;
  if (!existsSync(rawPath)) return null;

  let realTarget: string;
  try {
    realTarget = realpathSync(rawPath);
    if (!statSync(realTarget).isFile()) return null;
  } catch {
    return null;
  }

  for (const root of allowedRoots) {
    if (!root || !existsSync(root)) continue;
    try {
      const realRoot = realpathSync(root);
      const rel = relative(realRoot, realTarget);
      if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
        return realTarget;
      }
    } catch {
      // skip inaccessible root
    }
  }

  return null;
}

/**
 * Atomically writes a PDF buffer to disk (.tmp + fsync + rename) to prevent partial/corrupted files.
 */
export function deliverPdfAtomically(
  targetDir: string,
  fileName: string,
  pdfBuffer: Buffer,
): string {
  if (pdfBuffer.byteLength === 0) {
    throw new Error('Refusing to deliver an empty PDF buffer');
  }
  if (
    !fileName ||
    fileName.includes('\0') ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName === '.' ||
    fileName === '..'
  ) {
    throw new Error(`Invalid delivery file name: ${fileName}`);
  }

  const resolvedTargetDir = resolve(targetDir);
  mkdirSync(resolvedTargetDir, { recursive: true });
  const finalPath = resolve(resolvedTargetDir, fileName);
  const rel = relative(resolvedTargetDir, finalPath);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`Refusing to write outside target directory: ${fileName}`);
  }

  const tmpPath = join(resolvedTargetDir, `.${fileName}.${process.pid}.${Date.now()}.tmp`);

  const fd = openSync(tmpPath, 'w', 0o644);
  try {
    let offset = 0;
    while (offset < pdfBuffer.byteLength) {
      const written = writeSync(fd, pdfBuffer, offset, pdfBuffer.byteLength - offset);
      if (written <= 0) {
        throw new Error('Failed to write full PDF buffer to disk');
      }
      offset += written;
    }
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmpPath, finalPath);
    return finalPath;
  } catch (error) {
    try {
      closeSync(fd);
    } catch {
      // already closed
    }
    rmSync(tmpPath, { force: true });
    throw error;
  }
}

/**
 * Counts pages in a Chromium-generated PDF buffer by matching leaf `/Type /Page` objects
 * (excluding `/Type /Pages` catalog nodes).
 */
export function countPdfPages(pdfBuffer: Buffer): number {
  const latin1 = pdfBuffer.toString('latin1');
  const matches = latin1.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}
