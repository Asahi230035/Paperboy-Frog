import { nativeImage } from 'electron';
import type { HostImageProcessRequest, HostImageProcessResponse } from '@shared/ipc';

const TARGET_RATIOS: Record<HostImageProcessRequest['targetSlot'], number> = {
  landscape: 16 / 9,
  portrait: 3 / 4,
  square: 1,
};

/**
 * Uses Electron's built-in Chromium-backed `nativeImage` (zero extra native C++ addons)
 * to center-crop (with slight upward bias for portraits/characters), resize for crisp A4 print,
 * and compress fetched web images into compact JPEG data URIs.
 */
export function processImageWithNativeImage(
  req: HostImageProcessRequest,
): HostImageProcessResponse | null {
  try {
    const rawBuffer = Buffer.from(req.base64, 'base64');
    if (rawBuffer.byteLength === 0) return null;

    let img = nativeImage.createFromBuffer(rawBuffer);
    if (img.isEmpty()) return null;

    const origSize = img.getSize();
    if (origSize.width <= 0 || origSize.height <= 0) return null;

    const targetRatio = TARGET_RATIOS[req.targetSlot];
    const currentRatio = origSize.width / origSize.height;

    // Only crop if aspect ratio diverges meaningfully (> 12%) from target editorial slot
    if (Math.abs(currentRatio - targetRatio) / targetRatio > 0.12) {
      let cropW = origSize.width;
      let cropH = origSize.height;
      let cropX = 0;
      let cropY = 0;

      if (currentRatio > targetRatio) {
        // Image is wider than slot -> crop horizontally centered
        cropW = Math.max(1, Math.round(origSize.height * targetRatio));
        cropX = Math.max(0, Math.floor((origSize.width - cropW) / 2));
      } else {
        // Image is taller than slot -> crop vertically with upward 22% bias (preserves faces/UI headers)
        cropH = Math.max(1, Math.round(origSize.width / targetRatio));
        cropY = Math.max(0, Math.floor((origSize.height - cropH) * 0.22));
      }

      if (cropX + cropW <= origSize.width && cropY + cropH <= origSize.height) {
        img = img.crop({ x: cropX, y: cropY, width: cropW, height: cropH });
      }
    }

    const croppedSize = img.getSize();
    const maxWidth = Math.max(320, Math.min(1600, req.maxWidth || 1160));
    if (croppedSize.width > maxWidth) {
      img = img.resize({ width: maxWidth, quality: 'better' });
    }

    const finalSize = img.getSize();
    const quality = Math.max(60, Math.min(95, req.quality || 84));
    const encoded = img.toJPEG(quality);
    if (encoded.byteLength === 0) return null;

    return {
      dataUri: `data:image/jpeg;base64,${encoded.toString('base64')}`,
      width: finalSize.width,
      height: finalSize.height,
      byteLength: encoded.byteLength,
    };
  } catch (error) {
    console.warn('[imageBridge] nativeImage processing skipped:', error);
    return null;
  }
}
