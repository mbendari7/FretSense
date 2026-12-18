# privacy-auditor: 016 T016 (/profiles screen), round 1

Date: 2026-12-17. Reviewer: privacy-auditor (read-only; report saved to the ledger by the implementing session).
Verdict (copied): **PASS WITH NOTES** (0 BLOCKER, 0 MAJOR, 4 MINOR). The reviewer ran no tests.

Checked:
- No network: no fetch, XHR, beacon or telemetry. Export is a local Blob download.
- The export dialog says the file is unencrypted, gives shared-device advice and lists what the file holds.
- The "not a lock" note is honest.
- The erase wording ("files you exported are not removed") is accurate.

## Findings
| # | Severity | Location | Finding | Direction |
|---|---|---|---|---|
| 1 | MINOR | `fileName()`, export dialog | The profile name (slugified) is in the file name, which can show up in Downloads, history and share sheets. Acceptable, but the user isn't told. | Say "The file name includes the profile name." |
| 2 | MINOR | service `lastChecked`, `closePreview` | Cancel leaves up to 50 MB of file text cached in the service (in memory only). | A service call to discard the cache on close; test it. |
| 3 | MINOR | export `download()` | The anchor is never attached to the DOM; the revoke runs on a fixed 10 s timer. | Optional: attach and remove the anchor; assert the revoke. |
| 4 | MINOR | `builtInPackIds` | Not a privacy flow; flagged for the architecture and security reviewers. | None. |

## Implementing session response
- #1, #2 and #3: applied test-first in round 2.
- #4: handled by architecture MAJOR #1 (the ids are injected at the composition root).

**Owner sign-off:** ____________________
