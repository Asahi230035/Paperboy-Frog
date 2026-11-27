import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { SecretPayloadSchema, type SecretPayload, type SecretStatus } from '@shared/types';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
  getSelectedStorageBackend?: () => string;
}

const EncryptedDiskPayloadSchema = z.object({
  version: z.literal(1),
  updatedAt: z.string(),
  fields: z.object({
    llmApiKey: z.string().optional(),
    searchApiKey: z.string().optional(),
  }),
});

type EncryptedDiskPayload = z.infer<typeof EncryptedDiskPayloadSchema>;

export interface DecryptedSecrets {
  llmApiKey: string | null;
  searchApiKey: string | null;
}

/**
 * Encrypts API keys via OS-native keychain/DPAPI (Electron safeStorage).
 * Plaintext secrets are never written to disk or logged.
 */
export class SecretStore {
  private readonly filePath: string;
  private readonly storage: SafeStorageLike;

  constructor(filePath: string, storage: SafeStorageLike) {
    this.filePath = filePath;
    this.storage = storage;
  }

  private getStorageBackendName(): string {
    if (typeof this.storage.getSelectedStorageBackend === 'function') {
      try {
        return this.storage.getSelectedStorageBackend();
      } catch {
        return 'unknown';
      }
    }
    return process.platform === 'darwin'
      ? 'keychain'
      : process.platform === 'win32'
        ? 'dpapi'
        : 'os-keyring';
  }

  private readEncryptedRecord(): EncryptedDiskPayload {
    if (!existsSync(this.filePath)) {
      return {
        version: 1,
        updatedAt: new Date(0).toISOString(),
        fields: {},
      };
    }

    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = EncryptedDiskPayloadSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        return {
          version: 1,
          updatedAt: new Date(0).toISOString(),
          fields: {},
        };
      }
      return parsed.data;
    } catch {
      return {
        version: 1,
        updatedAt: new Date(0).toISOString(),
        fields: {},
      };
    }
  }

  private writeEncryptedRecord(record: EncryptedDiskPayload): void {
    const dir = dirname(this.filePath);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
    renameSync(tmpPath, this.filePath);
  }

  getStatus(): SecretStatus {
    const record = this.readEncryptedRecord();
    return {
      hasLlmApiKey: Boolean(record.fields.llmApiKey),
      hasSearchApiKey: Boolean(record.fields.searchApiKey),
      encryptionAvailable: this.storage.isEncryptionAvailable(),
      storageBackend: this.getStorageBackendName(),
    };
  }

  setSecrets(input: SecretPayload): SecretStatus {
    const parsed = SecretPayloadSchema.parse(input);
    if (!this.storage.isEncryptionAvailable()) {
      throw new Error(
        'System credential encryption (safeStorage) is unavailable; refusing to persist API keys in plaintext.',
      );
    }

    const current = this.readEncryptedRecord();
    const nextFields = { ...current.fields };

    if (parsed.llmApiKey !== undefined) {
      const trimmed = parsed.llmApiKey.trim();
      if (trimmed.length === 0) {
        delete nextFields.llmApiKey;
      } else {
        nextFields.llmApiKey = this.storage.encryptString(trimmed).toString('base64');
      }
    }

    if (parsed.searchApiKey !== undefined) {
      const trimmed = parsed.searchApiKey.trim();
      if (trimmed.length === 0) {
        delete nextFields.searchApiKey;
      } else {
        nextFields.searchApiKey = this.storage.encryptString(trimmed).toString('base64');
      }
    }

    this.writeEncryptedRecord({
      version: 1,
      updatedAt: new Date().toISOString(),
      fields: nextFields,
    });

    return this.getStatus();
  }

  getDecryptedSecrets(): DecryptedSecrets {
    if (!this.storage.isEncryptionAvailable()) {
      return { llmApiKey: null, searchApiKey: null };
    }

    const record = this.readEncryptedRecord();
    const decryptField = (encoded?: string): string | null => {
      if (!encoded) return null;
      try {
        return this.storage.decryptString(Buffer.from(encoded, 'base64'));
      } catch {
        return null;
      }
    };

    return {
      llmApiKey: decryptField(record.fields.llmApiKey),
      searchApiKey: decryptField(record.fields.searchApiKey),
    };
  }

  clearSecrets(): SecretStatus {
    if (existsSync(this.filePath)) {
      rmSync(this.filePath, { force: true });
    }
    return this.getStatus();
  }
}
