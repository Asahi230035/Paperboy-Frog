import type { PaperboyBridgeApi } from '@shared/index';

export function getPaperboyApi(): PaperboyBridgeApi {
  if (!window.paperboy) {
    throw new Error('Paperboy preload bridge (window.paperboy) is unavailable.');
  }
  return window.paperboy;
}
