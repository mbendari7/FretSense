# code-reviewer: 016 T016 (/profiles screen), round 1

Date: 2026-12-17. Reviewer: code-reviewer (read-only; report saved to the ledger by the implementing session).
Verdict (copied): **CHANGES REQUESTED** (no BLOCKER). The reviewer ran the T016 screen and service tests: 78/78 pass.

## Findings
| # | Severity | Location | Finding | Suggested direction |
|---|---|---|---|---|
| 1 | MAJOR | `ProfilesScreen.tsx` rename and switch (FR-048) | Focus drops to `body` after rename Save, Cancel or Escape, and after Switch (the clicked button unmounts). | Return focus to the row's Rename button; after a switch, focus the status message or the h1; test it. |
| 2 | MINOR | `closePreview` and service `lastChecked` | Cancel leaves the full file text cached in the service, so the comment "closing drops the file text" is false. | A service call to discard the cache, used on close and unmount; test it. |
| 3 | MINOR | `reload()` | No sequence guard, so a stale list can land last; a repository rejection is unhandled. | A request counter and a catch. |
| 4 | MINOR | `AddForm` | If create succeeds but switch fails, the new profile is missing from the list and the name is cleared. | Reload and keep the name. |
| 5 | MINOR | delete and erase dialogs | A rejection leaves `busy` set, so the dialog can't be closed. | try/finally. |
| 6 | MINOR | row buttons (WCAG 2.5.3) | The accessible names "Export Bo…" and "Delete Bo…" don't start with the visible text. | "Export… Bo", "Delete… Bo". |
| 7 | MINOR | 390 px test | It only checks inline widths in jsdom. | Name it honestly; user-tester or Playwright checks real layout. |
| 8 | MINOR | tasks.md T016, ADR-0015 | The task says jest-axe; the code uses axe-core. | Update the task text. |
| 9 | MINOR | import tests | No re-preview race test. | A deferred-preview test. |

## Implementing session response
- **Applied, test-first in round 2:** #1–#7 and #9.
- **Applied (docs):** #8. The T016 text and the 016 plan now say axe-core via `ui/__tests__/axe.ts` (ADR-0015, Proposed).

**Owner sign-off:** ____________________
