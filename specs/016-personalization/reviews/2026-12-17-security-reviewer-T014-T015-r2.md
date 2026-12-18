# security-reviewer: 016 T014/T015 (profile export/import v2), round 2

Date: 2026-12-17. Reviewer: security-reviewer (read-only; report saved to the ledger by the implementing session).
Verdict: **APPROVE** (0 BLOCKER, 0 MAJOR, 4 MINOR, none gating). The reviewer ran no tests and no scanners (no dependency change).

## r1 items
- MAJOR 1 (`activeInstrumentId`): **resolved** (`crossCheck` rejects a non-null id not in the file; copy re-maps or nulls).
- MAJOR 2 (hashing cost): **resolved** (batched `hashAll`, preview/apply cache; measured figures honest and labelled
  not-a-benchmark). The ~1.5 s main-thread Zod parse remains as the deferred worker item (MINOR).

## New code paths
- `lastChecked` cache: safe (keyed by the full text, success only, future bound re-checked against a fresh clock on a hit,
  nothing device-dependent cached, no mutation of the shared data).
- Copy dropping tombstones and clearing references: correct (full id map first, dropped paths' steps dropped, dangling
  references and their `fieldUpdated` cleared, every HLC rewritten or a throw, hashes recomputed, dry run side-effect free).
- `applySettings`: correct, off by default, the same in preview and apply.
- Post-commit reload: correct (inside the queue, failure keeps `ok: true` with an honest message; meta rolled back only on a write throw).

## Findings
| # | Severity | Location | Finding | Fix direction |
|---|---|---|---|---|
| 1 | MINOR | `profileImport.ts` copy settings; `ProfileService.ts` `withSettings` | A deleted `profileSettings` record in the file is copied as-is in copy mode (inconsistent with "copy drops tombstones"); no default is added. No security impact. | Treat a deleted settings record as absent in copy; test it. |
| 2 | MINOR | `ProfileService.ts` `lastChecked` | Up to 50 MB of text and parsed data kept until the next different file. | Clear after apply; offer a cancel hook. |
| 3 | MINOR | `ProfileService.ts` post-commit reload | If the reload fails, the stale view could later overwrite imported records by id. | Block saves for that profile until reload, or close it. |
| 4 | MINOR | `exportFormat.ts` `crossCheck` | Settings references to tombstoned gear, instruments or paths pass (existence only); restore keeps a pointer to a hidden record. 001 convention; can't cross profiles. | Optionally reject or clear; document if kept. |

## Deferrals (reviewer's view)
Acceptable as MINOR: worker parse (keep on T016/T035), cross-tab race (keep the T037 backlog item open), 24 h HLC bound
(OWNER-DECISION), duplicate `packId` (T032), `BUILT_IN_PACK_IDS` (T016 must pass the real ids), completion un-delete,
privacy #1/#2.

**Owner sign-off:** ____________________
