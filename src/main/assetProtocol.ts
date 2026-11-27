import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';

export const ASSET_PROTOCOL_SCHEME = 'paperboy-asset';

/**
 * Must be called before app.whenReady() so fetch() / <img> can load local sprites & UI sheets.
 */
export function registerAssetProtocolScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ASSET_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
      },
    },
  ]);
}

/**
 * Resolves a paperboy-asset://local/<path> URL strictly to a regular file inside assetsDir.
 * Resolves symlinks and returns null on any path traversal attempt, directory, or missing file.
 */
export function resolveSafeAssetPath(assetsDir: string, requestUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== `${ASSET_PROTOCOL_SCHEME}:` || parsed.hostname !== 'local') {
    return null;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
  if (!decodedPath || decodedPath.includes('\0')) return null;

  const root = resolve(assetsDir);
  const fullPath = resolve(root, decodedPath);
  const rel = relative(root, fullPath);
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.includes('\0')) {
    return null;
  }
  if (!existsSync(fullPath)) return null;

  try {
    const realRoot = realpathSync(root);
    const realFull = realpathSync(fullPath);
    const realRel = relative(realRoot, realFull);
    if (!realRel || realRel.startsWith('..') || isAbsolute(realRel)) {
      return null;
    }
    if (!statSync(realFull).isFile()) {
      return null;
    }
    return realFull;
  } catch {
    return null;
  }
}

export function mountAssetProtocolHandler(assetsDir: string): void {
  protocol.handle(ASSET_PROTOCOL_SCHEME, (request) => {
    const safePath = resolveSafeAssetPath(assetsDir, request.url);
    if (!safePath) {
      return new Response('Asset not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(safePath).toString());
  });
}
