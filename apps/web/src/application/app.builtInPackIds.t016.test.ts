/**
 * T016 round 2 [FR-004]: FretSenseApp takes an optional 5th constructor argument, builtInPackIds, handed to its
 * ProfileService. Omitted, the default is the domain's default pack id (the default activePackId of new settings).
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FretSenseApp } from './app';
import type { Hasher, IdGenerator } from './ports';
import { DEFAULT_SETTINGS } from './profileDefaults';
import { memoryRepository } from '../infrastructure/idb';
import { text, validFileV2, type File } from './__tests__/profileFile';

const sha256: Hasher = { sha256Hex: async (t) => createHash('sha256').update(t, 'utf8').digest('hex') };
const ids = (): IdGenerator => { let n = 0; return { uuid: () => `00000000-0000-4000-8000-${(++n + 0xa000).toString(16).padStart(12, '0')}` }; };
const clock = () => { let t = Date.UTC(2026, 10, 22, 12); return { now: () => (t += 1000) }; };
const ownPackFile = (): File => { const f = validFileV2(); f.packs = []; f.profileSettings.activePackId = 'my-own-pack'; return f; };

describe('[T016][FR-004] FretSenseApp builtInPackIds', () => {
  it("with ['my-own-pack'] passed as the 5th argument, a file naming that pack previews fine", async () => {
    const app = new FretSenseApp(memoryRepository(), clock(), ids(), sha256, ['my-own-pack']);
    await app.bootstrap();
    const r = await app.profiles.previewImport(text(ownPackFile()), 'create');
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
  });

  it('omitted, the default is the domain default pack id: such a file is accepted, an unknown pack is not', async () => {
    const app = new FretSenseApp(memoryRepository(), clock(), ids(), sha256);
    await app.bootstrap();
    expect(DEFAULT_SETTINGS.activePackId).toBe('general-theory');
    const known = validFileV2();
    known.profileSettings.activePackId = DEFAULT_SETTINGS.activePackId;
    expect((await app.profiles.previewImport(text(known), 'create')).ok).toBe(true);
    expect((await app.profiles.previewImport(text(ownPackFile()), 'create')).ok).toBe(false);
  });

  it("a fresh app's own export restores cleanly (preview 'same' resolves to restore)", async () => {
    const app = new FretSenseApp(memoryRepository(), clock(), ids(), sha256);
    await app.bootstrap();
    const id = app.getState().profile!.id;
    const ex = await app.profiles.exportProfile(id);
    if (!ex.ok) throw new Error(ex.reason);
    const r = await app.profiles.previewImport(ex.text, 'same');
    expect(r.ok, r.ok ? '' : r.reason).toBe(true);
    if (r.ok) expect(r.preview.mode).toBe('restore');
  });
});
