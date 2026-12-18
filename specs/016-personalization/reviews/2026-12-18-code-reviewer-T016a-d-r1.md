# code-reviewer: 016 T016a–T016d (loop D fixes on /profiles), round 1

Date: 2026-12-18. Reviewer: code-reviewer (read-only; report saved to the ledger by the implementing session).
Verdict (copied): **CHANGES REQUESTED** (no CRITICAL or HIGH; 2 MEDIUM, 4 LOW). The reviewer ran the web suite: 3,612/3,612.

The reviewer uses CRITICAL/HIGH/MEDIUM/LOW. MEDIUM is treated as MAJOR for the gate, so the fixes go test-first in round 2.

## Findings
| # | Severity | Location | Finding |
|---|---|---|---|
| 1 | MEDIUM | `ProfilesScreen.tsx` picker focus | Focus runs before the picker mounts; if it mounts late, focus is skipped (US1 scenario 1, FR-048). |
| 2 | MEDIUM | `Layout.tsx` | With no profile loaded, nothing in the top bar leads to `/profiles`. |
| 3 | LOW | `ProfileService.restore` | The writer id is set before reads that can throw, outside the rollback. |
| 4 | LOW | `restore()` in the screen | `focusSwitch` lingers if the row never mounts. |
| 5 | LOW | Copy toggle | The label flips before the preview lands. |
| 6 | LOW | `applySettings && settingsChoice` | Correct, but no test for copy → settings on → back to create. |
| 7 | LOW | `resultMessage` | Matches the Clarification; no action. |

## Implementing session response
- #1–#6: red tests requested from test-writer (round 2), then the fixes.
- #7: no change.

**Owner sign-off:** ____________________
