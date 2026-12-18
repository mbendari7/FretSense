/**
 * T016b (red) [FR-003, FR-019, FR-020]: ProfileService.restore(id): Result. Un-deletes the profile record and every
 * record the profile delete hid (deletedBy 'profile'); records the user deleted first stay deleted. One write, new
 * `updated` stamps, same ids, no switch. Expected values come from the spec text, not from the implementation:
 * the "before" side is read from the repository right after delete().
 */
import { describe, expect, it } from 'vitest';
import { memoryRepository, openIdbRepository } from '../infrastructure/idb';
import type { Repository } from './ports';
import { KINDS, dbName, dump, makeWorld, threeProfiles, type Kind, type World } from './__tests__/profileWorld';
import { expectPlainSafeReason, seedValid } from './__tests__/profileFile';

/* eslint-disable @typescript-eslint/no-explicit-any */
const restore = (w: World, id: string) => (w.svc as any).restore(id) as Promise<{ ok: boolean; reason?: string }>;
type Rec = Record<string, any>;
const flat = (d: Record<string, unknown[]>): { store: string; r: Rec }[] =>
  Object.entries(d).flatMap(([store, rs]) => (rs as Rec[]).map((r) => ({ store, r })));

/** Bo seeded with data (including records the USER deleted), then deleted as a profile. */
async function deletedBo(kind: Kind) {
  const { w, a, b, c } = await threeProfiles(kind);
  const seeded = await seedValid(w, b, 'dev');
  w.advance();
  w.advance();
  expect((await w.svc.delete(b)).ok).toBe(true);
  w.advance();
  return { w, a, b, c, seeded };
}

describe.each(KINDS)('[T016b][FR-003] restore on %s', (kind) => {
  it('is a service method', async () => {
    const { w } = await threeProfiles(kind);
    expect(typeof (w.svc as any).restore).toBe('function');
  });

  it('un-deletes the profile and every profile-deleted record, keeping ids, with newer updated stamps and no deleted/deletedBy keys', async () => {
    const { w, b } = await deletedBo(kind);
    const before = await dump(w, b);
    const hidden = flat(before).filter((x) => x.r.deletedBy === 'profile');
    expect(hidden.length).toBeGreaterThan(5); // the profile record plus most seeded records
    const r = await restore(w, b);
    expect(r.ok, r.reason).toBe(true);
    const after = await dump(w, b);
    for (const { store, r: old } of hidden) {
      const now = (after[store] as Rec[]).find((x) => x.id === old.id);
      expect(now, `${store} ${old.id} still exists with the same id`).toBeTruthy();
      expect(now!.deleted === true, `${store} not deleted`).toBe(false);
      expect('deletedBy' in now!, `${store} has no deletedBy key`).toBe(false);
      // HLC text: ISO time, then a fixed-width counter, then the writer: a later stamp sorts later as text.
      expect(now!.updated > old.updated, `${store}: ${now!.updated} > ${old.updated}`).toBe(true);
    }
    expect((after.localProfiles![0] as Rec).deleted === true).toBe(false);
  });

  it('records the USER deleted first stay deleted, untouched (updated unchanged)', async () => {
    const { w, b, seeded } = await deletedBo(kind);
    const before = await dump(w, b);
    const userDeleted = flat(before).filter((x) => x.r.deletedBy === 'user');
    expect(userDeleted.map((x) => x.r.id)).toEqual(expect.arrayContaining([seeded.goneGear.id, seeded.goneItem.id]));
    expect((await restore(w, b)).ok).toBe(true);
    const after = await dump(w, b);
    for (const { store, r: old } of userDeleted) {
      expect((after[store] as Rec[]).find((x) => x.id === old.id)).toEqual(old);
    }
  });

  it('keeps every id: the same ids before and after, per store', async () => {
    const { w, b } = await deletedBo(kind);
    const ids = (d: Record<string, unknown[]>) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, (v as Rec[]).map((x) => x.id).sort()]));
    const before = ids(await dump(w, b));
    expect((await restore(w, b)).ok).toBe(true);
    expect(ids(await dump(w, b))).toEqual(before);
  });

  it('leaves the other profiles and the active profile untouched', async () => {
    const { w, a, b, c } = await deletedBo(kind);
    const beforeA = await dump(w, a);
    const beforeC = await dump(w, c);
    const metaBefore = w.meta().activeLocalProfileId;
    expect((await restore(w, b)).ok).toBe(true);
    expect(await dump(w, a)).toEqual(beforeA);
    expect(await dump(w, c)).toEqual(beforeC);
    expect(w.meta().activeLocalProfileId).toBe(metaBefore);
    expect(w.meta().activeLocalProfileId).toBe(a);
    expect(w.session.getState().profile!.id).toBe(a);
  });

  it('is exactly one repository write', async () => {
    const { w, b } = await deletedBo(kind);
    const n = w.writes.length;
    expect((await restore(w, b)).ok).toBe(true);
    expect(w.writes.length).toBe(n + 1);
    expect(w.purges).toHaveLength(0);
  });

  it('afterwards list() includes it and listDeleted() does not', async () => {
    const { w, b } = await deletedBo(kind);
    expect((await w.svc.listDeleted()).map((p) => p.id)).toContain(b);
    expect((await restore(w, b)).ok).toBe(true);
    expect((await w.svc.list()).map((p) => p.id)).toContain(b);
    expect((await w.svc.listDeleted()).map((p) => p.id)).not.toContain(b);
  });

  it('a restored profile can be switched to and shows its data', async () => {
    const { w, b, seeded } = await deletedBo(kind);
    expect((await restore(w, b)).ok).toBe(true);
    expect((await w.svc.switchTo(b)).ok).toBe(true);
    expect(w.session.getState().instruments.map((i) => i.id)).toContain(seeded.inst.id);
  });

  it('refuses a live profile, an unknown id and an erased profile with a plain reason', async () => {
    const { w, a, b } = await deletedBo(kind);
    const n = w.writes.length;
    const live = await restore(w, a);
    expect(live.ok).toBe(false);
    expectPlainSafeReason(live.reason);
    const unknown = await restore(w, '00000000-0000-4000-8000-00000000dead');
    expect(unknown.ok).toBe(false);
    expectPlainSafeReason(unknown.reason);
    expect((await w.svc.erase(b)).ok).toBe(true);
    const erased = await restore(w, b);
    expect(erased.ok).toBe(false);
    expectPlainSafeReason(erased.reason);
    expect(w.writes.length).toBe(n); // erase purges (not a write); the refusals wrote nothing
  });
});

describe.each(KINDS)('[T016b][FR-020] a failing write changes nothing on %s', (kind) => {
  it('returns ok:false and leaves every record, meta and the lists as they were', async () => {
    const base: Repository = kind === 'idb' ? await openIdbRepository(dbName()) : memoryRepository();
    let failing = false;
    const raw: Repository = { ...base, write: async (ops, meta) => { if (failing) throw new Error('disk full'); return base.write(ops, meta); } };
    const w = await makeWorld(kind, { raw });
    await w.svc.start();
    const a = w.session.getState().profile!.id;
    w.advance();
    const b = ((await w.svc.create('Bo')) as { id: string }).id;
    w.advance();
    await seedValid(w, b, 'dev');
    expect((await w.svc.delete(b)).ok).toBe(true);
    const before = await dump(w, b);
    const metaBefore = await w.raw.loadMeta();
    failing = true;
    const r = await restore(w, b);
    failing = false;
    expect(r.ok).toBe(false);
    expectPlainSafeReason(r.reason);
    expect(await dump(w, b)).toEqual(before);
    expect(await w.raw.loadMeta()).toEqual(metaBefore);
    expect((await w.svc.listDeleted()).map((p) => p.id)).toContain(b);
    expect(w.session.getState().profile!.id).toBe(a);
  });
});

describe.each(KINDS)('[T016b][FR-020] restore rolls back its meta change when loading fails on %s', (kind) => {
  it('returns ok:false and leaves meta writerIds as they were', async () => {
    const base: Repository = kind === 'idb' ? await openIdbRepository(dbName()) : memoryRepository();
    let failLoad = false;
    const raw: Repository = { ...base, loadProfile: async (id) => { if (failLoad) throw new Error('read failed'); return base.loadProfile(id); } };
    const w = await makeWorld(kind, { raw });
    await w.svc.start();
    w.advance();
    const b = ((await w.svc.create('Bo')) as { id: string }).id;
    w.advance();
    await seedValid(w, b, 'dev');
    expect((await w.svc.delete(b)).ok).toBe(true);
    // forget this profile's writer id, so a restore would have to add one
    const m = w.session.getMeta();
    const { [b]: _gone, ...writerIds } = m.writerIds;
    w.session.setMeta({ ...m, writerIds });
    const before = structuredClone(w.session.getMeta().writerIds);
    failLoad = true;
    const r = await restore(w, b);
    failLoad = false;
    expect(r.ok).toBe(false);
    expect(w.session.getMeta().writerIds).toEqual(before);
    expect((await w.svc.listDeleted()).map((p) => p.id)).toContain(b);
  });
});
