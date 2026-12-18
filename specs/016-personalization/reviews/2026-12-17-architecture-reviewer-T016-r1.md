# architecture-reviewer: 016 T016 (ADR-0015 axe-core, /profiles screen, ProfileService additions), round 1

Date: 2026-12-17. Reviewer: architecture-reviewer (read-only; report saved to the ledger by the implementing session).
Verdict (copied): **CHANGES REQUESTED** (1 MAJOR).

Dependency direction is correct: every import points inward, and the screen reads the virtual content module the same way other screens do. `pnpm depcruise` could not run (#7), so the layering was checked by hand.

## Findings
| # | Severity | Location | Finding | Direction |
|---|---|---|---|---|
| 1 | MAJOR | `exportFormat.ts` `BUILT_IN_PACK_IDS`; `ProfileService.ts`; `ProfilesScreen.tsx` | The built-in pack ids are defined twice. The service quietly falls back to a hardcoded domain list when a caller leaves them out. They are configuration, passed on every call from a screen, rather than injected at the composition root. | A required `ProfileServiceDeps.builtInPackIds`, supplied once in main.tsx; remove it from `ImportOptions` and from the cache key; make the `parseProfileFile` argument required. |
| 2 | MINOR | `ProfilesScreen.tsx` `MAX_FILE_BYTES` | The FR-004 size limit is defined only in the UI. | Export it from the domain next to `V2_CAPS`. |
| 3 | MINOR | `ProfilesScreen.tsx` settings checkbox rule | The UI repeats the rule for when "Apply settings" applies. | The preview returns `settingsChoice`. |
| 4 | INFO | `resolveMode`, apply | Sound. Gap: the profile is erased between preview and apply in restore mode. | Add a test or a guard. |
| 5 | MINOR | ADR-0015 | The vitest-axe claim has no evidence; the licence isn't judged. | Give a date fact; add a licence line. |
| 6 | MINOR | ADR-0007, 001 plan, 016 plan, T016 | These still say jest-axe. | Change the 016 plan and T016 now; ADR-0007 note and 001 plan after approval. |
| 7 | MINOR (existing) | `pnpm depcruise` | The binary isn't installed. | Handle as a separate dependency change. |

## Implementing session response
- **#1, #2, #3, #4:** applied test-first in round 2.
- **#5:** applied. ADR-0015 now cites the vitest-axe registry facts (0.1.0, 2025-01-22) and judges MPL-2.0.
- **#6:** the 016 plan and T016 text were changed now. ADR-0007 and the 001 plan wait for owner approval of ADR-0015; the ADR says so.
- **#7:** deferred. This was already known before T016, and the depcruise install is a separate dependency change.

**Owner sign-off:** ____________________
