import { compareHlc, formatHlc, maxHlc, parseHlc, type Hlc } from './hlc';
import { mergeSettings, type MergeResult } from './merge';
import type { ProfileExportV2 } from './exportFormat';
import { ONBOARDING_FIELDS, type OnboardingRecord, type ProfileSettingsRecord } from './records';

/**
 * 016 T015 import helpers (FR-004, FR-019; data-model §3; research R3, R6). Pure: ids and stamps
 * come from the caller.
 */

/** A restored record is live again: it drops the tombstone reason (R3). */
function live<T extends { deletedBy?: unknown }>(r: T): T {
  const { deletedBy: _reason, ...rest } = r;
  return rest as T;
}

/**
 * Settings on restore. With "Apply settings from this file" on, per-field LWW (001 FR-066a); off, no
 * file value is taken (spec Clarifications 2026-12-17). Either way a settings tombstone made by
 * deleting the profile is undone and re-stamped, as for every other store (R3).
 */
export function restoreSettings(local: ProfileSettingsRecord, incoming: ProfileSettingsRecord, stamp: () => Hlc, applyFields: boolean): MergeResult<ProfileSettingsRecord> {
  const m: MergeResult<ProfileSettingsRecord> = applyFields ? mergeSettings(local, incoming) : { kind: 'keep' };
  const base = m.kind === 'write' ? m.record : local;
  if (local.deleted && !incoming.deleted) return { kind: 'write', record: live({ ...base, deleted: false, updated: stamp() }), change: 'restored' };
  return m;
}

/**
 * Onboarding on restore: natural key `localProfileId`, per-field LWW by `fieldUpdated` (data-model §2),
 * keeping the local record id. Restore only adds or un-deletes: an incoming tombstone never hides
 * a live local record.
 */
export function restoreOnboarding(local: OnboardingRecord | undefined, incoming: OnboardingRecord, stamp: () => Hlc): MergeResult<OnboardingRecord> {
  if (!local) return incoming.deleted ? { kind: 'keep' } : { kind: 'write', record: incoming, change: 'added' };
  const out: Record<string, unknown> = { ...local, fieldUpdated: { ...local.fieldUpdated } };
  const fu = out.fieldUpdated as Record<string, Hlc>;
  let changed = false;
  for (const f of ONBOARDING_FIELDS) {
    const li = local.fieldUpdated[f];
    const ii = incoming.fieldUpdated[f];
    if (ii && (!li || compareHlc(ii, li) > 0)) {
      if (incoming[f] === undefined) delete out[f];
      else out[f] = incoming[f];
      fu[f] = ii;
      changed = true;
    }
  }
  if (changed) out.answeredAt = maxHlc(local.answeredAt, incoming.answeredAt);
  const merged = out as OnboardingRecord;
  if (local.deleted && !incoming.deleted) return { kind: 'write', record: live({ ...merged, deleted: false, updated: stamp() }), change: 'restored' };
  if (!changed) return { kind: 'keep' };
  const updated = Object.values(fu).reduce(maxHlc, local.updated);
  return { kind: 'write', record: { ...merged, updated }, change: 'updated' };
}

/** A value the caller's checks guarantee; throws (caught as "nothing was changed") if that ever breaks. */
function must<T>(v: T | undefined, what: string): T {
  if (v === undefined) throw new Error(`copy: missing ${what}`);
  return v;
}

/**
 * Copy mode ("import as a new profile", research R6; spec Clarifications 2026-12-17):
 * - every tombstoned record is dropped (any `deletedBy`), and so are the path steps of a dropped path;
 * - every kept record gets a new id, from a full id map built first (one map per store);
 * - every reference is re-pointed, and a reference to a dropped record is cleared;
 * - every HLC keeps its time and counter but takes `writerId` (privacy-auditor r1 #4).
 * Settings are copied only when `withSettings` ("Apply settings from this file"). Attempts change id
 * and owner, so the caller must recompute their `payloadHash` (it covers both).
 */
export function copyProfileFile(src: ProfileExportV2, newId: () => string, profileId: string, writerId: string, withSettings: boolean): ProfileExportV2 {
  const w = (h: Hlc): Hlc => {
    const p = parseHlc(h);
    if (!p) throw new Error('copy: unreadable timestamp'); // never keep the file's writer id (privacy r1 #3)
    return formatHlc(p.wall, p.counter, writerId);
  };
  const wMap = <T extends Record<string, Hlc | undefined>>(o: T): T => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v ? w(v) : v])) as T;
  const alive = <T extends { deleted: boolean }>(xs: readonly T[]) => xs.filter((x) => !x.deleted);
  const paths = alive(src.paths);
  const livePaths = new Set(paths.map((p) => p.id));
  const d = {
    instruments: alive(src.instruments), attempts: alive(src.attempts), lessonCompletion: alive(src.lessonCompletion), gear: alive(src.gear),
    onboarding: alive(src.onboarding), paths, pathItems: alive(src.pathItems).filter((i) => livePaths.has(i.pathId)), packs: alive(src.packs),
  };
  const mapOf = (xs: readonly { id: string }[]) => new Map(xs.map((x) => [x.id, newId()] as const));
  const ids = {
    instruments: mapOf(d.instruments), attempts: mapOf(d.attempts), lessonCompletion: mapOf(d.lessonCompletion), gear: mapOf(d.gear),
    onboarding: mapOf(d.onboarding), paths: mapOf(d.paths), pathItems: mapOf(d.pathItems), packs: mapOf(d.packs),
  };
  // A tombstoned settings record is dropped like any other (security-reviewer r2 #1); the caller adds defaults.
  const settingsId = withSettings && src.profileSettings && !src.profileSettings.deleted ? newId() : undefined;
  const re = <T extends { id: string; localProfileId: string; created: Hlc; updated: Hlc }>(r: T, map: ReadonlyMap<string, string>, what: string): T =>
    ({ ...r, id: must(map.get(r.id), what), localProfileId: profileId, created: w(r.created), updated: w(r.updated) });

  const out: ProfileExportV2 = {
    format: src.format,
    schemaVersion: 2,
    exportedAt: w(src.exportedAt),
    localProfile: { ...src.localProfile, id: profileId, localProfileId: profileId, created: w(src.localProfile.created), updated: w(src.localProfile.updated) },
    instruments: d.instruments.map((r) => re(r, ids.instruments, 'instrument')),
    attempts: d.attempts.map((r) => ({ ...re(r, ids.attempts, 'attempt'), instrumentId: r.instrumentId ? ids.instruments.get(r.instrumentId) ?? null : null })),
    lessonCompletion: d.lessonCompletion.map((r) => ({ ...re(r, ids.lessonCompletion, 'progress'), stages: wMap(r.stages) })),
    gear: d.gear.map((r) => re(r, ids.gear, 'gear')),
    onboarding: d.onboarding.map((r) => ({
      ...re(r, ids.onboarding, 'onboarding'), answeredAt: w(r.answeredAt), fieldUpdated: wMap(r.fieldUpdated),
      instrumentIds: r.instrumentIds.flatMap((i) => { const n = ids.instruments.get(i); return n ? [n] : []; }),
    })),
    paths: d.paths.map((r) => re(r, ids.paths, 'path')),
    pathItems: d.pathItems.map((r) => ({ ...re(r, ids.pathItems, 'path step'), pathId: must(ids.paths.get(r.pathId), 'path') })),
    packs: d.packs.map((r) => re(r, ids.packs, 'pack')),
  };
  if (settingsId && src.profileSettings) {
    const s = src.profileSettings;
    const next: ProfileSettingsRecord = {
      ...s, id: settingsId, localProfileId: profileId, created: w(s.created), updated: w(s.updated), fieldUpdated: wMap(s.fieldUpdated),
      activeInstrumentId: s.activeInstrumentId ? ids.instruments.get(s.activeInstrumentId) ?? null : null,
    };
    for (const k of ['activePathId', 'defaultInterfaceId', 'defaultCameraId', 'defaultOutputId'] as const) {
      const v = s[k];
      if (v === undefined) continue;
      const mapped = (k === 'activePathId' ? ids.paths : ids.gear).get(v);
      if (mapped) next[k] = mapped;
      else {
        delete next[k];
        delete next.fieldUpdated[k];
      }
    }
    out.profileSettings = next;
  }
  return out;
}
