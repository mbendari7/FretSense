import { z } from 'zod';
import { validateProfile } from '@fretsense/theory';
import { payloadOf } from './canonicalJson';
import { migrateAttempt } from './migrate';
import {
  HLC_PATTERN, hasUnsafeChars, stripUnsafeChars, attemptObjectSchema, attemptSchema, gearSchema, instrumentSchema, lessonCompletionSchema,
  localProfileSchema, onboardingSchema, pathItemSchema, pathSchema, profileSettingsSchema, userPackSchema,
  type AttemptRecord, type GearRecord, type InstrumentRecord, type LessonCompletionRecord, type LocalProfileRecord, type OnboardingRecord,
  type PathItemRecord, type PathRecord, type ProfileSettingsRecord, type UserPackRecord,
} from './records';

/** Profile export format v1 (data-model §4, FR-043). */
export const EXPORT_FORMAT = 'fretsense-profile-export';
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024; // FR-043: one 50 MB limit
export const MAX_DEPTH = 16;

const safeText = (s: string) => !hasUnsafeChars(s);

export const exportSchema = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  schemaVersion: z.literal(1),
  exportedAt: z.string().regex(HLC_PATTERN),
  localProfile: localProfileSchema.refine((p) => safeText(p.displayName), 'name has control or invisible characters'),
  instruments: z.array(instrumentSchema.refine((i) => safeText(i.name), 'name has control or invisible characters')).max(50),
  attempts: z.array(attemptSchema).max(200_000),
  lessonCompletion: z.array(lessonCompletionSchema).max(1000),
  profileSettings: profileSettingsSchema.optional(),
});
/** Instruments carry a validated InstrumentProfile (branded geometry id). */
export type ProfileExport = Omit<z.infer<typeof exportSchema>, 'instruments'> & { instruments: InstrumentRecord[] };

/** Linear pre-scan of bracket depth outside strings; rejects deep nesting before JSON.parse. */
export function depthWithin(text: string, max = MAX_DEPTH): boolean {
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{' || c === '[') {
      if (++depth > max) return false;
    } else if (c === '}' || c === ']') depth--;
  }
  return true;
}

export function hasPrototypeKeys(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(hasPrototypeKeys);
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') return true;
      if (hasPrototypeKeys((v as Record<string, unknown>)[k])) return true;
    }
  }
  return false;
}

/**
 * A v0.1 attempt migrated on import (T093a): its position in `attempts`, its original payload and
 * checksum. Keyed by array index, never by id: ids are attacker-controlled and may repeat
 * (security-reviewer T093 r1 MAJOR #1).
 */
export interface MigratedEntry { readonly index: number; readonly originalPayload: string; readonly originalHash: string }
export type ParseImport = { ok: true; data: ProfileExport; migrated: readonly MigratedEntry[] } | { ok: false; reason: string };

export function parseExport(text: string): ParseImport {
  if (!depthWithin(text)) return { ok: false, reason: 'The file is nested too deeply to be a FretSense export.' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'The file is not valid JSON.' };
  }
  if (hasPrototypeKeys(raw)) return { ok: false, reason: 'The file contains keys that are not allowed.' };
  // Envelope checks first, so no per-attempt work runs on a file already known to be invalid
  // (security-reviewer T093 r1 MINOR #3).
  const env = envelopeError(raw);
  if (env) return { ok: false, reason: env };
  const m = migrateLegacyAttempts(raw);
  if (!m.ok) return m;
  const r = exportSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0]!;
    return { ok: false, reason: safeReason(`The file doesn’t match the export format (${i.path.join('.') || 'top level'}: ${i.message}).`) };
  }
  return { ok: true, data: r.data as unknown as ProfileExport, migrated: m.migrated };
}

/**
 * T093a: v0.1 drill ids are migrated before validation. The original payload is kept so the
 * caller can check the original checksum, then re-hash the migrated payload. Rewrites `raw.attempts`.
 */
function migrateLegacyAttempts(raw: unknown): { ok: true; migrated: MigratedEntry[] } | { ok: false; reason: string } {
  const migrated: MigratedEntry[] = [];
  if (raw && typeof raw === 'object' && Array.isArray((raw as { attempts?: unknown }).attempts)) {
    const list = (raw as { attempts: unknown[] }).attempts;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const m = migrateAttempt(a);
      if (!m.ok) {
        if (a && typeof a === 'object' && typeof (a as { drillType?: unknown }).drillType === 'string' && /^bass-/.test((a as { drillType: string }).drillType)) {
          return { ok: false, reason: safeReason(`The file has attempt ${i + 1} that can’t be read (${m.reason}).`) };
        }
        continue; // ordinary validation reports the problem below
      }
      if (!m.changed) continue;
      const { payloadHash, ...original } = a as Record<string, unknown>;
      // security r2 N3: never coerce an untrusted value with String() (it can throw).
      if (typeof payloadHash !== 'string') return { ok: false, reason: `The file has attempt ${i + 1} whose checksum isn’t text.` };
      migrated.push({ index: i, originalPayload: payloadOf(original), originalHash: payloadHash });
      list[i] = { ...m.attempt, payloadHash: '0'.repeat(64) }; // re-hashed by the caller
    }
  }
  return { ok: true, migrated };
}

const MAX_ATTEMPTS = 200_000;
const MAX_REASON = 240;

/** Format, schemaVersion and the attempts limit, checked before migration (data-model §4). */
function envelopeError(raw: unknown): string | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'The file doesn’t match the export format (top level).';
  const r = raw as Record<string, unknown>;
  if (r.format !== EXPORT_FORMAT) return 'The file doesn’t match the export format (format).';
  if (r.schemaVersion !== 1) return 'The file doesn’t match the export format (schemaVersion).';
  if (!Array.isArray(r.attempts)) return 'The file doesn’t match the export format (attempts).';
  if (r.attempts.length > MAX_ATTEMPTS) return 'The file has too many attempts (the limit is 200,000).';
  return undefined;
}

/** UI-safe reason text: no control or bidi characters, bounded length (threat model). */
export function safeReason(s: string): string {
  const clean = stripUnsafeChars(s);
  if (clean.length <= MAX_REASON) return clean;
  let cut = clean.slice(0, MAX_REASON - 1);
  // Never leave half of a surrogate pair at the cut (security-reviewer T014-T015 r1 MINOR 7).
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return `${cut}…`;
}

// ---------------------------------------------------------------------------------------------
// 016 profile export v2 (FR-004, FR-019; contracts/profile-export-v2.md; data-model §3-§4; research R6).

/** Per-array caps (contract, data-model §4). */
const V2_CAPS = {
  instruments: 50, attempts: MAX_ATTEMPTS, lessonCompletion: 1000, gear: 100, onboarding: 1, paths: 100, pathItems: 50_000, packs: 100,
} as const;
type ArrayKey = keyof typeof V2_CAPS;
/** Plain words for each array, as the preview and reasons name them (contract "Preview counts"). */
export const V2_LABELS: Record<ArrayKey, string> = {
  instruments: 'instruments', attempts: 'attempts', lessonCompletion: 'lesson progress records', gear: 'gear',
  onboarding: 'onboarding answers', paths: 'paths', pathItems: 'path steps', packs: 'packs',
};

export const exportSchemaV2 = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  schemaVersion: z.literal(2),
  exportedAt: z.string().regex(HLC_PATTERN),
  localProfile: localProfileSchema,
  instruments: z.array(instrumentSchema).max(V2_CAPS.instruments),
  attempts: z.array(attemptSchema).max(V2_CAPS.attempts),
  lessonCompletion: z.array(lessonCompletionSchema).max(V2_CAPS.lessonCompletion),
  profileSettings: profileSettingsSchema.optional(),
  gear: z.array(gearSchema).max(V2_CAPS.gear).optional(),
  onboarding: z.array(onboardingSchema).max(V2_CAPS.onboarding).optional(),
  paths: z.array(pathSchema).max(V2_CAPS.paths).optional(),
  pathItems: z.array(pathItemSchema).max(V2_CAPS.pathItems).optional(),
  packs: z.array(userPackSchema).max(V2_CAPS.packs).optional(),
});

/** A v2 file after parsing: v1 migrated, `schemaVersion` 2, every optional array present (missing = empty). */
export interface ProfileExportV2 {
  format: typeof EXPORT_FORMAT;
  schemaVersion: 2;
  exportedAt: string;
  localProfile: LocalProfileRecord;
  instruments: InstrumentRecord[];
  attempts: AttemptRecord[];
  lessonCompletion: LessonCompletionRecord[];
  profileSettings?: ProfileSettingsRecord;
  gear: GearRecord[];
  onboarding: OnboardingRecord[];
  paths: PathRecord[];
  pathItems: PathItemRecord[];
  packs: UserPackRecord[];
}
export type ParseProfileFile = { ok: true; data: ProfileExportV2; migrated: readonly MigratedEntry[] } | { ok: false; reason: string };

/** The data the builder reads: one loaded profile (ports.ts `ProfileData`, structurally). */
export interface ProfileExportInput {
  profile: LocalProfileRecord;
  settings: ProfileSettingsRecord | undefined;
  instruments: readonly InstrumentRecord[];
  attempts: readonly AttemptRecord[];
  completion: readonly LessonCompletionRecord[];
  gear: readonly GearRecord[];
  onboarding: OnboardingRecord | undefined;
  paths: readonly PathRecord[];
  pathItems: readonly PathItemRecord[];
  packs: readonly UserPackRecord[];
}

const keysOf = (s: { shape: Record<string, unknown> }): readonly string[] => Object.keys(s.shape);
/** Field allow-lists, from the record schemas: a field the schema doesn't name is never exported. */
const ALLOW = {
  localProfile: keysOf(localProfileSchema), settings: keysOf(profileSettingsSchema), instruments: keysOf(instrumentSchema),
  attempts: keysOf(attemptObjectSchema), lessonCompletion: keysOf(lessonCompletionSchema), onboarding: keysOf(onboardingSchema),
  paths: keysOf(pathSchema), pathItems: keysOf(pathItemSchema), packs: keysOf(userPackSchema),
};
const GEAR_ALLOW: Record<string, readonly string[]> = Object.fromEntries(gearSchema.options.map((o) => [o.shape.kind.value, keysOf(o)]));

function pick<T>(record: T, keys: readonly string[]): T {
  const src = record as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of keys) if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined) out[k] = src[k];
  return out as T;
}

/**
 * Profile export v2 builder (T014): an allow-list of stores and, per store, of record fields
 * (privacy-auditor r1 #5). Device meta, device ids and writer-id maps are not inputs, so they can't
 * be exported; a store or field added later is not exported until it is named here. Tombstones are
 * included; records are not re-stamped.
 */
export function buildProfileExportV2(data: ProfileExportInput, exportedAt: string): ProfileExportV2 {
  const all = <T,>(xs: readonly T[] | undefined, keys: readonly string[]) => (xs ?? []).map((r) => pick(r, keys));
  const out: ProfileExportV2 = {
    format: EXPORT_FORMAT,
    schemaVersion: 2,
    exportedAt,
    localProfile: pick(data.profile, ALLOW.localProfile),
    instruments: all(data.instruments, ALLOW.instruments),
    attempts: all(data.attempts, ALLOW.attempts),
    lessonCompletion: all(data.completion, ALLOW.lessonCompletion),
    gear: (data.gear ?? []).map((g) => pick(g, GEAR_ALLOW[g.kind] ?? [])),
    onboarding: data.onboarding ? [pick(data.onboarding, ALLOW.onboarding)] : [],
    paths: all(data.paths, ALLOW.paths),
    pathItems: all(data.pathItems, ALLOW.pathItems),
    packs: all(data.packs, ALLOW.packs),
  };
  if (data.settings) out.profileSettings = pick(data.settings, ALLOW.settings);
  return out;
}

const fail = (reason: string) => ({ ok: false, reason: safeReason(reason) }) as const;

/** A plain sentence for a schema issue: the field path and what is wrong, never library text (SC-006). */
function issueReason(issue: z.core.$ZodIssue): string {
  const where = issue.path.map(String).join('.') || 'top level';
  const what = issue.code === 'unrecognized_keys' ? 'a field that isn’t allowed'
    : issue.code === 'too_big' ? 'too long or too many entries'
    : issue.code === 'too_small' ? 'empty or too short'
    : issue.code === 'custom' ? issue.message
    : 'not in the expected form';
  return `The file doesn’t match the export format (${where}: ${what}).`;
}

/** Format, version and every array cap, checked before any per-record work (data-model §4). */
function envelopeErrorV2(raw: unknown): string | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'The file doesn’t match the export format (top level).';
  const r = raw as Record<string, unknown>;
  if (r.format !== EXPORT_FORMAT) return 'This isn’t a FretSense profile file.';
  if (typeof r.schemaVersion === 'number' && r.schemaVersion > 2) return 'This file comes from a newer version of FretSense. Update the app, then import it again.';
  if (r.schemaVersion !== 1 && r.schemaVersion !== 2) return 'The file doesn’t match the export format (schemaVersion).';
  for (const k of Object.keys(V2_CAPS) as ArrayKey[]) {
    const v = r[k];
    if (v === undefined) continue;
    if (!Array.isArray(v)) return `The file doesn’t match the export format (${k}).`;
    if (v.length > V2_CAPS[k]) return `The file has too many ${V2_LABELS[k]} (the limit is ${V2_CAPS[k].toLocaleString('en-US')}).`;
  }
  return undefined;
}

/**
 * Parses and validates a profile file, v1 or v2 (T015; data-model §4; research R6). Pure: it reads
 * nothing from the device. All file-only rules live here: size, depth, prototype keys, strict
 * schemas with safe text, caps, unique ids, one owner, references that resolve, `OrderKey`.
 * Checksums and the HLC future bound need a hasher and a clock, so the import service checks them.
 */
export function parseProfileFile(text: string, builtInPackIds: readonly string[]): ParseProfileFile {
  try {
    return parseProfileFileUnchecked(text, builtInPackIds);
  } catch {
    return fail('The file couldn’t be read as a FretSense export. Nothing was changed.');
  }
}

function parseProfileFileUnchecked(text: string, builtInPackIds: readonly string[]): ParseProfileFile {
  if (text.length > MAX_IMPORT_BYTES) return fail('The file is larger than 50 MB.');
  if (!depthWithin(text)) return fail('The file is nested too deeply to be a FretSense export.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail('The file is not valid JSON.');
  }
  if (hasPrototypeKeys(raw)) return fail('The file contains keys that are not allowed.');
  const env = envelopeErrorV2(raw);
  if (env) return fail(env);
  const m = migrateLegacyAttempts(raw);
  if (!m.ok) return m;
  let data: ProfileExportV2;
  if ((raw as { schemaVersion: number }).schemaVersion === 1) {
    const r = exportSchema.safeParse(raw);
    if (!r.success) return fail(issueReason(r.error.issues[0]!));
    // v1 → v2 (contract): missing arrays are empty.
    data = { ...(r.data as unknown as Omit<ProfileExportV2, 'schemaVersion' | 'gear' | 'onboarding' | 'paths' | 'pathItems' | 'packs'>), schemaVersion: 2, gear: [], onboarding: [], paths: [], pathItems: [], packs: [] };
  } else {
    const r = exportSchemaV2.safeParse(raw);
    if (!r.success) return fail(issueReason(r.error.issues[0]!));
    const d = r.data;
    data = { ...(d as unknown as ProfileExportV2), gear: d.gear ?? [], onboarding: d.onboarding ?? [], paths: d.paths ?? [], pathItems: d.pathItems ?? [], packs: d.packs ?? [] };
  }
  if (data.profileSettings === undefined) delete data.profileSettings;
  const problem = crossCheck(data, builtInPackIds);
  if (problem) return fail(problem);
  // Instruments are re-validated: shape-valid isn't enough (001 FR-053), and the geometry id is recomputed.
  const instruments: InstrumentRecord[] = [];
  for (const i of data.instruments) {
    const v = validateProfile({ family: i.profile.family, tuning: i.profile.tuning, fretCount: i.profile.fretCount, scaleLengthMm: i.profile.scaleLengthMm });
    if (!v.ok) return fail(`Instrument “${i.name}” in the file isn’t valid: ${v.error.message}`);
    if (v.value.stringCount !== i.profile.stringCount) return fail(`Instrument “${i.name}” has an inconsistent string count.`);
    instruments.push({ ...i, profile: v.value });
  }
  return { ok: true, data: { ...data, instruments }, migrated: m.migrated };
}

/** Rules across records (research R6): unique ids, one owner, references resolve, natural keys. */
function crossCheck(d: ProfileExportV2, builtInPackIds: readonly string[]): string | undefined {
  const pid = d.localProfile.id;
  if (d.localProfile.localProfileId !== pid) return 'The file mixes records from different profiles.';
  // A file never holds a deleted profile (export refuses one); importing it would hide or delete data unasked.
  if (d.localProfile.deleted) return 'This file holds a deleted profile, so it can’t be imported. Export the profile again from a device where it is still in use.';
  const arrays: [ArrayKey, readonly { id: string; localProfileId: string }[]][] = [
    ['instruments', d.instruments], ['attempts', d.attempts], ['lessonCompletion', d.lessonCompletion], ['gear', d.gear],
    ['onboarding', d.onboarding], ['paths', d.paths], ['pathItems', d.pathItems], ['packs', d.packs],
  ];
  for (const [k, xs] of arrays) {
    if (new Set(xs.map((x) => x.id)).size !== xs.length) return `The file has two ${V2_LABELS[k]} with the same id.`;
    if (xs.some((x) => x.localProfileId !== pid)) return 'The file mixes records from different profiles.';
  }
  const s = d.profileSettings;
  if (s && s.localProfileId !== pid) return 'The file mixes records from different profiles.';
  // One progress record per lesson (natural key, 001 SC-013).
  if (new Set(d.lessonCompletion.map((c) => c.lessonId)).size !== d.lessonCompletion.length) return 'The file has two progress records for one lesson.';
  const instrumentIds = new Set(d.instruments.map((i) => i.id));
  if (d.attempts.some((a) => a.instrumentId !== null && !instrumentIds.has(a.instrumentId))) return 'The file refers to an instrument it doesn’t contain.';
  if (d.onboarding.some((o) => o.instrumentIds.some((i) => !instrumentIds.has(i)))) return 'The onboarding answers name an instrument the file doesn’t contain.';
  const pathIds = new Set(d.paths.map((p) => p.id));
  if (d.pathItems.some((i) => !pathIds.has(i.pathId))) return 'The file has a path step whose path isn’t in the file.';
  if (s) {
    if (s.activePathId !== undefined && !pathIds.has(s.activePathId)) return 'The settings name a path the file doesn’t contain.';
    const gearKind = new Map(d.gear.map((g) => [g.id, g.kind]));
    for (const [field, kind] of [['defaultInterfaceId', 'interface'], ['defaultCameraId', 'camera'], ['defaultOutputId', 'output']] as const) {
      const id = s[field];
      if (id !== undefined && gearKind.get(id) !== kind) return `The settings name ${kind === 'interface' ? 'an' : 'a'} ${kind} the file doesn’t contain.`;
    }
    if (!builtInPackIds.includes(s.activePackId) && !d.packs.some((p) => !p.deleted && p.packId === s.activePackId)) return 'The settings name a pack the file doesn’t contain.';
    // security-reviewer T014-T015 r1 MAJOR 1: otherwise a restore could point the profile at another profile's instrument.
    if (s.activeInstrumentId !== null && !instrumentIds.has(s.activeInstrumentId)) return 'The settings name an instrument the file doesn’t contain.';
  }
  return undefined;
}

/** Every HLC in a parsed file (bounds check, receive rule, copy writer rewrite; data-model §4 step 1). */
export function hlcsOf(d: ProfileExportV2): string[] {
  const out: string[] = [d.exportedAt];
  const common = (r: { created: string; updated: string }) => out.push(r.created, r.updated);
  common(d.localProfile);
  for (const xs of [d.instruments, d.attempts, d.lessonCompletion, d.gear, d.onboarding, d.paths, d.pathItems, d.packs] as const) for (const r of xs) common(r);
  for (const c of d.lessonCompletion) for (const h of Object.values(c.stages)) if (h) out.push(h);
  for (const o of d.onboarding) {
    out.push(o.answeredAt);
    for (const h of Object.values(o.fieldUpdated)) if (h) out.push(h);
  }
  if (d.profileSettings) {
    common(d.profileSettings);
    for (const h of Object.values(d.profileSettings.fieldUpdated)) if (h) out.push(h);
  }
  return out;
}
