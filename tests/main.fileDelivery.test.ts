import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildEditionFileName,
  countPdfPages,
  deliverPdfAtomically,
} from '../src/main/fileDelivery';
import { validateExtractedLinks } from '../src/main/pdfRenderer';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('File delivery & PDF QA helpers', () => {
  it('builds sanitized edition filenames', () => {
    expect(buildEditionFileName('2026-11-26', 12, '独立游戏与开源拾遗')).toBe(
      '2026-11-26_No.012_独立游戏与开源拾遗.pdf',
    );
    expect(buildEditionFileName('2026-11-26', 3, 'Foo:Bar/Baz?*  Test')).toBe(
      '2026-11-26_No.003_FooBarBaz_Test.pdf',
    );
  });

  it('delivers PDF atomically with zero leftover .tmp files and rejects empty buffers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paperboy-deliver-'));
    tempDirs.push(dir);

    expect(() => deliverPdfAtomically(dir, 'empty.pdf', Buffer.alloc(0))).toThrow(/empty/i);

    const samplePdf = Buffer.from(
      '%PDF-1.4\n1 0 obj << /Type /Pages >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n%%EOF',
    );
    const outPath = deliverPdfAtomically(dir, '2026-11-26_No.012_Test.pdf', samplePdf);

    expect(existsSync(outPath)).toBe(true);
    expect(readFileSync(outPath).equals(samplePdf)).toBe(true);
    expect(readdirSync(dir)).toEqual(['2026-11-26_No.012_Test.pdf']);
    expect(countPdfPages(samplePdf)).toBe(2);
  });

  it('validates extracted HTML links against http(s) and paperboyfrog://feedback whitelist', () => {
    const invalid = validateExtractedLinks([
      'https://github.com/paperboy-frog',
      'http://example.com',
      'paperboyfrog://feedback?edition=ed012&item=lead01&vote=up',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'paperboyfrog://exec?edition=1&item=2&vote=up',
    ]);

    expect(invalid).toEqual([
      'javascript:alert(1)',
      'file:///etc/passwd',
      'paperboyfrog://exec?edition=1&item=2&vote=up',
    ]);
  });
});
