/**
 * T016 (red) [FR-004]: three service additions the /profiles screen needs.
 *  1. ImportMode 'same': resolves to 'restore' when the file's profile id is on this device (live or deleted), else 'create'.
 *  2. ProfileImportPreview.hasSettings: whether the file carries profileSettings.
 *  3. ProfileServiceDeps.builtInPackIds (required; round 2 moved it off ImportOptions), settingsChoice, discardImportCache.
 * Expected values come from the task brief and from files built by the test fixtures, not from the service.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { KINDS, dump, makeWorld, threeProfiles, type Kind, type World } from './__tests__/profileWorld';
import { FILE_PID, seedValid, text, validFileV2, type File } from './__tests__/profileFile';

/* eslint-disable @typescript-eslint/no-explicit-any */
const apply = (w: World, body: string, mode: string, opts?: object) => (w.svc as any).applyImport(body, mode, opts);
const preview = (w: World, body: string, mode: string, opts?: object) => (w.svc as any).previewImport(body, mode, opts);

/** A device holding a seeded profile "Bo", plus that profile exported as text. */
async function deviceWithExport(kind: Kind) {
  const { w, b } = await threeProfiles(kind);
  await seedValid(w, b, 'dev');
  const r = await w.svc.exportProfile(b);
  if (!r.ok) throw new Error(r.reason);
  return { w, b, body: r.text };
}
const freshDevice = async (kind: Kind) => { const w = await makeWorld(kind, { idBase: 0x9000 }); await w.svc.start(); return w; };

describe.each(KINDS)('[T016][FR-004] ImportMode "same" on %s', (kind) => {
  it('resolves to restore when the profile is live on this device; the preview reports the resolved mode', async () => {
    const { w, body } = await deviceWithExport(kind);
    const r = await preview(w, body, 'same');
    expect(r.ok, r.reason).toBe(true);
    expect(r.preview.mode).toBe('restore');
  });

  it('resolves to restore when the profile is on this device but deleted', async () => {
    const { w, b, body } = await deviceWithExport(kind);
    expect((await w.svc.delete(b)).ok).toBe(true);
    const r = await preview(w, body, 'same');
    expect(r.ok, r.reason).toBe(true);
    expect(r.preview.mode).toBe('restore');
  });

  it('resolves to create when the profile id is not on this device', async () => {
    const w = await freshDevice(kind);
    const r = await preview(w, text(validFileV2()), 'same');
    expect(r.ok, r.reason).toBe(true);
    expect(r.preview.mode).toBe('create');
  });

  it('explicit modes are reported as given', async () => {
    const w = await freshDevice(kind);
    expect((await preview(w, text(validFileV2()), 'copy')).preview.mode).toBe('copy');
    expect((await preview(w, text(validFileV2()), 'create')).preview.mode).toBe('create');
  });

  it('apply "same" on a known profile leaves the same data as apply "restore"', async () => {
    const one = await deviceWithExport(kind);
    const two = await deviceWithExport(kind);
    expect(two.body).toBe(one.body); // identical deterministic worlds
    const a = await apply(one.w, one.body, 'same');
    const b = await apply(two.w, two.body, 'restore');
    expect(a.ok, a.reason).toBe(true);
    expect(b.ok, b.reason).toBe(true);
    expect(a.profileId).toBe(one.b);
    expect(await dump(one.w, one.b)).toEqual(await dump(two.w, two.b));
  });

  it('apply "same" on an unknown profile has the same effect as apply "create"', async () => {
    const one = await freshDevice(kind);
    const two = await freshDevice(kind);
    const a = await apply(one, text(validFileV2()), 'same');
    const b = await apply(two, text(validFileV2()), 'create');
    expect(a.ok, a.reason).toBe(true);
    expect(b.ok, b.reason).toBe(true);
    expect(a.profileId).toBe(FILE_PID);
    expect(await dump(one, FILE_PID)).toEqual(await dump(two, FILE_PID));
  });

  it('apply "same" on a deleted profile brings it back (restore)', async () => {
    const { w, b, body } = await deviceWithExport(kind);
    await w.svc.delete(b);
    const r = await apply(w, body, 'same');
    expect(r.ok, r.reason).toBe(true);
    expect((await w.svc.list()).some((p) => p.id === b)).toBe(true);
    expect((await w.svc.listDeleted()).some((p) => p.id === b)).toBe(false);
  });
});

describe.each(KINDS)('[T016][FR-004] preview.hasSettings on %s', (kind) => {
  it.each(['create', 'copy', 'same'])('is true when the file carries profileSettings (%s)', async (mode) => {
    const w = await freshDevice(kind);
    const r = await preview(w, text(validFileV2()), mode);
    expect(r.ok, r.reason).toBe(true);
    expect(r.preview.hasSettings).toBe(true);
  });

  it.each(['create', 'copy', 'same'])('is false when the file has no profileSettings (%s)', async (mode) => {
    const w = await freshDevice(kind);
    const f: File = validFileV2();
    delete f.profileSettings;
    const r = await preview(w, text(f), mode);
    expect(r.ok, r.reason).toBe(true);
    expect(r.preview.hasSettings).toBe(false);
  });
});

describe.each(KINDS)('[T016][FR-004] ProfileServiceDeps.builtInPackIds on %s', (kind) => {
  const ownPackFile = (): File => {
    const f = validFileV2();
    f.packs = [];
    f.profileSettings.activePackId = 'my-own-pack';
    return f;
  };
  const withPacks = async (ids: readonly string[]) => {
    const w = await makeWorld(kind, { idBase: 0x9000, builtInPackIds: ids });
    await w.svc.start();
    return w;
  };

  it("a service built with ['my-own-pack'] accepts a file whose settings name it (preview and apply)", async () => {
    const w = await withPacks(['my-own-pack']);
    const p = await preview(w, text(ownPackFile()), 'create');
    expect(p.ok, p.reason).toBe(true);
    const a = await apply(w, text(ownPackFile()), 'create');
    expect(a.ok, a.reason).toBe(true);
  });

  it("a service built with ['general-theory'] rejects it, writing nothing", async () => {
    const w = await withPacks(['general-theory']);
    const before = w.writes.length;
    const p = await preview(w, text(ownPackFile()), 'create');
    expect(p.ok).toBe(false);
    expect(p.reason).toBe('The settings name a pack the file doesn’t contain.');
    const a = await apply(w, text(ownPackFile()), 'create');
    expect(a.ok).toBe(false);
    expect(a.reason).toBe('The settings name a pack the file doesn’t contain.');
    expect(w.writes.length).toBe(before);
  });

  it("['general-theory'] still accepts a file naming general-theory", async () => {
    const w = await withPacks(['general-theory']);
    const f = validFileV2();
    f.profileSettings.activePackId = 'general-theory';
    expect((await preview(w, text(f), 'create')).ok).toBe(true);
  });
});

describe.each(KINDS)('[T016][FR-004] preview.settingsChoice on %s', (kind) => {
  it('true when the file has settings and the mode resolves to restore', async () => {
    const { w, body } = await deviceWithExport(kind);
    const r = await preview(w, body, 'same');
    expect(r.preview.mode).toBe('restore');
    expect(r.preview.settingsChoice).toBe(true);
  });

  it('true when the file has settings and the mode is copy', async () => {
    const w = await freshDevice(kind);
    const r = await preview(w, text(validFileV2()), 'copy');
    expect(r.preview.settingsChoice).toBe(true);
  });

  it('false when the mode resolves to create', async () => {
    const w = await freshDevice(kind);
    const r = await preview(w, text(validFileV2()), 'same');
    expect(r.preview.mode).toBe('create');
    expect(r.preview.settingsChoice).toBe(false);
  });

  it('false when the file has no settings, in restore and copy', async () => {
    const { w, body } = await deviceWithExport(kind);
    const f = JSON.parse(body);
    delete f.profileSettings;
    const a = await preview(w, JSON.stringify(f), 'same');
    expect(a.preview.mode).toBe('restore');
    expect(a.preview.settingsChoice).toBe(false);
    const b = await preview(w, JSON.stringify(f), 'copy');
    expect(b.preview.settingsChoice).toBe(false);
  });
});

describe.each(KINDS)('[T016][FR-004] restore asked but the profile is gone on %s', (kind) => {
  it('preview "same" resolves to restore; after an erase, apply "restore" fails and writes nothing', async () => {
    const { w, b, body } = await deviceWithExport(kind);
    const p = await preview(w, body, 'same');
    expect(p.preview.mode).toBe('restore');
    expect((await w.svc.delete(b)).ok).toBe(true);
    expect((await w.svc.erase(b)).ok).toBe(true);
    const writes = w.writes.length;
    const a = await apply(w, body, 'restore');
    expect(a.ok).toBe(false);
    expect(typeof a.reason).toBe('string');
    expect(w.writes.length).toBe(writes);
    expect((await w.raw.listProfiles()).some((x) => x.id === b)).toBe(false);
  });
});

describe.each(KINDS)('[T016][FR-004] discardImportCache on %s', (kind) => {
  const counting = () => {
    let calls = 0;
    const hasher = { sha256Hex: async (t: string) => { calls++; return createHash('sha256').update(t, 'utf8').digest('hex'); } };
    return { hasher, count: () => calls };
  };

  it('is a service method', async () => {
    const w = await freshDevice(kind);
    expect(typeof (w.svc as any).discardImportCache).toBe('function');
  });

  it('a second preview of the same text reuses the parsed file; after discard it is parsed (hashed) again', async () => {
    const c = counting();
    const w = await makeWorld(kind, { idBase: 0x9000, hasher: c.hasher });
    await w.svc.start();
    const body = text(validFileV2());
    expect((await preview(w, body, 'create')).ok).toBe(true);
    const first = c.count();
    expect(first).toBeGreaterThan(0); // the file has an attempt to checksum
    expect((await preview(w, body, 'create')).ok).toBe(true);
    expect(c.count()).toBe(first); // cached
    (w.svc as any).discardImportCache();
    expect((await preview(w, body, 'create')).ok).toBe(true);
    expect(c.count()).toBeGreaterThan(first); // parsed again
  });

  it('apply still works after a discard (it re-checks the file)', async () => {
    const w = await freshDevice(kind);
    const body = text(validFileV2());
    expect((await preview(w, body, 'create')).ok).toBe(true);
    (w.svc as any).discardImportCache();
    const a = await apply(w, body, 'create');
    expect(a.ok, a.reason).toBe(true);
  });
});
