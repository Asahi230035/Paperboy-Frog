import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  AppSettingsPatchSchema,
  AppSettingsSchema,
  type AppSettings,
  type AppSettingsPatch,
} from '@shared/types';

/**
 * Persists non-secret application settings (persona, delivery folder, LLM base URL & model).
 * API keys are strictly handled by SecretStore.
 */
export class SettingsStore {
  private readonly filePath: string;
  private readonly defaultDeliveryDir: string;
  private cache: AppSettings;

  constructor(filePath: string, defaultDeliveryDir: string) {
    this.filePath = filePath;
    this.defaultDeliveryDir = defaultDeliveryDir;
    this.cache = this.loadFromDisk();
  }

  private buildDefault(): AppSettings {
    return AppSettingsSchema.parse({
      deliveryDir: this.defaultDeliveryDir,
    });
  }

  private loadFromDisk(): AppSettings {
    if (!existsSync(this.filePath)) {
      return this.buildDefault();
    }

    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = AppSettingsSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        return this.buildDefault();
      }
      if (!parsed.data.deliveryDir) {
        return { ...parsed.data, deliveryDir: this.defaultDeliveryDir };
      }
      return parsed.data;
    } catch {
      return this.buildDefault();
    }
  }

  private saveToDisk(settings: AppSettings): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(settings, null, 2), 'utf8');
    renameSync(tmpPath, this.filePath);
  }

  get(): AppSettings {
    return this.cache;
  }

  update(patch: AppSettingsPatch): AppSettings {
    const validatedPatch = AppSettingsPatchSchema.parse(patch);
    const merged = AppSettingsSchema.parse({
      ...this.cache,
      ...validatedPatch,
      llm: {
        ...this.cache.llm,
        ...(validatedPatch.llm ?? {}),
      },
      audio: {
        ...this.cache.audio,
        ...(validatedPatch.audio ?? {}),
      },
      typing: {
        ...this.cache.typing,
        ...(validatedPatch.typing ?? {}),
      },
    });
    if (!merged.deliveryDir) {
      merged.deliveryDir = this.defaultDeliveryDir;
    }
    this.cache = merged;
    this.saveToDisk(merged);
    return this.cache;
  }
}
