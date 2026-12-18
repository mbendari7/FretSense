/**
 * T016d (red) [FR-001, FR-018]: the /profiles screen has real styles (loop D defect: it was unstyled).
 * Reads src/ui/styles.css through the css-parse helper.
 */
import { describe, expect, it } from 'vitest';
import { lastDecl, rulesFor } from '../__tests__/css-parse';

describe('[T016d] styles.css covers the profiles screen', () => {
  it.each(['.profile-list', '.profile-add', '.profile-rename', '.profile-name', '.counts'])('has a rule for %s', (sel) => {
    expect(rulesFor(sel).length, `${sel} in styles.css`).toBeGreaterThan(0);
  });

  it('.profile-list is a plain list (list-style: none)', () => {
    expect(lastDecl('.profile-list', 'list-style')).toMatch(/^none/);
  });

  it('the radio-based .import-mode rules are gone (no mode radios any more)', () => {
    expect(rulesFor('.import-mode')).toHaveLength(0);
  });
});
