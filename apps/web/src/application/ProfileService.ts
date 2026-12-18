import { payloadOf } from '../domain/canonicalJson';
import { buildProfileExportV2, hlcsOf, parseProfileFile, type ProfileExportV2 } from '../domain/exportFormat';
import { FUTURE_BOUND_MS, hlcReceive, parseHlc } from '../domain/hlc';
import { mergeAttempt, mergeCompletion, mergeInstrument, type MergeResult } from '../domain/merge';
import { migrateSettings } from '../domain/migrate';
import { restoreApply, type Mergeable } from '../domain/personal/pathMerge';
import { copyProfileFile, restoreOnboarding, restoreSettings } from '../domain/profileImport';
import { localProfileSchema, type AttemptRecord, type Common, type LocalProfileRecord } from '../domain/records';
import {
  RECORD_STORES, type Clock, type DeviceMeta, type Hasher, type IdGenerator, type ProfileData, type Repository, type StoreName, type WriteOp,
} from './ports';
import { DEFAULT_PROFILE_NAME, newProfile, newSettingsRecord } from './profileDefaults';
import type { Session } from './session';

/** Outcome of a user action: ok (with extras) or a plain-language reason (FR-001). */
export type Result<T = object> = ({ ok: true } & T) | { ok: false; reason: string };

export interface ProfileServiceDeps {
  readonly session: Session;
  readonly repo: Repository;
  readonly ids: IdGenerator;
  /** Attempt checksums on import (001 data-model §4, kept by 016 data-model §4). */
  readonly hasher: Hasher;
  /** The HLC future bound and receive rule on import (data-model §4 step 1). */
  readonly clock: Clock;
  /** Built-in pack ids from the compiled content, injected at the composition root (architecture T016 r1 #1). */
  readonly builtInPackIds: readonly string[];
  /** Runs on every profile load (the 001 v0.1 attempt migration), so there is one load path (R13). */
  readonly loadAttempts?: (stored: readonly AttemptRecord[]) => Promise<readonly AttemptRecord[]>;
}

export interface ProfileService {
  /** Startup (data-model lifecycle "Active profile"): loads meta, picks or creates the active profile. */
  start(): Promise<void>;
  /** Live profiles. */
  list(): Promise<LocalProfileRecord[]>;
  /** Tombstoned profiles, so "Erase permanently" can still reach them. */
  listDeleted(): Promise<LocalProfileRecord[]>;
  /** Adds a profile; does not switch to it (the UI switches explicitly). */
  create(name: string): Promise<Result<{ id: string }>>;
  rename(id: string, name: string): Promise<Result>;
  /** Waits for pending saves, then shows only that profile's data (FR-002). */
  switchTo(id: string): Promise<Result>;
  /** Hides the profile and all its live records (deletedBy 'profile') in one transaction (FR-003). */
  delete(id: string): Promise<Result<{ activeId: string }>>;
  /** Removes every record of the profile from every store and meta (FR-003, SC-009). */
  erase(id: string): Promise<Result<{ activeId: string }>>;
  /**
   * Un-deletes a deleted profile (FR-003, T016b): the profile record and every record the profile delete
   * hid (`deletedBy: 'profile'`), in one write with fresh stamps. Records the user deleted stay deleted (R3).
   * Does not switch profile.
   */
  restore(id: string): Promise<Result>;
  /** Profile export v2 (FR-004): read-only, after every queued save has landed. */
  exportProfile(id: string): Promise<Result<{ file: ProfileExportV2; text: string }>>;
  /** What an import would do, in counts by kind; writes nothing (FR-004, 001 FR-066a). */
  previewImport(text: string, mode: ImportMode, opts?: ImportOptions): Promise<Result<{ preview: ProfileImportPreview }>>;
  /** Imports a profile file in ONE repository transaction (FR-004, FR-020); any failure changes nothing. */
  applyImport(text: string, mode: ImportMode, opts?: ImportOptions): Promise<Result<{ profileId: string }>>;
  /** Drops the cached file (text and parsed data), e.g. when the user cancels a preview (T016 gates). */
  discardImportCache(): void;
}

/** data-model §3: restore (the profile is on this device), create (unknown id, file ids kept), copy (new ids). */
/** 'same' ("keep it as the same profile", T016) resolves to restore when the profile is on this device, else create. */
export type ImportMode = 'restore' | 'create' | 'copy' | 'same';
export type ResolvedImportMode = Exclude<ImportMode, 'same'>;
/** 001 FR-043 "Apply settings from this file", off by default (spec Clarifications 2026-12-17). */
export interface ImportOptions {
  readonly applySettings?: boolean;
}
export type ImportChange = 'added' | 'restored' | 'updated' | 'hidden' | 'unchanged';
/** Record kinds in plain words (contract "Preview counts"). */
export type ProfileImportKind =
  | 'profile' | 'settings' | 'instruments' | 'attempts' | 'lesson progress' | 'gear' | 'onboarding answers' | 'paths' | 'path steps' | 'packs';
export interface ProfileImportPreview {
  readonly mode: ResolvedImportMode;
  /** Whether the file carries settings ("Apply settings from this file" is shown only then). */
  readonly hasSettings: boolean;
  /** Whether "Apply settings from this file" is a real choice: the file has settings and the mode is restore or copy. */
  readonly settingsChoice: boolean;
  /** The file's own profile name and export time (wall ms of `exportedAt`), for the preview heading (T016c). */
  readonly profileName: string;
  readonly exportedAtMs: number;
  readonly counts: Record<ImportChange, number>;
  readonly byKind: Record<ImportChange, Record<ProfileImportKind, number>>;
}

const fail = (reason: string) => ({ ok: false, reason }) as const;
const nameSchema = localProfileSchema.shape.displayName;

/** NFC first (016 Clarifications: normalised, not rejected), then trim, then the record's name rules. */
function cleanName(raw: string): Result<{ name: string }> {
  const name = raw.normalize('NFC').trim();
  if (!name) return fail('Give the profile a name.');
  if (name.length > 60) return fail('Keep the name to 60 characters or fewer.');
  if (!nameSchema.safeParse(name).success) return fail('Use plain letters, numbers and punctuation in the name.');
  return { ok: true, name };
}

/** When a record was last updated, by time and counter only: the writer id says who, not when. */
const updatedAt = (p: LocalProfileRecord): [number, number] => {
  const h = parseHlc(p.updated);
  return h ? [h.wall, h.counter] : [0, 0];
};
/** Most recently updated live profile, ties broken by lowest id (data-model lifecycle). */
const pickActive = (live: readonly LocalProfileRecord[]): LocalProfileRecord | undefined =>
  [...live].sort((a, b) => {
    const [aw, ac] = updatedAt(a);
    const [bw, bc] = updatedAt(b);
    return bw - aw || bc - ac || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  })[0];

/** The records of one store in a loaded profile, as a list. */
function recordsOf(data: ProfileData, store: Exclude<StoreName, 'localProfiles'>): Common[] {
  const pick: Record<Exclude<StoreName, 'localProfiles'>, unknown> = {
    profileSettings: data.settings, instruments: data.instruments, attempts: data.attempts, lessonCompletion: data.completion,
    gear: data.gear, onboarding: data.onboarding, paths: data.paths, pathItems: data.pathItems, packs: data.packs,
  };
  const v = pick[store];
  return (Array.isArray(v) ? v : v ? [v] : []) as Common[];
}

/** Undoes one action's own change to meta, applied to the meta current at failure time. */
type Undo = (m: DeviceMeta) => DeviceMeta;
/** Removes a writer id this action added (a failed create leaves no ghost writer id). */
const dropWriter = (profileId: string): Undo => (m) => {
  const { [profileId]: _added, ...writerIds } = m.writerIds;
  return { ...m, writerIds };
};
/** Puts the active profile back, but only if it is still the one this action set. */
const undoActive = (setTo: string, prev: string | undefined): Undo => (m) =>
  m.activeLocalProfileId === setTo ? withActive(m, prev !== undefined && m.writerIds[prev] ? prev : undefined) : m;
const both = (a: Undo, b: Undo | undefined): Undo => (b ? (m) => b(a(m)) : a);

/** Meta without a key, so an optional field is absent rather than undefined. */
function withActive(m: DeviceMeta, id: string | undefined): DeviceMeta {
  const { activeLocalProfileId: _old, ...rest } = m;
  return id === undefined ? rest : { ...rest, activeLocalProfileId: id };
}

const KIND_OF: Record<StoreName, ProfileImportKind> = {
  localProfiles: 'profile', profileSettings: 'settings', instruments: 'instruments', attempts: 'attempts', lessonCompletion: 'lesson progress',
  gear: 'gear', onboarding: 'onboarding answers', paths: 'paths', pathItems: 'path steps', packs: 'packs',
};
/** Attempt checksums hashed concurrently per batch (security-reviewer T014-T015 r1 MAJOR 2). */
const HASH_BATCH = 2000;
const DRY_ID = '00000000-0000-4000-8000-000000000000';
const CHANGES: readonly ImportChange[] =['added', 'restored', 'updated', 'hidden', 'unchanged'];

/** Every record of a file as write ops, the profile record first (create and copy modes). */
function fileOps(d: ProfileExportV2): WriteOp[] {
  const ops: WriteOp[] = [{ store: 'localProfiles', record: d.localProfile }];
  if (d.profileSettings) ops.push({ store: 'profileSettings', record: d.profileSettings });
  for (const record of d.instruments) ops.push({ store: 'instruments', record });
  for (const record of d.attempts) ops.push({ store: 'attempts', record });
  for (const record of d.lessonCompletion) ops.push({ store: 'lessonCompletion', record });
  for (const record of d.gear) ops.push({ store: 'gear', record });
  for (const record of d.onboarding) ops.push({ store: 'onboarding', record });
  for (const record of d.paths) ops.push({ store: 'paths', record });
  for (const record of d.pathItems) ops.push({ store: 'pathItems', record });
  for (const record of d.packs) ops.push({ store: 'packs', record });
  return ops;
}

/** R3 restoreApply as a counted merge result (gear, paths, path items, packs, the profile record). */
/** A merge result that may also write without a visible change (a newer tombstone over a tombstone). */
type Counted<T> = MergeResult<T> | { kind: 'write'; record: T; change: 'unchanged' };

function viaRestore<T extends Mergeable>(local: T | undefined, incoming: T, stamp: () => string): Counted<T> {
  // FR-066a (6): an incoming tombstone with no local copy hides nothing: not written, not counted.
  if (!local) return incoming.deleted ? { kind: 'keep' } : { kind: 'write', record: incoming, change: 'added' };
  const r = restoreApply(local, incoming, stamp);
  // Both hidden: nothing the user can see changes (code-reviewer T014-T015 r1 #7).
  if (r === local) return { kind: 'keep' };
  if (local.deleted && r.deleted) return { kind: 'write', record: r, change: 'unchanged' };
  const change = local.deleted && !r.deleted ? 'restored' : !local.deleted && r.deleted ? 'hidden' : 'updated';
  return { kind: 'write', record: r, change };
}

interface ImportPlan { ops: WriteOp[]; tally: [ImportChange, ProfileImportKind][] }

/**
 * Local profiles (016 US1, T012/T013). Sits on the shared Session (R13), so every action is one
 * ordered commit and stamps stay monotonic across profiles.
 */
export function createProfileService({ session, repo, ids, hasher, clock, builtInPackIds, loadAttempts }: ProfileServiceDeps): ProfileService {
  const live = async () => (await repo.listProfiles()).filter((p) => !p.deleted);

  /**
   * The last file checked and its result: a preview followed by an apply of the same text parses and
   * hashes once (security r1 MAJOR 2). Only a successful check is kept; the device-dependent HLC bound
   * is re-checked on every call because the clock moves.
   */
  let lastChecked: { text: string; data: ProfileExportV2 } | undefined;

  /** Replaces the whole profile view at once, so no state ever mixes two profiles (SC-001). */
  async function loadInto(profile: LocalProfileRecord): Promise<void> {
    const data = await repo.loadProfile(profile.id);
    session.set({
      status: 'ready',
      durable: repo.durable,
      profile,
      settings: data?.settings ? migrateSettings(data.settings) : newSettingsRecord(session.common(profile.id)),
      instruments: data?.instruments ?? [],
      attempts: loadAttempts ? await loadAttempts(data?.attempts ?? []) : (data?.attempts ?? []),
      completion: data?.completion ?? [],
      error: undefined,
    });
  }

  /** Puts the writer ids and active profile back as they were (the HLC keeps moving forward). */
  function restore(before: DeviceMeta): void {
    session.setMeta(withActive({ ...session.getMeta(), writerIds: before.writerIds }, before.activeLocalProfileId));
  }

  /** FR-003 Restore, inside the queue: writer id if missing, one write of every profile-hidden record. */
  async function restoreInQueue(p: LocalProfileRecord, before: DeviceMeta): Promise<void> {
    const id = p.id;
    // A writer id for the stamps: delete keeps it, but an older device's tombstone may lack one.
    if (!before.writerIds[id]) session.setMeta({ ...session.getMeta(), writerIds: { ...session.getMeta().writerIds, [id]: ids.uuid() } });
    const data = await repo.loadProfile(id);
    const ops: WriteOp[] = [];
    const back = (store: StoreName, r: Common & { deletedBy?: unknown }) => {
      if (!r.deleted || r.deletedBy !== 'profile') return; // the user's own deletions stay (R3)
      const { deletedBy: _why, ...rest } = r;
      ops.push({ store, record: { ...rest, deleted: false, updated: session.stamp(id) } } as WriteOp);
    };
    back('localProfiles', p);
    if (data) for (const st of RECORD_STORES) if (st !== 'localProfiles') for (const rec of recordsOf(data, st)) back(st, rec);
    await repo.write(ops, session.getMeta());
    session.reopenProfile(id);
  }

  /** Nothing of an erased profile may stay on screen, where a later save could write it back (privacy). */
  function clearView(): void {
    session.set({ profile: undefined, settings: undefined, instruments: [], attempts: [], completion: [] });
  }

  /**
   * Runs a write; on failure undoes only what this action changed in meta, applied to the meta as it
   * is THEN (never a snapshot copied back: an erase that ran meanwhile must stay erased; r3 MINOR).
   */
  async function guarded(undo: Undo | undefined, ops: readonly WriteOp[]): Promise<boolean> {
    try {
      await session.write(ops);
      return true;
    } catch {
      if (undo) session.setMeta(undo(session.getMeta()));
      return false;
    }
  }

  /** Makes `next` active (or a new default when there is none), adding `ops` to the same transaction. */
  async function activate(next: LocalProfileRecord | undefined, ops: WriteOp[]): Promise<Result<{ activeId: string }>> {
    let target = next;
    let added: string | undefined;
    if (!target) {
      const created = newProfile(session, ids, DEFAULT_PROFILE_NAME);
      target = created.profile;
      added = target.id;
      ops.push(...created.ops);
    }
    const prev = session.getMeta().activeLocalProfileId;
    session.setMeta(withActive(session.getMeta(), target.id));
    const undo = both(undoActive(target.id, prev), added ? dropWriter(added) : undefined);
    if (!(await guarded(undo, ops))) return fail('Couldn’t save that change. Try again.');
    await loadInto(target);
    return { ok: true, activeId: target.id };
  }

  return {
    async start() {
      const stored = await repo.loadMeta();
      session.setMeta(stored ?? { deviceId: ids.uuid(), writerIds: {}, hlc: { wall: 0, counter: 0 } });
      const profiles = await live();
      let profile = profiles.find((p) => p.id === stored?.activeLocalProfileId) ?? pickActive(profiles);
      const ops: WriteOp[] = [];
      if (!profile) {
        const created = newProfile(session, ids, DEFAULT_PROFILE_NAME);
        profile = created.profile;
        ops.push(...created.ops);
      }
      // Every live profile gets a writer id now, so rename/delete never meet a missing one (code-reviewer #4).
      const missing = profiles.filter((p) => !session.getMeta().writerIds[p.id]);
      for (const p of missing) {
        const m = session.getMeta();
        session.setMeta({ ...m, writerIds: { ...m.writerIds, [p.id]: ids.uuid() } });
      }
      session.setMeta(withActive(session.getMeta(), profile.id));
      // Persist the fallback choice, new writer ids or a new default profile (one transaction).
      if (!stored || ops.length || missing.length || stored.activeLocalProfileId !== profile.id) await session.write(ops);
      await loadInto(profile);
    },

    list: live,
    async listDeleted() {
      return (await repo.listProfiles()).filter((p) => p.deleted);
    },

    async create(name) {
      const n = cleanName(name);
      if (!n.ok) return n;
      const created = newProfile(session, ids, n.name);
      if (!(await guarded(dropWriter(created.profile.id), created.ops))) return fail('Couldn’t save the new profile. Try again.');
      return { ok: true, id: created.profile.id };
    },

    async rename(id, name) {
      const n = cleanName(name);
      if (!n.ok) return n;
      const p = (await live()).find((x) => x.id === id);
      if (!p) return fail('That profile isn’t on this device.');
      const record: LocalProfileRecord = { ...p, displayName: n.name, updated: session.stamp(id) };
      if (!(await guarded(undefined, [{ store: 'localProfiles', record }]))) return fail('Couldn’t save the new name. Try again.');
      if (session.getState().profile?.id === id) session.set({ profile: record });
      return { ok: true };
    },

    async switchTo(id) {
      await session.drain();
      const p = (await live()).find((x) => x.id === id);
      if (!p) return fail('That profile isn’t on this device.');
      if (session.getMeta().activeLocalProfileId === id && session.getState().profile?.id === id) return { ok: true };
      const prev = session.getMeta().activeLocalProfileId;
      session.setMeta(withActive(session.getMeta(), id));
      if (!(await guarded(undoActive(id, prev), []))) return fail('Couldn’t switch profiles. Try again.');
      await loadInto(p);
      return { ok: true };
    },

    async delete(id) {
      lastChecked = undefined; // an imported file's contents never outlive a delete (code-reviewer r2 #2)
      let refused: string | undefined;
      let next: LocalProfileRecord | undefined;
      try {
        // Read, stamp and write inside the queue, so no save can land between the read and the tombstones.
        await session.commit(async () => {
          // Taken here, inside the queue, so a create queued earlier isn't rolled back on failure.
          const before = session.getMeta();
          const profiles = await live();
          const p = profiles.find((x) => x.id === id);
          if (!p) { refused = 'That profile isn’t on this device.'; return; }
          const data = await repo.loadProfile(id);
          const ops: WriteOp[] = [];
          const hide = (store: StoreName, r: Common) => {
            // Records the user already deleted keep their tombstone and stamp (R3: they stay deleted on restore).
            if (r.deleted) return;
            ops.push({ store, record: { ...r, deleted: true, deletedBy: 'profile', updated: session.stamp(id) } } as WriteOp);
          };
          hide('localProfiles', p);
          if (data) for (const s of RECORD_STORES) if (s !== 'localProfiles') for (const r of recordsOf(data, s)) hide(s, r);
          if (session.getMeta().activeLocalProfileId === id) {
            next = pickActive(profiles.filter((x) => x.id !== id));
            if (!next) {
              const created = newProfile(session, ids, DEFAULT_PROFILE_NAME);
              next = created.profile;
              ops.push(...created.ops);
            }
            session.setMeta(withActive(session.getMeta(), next.id));
          }
          try {
            await repo.write(ops, session.getMeta());
          } catch (e) {
            restore(before);
            throw e;
          }
          session.closeProfile(id);
        });
      } catch (e) {
        session.set({ error: `Couldn’t save: ${(e as Error).message}` });
        return fail('Couldn’t delete the profile. Try again.');
      }
      if (refused) return fail(refused);
      if (next) {
        await loadInto(next);
        return { ok: true, activeId: next.id };
      }
      return { ok: true, activeId: session.getMeta().activeLocalProfileId ?? session.getState().profile!.id };
    },

    async restore(id) {
      let refused: string | undefined;
      try {
        await session.commit(async () => {
          const before = session.getMeta();
          const p = (await repo.listProfiles()).find((x) => x.id === id);
          if (!p) { refused = 'That profile isn’t on this device.'; return; }
          if (!p.deleted) { refused = 'That profile isn’t deleted.'; return; }
          // Every step after a meta change rolls back on failure (code-reviewer T016a-d r1 #3).
          try {
            await restoreInQueue(p, before);
          } catch (e) {
            restore(before);
            throw e;
          }
        });
      } catch {
        return fail('Couldn’t restore the profile. Nothing was changed. Try again.');
      }
      return refused ? fail(refused) : { ok: true };
    },

    async erase(id) {
      lastChecked = undefined; // nor an erase (SC-009 spirit)
      const p = (await repo.listProfiles()).find((x) => x.id === id);
      if (!p) return fail('That profile isn’t on this device.');
      let wasActive = false;
      try {
        // Inside the queue (architecture-reviewer): every earlier save lands first, and meta is
        // stripped once, right here, so nothing after this can write the erased writer id back.
        await session.commit(async () => {
          const m = session.getMeta();
          wasActive = m.activeLocalProfileId === id;
          const { [id]: _gone, ...writerIds } = m.writerIds;
          const stripped = withActive({ ...m, writerIds }, wasActive ? undefined : m.activeLocalProfileId);
          session.setMeta(stripped);
          try {
            await repo.purgeProfile(id, stripped);
            session.closeProfile(id);
          } catch (e) {
            // Nothing was erased: the profile keeps its writer id and stays active (code/architecture #1/#2).
            session.setMeta(m);
            throw e;
          }
        });
      } catch {
        return fail('Couldn’t erase the profile. Try again.');
      }
      if (!wasActive) return { ok: true, activeId: session.getMeta().activeLocalProfileId ?? session.getState().profile!.id };
      // Second transaction (R8 revised): the next profile, or a new default. A crash here is healed by start().
      const res = await activate(pickActive(await live()), []);
      if (!res.ok) clearView();
      return res.ok ? res : fail('The profile was erased, but another one couldn’t be opened. Reload to continue.');
    },

    async exportProfile(id) {
      try {
        // In the queue, so every save made before the export is in the file.
        return await session.commit(async (): Promise<Result<{ file: ProfileExportV2; text: string }>> => {
          const p = (await live()).find((x) => x.id === id);
          if (!p || !session.getMeta().writerIds[id]) return fail('That profile isn’t on this device.');
          const data = await repo.loadProfile(id);
          if (!data) return fail('That profile isn’t on this device.');
          const file = buildProfileExportV2(data, session.stamp(id));
          return { ok: true, file, text: JSON.stringify(file) };
        });
      } catch {
        return fail('Couldn’t export the profile. Try again.');
      }
    },

    async previewImport(text, asked, opts = {}) {
      try {
        const checked = await checkFile(text);
        if (!checked.ok) return checked;
        const data = checked.data;
        return await session.commit(async (): Promise<Result<{ preview: ProfileImportPreview }>> => {
          const mode = await resolveMode(asked, data);
          const pid = mode === 'copy' ? '' : data.localProfile.id;
          // A dry run: placeholder stamps, no meta change, no ids drawn.
          const planned = await plan(data, mode, pid, () => data.exportedAt, true, !!opts.applySettings);
          if (!planned.ok) return planned;
          return { ok: true, preview: tallyOf(mode, planned.tally, data) };
        });
      } catch {
        return fail('The file couldn’t be read as a FretSense export. Nothing was changed.');
      }
    },

    async applyImport(text, asked, opts = {}) {
      let checked: Result<{ data: ProfileExportV2 }>;
      try {
        checked = await checkFile(text);
      } catch {
        return fail('The file couldn’t be read as a FretSense export. Nothing was changed.');
      }
      if (!checked.ok) return checked;
      const data = checked.data;
      let result: Result<{ profileId: string }>;
      try {
        result = await session.commit(async (): Promise<Result<{ profileId: string }>> => {
          const mode = await resolveMode(asked, data);
          const before = session.getMeta();
          // Research R5 receive rule first, so any fresh stamp sorts after everything in the file.
          let m = before;
          for (const h of hlcsOf(data)) m = { ...m, hlc: hlcReceive(m.hlc, h, clock.now()) ?? m.hlc };
          const pid = mode === 'copy' ? ids.uuid() : data.localProfile.id;
          // create and copy: a new writer id (FR-020); restore keeps the profile's own, or adds one.
          if (mode !== 'restore' || !m.writerIds[pid]) m = { ...m, writerIds: { ...m.writerIds, [pid]: ids.uuid() } };
          session.setMeta(m);
          try {
            const planned = await plan(data, mode, pid, () => session.stamp(pid), false, !!opts.applySettings);
            if (!planned.ok) {
              session.setMeta(before);
              return planned;
            }
            await repo.write(planned.ops, session.getMeta());
          } catch (e) {
            session.setMeta(before);
            throw e;
          }
          // Committed: nothing below may turn this into "Nothing was changed" (code-reviewer T014-T015 r1 #2).
          lastChecked = undefined; // the file's contents don't outlive the import (code-reviewer r2 #2)
          if (mode === 'restore') {
            // Reloaded inside the queue, so no queued action interleaves with the new view (r1 #3).
            try {
              session.reopenProfile(pid);
              if (session.getState().profile?.id === pid) {
                const p = (await repo.listProfiles()).find((x) => x.id === pid);
                if (p) await loadInto(p);
              }
            } catch {
              session.set({ error: 'The file was imported, but the profile couldn’t be reloaded. Reload the page to see it.' });
            }
          }
          return { ok: true, profileId: pid };
        });
      } catch {
        return fail('Couldn’t import the file. Nothing was changed. Try again.');
      }
      return result;
    },

    discardImportCache() {
      lastChecked = undefined;
    },
  };

  /**
   * Hashes many payloads in batches: each batch runs concurrently (Web Crypto works off the main
   * thread) and the event loop gets a turn between batches, so a 200,000-attempt file doesn't freeze
   * the page (security-reviewer T014-T015 r1 MAJOR 2).
   */
  async function hashAll(payloads: readonly string[]): Promise<string[]> {
    const out: string[] = [];
    for (let i = 0; i < payloads.length; i += HASH_BATCH) {
      out.push(...(await Promise.all(payloads.slice(i, i + HASH_BATCH).map((p) => hasher.sha256Hex(p)))));
      if (i + HASH_BATCH < payloads.length) await new Promise<void>((r) => setTimeout(r, 0));
    }
    return out;
  }

  /** 'same' → restore when the file's profile is on this device (live or deleted), else create (T016). */
  async function resolveMode(asked: ImportMode, d: ProfileExportV2): Promise<ResolvedImportMode> {
    if (asked !== 'same') return asked;
    return (await repo.listProfiles()).some((p) => p.id === d.localProfile.id) ? 'restore' : 'create';
  }

  /** Parse, then the checks that need the device: the HLC future bound and every attempt checksum. */
  async function checkFile(text: string): Promise<Result<{ data: ProfileExportV2 }>> {
    const now = clock.now();
    const withinBound = (d: ProfileExportV2) =>
      hlcsOf(d).every((h) => {
        const p = parseHlc(h);
        return !!p && p.wall <= now + FUTURE_BOUND_MS;
      });
    if (lastChecked && lastChecked.text === text) {
      return withinBound(lastChecked.data) ? { ok: true, data: lastChecked.data } : fail('The file has timestamps from the future. Check the device clock.');
    }
    lastChecked = undefined;
    const r = await checkFileUncached(text, withinBound);
    if (r.ok) lastChecked = { text, data: r.data };
    return r;
  }

  async function checkFileUncached(text: string, withinBound: (d: ProfileExportV2) => boolean): Promise<Result<{ data: ProfileExportV2 }>> {
    const parsed = parseProfileFile(text, builtInPackIds);
    if (!parsed.ok) return parsed;
    const data = parsed.data;
    if (!withinBound(data)) return fail('The file has timestamps from the future. Check the device clock.');
    // T093a: a migrated v0.1 attempt must match its ORIGINAL checksum; then it gets the hash of its migrated payload.
    const originals = await hashAll(parsed.migrated.map((x) => x.originalPayload));
    for (const [n, x] of parsed.migrated.entries()) {
      if (originals[n] !== x.originalHash) return fail(`Attempt ${x.index + 1} in the file is damaged (its checksum doesn’t match).`);
    }
    const migratedAt = new Set(parsed.migrated.map((x) => x.index));
    const hashes = await hashAll(data.attempts.map(({ payloadHash: _h, ...rest }) => payloadOf(rest)));
    const attempts: AttemptRecord[] = [];
    for (const [i, a] of data.attempts.entries()) {
      if (migratedAt.has(i)) attempts.push({ ...a, payloadHash: hashes[i]! });
      else if (hashes[i] !== a.payloadHash) return fail(`Attempt ${i + 1} in the file is damaged (its checksum doesn’t match).`);
      else attempts.push(a);
    }
    return { ok: true, data: { ...data, attempts } };
  }

  /** Ids already used by another profile on this device, in any store (FR-020, research R6). */
  async function clashes(d: ProfileExportV2, pid: string): Promise<boolean> {
    const byStore: [StoreName, string[]][] = [
      ['localProfiles', [pid]], ['profileSettings', d.profileSettings ? [d.profileSettings.id] : []],
      ['instruments', d.instruments.map((x) => x.id)], ['attempts', d.attempts.map((x) => x.id)],
      ['lessonCompletion', d.lessonCompletion.map((x) => x.id)], ['gear', d.gear.map((x) => x.id)],
      ['onboarding', d.onboarding.map((x) => x.id)], ['paths', d.paths.map((x) => x.id)],
      ['pathItems', d.pathItems.map((x) => x.id)], ['packs', d.packs.map((x) => x.id)],
    ];
    for (const [store, list] of byStore) if (list.length && (await repo.findForeignIds(store, list, pid)).length) return true;
    return false;
  }

  /** The writes an import makes, and what each one counts as. Reads only; `dry` draws no ids or stamps. */
  async function plan(d: ProfileExportV2, mode: ResolvedImportMode, pid: string, stamp: () => string, dry: boolean, applySettings: boolean): Promise<Result<ImportPlan>> {
    const added = (ops: WriteOp[]): ImportPlan => ({ ops, tally: ops.map((op) => ['added', KIND_OF[op.store]] as [ImportChange, ProfileImportKind]) });
    const withSettings = (ops: WriteOp[]) => {
      // A file without settings still gives the profile its own (stamped by its writer).
      if (!dry && !ops.some((op) => op.store === 'profileSettings')) ops.push({ store: 'profileSettings', record: newSettingsRecord(session.common(pid)) });
      return ops;
    };
    if (mode === 'copy') {
      // Dry run: placeholder ids and writer, so the counts match what apply writes (dropped records uncounted).
      if (dry) return { ok: true, ...added(fileOps(copyProfileFile(d, () => DRY_ID, DRY_ID, DRY_ID, applySettings))) };
      const writer = session.getMeta().writerIds[pid];
      if (!writer) throw new Error('copy: no writer id');
      const c = copyProfileFile(d, () => ids.uuid(), pid, writer, applySettings);
      // payloadHash covers id and owner, so re-keyed attempts get a fresh hash.
      const fresh = await hashAll(c.attempts.map(({ payloadHash: _old, ...rest }) => payloadOf(rest)));
      const attempts: AttemptRecord[] = c.attempts.map((a, i) => ({ ...a, payloadHash: fresh[i]! }));
      return { ok: true, ...added(withSettings(fileOps({ ...c, attempts }))) };
    }
    const existing = (await repo.listProfiles()).find((x) => x.id === pid);
    if (mode === 'create') {
      if (existing) return fail('This profile is already on this device. Restore it, or import it as a new profile.');
      if (await clashes(d, pid)) return fail('This file’s records clash with another profile; import it as a new profile.');
      return { ok: true, ...added(withSettings(fileOps(d))) };
    }
    // restore
    if (!existing) return fail('This profile isn’t on this device, so there’s nothing to restore. Import it as a new profile instead.');
    if (await clashes(d, pid)) return fail('Import stopped: some records in this file belong to another profile on this device. Nothing was changed.');
    const local = await repo.loadProfile(pid);
    const ops: WriteOp[] = [];
    const tally: ImportPlan['tally'] = [];
    const add = <S extends StoreName>(store: S, hadLocal: boolean, r: Counted<WriteOp['record']>): string | undefined => {
      if (r.kind === 'conflict') return `Import stopped: ${r.reason}. Nothing was changed.`;
      if (r.kind === 'write') {
        ops.push({ store, record: r.record } as WriteOp);
        tally.push([r.change, KIND_OF[store]]);
      } else if (hadLocal) tally.push(['unchanged', KIND_OF[store]]);
      return undefined;
    };
    const byId = <T extends { id: string }>(xs: readonly T[] | undefined) => new Map((xs ?? []).map((x) => [x.id, x]));
    const problems: (string | undefined)[] = [];
    problems.push(add('localProfiles', true, viaRestore(existing, d.localProfile, stamp)));
    if (d.profileSettings) {
      const ls = local?.settings;
      // "Apply settings from this file" off: no file value is written (spec Clarifications 2026-12-17).
      const r: MergeResult<WriteOp['record']> = ls ? restoreSettings(ls, d.profileSettings, stamp, applySettings)
        : applySettings ? { kind: 'write', record: d.profileSettings, change: 'added' } : { kind: 'keep' };
      problems.push(add('profileSettings', !!ls, r));
    }
    const li = byId(local?.instruments);
    for (const x of d.instruments) problems.push(add('instruments', li.has(x.id), mergeInstrument(li.get(x.id), x, stamp)));
    const la = byId(local?.attempts);
    for (const x of d.attempts) problems.push(add('attempts', la.has(x.id), mergeAttempt(la.get(x.id), x, stamp)));
    // Completion merges by its natural key (lesson); an id used here for another lesson is a clash (001 r2 N1).
    const lc = local?.completion ?? [];
    for (const x of d.lessonCompletion) {
      if (lc.some((c) => c.id === x.id && c.lessonId !== x.lessonId)) return fail('Import stopped: a progress record in the file clashes with one on this device. Nothing was changed.');
      const mine = lc.find((c) => c.lessonId === x.lessonId);
      problems.push(add('lessonCompletion', !!mine, mergeCompletion(mine, x)));
    }
    for (const x of d.onboarding) problems.push(add('onboarding', !!local?.onboarding, restoreOnboarding(local?.onboarding, x, stamp)));
    const stores = [['gear', d.gear, local?.gear], ['paths', d.paths, local?.paths], ['pathItems', d.pathItems, local?.pathItems], ['packs', d.packs, local?.packs]] as const;
    for (const [store, incoming, mineList] of stores) {
      const m = byId<Mergeable>(mineList);
      for (const x of incoming as readonly Mergeable[]) problems.push(add(store, m.has(x.id), viaRestore(m.get(x.id), x, stamp) as Counted<WriteOp['record']>));
    }
    const problem = problems.find((p) => p !== undefined);
    if (problem) return fail(problem);
    return { ok: true, ops, tally };
  }

  function tallyOf(mode: ResolvedImportMode, tally: ImportPlan['tally'], d: ProfileExportV2): ProfileImportPreview {
    const hasSettings = !!d.profileSettings;
    const kinds = Object.values(KIND_OF);
    const counts = Object.fromEntries(CHANGES.map((c) => [c, 0])) as Record<ImportChange, number>;
    const byKind = Object.fromEntries(CHANGES.map((c) => [c, Object.fromEntries(kinds.map((k) => [k, 0]))])) as ProfileImportPreview['byKind'];
    for (const [c, k] of tally) {
      counts[c]++;
      byKind[c][k]++;
    }
    return {
      mode, hasSettings, settingsChoice: hasSettings && mode !== 'create', counts, byKind,
      profileName: d.localProfile.displayName, exportedAtMs: parseHlc(d.exportedAt)?.wall ?? 0,
    };
  }
}
