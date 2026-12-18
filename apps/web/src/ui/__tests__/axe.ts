/**
 * Test-only accessibility helper (T016; docs/adr/0015, Proposed). Runs axe-core on a rendered subtree.
 * color-contrast is off: jsdom has no layout or computed colours (contrast is covered by contrast.t101-t106).
 */
import axe from 'axe-core';
import { expect } from 'vitest';

export async function expectNoAxeViolations(container: Element): Promise<void> {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  const lines = results.violations.map(
    (v) => `${v.id} (${v.impact ?? 'n/a'}): ${v.help}\n    ${v.nodes.map((n) => n.target.join(' ')).join('\n    ')}`,
  );
  expect(results.violations.length, `axe violations:\n${lines.join('\n')}`).toBe(0);
}
