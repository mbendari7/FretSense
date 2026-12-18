# security-reviewer r1: 016 T014 (export v2) and T015 (import v2), 2026-12-17

**Verdict:** CHANGES REQUESTED (0 BLOCKER, 2 MAJOR, 6 MINOR)

Scope: `apps/web/src/domain/exportFormat.ts` (v2 part), `apps/web/src/domain/profileImport.ts`,
`apps/web/src/application/ProfileService.ts` (exportProfile, previewImport, applyImport, checkFile, clashes, plan),
`apps/web/src/application/app.ts` wiring. Checked against ASVS V5 (input handling), `docs/THREAT-MODEL.md`,
contract `profile-export-v2.md`, data-model §3-§4, research R3 and R6. Static review only. I did not run the tests.
No scanner was run: no dependency, lockfile or workflow change is in this diff.

| # | Sev | Location | Category | Finding | Fix direction |
|---|-----|----------|----------|---------|---------------|
| 1 | MAJOR | exportFormat.ts:330-360 (crossCheck) | Reference integrity / IDOR | `profileSettings.activeInstrumentId` is never checked against `d.instruments`. `activePathId`, the three gear defaults and `activePackId` are checked, and so are attempts and onboarding. In create and restore mode a file can name an instrument id that is not in the file. It can be another profile's instrument id on this device. `clashes()` does not catch it, because the id is only a reference. In restore mode, `restoreSettings` merges the value in by LWW. Copy mode is safe (`?? null`). If any loader resolves instruments by global id, this is a cross-profile read. At best it is a dangling default. | Add `s.activeInstrumentId === null \|\| instrumentIds.has(...)` to `crossCheck`. Add a test with a foreign id and an absent id. |
| 2 | MAJOR | ProfileService.ts:451-458 (checkFile), 485-491 (copy rehash), 430-433 | DoS (200k attempts) | The SHA-256 loop is `await` per attempt, sequential, on the main thread, with no yield, progress or abort. Zod validation of 200k attempts and `JSON.parse` of up to 50 MB run on the same thread. `previewImport` and `applyImport` each re-parse and re-hash. Copy mode hashes all attempts a third time. At the cap, one Import click can freeze the UI for many seconds. Zod also collects every issue, so a file whose 200k attempts are all invalid allocates 200k issue objects before `issues[0]` is read. The 50,000-path-item cap is fine: crossCheck, `byId` and the loops are O(n). The `lc.some` loop is bounded at 1000 x 1000. | Cache the checked result between preview and apply, keyed by the text hash. Hash in batches with `Promise.all` and a yield, or move the work to a worker. Check `safeParse` issue count lazily if the Zod version allows. Measure 200k and record the figure in the plan's perf notes. |
| 3 | MINOR | ProfileService.ts:422-430 | Atomicity / honest messaging | The write is one `repo.write(ops, meta)` and one IDB transaction. That is correct, and the in-memory meta is rolled back on a plan failure or a write throw. But `reopenProfile` and `listProfiles` run after the write, outside the inner try. If either throws, the outer catch says "Nothing was changed" although the data is committed. | Wrap only the write in the "nothing changed" path. After commit, return ok and let the reload fail separately. |
| 4 | MINOR | infrastructure/idb.ts:130-136 vs 117-121; ProfileService.ts:463-473 | TOCTOU | `findForeignIds` runs in its own read tx, outside the write tx. `session.commit` serialises this tab, but a second tab can create a clashing record between check and write. `put` then overwrites it silently. Low likelihood on a single-user local app. | Accept and note, or re-check in the write tx. `memoryRepository.write` (idb.ts:158) is not atomic if `structuredClone` throws mid-loop. It is only the fallback store, but clone first, then set. |
| 5 | MINOR | ProfileService.ts:406; ProfileService.ts:442-445 | HLC bounds | Only an upper bound is enforced (now + 24 h, from `FUTURE_BOUND_MS`). A file whose HLCs all sit at now + 23 h moves the device HLC 24 h ahead. Every later local stamp, and every imported record, then beats other-device edits under LWW for a day. R5 accepts the 24 h bound for sync. For a user-supplied file I recommend a tighter import bound, such as 5 min, or having the owner confirm 24 h. The `?? m.hlc` fallback in `hlcReceive` is safe, because checkFile has already rejected such values. | Owner decision: import-specific bound. Tag OWNER-DECISION if 24 h is intended. |
| 6 | MINOR | exportFormat.ts:329-360 | Natural keys | `packs.packId` is a natural key (data-model line 30: unique per profile). It is not checked for uniqueness in the file. Restore matches packs only by `id`, so a file pack with a `packId` that exists locally under another record id is added as a duplicate. `activePackId` is then ambiguous. R7 renames duplicates only at sync. Tombstoned packs also satisfy `activePackId` (line 357). | Reject duplicate `packId` within the file. In restore, reuse the local record by `packId`, as lessonCompletion does by `lessonId`. Require the active pack to be live. |
| 7 | MINOR | exportFormat.ts:136 (safeReason, used by `fail`) | Reasons echoed to the UI | All v2 reasons go through `fail()`, which strips control, bidi and zero-width characters and truncates to 240. Reasons are static text, a validated 60-character name (the `Instrument “name”` message at exportFormat.ts:322-323), or zod paths. `partialRecord` keys in `onboarding.fieldUpdated` can put an attacker key into the path text. That is covered by the strip. Nothing needs fixing except two details. `slice(0, 239)` can split a surrogate pair and leave a lone surrogate. The UI must render reasons as text, never as HTML (not in this diff). | Truncate by code point. Add a UI test that a reason renders as text. |
| 8 | MINOR | exportFormat.ts:322-323; ProfileService.ts:497, 502 | Echo and wording | The instrument name is echoed and is bounded and safe, which is fine. The "records clash with another profile" reasons do not name the other profile, so they leak nothing. No change needed beyond noting this. | None. |
| 9 | MINOR | profileImport.ts:62-112; ProfileService.ts:483-492 | Copy mode | Checked: all record ids come from the regenerated map. References are re-pointed (`pathId`, `instrumentId`, `instrumentIds`, `activeInstrumentId`, `activePathId`, the gear defaults). The owner is `profileId`. Every HLC (created, updated, stages, `fieldUpdated`, `answeredAt`) takes the new writer id. `exportedAt` is rewritten but never stored. `payloadHash` is recomputed for each attempt. No old id or old writer id survives, except that `deletedBy` is kept. `activePackId` and `packId` stay, which is correct because they are content keys. Two gaps. (a) A copy of a file whose `localProfile.deleted` is true writes a tombstoned profile that the user never sees. (b) There is no post-condition test that scans the output for the source ids or the source writer id. | Reject or undelete a tombstoned profile in copy mode. Add a test that no source id or writer-id string appears in the serialised copy. |

## Checked and clean

- **Hostile JSON.**
  - The size check comes first. `MAX_IMPORT_BYTES` is compared to `text.length`, which counts UTF-16 units and is only a floor on bytes. The `file.size` check at app.ts:312 covers real bytes. The T015 service has no file reader, so the T016 UI must check `file.size` before `.text()`.
  - The depth pre-scan runs before `JSON.parse`. Brackets must balance for the parse to succeed, so a negative-depth bypass fails at parse.
  - `hasPrototypeKeys` runs on the parsed value. `z.strictObject` is used everywhere.
  - Array caps are checked in `envelopeErrorV2` before any per-record work, and again by Zod.
  - Text fields use `safeText` or `safeName`. Instruments are re-validated and the `geometryId` is recomputed (exportFormat.ts:319-325).
  - Free-text ids (`qualityId` at most 64, attempt `geometryId` at most 200) are bounded but not `safeText`. This was accepted in 001 r2 N4 and is only a risk if rendered.
- **Id clash and IDOR.**
  - `clashes()` covers every store, including `localProfiles` and `profileSettings`.
  - Create mode rejects an existing profile id. Restore requires the profile to exist.
  - A completion record whose id belongs to another lesson is rejected (ProfileService.ts:528).
  - Every `localProfileId` must equal the profile id (crossCheck).
  - Copy mode draws fresh ids. Ids are checked per store, which is correct.
- **Export.** The field and store allow-lists come from the schemas. No device meta, device id or writer-id map is an input. Writer ids appear only inside HLCs, which is documented. It runs inside `session.commit`, so it is read-only after queued saves land.
- **Checksums.** Every non-migrated attempt is recomputed and compared. Migrated attempts check the original hash against the original payload, keyed by index, then get a new hash. A checksum is integrity only, not authenticity. A hostile file can carry matching hashes, so no security reliance should be placed on it.
- **Preview.** It writes nothing and draws no ids. The meta is not changed (`dry` path, placeholder stamps).
- **One transaction.** Apply builds all ops first and does one `repo.write` with the meta in one IDB readwrite transaction over all stores. A plan failure or a conflict returns before any write. See #3 and #4 for the edge cases.
- **`hlcsOf`.** It covers every HLC field in every store, so the bounds check and the copy rewrite are complete.

## Tests I'd want added with the fixes
1. Foreign or absent `activeInstrumentId` is rejected (#1).
2. Duplicate `packId` in a file is rejected (#6).
3. Copy output contains no source id or writer id (#9).
4. A throw in `reopenProfile` after write does not claim "nothing changed" (#3).
5. A 200k-attempt import has a recorded time and does not block (#2).

**Deferred:** none. **Owner sign-off:** ______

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
