# security-reviewer: 016 T016 (/profiles screen, axe-core dev dependency), round 1

Date: 2026-12-17. Reviewer: security-reviewer (read-only; report saved to the ledger by the implementing session).
Verdict (copied): **APPROVE** (0 BLOCKER, 0 MAJOR, 2 MINOR).

The reviewer ran `git diff`, a grep for axe imports and for innerHTML, and `pnpm audit --json`.

**axe-core 4.14.1:**
- Pinned exactly, dev only; +9 lockfile lines; no dependencies and no install scripts.
- Only `ui/__tests__/axe.ts` imports it.
- MPL-2.0 creates no obligation for unmodified dev-only use.
- No advisory. The only audit hit was minimatch under vite-plugin-pwa, which was already there.
- The implementing session confirmed that axe-core is not in the `pnpm build` output (2026-12-17).

**Import UI:**
- The 50 MB `File.size` check runs before any read. This resolves the T014/T015 note.
- Read errors are handled, and stale previews are dropped.
- Apply uses the resolved `preview.mode`.
- The file name is safe: only `[a-z0-9-]`, a prefix, 40 characters at most.

## Findings
| # | Severity | Location | Finding | Direction |
|---|---|---|---|---|
| 1 | MINOR | `onFile` | Two files picked quickly: the first, slower read can overwrite the second's text. | Guard with the request counter. |
| 2 | MINOR | service `lastChecked` | The cache keeps the file after a cancelled preview. | A service call to discard it. |

## Implementing session response
- #1 and #2: applied test-first in round 2.

**Owner sign-off:** ____________________
