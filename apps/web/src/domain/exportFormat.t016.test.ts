/**
 * T016 round 2 [FR-004]: the import size limit is one exported constant (50 MB, 001 FR-043), and the
 * second argument of parseProfileFile (the built-in pack ids) is required.
 */
import { describe, expect, it } from 'vitest';
import { MAX_IMPORT_BYTES, parseProfileFile } from './exportFormat';

describe('[T016][FR-004] MAX_IMPORT_BYTES', () => {
  it('is 50 MiB', () => {
    expect(MAX_IMPORT_BYTES).toBe(52428800);
  });

  it('parseProfileFile rejects text longer than it, with a plain reason', () => {
    const r = parseProfileFile(' '.repeat(MAX_IMPORT_BYTES + 1), ['general-theory']);
    expect(r.ok).toBe(false);
    expect((r as { reason: string }).reason.length).toBeGreaterThan(0);
  });
});
