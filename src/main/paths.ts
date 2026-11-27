import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));

export function resolveAssetsDir(): string {
  const candidates = [
    process.env.ASSETS_DIR,
    process.resourcesPath ? join(process.resourcesPath, 'assets') : undefined,
    resolve(currentDir, '../../assets'),
    resolve(process.cwd(), 'assets'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return resolve(process.cwd(), 'assets');
}

export function resolveWorkerEntryPath(): string {
  return join(currentDir, 'worker.js');
}

export function resolvePreloadPath(): string {
  return resolve(currentDir, '../preload/index.cjs');
}

export function resolveRendererHtmlPath(): string {
  return resolve(currentDir, '../renderer/index.html');
}
