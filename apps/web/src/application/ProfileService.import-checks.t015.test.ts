/**
 * T015 (red): ProfileService import keeps the 001 rules that need async or the clock [FR-004, FR-019, FR-020;
 * SC-006; data-model §4 "Profile file"]: attempt payloadHash verification and the HLC future bound (now + 24 h).
 * Seam: ProfileServiceDeps gains REQUIRED `hasher` and `clock` (see __tests__/profileWorld.ts); parseProfileFile stays pure.
 * Expected hashes come from node:crypto in the fixtures (sha256 of payloadOf(attempt without payloadHash)), not from the service.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './profileDefaults';
import { KINDS, dump, makeWorld, threeProfiles, T0, type Kind, type World } from './__tests__/profileWorld';
import { payloadOf } from '../domain/canonicalJson';
import { expectPlainSafeReason, fileHlc, seedValid, sha256Hex, text, validFileV1, validFileV2, withHash, type File } from './__tests__/profileFile';

type Mode = 'restore' | 'create' | 'copy';
const MODES: readonly Mode[] = ['create', 'restore', 'copy'];
const apply = (w: World, body: string, mode: Mode, opts?: { applySettings?: boolean }) => (w.svc as any).applyImport(body, mode, opts); // eslint-disable-line @typescript-eslint/no-explicit-any
const preview = (w: World, body: string, mode: Mode, opts?: { applySettings?: boolean }) => (w.svc as any).previewImport(body, mode, opts); // eslint-disable-line @typescript-eslint/no-explicit-any
const snapshot = async (w: World) => ({ dumps: await Promise.all((await w.raw.listProfiles()).map((p) => dump(w, p.id))), meta: await w.raw.loadMeta(), writes: w.writes.length, events: [...w.events] });
const HOUR = 3600;
const device2 = async (kind: Kind) => { const w = await makeWorld(kind, { idBase: 0x9000 }); await w.svc.start(); return w; };

/** A device that already holds the file's profile (so restore is meaningful) and its exported text; plus a fresh device for create/copy. */
async function worldFor(kind: Kind, mode: Mode): Promise<{ w: World; good: File }> {
  if (mode === 'restore') {
    const { w, b } = await threeProfiles(kind);
    await seedValid(w, b, 'dev');
    const r = await (w.svc as any).exportProfile(b); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    return { w, good: JSON.parse(r.text) as File };
  }
  const w = await makeWorld(kind, { idBase: 0x9000 });
  await w.svc.start();
  return { w, good: validFileV2() };
}

async function expectRejectedNoWrite(w: World, body: string, mode: Mode) {
  const snap = await snapshot(w);
  const r = await apply(w, body, mode);
  expect(r.ok).toBe(false);
  expectPlainSafeReason(r.reason);
  const pv = await preview(w, body, mode);
  expect(pv.ok).toBe(false);
  expectPlainSafeReason(pv.reason);
  expect(await snapshot(w)).toEqual(snap);
  expect(w.purges).toHaveLength(0);
}

describe.each(KINDS)('[T015][FR-004][SC-006] attempt checksum is verified on %s', (kind) => {
  it.each(MODES)('%s: an attempt whose payload was edited after hashing is rejected, no write, no meta change', async (mode) => {
    const { w, good } = await worldFor(kind, mode);
    good.attempts[0] = { ...good.attempts[0], responseMs: good.attempts[0].responseMs + 1 }; // payload edited, hash left alone
    await expectRejectedNoWrite(w, text(good), mode);
  });

  it.each(MODES)('%s: an attempt with a well-formed but wrong payloadHash (64 zeros) is rejected, no write', async (mode) => {
    const { w, good } = await worldFor(kind, mode);
    good.attempts[0] = { ...good.attempts[0], payloadHash: '0'.repeat(64) };
    await expectRejectedNoWrite(w, text(good), mode);
  });

  it.each(MODES)('%s: a bad checksum on the second of two attempts rejects the WHOLE file (nothing partial)', async (mode) => {
    const { w, good } = await worldFor(kind, mode);
    const a0 = good.attempts[0];
    const second = withHash({ ...a0, id: a0.id.replace(/.$/, 'f'), responseMs: 900 });
    good.attempts = [a0, { ...second, outcome: 'incorrect' }]; // outcome changed after hashing
    await expectRejectedNoWrite(w, text(good), mode);
  });

  it.each(MODES)('%s control: the same file with a correct hash is accepted', async (mode) => {
    const { w, good } = await worldFor(kind, mode);
    good.attempts[0] = withHash(good.attempts[0]);
    const r = await apply(w, text(good), mode);
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
  });

  it.each(MODES)('%s: a valid v1 file whose attempt checksum is wrong is rejected, no write', async (mode) => {
    const w = (await worldFor(kind, mode)).w;
    const v1 = validFileV1();
    v1.attempts[0] = { ...v1.attempts[0], responseMs: 1 };
    await expectRejectedNoWrite(w, text(v1), mode);
    const wrong = validFileV1();
    wrong.attempts[0] = { ...wrong.attempts[0], payloadHash: 'f'.repeat(64) };
    await expectRejectedNoWrite(w, text(wrong), mode);
  });

  it('a valid v1 file with a correct hash is still accepted (v1 rules kept)', async () => {
    const w = (await worldFor(kind, 'create')).w;
    const r = await apply(w, text(validFileV1()), 'create');
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
  });
});

describe.each(KINDS)('[T015][FR-004] copy import re-hashes attempts on %s', (kind) => {
  it('after a copy import every stored attempt payloadHash equals sha256(payloadOf(attempt without payloadHash))', async () => {
    const { w, good } = await worldFor(kind, 'create');
    const r = await apply(w, text(good), 'copy');
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    const attempts = (await dump(w, r.profileId)).attempts as Record<string, unknown>[];
    expect(attempts.length).toBeGreaterThan(0);
    for (const a of attempts) {
      const { payloadHash, ...rest } = a;
      expect(a.id).not.toBe(good.attempts[0].id); // really copied: new ids
      expect(payloadHash).toBe(sha256Hex(payloadOf(rest)));
    }
  });
});

describe.each(KINDS)('[T015][FR-004][SC-006] HLC future bound (now + 24 h) on %s', (kind) => {
  const farFuture = fileHlc(25 * HOUR);
  const cases: [string, (f: File) => void][] = [
    ['a gear record updated', (f) => { f.gear[0].updated = farFuture; }],
    ['a gear record created', (f) => { f.gear[1].created = farFuture; }],
    ['the profile record updated', (f) => { f.localProfile.updated = farFuture; }],
    ['a settings fieldUpdated stamp', (f) => { f.profileSettings.fieldUpdated.octaveMode = farFuture; }],
    ['a path item updated', (f) => { f.pathItems[0].updated = farFuture; }],
    ['an attempt created (re-hashed, so only the clock can reject)', (f) => { f.attempts[0] = withHash({ ...f.attempts[0], created: farFuture }); }],
  ];

  it.each(MODES)('%s: a gear record updated 25 h after clock.now() is rejected, no write, no meta change', async (mode) => {
    const { w, good } = await worldFor(kind, mode);
    // threeProfiles advances the clock a few seconds; +25 h from T0 is still > now + 24 h
    good.gear[0].updated = farFuture;
    await expectRejectedNoWrite(w, text(good), mode);
  });

  it.each(cases)('create: %s in the far future is rejected', async (_n, mutate) => {
    const { w, good } = await worldFor(kind, 'create');
    mutate(good);
    await expectRejectedNoWrite(w, text(good), 'create');
  });

  it('the bound follows the service clock: the same file is accepted once the clock has advanced 2 h', async () => {
    const { w, good } = await worldFor(kind, 'create');
    good.gear[0].updated = fileHlc(25 * HOUR);
    await expectRejectedNoWrite(w, text(good), 'create');
    w.advance(2 * HOUR * 1000); // now = T0 + 2 h; the stamp is T0 + 25 h = now + 23 h
    const r = await apply(w, text(good), 'create');
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
  });

  it.each(MODES)('%s control: an HLC 23 h ahead is within the bound and accepted', async (mode) => {
    const { w, good } = await worldFor(kind, mode);
    good.gear[0].updated = fileHlc(23 * HOUR);
    const r = await apply(w, text(good), mode);
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
  });

  it('a valid v1 file with a far-future HLC is rejected too', async () => {
    const { w } = await worldFor(kind, 'create');
    const v1 = validFileV1();
    v1.lessonCompletion[0].updated = farFuture;
    await expectRejectedNoWrite(w, text(v1), 'create');
  });
});

describe.each(KINDS)('[T015][FR-004] restore preview of tombstones on %s', (kind) => {
  it('a gear tombstone on both sides, newer in the file, counts as unchanged (not updated); the live gear is unchanged too', async () => {
    const { w, b } = await threeProfiles(kind);
    const seeded = await seedValid(w, b, 'dev');
    const r = await (w.svc as any).exportProfile(b); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    const f = JSON.parse(r.text) as File;
    const tomb = f.gear.find((g: { id: string }) => g.id === seeded.goneGear.id)!;
    expect(tomb.deleted).toBe(true);
    // Same writer, 1 s newer (HLC text: <iso>-<counter>-<writer>); well inside the 24 h bound.
    const m = /^(.*)-(\d{4})-([0-9a-f-]{36})$/.exec(tomb.updated)!;
    tomb.updated = `${new Date(Date.parse(m[1]!) + 1000).toISOString()}-${m[2]}-${m[3]}`;
    const pv = await preview(w, text(f), 'restore');
    expect(pv.ok, pv.ok ? '' : pv.reason).toBe(true);
    expect(pv.preview.byKind.updated['gear']).toBe(0);
    expect(pv.preview.counts.updated).toBe(0);
    expect(pv.preview.byKind.unchanged['gear']).toBe(2); // the live box and the tombstone
  });
});

describe.each(KINDS)('[T015][FR-004] restore of the ACTIVE profile when the post-commit reload fails on %s', (kind) => {
  it('returns ok, keeps the written data, and sets a plain "imported" error on the session', async () => {
    const { dbName } = await import('./__tests__/profileWorld');
    const { memoryRepository, openIdbRepository } = await import('../infrastructure/idb');
    const real = kind === 'idb' ? await openIdbRepository(dbName()) : memoryRepository();
    let armed = false;
    let wrote = false;
    const flaky = {
      ...real,
      durable: real.durable,
      loadMeta: () => real.loadMeta(),
      listProfiles: () => { if (wrote) throw new Error('boom: listProfiles'); return real.listProfiles(); },
      loadProfile: (id: string) => real.loadProfile(id),
      findForeignIds: (s: never, ids: never, p: never) => real.findForeignIds(s, ids, p),
      write: async (ops: never, meta: never) => { await real.write(ops, meta); if (armed) wrote = true; },
      purgeProfile: (id: string, meta: never) => real.purgeProfile(id, meta),
    } as typeof real;
    const w = await makeWorld(kind, { raw: flaky });
    await w.svc.start();
    const a = w.session.getState().profile!.id;
    w.advance();
    const ex = await (w.svc as any).exportProfile(a); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(ex.ok, ex.ok ? '' : ex.reason).toBe(true);
    const f = JSON.parse(ex.text) as File;
    const writer = w.meta().writerIds[a]!;
    const stamp = `${new Date(T0 - 1000).toISOString()}-0000-${writer}`;
    const added = '10000000-0000-4000-8000-0000000000aa';
    f.gear = [...(f.gear ?? []), { id: added, localProfileId: a, created: stamp, updated: stamp, schemaVersion: 1, deleted: false, kind: 'output', name: 'Added by import' }];
    armed = true;
    const r = await apply(w, text(f), 'restore');
    expect(wrote, 'the import write happened').toBe(true);
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    expect(r.profileId).toBe(a);
    expect(((await real.loadProfile(a))!.gear ?? []).some((g) => g.id === added)).toBe(true);
    const err = w.session.getState().error;
    expect(err).toBeTruthy();
    expect(err).toMatch(/imported/);
    expectPlainSafeReason(err);
  });
});

// ---------------------------------------------------------------------------------------------
// Spec 016 Clarifications 2026-12-17 (provisional): the settings toggle, copy drops tombstones, deleted profile record.

type S = Record<string, unknown> & { deleted: boolean; deletedBy?: string; updated: string; autoAdvanceMs: number; activePathId?: string | null; defaultInterfaceId?: string | null; activeInstrumentId?: string | null; fieldUpdated: Record<string, string> };
const settingsOf = async (w: World, pid: string) => ((await dump(w, pid)).profileSettings as S[])[0]!;
const bump = (hlc: string, ms = 1000) => { const m = /^(.*)-(\d{4})-([0-9a-f-]{36})$/.exec(hlc)!; return `${new Date(Date.parse(m[1]!) + ms).toISOString()}-${m[2]}-${m[3]}`; };
/** Source device with profile b seeded, plus its export, whose settings carry a NEWER autoAdvanceMs (1500) from the same writer. */
async function restoreWorld(kind: Kind) {
  const { w, b } = await threeProfiles(kind);
  await seedValid(w, b, 'dev');
  const r = await (w.svc as any).exportProfile(b); // eslint-disable-line @typescript-eslint/no-explicit-any
  expect(r.ok, r.ok ? '' : r.reason).toBe(true);
  const f = JSON.parse(r.text) as File;
  const local = await settingsOf(w, b);
  f.profileSettings.autoAdvanceMs = 1500;
  f.profileSettings.fieldUpdated.autoAdvanceMs = bump(local.updated);
  f.profileSettings.updated = bump(local.updated);
  return { w, b, f, local };
}

describe.each(KINDS)('[T015][FR-004] settings toggle (applySettings) on %s', (kind) => {
  it('create: the file settings are written as they are, whatever the toggle says', async () => {
    for (const opts of [undefined, { applySettings: false }, { applySettings: true }]) {
      const { w, good } = await worldFor(kind, 'create');
      const r = await apply(w, text(good), 'create', opts);
      expect(r.ok, r.ok ? '' : r.reason).toBe(true);
      expect((await settingsOf(w, r.profileId)).autoAdvanceMs).toBe(good.profileSettings.autoAdvanceMs);
      expect(good.profileSettings.autoAdvanceMs).not.toBe(DEFAULT_SETTINGS.autoAdvanceMs);
    }
  });

  it('restore, toggle off (the default): a newer-in-file setting stays at its LOCAL value', async () => {
    for (const opts of [undefined, { applySettings: false }]) {
      const { w, b, f, local } = await restoreWorld(kind);
      const r = await apply(w, text(f), 'restore', opts);
      expect(r.ok, r.ok ? '' : r.reason).toBe(true);
      expect((await settingsOf(w, b)).autoAdvanceMs).toBe(local.autoAdvanceMs);
    }
  });

  it('restore, toggle on: the newer-in-file setting is taken (per-field last writer wins)', async () => {
    const { w, b, f } = await restoreWorld(kind);
    const r = await apply(w, text(f), 'restore', { applySettings: true });
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    expect((await settingsOf(w, b)).autoAdvanceMs).toBe(1500);
  });

  it('restore preview follows the toggle: a newer file setting counts as updated settings only when it is on', async () => {
    const { w, f } = await restoreWorld(kind);
    const off = await preview(w, text(f), 'restore');
    const on = await preview(w, text(f), 'restore', { applySettings: true });
    expect(off.ok && on.ok).toBe(true);
    expect(off.preview.byKind.updated['settings'] ?? 0).toBe(0);
    expect(on.preview.byKind.updated['settings']).toBe(1);
  });

  it('restore after the profile was deleted, toggle off: settings are un-deleted with their LOCAL values, re-stamped', async () => {
    const { w, b, f, local } = await restoreWorld(kind);
    expect((await w.svc.delete(b)).ok).toBe(true);
    w.advance();
    const r = await apply(w, text(f), 'restore');
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    const s = await settingsOf(w, b);
    expect(s.deleted).toBe(false);
    expect(s.deletedBy).toBeUndefined();
    expect(s.autoAdvanceMs).toBe(local.autoAdvanceMs);
    expect(s.updated > local.updated).toBe(true); // re-stamped, so the un-delete wins over the tombstone
  });

  it('copy, toggle off (the default): the new profile gets DEFAULT_SETTINGS stamped by its own writer, nothing from the file', async () => {
    for (const opts of [undefined, { applySettings: false }]) {
      const { good } = await worldFor(kind, 'create');
      const w = await device2(kind);
      const r = await apply(w, text(good), 'copy', opts);
      expect(r.ok, r.ok ? '' : r.reason).toBe(true);
      const s = await settingsOf(w, r.profileId);
      for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) expect(s[k], k).toEqual(v);
      expect(s.activePathId ?? null).toBe(null);
      expect(s.defaultInterfaceId ?? null).toBe(null);
      const writer = w.meta().writerIds[r.profileId]!;
      for (const [k, stamp] of Object.entries(s.fieldUpdated)) expect(stamp.endsWith(writer), `fieldUpdated.${k}`).toBe(true);
    }
  });

  it('copy, toggle on: the file settings are written with references re-pointed to the new ids', async () => {
    const { good } = await worldFor(kind, 'create');
    const w = await device2(kind);
    const r = await apply(w, text(good), 'copy', { applySettings: true });
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    const d = await dump(w, r.profileId);
    const s = ((d.profileSettings as S[])[0])!;
    expect(s.autoAdvanceMs).toBe(good.profileSettings.autoAdvanceMs);
    expect((d.paths as { id: string }[]).some((p) => p.id === s.activePathId)).toBe(true);
    expect((d.gear as { id: string }[]).some((g) => g.id === s.defaultInterfaceId)).toBe(true);
    expect((d.instruments as { id: string }[]).some((i) => i.id === s.activeInstrumentId)).toBe(true);
  });
});

describe.each(KINDS)('[T015][FR-004] copy drops tombstoned records on %s', (kind) => {
  const copyOf = async (f: File) => {
    const w = await device2(kind);
    const r = await apply(w, text(f), 'copy', { applySettings: true });
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    return { w, d: (await dump(w, r.profileId)) as unknown as Record<string, any[]> & Record<'paths' | 'pathItems' | 'profileSettings' | 'attempts' | 'onboarding' | 'gear' | 'instruments', any[]> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const dead = { deleted: true, deletedBy: 'user' };

  it('a seeded source with deleted gear and a deleted path step: the copy holds live records only, in every store', async () => {
    const { body, w: src } = await (async () => { const { w, b } = await threeProfiles(kind); await seedValid(w, b, 'src'); const r = await (w.svc as any).exportProfile(b); return { w, body: r.text as string }; })(); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(src).toBeTruthy();
    const w = await device2(kind);
    const r = await apply(w, body, 'copy');
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    const d = (await dump(w, r.profileId)) as Record<string, { deleted: boolean }[]>;
    for (const [store, recs] of Object.entries(d)) for (const x of recs) expect(x.deleted, store).toBe(false);
    expect(d.gear).toHaveLength(1);
    expect(d.pathItems).toHaveLength(3);
    expect(d.paths).toHaveLength(2);
    expect(d.packs).toHaveLength(1);
    expect(d.onboarding).toHaveLength(1);
  });

  it('copy preview does not count dropped records', async () => {
    const { w: src, b } = await threeProfiles(kind);
    await seedValid(src, b, 'src');
    const body = ((await (src.svc as any).exportProfile(b)).text) as string; // eslint-disable-line @typescript-eslint/no-explicit-any
    const w = await device2(kind);
    const pv = await preview(w, body, 'copy');
    expect(pv.ok, pv.ok ? '' : pv.reason).toBe(true);
    expect(pv.preview.byKind.added['gear']).toBe(1);
    expect(pv.preview.byKind.added['path steps']).toBe(3);
    expect(pv.preview.byKind.added['paths']).toBe(2);
  });

  it('a tombstoned path: its LIVE steps are dropped with it, and settings.activePathId is removed', async () => {
    const f = validFileV2();
    f.paths[0] = { ...f.paths[0], ...dead }; // 0x60: items 0x70, 0x71 are live but belong to it; settings.activePathId names it
    const { d } = await copyOf(f);
    expect(d.paths).toHaveLength(1);
    expect(d.pathItems).toHaveLength(1); // only the step of the second path
    expect(d.pathItems[0].pathId).toBe(d.paths[0].id);
    expect(d.profileSettings[0].activePathId ?? null).toBe(null);
  });

  it('a tombstoned gear item: settings.defaultInterfaceId is removed', async () => {
    const f = validFileV2();
    f.gear[0] = { ...f.gear[0], ...dead }; // 0x50 is the default interface
    const { d } = await copyOf(f);
    expect(d.gear).toHaveLength(1);
    expect(d.profileSettings[0].defaultInterfaceId ?? null).toBe(null);
  });

  it('a tombstoned instrument: attempt.instrumentId becomes null, onboarding.instrumentIds is filtered, activeInstrumentId becomes null', async () => {
    const f = validFileV2();
    f.instruments[0] = { ...f.instruments[0], ...dead };
    const { d } = await copyOf(f);
    expect(d.instruments).toHaveLength(0);
    expect(d.attempts).toHaveLength(1);
    expect(d.attempts[0].instrumentId).toBe(null);
    expect(d.onboarding[0].instrumentIds).toEqual([]);
    expect(d.profileSettings[0].activeInstrumentId).toBe(null);
    // and the copy re-hashed the changed payload
    const { payloadHash, ...rest } = d.attempts[0];
    expect(payloadHash).toBe(sha256Hex(payloadOf(rest)));
  });
});

describe.each(KINDS)('[T014][FR-004] a deleted profile record on %s', (kind) => {
  it('exportProfile of a deleted profile is refused with a plain reason', async () => {
    const { w, b } = await threeProfiles(kind);
    expect((await w.svc.delete(b)).ok).toBe(true);
    const r = await (w.svc as any).exportProfile(b); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(r.ok).toBe(false);
    expectPlainSafeReason(r.reason);
  });
});

// ---------------------------------------------------------------------------------------------
// Round 3 (gate MINORs): tombstoned file settings, the checked-file cache lifetime, loadProfile failing after the write.

describe.each(KINDS)('[T015][FR-004] copy of a file whose settings are a tombstone on %s', (kind) => {
  it.each([true, false])('applySettings %s: the new profile has ONE live settings record holding DEFAULT_SETTINGS, stamped by its writer', async (applySettings) => {
    const f = validFileV2();
    f.profileSettings = { ...f.profileSettings, deleted: true, deletedBy: 'user' };
    const w = await device2(kind);
    const r = await apply(w, text(f), 'copy', { applySettings });
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    const all = (await dump(w, r.profileId)).profileSettings as S[];
    expect(all).toHaveLength(1);
    const s = all[0]!;
    expect(s.deleted).toBe(false);
    expect(s.deletedBy).toBeUndefined();
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) expect(s[k], k).toEqual(v);
    const writer = w.meta().writerIds[r.profileId]!;
    for (const [k, stamp] of Object.entries(s.fieldUpdated)) expect(stamp.endsWith(writer), `fieldUpdated.${k}`).toBe(true);
  });
});

describe.each(KINDS)('[T015][FR-004] the checked-file cache does not outlive an import or a profile removal on %s', (kind) => {
  async function counted() {
    const { createHash } = await import('node:crypto');
    const calls = { n: 0 };
    const hasher = { sha256Hex: async (t: string) => { calls.n++; return createHash('sha256').update(t, 'utf8').digest('hex'); } };
    const w = await makeWorld(kind, { idBase: 0x9000, hasher });
    await w.svc.start();
    return { w, calls };
  }

  it('(a) preview then apply of the same text hashes the attempts once (cache hit)', async () => {
    const { w, calls } = await counted();
    const body = text(validFileV2());
    expect((await preview(w, body, 'create')).ok).toBe(true);
    expect(calls.n).toBe(1);
    expect((await apply(w, body, 'create')).ok).toBe(true);
    expect(calls.n).toBe(1);
  });

  it('(b) apply, then apply the same text in copy mode: the second apply hashes again', async () => {
    const { w, calls } = await counted();
    const body = text(validFileV2());
    expect((await apply(w, body, 'create')).ok).toBe(true);
    const after = calls.n;
    expect(after).toBeGreaterThan(0);
    expect((await apply(w, body, 'copy')).ok).toBe(true);
    expect(calls.n).toBeGreaterThan(after);
  });

  it('(c) preview, then erase a profile, then apply: the apply hashes again', async () => {
    const { w, calls } = await counted();
    const body = text(validFileV2());
    expect((await preview(w, body, 'create')).ok).toBe(true);
    const before = calls.n;
    const id = (await w.svc.list())[0]!.id;
    expect((await w.svc.erase(id)).ok).toBe(true);
    expect((await apply(w, body, 'create')).ok).toBe(true);
    expect(calls.n).toBeGreaterThan(before);
  });

  it('(c) preview, then delete a profile, then apply: the apply hashes again', async () => {
    const { w, calls } = await counted();
    const bo = (await w.svc.create('Bo')) as { ok: true; id: string };
    w.advance();
    const body = text(validFileV2());
    expect((await preview(w, body, 'create')).ok).toBe(true);
    const before = calls.n;
    expect((await w.svc.delete(bo.id)).ok).toBe(true);
    expect((await apply(w, body, 'create')).ok).toBe(true);
    expect(calls.n).toBeGreaterThan(before);
  });
});

describe.each(KINDS)('[T015][FR-004] restore of the ACTIVE profile when loadProfile fails after the write on %s', (kind) => {
  it('returns ok, keeps the written data, and sets a plain "imported" error on the session', async () => {
    const { dbName } = await import('./__tests__/profileWorld');
    const { memoryRepository, openIdbRepository } = await import('../infrastructure/idb');
    const real = kind === 'idb' ? await openIdbRepository(dbName()) : memoryRepository();
    let armed = false;
    let wrote = false;
    const flaky = {
      ...real,
      durable: real.durable,
      loadMeta: () => real.loadMeta(),
      listProfiles: () => real.listProfiles(),
      loadProfile: (id: string) => { if (wrote) throw new Error('boom: loadProfile'); return real.loadProfile(id); },
      findForeignIds: (s: never, ids: never, p: never) => real.findForeignIds(s, ids, p),
      write: async (ops: never, meta: never) => { await real.write(ops, meta); if (armed) wrote = true; },
      purgeProfile: (id: string, meta: never) => real.purgeProfile(id, meta),
    } as typeof real;
    const w = await makeWorld(kind, { raw: flaky });
    await w.svc.start();
    const a = w.session.getState().profile!.id;
    w.advance();
    const ex = await (w.svc as any).exportProfile(a); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(ex.ok, ex.ok ? '' : ex.reason).toBe(true);
    const f = JSON.parse(ex.text) as File;
    const stamp = `${new Date(T0 - 1000).toISOString()}-0000-${w.meta().writerIds[a]!}`;
    const added = '10000000-0000-4000-8000-0000000000ab';
    f.gear = [...(f.gear ?? []), { id: added, localProfileId: a, created: stamp, updated: stamp, schemaVersion: 1, deleted: false, kind: 'output', name: 'Added by import' }];
    armed = true;
    const r = await apply(w, text(f), 'restore');
    expect(wrote, 'the import write happened').toBe(true);
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    expect(r.profileId).toBe(a);
    wrote = false; // let the check below read the stored data
    expect(((await real.loadProfile(a))!.gear ?? []).some((g) => g.id === added)).toBe(true);
    const err = w.session.getState().error;
    expect(err).toMatch(/imported/);
    expectPlainSafeReason(err);
  });
});
