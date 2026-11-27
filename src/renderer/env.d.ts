import type { PaperboyBridgeApi } from '@shared/index';

declare global {
  interface Window {
    paperboy: PaperboyBridgeApi;
  }
}

export {};
