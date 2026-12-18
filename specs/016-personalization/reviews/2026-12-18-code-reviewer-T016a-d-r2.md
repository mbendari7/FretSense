# code-reviewer: 016 T016a–T016d, round 2

Date: 2026-12-18. Reviewer: code-reviewer (read-only; report saved to the ledger by the implementing session).
Verdict (copied): **APPROVE**. The reviewer read the fix code and ran no tests this round. The main session's results:
- web 3,624/3,624;
- theory 1,263/1,263;
- tsc clean;
- build OK.

## r1 items
All six are resolved:

- **#1 picker focus:** a ref, plus an effect that runs on every render, so a late mount still gets focus. It's covered by guard tests only: test-writer couldn't force a strictly late mount from the service side.
- **#2:** the Layout "Profiles" fallback link.
- **#3:** `restoreInQueue` with rollback on any throw. Remaining edge: a throw in `reopenProfile` after the write would roll back meta although the records are written. This path is unrealistic.
- **#4:** focusSwitch is a ref, set only when the reload shows the row.
- **#5:** the copy label is derived from the landed preview.
- **#6:** settings are reset in modes without the choice; apply still checks `settingsChoice`.

There are no open findings above LOW.

**Owner sign-off:** ____________________
