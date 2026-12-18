# security-reviewer: 016 T016c (import preview redesign), round 1

Date: 2026-12-18. Reviewer: security-reviewer (read-only; report saved to the ledger by the implementing session).
Verdict (copied): **APPROVE** (2 LOW).

The reviewer did a static read and ran no scanners (no dependency change). Confirmed:
- full validation runs before every preview, including after a toggle;
- `displayName` is rendered as React text only, and is bounded and sanitised by `safeName`;
- apply uses `preview.mode`;
- the request counters hold;
- `applySettings && settingsChoice`;
- errors show in the card;
- the cache is discarded on close, apply, failure and unmount.

## Findings
| # | Severity | Location | Finding | Direction |
|---|---|---|---|---|
| 1 | LOW | `onFile` | A refused pick leaves the previous text and cache until close or unmount (nil exposure, because the dialog is modal). | Optional: discard on refusal. |
| 2 | LOW | `loadPreview` failure | `asCopy` stays set after a failed toggle; the next pick resets it. | None. |

## Implementing session response
- #1: applied test-first in round 2.
- #2: covered by code-reviewer LOW #5 (`asCopy` set only when the preview lands).

**Owner sign-off:** ____________________
