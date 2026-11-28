import { nativeImage } from 'electron';
import type { HostImageProcessRequest, HostImageProcessResponse } from '@shared/ipc';

const MAX_NATURAL_RATIO = 2.25;
const MIN_NATURAL_RATIO = 0.55;

/**
 * Uses Electron's built-in Chromium-backed `nativeImage` (zero extra native C++ addons)
 * to preserve each image's natural aspect ratio (only gently clamping extreme banners/tall strips),
 * downscale cleanly for crisp A4 print without ever upscaling, and compress into compact JPEG data URIs.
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

    const currentRatio = origSize.width / origSize.height;

    // Preserve natural composition (4:3, 3:4, 1:1, 16:10, 16:9, etc.); only clamp extreme ratios
    if (currentRatio > MAX_NATURAL_RATIO) {
      const cropW = Math.max(1, Math.round(origSize.height * MAX_NATURAL_RATIO));
      const cropX = Math.max(0, Math.floor((origSize.width - cropW) / 2));
      if (cropX + cropW <= origSize.width) {
        img = img.crop({ x: cropX, y: 0, width: cropW, height: origSize.height });
      }
    } else if (currentRatio < MIN_NATURAL_RATIO) {
      // Gentle top-biased trim (18%) keeps character heads / article headers intact
      const cropH = Math.max(1, Math.round(origSize.width / MIN_NATURAL_RATIO));
      const cropY = Math.max(0, Math.floor((origSize.height - cropH) * 0.18));
      if (cropY + cropH <= origSize.height) {
        img = img.crop({ x: 0, y: cropY, width: origSize.width, height: cropH });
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
