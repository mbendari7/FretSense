# privacy-auditor: 016 T016b (in-app Restore) with the T016a/T016d copy changes, round 1

Date: 2026-12-18. Reviewer: privacy-auditor (read-only; report saved to the ledger by the implementing session).
Verdict (copied): **PASS WITH NOTES** (2 LOW, 3 INFO). The reviewer ran no tests.

## Findings
| # | Severity | Location | Finding | Direction |
|---|---|---|---|---|
| 1 | LOW | `ProfilesScreen.tsx` "Deleted profiles" note | "Restore brings one back with everything in it" over-promises: records the user deleted stay deleted (R3). | Reword it. |
| 2 | LOW | `ProfileService.restore` | Confirm a test covers a user-deleted record staying hidden. | Test evidence. |
| 3 | INFO | erase | An erased profile can't be restored (purged, no tombstone). | None. |
| 4 | INFO | Layout top bar | The user's own profile name, on their own device, is not sent anywhere; this is a benefit on a shared device. | An optional "hide name" setting only if the owner wants one. |
| 5 | INFO | Export message | Honest wording. | None. |

No network, storage, camera or mic paths were added. A threat-model update is not needed.

## Implementing session response
- **#1:** reworded test-first in round 2 to "Restore brings it back as it was when you deleted it. Records you deleted yourself stay deleted."
- **#2:** already covered by `ProfileService.t016b.test.ts` ("records the user deleted first stay deleted, `updated` unchanged", both kinds).

**Owner sign-off:** ____________________
