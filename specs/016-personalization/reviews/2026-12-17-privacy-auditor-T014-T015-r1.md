# privacy-auditor: 016 T014 (export v2) + T015 (import v2), round 1

Date: 2026-12-17. Reviewer: privacy-auditor (read-only; report saved to the ledger by the implementing session).
Verdict: **PASS with MINOR findings** (0 BLOCKER, 0 MAJOR). Code and spec reviewed; no tests run by the reviewer.

## Checks

1. **Export is an allow-list: holds at the top level.** `buildProfileExportV2` (`apps/web/src/domain/exportFormat.ts`)
   takes a `ProfileExportInput` with no meta, device id or writer-id map. `pick()` copies only the record schema's field names
   (gear: per-kind list). `exportProfile` loads one profile through `repo.loadProfile(id)`. Tombstones included per contract.
   There's no media data and no network or storage sink.
2. **Copy mode leaves no file id or writer id: holds.** Per-store id maps; every reference re-pointed (unmappable ones are dropped
   along with their `fieldUpdated` stamp); every HLC rewritten to the new writer; `payloadHash` recomputed after re-keying;
   a new profile id and writer id.
3. **Failed imports change neither meta nor stores: holds.** The preview never sets meta; apply restores `before` on refusal or
   throw; all file checks run before `session.commit`; a single `repo.write(ops, meta)` call.
4. **THREAT-MODEL.md lines for T036:**
   - **Asset (line 20):** list the v2 contents (gear names, notes, camera placement, channel labels, onboarding answers,
     paths, path steps, user packs, attempts with prompts). It holds no audio, video, landmarks or device ids, and is
     unencrypted. It's a local Blob download with no network flow.
   - **Writer ids (line 21):** restore and create files carry the profile writer id inside every HLC; copy import
     rewrites them all; the meta writer-id map is never exported.
   - **T13/T14:** the v2 caps, rejection of `schemaVersion` > 2, one owner, references that resolve, and the foreign-id
     clash check (FR-020). Copy mode is the safe path.
   - **T12:** the export UI must say the file is unencrypted and list its contents (pending, T016).

## Findings

| # | Severity | Location | Problem | Required control |
|---|---|---|---|---|
| 1 | MINOR | `exportFormat.ts` `pick` / `buildProfileExportV2` | The allow-list covers top-level keys only; nested objects (instrument profile, prompt, display/explorer/fieldUpdated, sections, channels, stages) are copied whole. | Validate the built file with the strict `exportSchemaV2` in `exportProfile` and fail on mismatch; add a nested-extra-key test. |
| 2 | MINOR | `ProfileService.ts` `exportProfile` | `session.stamp(id)` advances the in-memory HLC, so the call isn't strictly read-only as the comment says. | Confirm it doesn't persist, or fix the comment. |
| 3 | MINOR | `profileImport.ts` `w()` | The old HLC is returned unchanged when it can't be parsed (unreachable today). | Throw instead; add a copy test scanning the whole output for the file's writer ids. |
| 4 | MINOR | `ProfileService.ts` `applyImport` | If the write succeeds and a later step throws, the user is told "Nothing was changed". | Keep post-write steps out of the failure message path. |

## Applied / Deferred (implementing session, 2026-12-17, after r1 of all three T014/T015 gates)

**Spec first:** spec.md Clarifications "Session 2026-12-17" (provisional, product-owner default under the standing
approval) and contracts/profile-export-v2.md updated: settings follow 001 "Apply settings from this file" (off by default)
in restore and copy; copy drops tombstones; a deleted profile record is rejected in every mode; `activeInstrumentId` and
`activePackId` (live pack) must resolve. Tests written first by test-writer for every item below.

**Applied**
- code-reviewer #1 (MAJOR): `applySettings` option on previewImport/applyImport; `restoreSettings(..., applyFields)`.
- code-reviewer #2 (MAJOR), #3; privacy #4; security #3: the post-commit reopen/reload runs inside the queue in its own try;
  a reload failure keeps `ok: true` and sets "The file was imported, but … couldn’t be reloaded".
- security MAJOR 1: `activeInstrumentId` must name an instrument in the file (crossCheck).
- security MAJOR 2: attempt hashing batched (2,000 concurrent per batch, event loop yields between batches); the last
  checked file is cached so preview + apply parse and hash once. Measured (one-off, Node, owner's laptop; not a benchmark):
  at the 50 MB cap a file holds ~62,000 attempts (772 B each), parse ≈ 1.5 s, hash ≈ 5.0 s. The 200,000 cap is not reachable under 50 MB.
- code-reviewer #4 / security #9: a file whose `localProfile.deleted` is true is rejected.
- code-reviewer #5: copy drops tombstones and the steps of a dropped path; dangling references cleared.
- code-reviewer #7: tombstone over tombstone counts as unchanged.
- code-reviewer #10, privacy #3: `must()` and a throwing HLC rewrite in `copyProfileFile`.
- security #6 (partial): `activePackId` must name a LIVE pack.
- security #7: `safeReason` never splits a surrogate pair.

**Deferred**
- privacy #1 (strict validation of the built export): stored v0.1 attempts that can't be migrated are kept as stored
  (001 data-model §3.1 gap), so a strict check could block a user's export. Needs a product decision; revisit with T016.
- privacy #2 / code-reviewer #9: `exportProfile` advances the in-memory HLC only (no write); the interface comment stays
  "read-only" for the repository. Contract line on refusing deleted profiles is now in the contract.
- security #2 remainder (Web Worker parse): the Zod parse of a 50 MB file (~1.5 s) still runs on the main thread. Move to
  a worker in T016 if the user-tester or perf-auditor flags it; the SC-004 harness (T035) should cover import.
- security #4 (cross-tab race between the clash check and the write; memory repository not atomic): needs a repository API
  change (clash check inside the write transaction). Backlog for T016/T037.
- security #5 (24 h HLC bound is wide): **OWNER-DECISION**; 24 h is the 001 rule.
- security #6 remainder (duplicate `packId` in one file): resolved by R7 in PackService (T032).
- code-reviewer #6 (completion un-delete not re-stamped): 001 behaviour; note for R3.
- code-reviewer #8 (`BUILT_IN_PACK_IDS`): the application layer can't read compiled content (UI-only virtual module);
  T016 passes the real ids through `parseProfileFile`'s parameter.
- code-reviewer #11, #12 (LOW): left as is.

**Owner sign-off:** ____________________
