/** [T015][FR-004][SC-006] safeReason never cuts a surrogate pair in half (security r1 MINOR 7). */
import { describe, expect, it } from 'vitest';
import { safeReason } from './exportFormat';

const LONE_HIGH = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/;
const LONE_LOW = /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('[T015][FR-004] safeReason truncation', () => {
  it.each([238, 239, 240, 241])('%i ASCII characters then emoji: bounded to 240 and no unpaired surrogate', (n) => {
    const r = safeReason(`${'a'.repeat(n)}😀😀`);
    expect(r.length).toBeLessThanOrEqual(240);
    expect(LONE_HIGH.test(r)).toBe(false);
    expect(LONE_LOW.test(r)).toBe(false);
  });

  it('a short reason with an emoji is returned whole', () => {
    expect(safeReason('Nice 😀 file')).toBe('Nice 😀 file');
  });
});
