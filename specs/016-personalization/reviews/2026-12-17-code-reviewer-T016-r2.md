# code-reviewer: 016 T016 (/profiles screen), round 2

Date: 2026-12-17. Reviewer: code-reviewer (read-only; report saved to the ledger by the implementing session).
Verdict (copied): **APPROVE** (one MINOR to fix when convenient). The reviewer ran 4 T016 test files: 116/116 pass.

## r1 items
#1–#9 all resolved and checked in the code:
- focus is returned after rename, switch and add;
- `discardImportCache` is called on close, on a failed preview and on unmount;
- the reload guard;
- add-then-switch failure;
- try/finally around delete, erase and export;
- accessible names;
- the 390 px test name;
- axe-core named in the task and plan;
- race tests.
The pack ids are injected; the NUL byte is gone; the security and privacy items are applied.

## Findings
| # | Severity | Location | Finding | Suggested direction |
|---|---|---|---|---|
| 1 | MINOR | `ProfilesScreen.tsx` `apply` | A failed `applyImport` doesn't call `discardImportCache()`, so the service keeps the file until the next import, delete, erase or unmount. | Discard after apply in both branches; one test. |
| 2 | MINOR | `ProfilesScreen.tsx` `onFile` | An oversize pick returns before bumping the request counter, so an earlier preview still loading can land. Effectively unreachable (the dialog is modal). | Optional. |

## Implementing session response
- **#1: applied test-first** (one red test, then the fix). See the round-2 status below.
- **#2: applied with #1** (the counter is bumped before the size check), at no extra cost.

**Owner sign-off:** ____________________
