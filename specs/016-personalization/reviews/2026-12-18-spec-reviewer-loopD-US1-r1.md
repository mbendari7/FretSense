# spec-reviewer: 016 loop D spec edits (FR-002a, FR-003 Restore, US1 scenario 3, Clarifications 2026-12-18), round 1

Date: 2026-12-18. Reviewer: spec-reviewer (read-only; scoped read; report saved to the ledger by the implementing session).
Verdict (copied): **APPROVE** (0 BLOCKER, 0 MAJOR, 6 MINOR).

Consistency checks all passed:
- R3 `deletedBy`;
- FR-019 and FR-020;
- the 2026-12-17 import session;
- FR-004 mode derivation;
- traceability from every new or changed FR to a task.

## Findings
| # | Severity | Location | Finding |
|---|---|---|---|
| 1 | MINOR | FR-002a | Renaming the active profile is missing from the update triggers. |
| 2 | MINOR | FR-003 | It doesn't say what Restore does to `deletedBy`. |
| 3 | MINOR | Clarifications, result message | "Largest change" isn't testable. |
| 4 | MINOR | Clarifications, preview | `exportedAt` is an HLC; the display format isn't given. |
| 5 | MINOR | Clarifications, import mode | No way back from copy; create mode has no settings help text. |
| 6 | MINOR | T016a, T017a | T016a doesn't say test-first; T017a has no FR tags. |

## Applied (2026-12-18)
All six, as the reviewer worded them:
- **FR-002a:** the triggers now include a rename of the active profile.
- **FR-003:** Restore clears `deleted` and `deletedBy`.
- **Result message:** an exact rule, giving the two highest "added" kinds, with ties broken by the preview's kind order.
- **Export date:** the HLC's physical time, shown as a local date only.
- **Import mode:** "Back to <Restore|Add> <name>" in the copy view; create mode shows no toggle.
- **Tasks:** T016a now says test-first, and T017a carries FR tags.

**Owner sign-off:** ____________________
