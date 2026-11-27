import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SecretStore, type SafeStorageLike } from '../src/main/secretStore';

function createMockSafeStorage(available = true): SafeStorageLike {
  const prefix = Buffer.from('ENC_V1:');
  return {
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => 'mock-keychain',
    encryptString: (plainText: string) => {
      // Reversible XOR + prefix so ciphertext never contains plaintext substring
      const raw = Buffer.from(plainText, 'utf8');
      const masked = Buffer.alloc(raw.length);
      for (let i = 0; i < raw.length; i += 1) {
        masked[i] = (raw[i] ?? 0) ^ 0x5a;
      }
      return Buffer.concat([prefix, masked]);
    },
    decryptString: (encrypted: Buffer) => {
      if (!encrypted.subarray(0, prefix.length).equals(prefix)) {
        throw new Error('Invalid ciphertext');
      }
      const masked = encrypted.subarray(prefix.length);
      const raw = Buffer.alloc(masked.length);
      for (let i = 0; i < masked.length; i += 1) {
        raw[i] = (masked[i] ?? 0) ^ 0x5a;
      }
      return raw.toString('utf8');
    },
  };
}

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('SecretStore', () => {
  it('encrypts secrets on disk without plaintext leakage and restores across reloads', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paperboy-secret-'));
    tempDirs.push(dir);
    const filePath = join(dir, 'secrets.enc.json');
    const mockStorage = createMockSafeStorage(true);

    const store = new SecretStore(filePath, mockStorage);
    expect(store.getStatus().hasLlmApiKey).toBe(false);

    const apiKey = 'sk-paperboy-frog-super-secret-9999';
    const status = store.setSecrets({ llmApiKey: apiKey });
    expect(status).toEqual({
      hasLlmApiKey: true,
      hasSearchApiKey: false,
      encryptionAvailable: true,
      storageBackend: 'mock-keychain',
    });

    // Disk file must never contain plaintext API key
    const diskText = readFileSync(filePath, 'utf8');
    expect(diskText).not.toContain(apiKey);
    expect(diskText).not.toContain('paperboy-frog');

    // Reload with a brand-new SecretStore instance
    const reloaded = new SecretStore(filePath, mockStorage);
    expect(reloaded.getStatus().hasLlmApiKey).toBe(true);
    expect(reloaded.getDecryptedSecrets()).toEqual({
      llmApiKey: apiKey,
      searchApiKey: null,
    });

    // Clear removes stored secrets
    const cleared = reloaded.clearSecrets();
    expect(cleared.hasLlmApiKey).toBe(false);
    expect(reloaded.getDecryptedSecrets().llmApiKey).toBeNull();
  });

  it('refuses to persist secrets when OS encryption is unavailable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paperboy-secret-noenc-'));
    tempDirs.push(dir);
    const filePath = join(dir, 'secrets.enc.json');
    const store = new SecretStore(filePath, createMockSafeStorage(false));

    expect(() => store.setSecrets({ llmApiKey: 'sk-should-fail' })).toThrow(/unavailable/i);
    expect(store.getStatus().hasLlmApiKey).toBe(false);
  });
});
