/**
 * T016 (red, test-first) [FR-001, FR-002, FR-003, FR-004, FR-018]: the /profiles screen. US1 scenarios 1-4.
 * Expected texts come from the task brief and spec 016 (Clarifications 2026-12-17), not from an implementation.
 * Runs on the real FretSenseApp over memoryRepository. Accessibility: axe-core via ui/__tests__/axe.ts (ADR-0015, Proposed).
 */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { FretSenseApp } from '../../application/app';
import type { Hasher, IdGenerator } from '../../application/ports';
import { memoryRepository } from '../../infrastructure/idb';
import { AppContext } from '../hooks';
import { Layout } from '../Layout';
import { expectNoAxeViolations } from '../__tests__/axe';
import { installLayoutMock } from '../__tests__/layout-mock';
import { uid, text as jsonText, validFileV2, type File as FileJson } from '../../application/__tests__/profileFile';
import { ProfilesScreen } from './ProfilesScreen';

const sha256: Hasher = { sha256Hex: async (t) => createHash('sha256').update(t, 'utf8').digest('hex') };
let seq = 0;
const ids = (): IdGenerator => {
  const prefix = (0x9000 + ++seq).toString(16).padStart(8, '0');
  let n = 0;
  return { uuid: () => `${prefix}-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}` };
};

/** Default profile "Me" with one guitar, plus any extra named profiles (created, not switched to). */
async function makeApp(...extra: string[]) {
  let t = Date.UTC(2026, 10, 22, 12);
  const app = new FretSenseApp(memoryRepository(), { now: () => (t += 1000) }, ids(), sha256);
  await app.bootstrap();
  await app.addPreset('guitar6-standard');
  const made: Record<string, string> = {};
  for (const name of extra) {
    const r = await app.profiles.create(name);
    if (!r.ok) throw new Error(r.reason);
    made[name] = r.id;
  }
  return { app, made, meId: app.getState().profile!.id };
}
type Made = Awaited<ReturnType<typeof makeApp>>;

/** Renders and waits for the asynchronous profile list (the live list always has the active profile's row). */
async function renderScreen(app: FretSenseApp) {
  const r = render(
    <AppContext.Provider value={app}>
      <MemoryRouter initialEntries={['/profiles']}>
        <main><ProfilesScreen /></main>
      </MemoryRouter>
    </AppContext.Provider>,
  );
  await screen.findAllByRole('button', { name: /^Rename/ });
  return r;
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
const rowOf = (name: string) => {
  const r = screen.getAllByRole('listitem').find((li) => norm(li.textContent).includes(name) && within(li).queryByRole('button', { name: /^Rename/ }));
  if (!r) throw new Error(`no live row for ${name}`);
  return r;
};
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const dialog = () => screen.getByRole('dialog');
const buttonNames = (d: HTMLElement) => within(d).getAllByRole('button').map((b) => norm(b.getAttribute('aria-label') ?? b.textContent).trim());

const findDeletedSection = () => screen.findByRole("region", { name: /Deleted profiles/ });

/** A File whose text() we control (jsdom's is not relied on) and whose size can be faked. */
function mkFile(content: string, name = 'profile.json', size?: number) {
  const f = new File([content], name, { type: 'application/json' });
  const read = vi.fn(async () => content);
  Object.defineProperty(f, 'text', { value: read });
  if (size !== undefined) Object.defineProperty(f, 'size', { value: size });
  return { file: f, read };
}
const fileInput = (c: HTMLElement) => c.querySelector('input[type="file"]') as HTMLInputElement;
function pick(c: HTMLElement, file: File) {
  fireEvent.change(fileInput(c), { target: { files: [file] } });
}

/** The service's own export of a profile, as text (the file a user would have saved). */
async function exportText(app: FretSenseApp, id: string) {
  const r = await app.profiles.exportProfile(id);
  if (!r.ok) throw new Error(r.reason);
  return r.text;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('[T016][FR-001] page basics', () => {
  it('has exactly one h1, "Profiles"', async () => {
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const h1s = container.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(h1s[0]!.textContent).toBe('Profiles');
  });

  it('keeps one h1 while the instrument picker shows for a new profile', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    await user.type(screen.getByLabelText('Profile name'), 'Dee');
    await user.click(btn('Add profile'));
    await screen.findByRole('heading', { name: 'What do you play?' });
    expect(container.querySelectorAll('h1')).toHaveLength(1);
  });

  it('says profiles are not a lock and that nothing leaves the device', async () => {
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const t = norm(container.textContent);
    expect(t).toContain('not a lock');
    expect(t).toContain('Nothing leaves this device');
  });

  it('has the active-profile link to /profiles in the top nav (replaces the plain "Profiles" link, T016a)', async () => {
    const { app } = await makeApp();
    render(
      <AppContext.Provider value={app}>
        <MemoryRouter initialEntries={['/profiles']}>
          <Routes><Route element={<Layout />}><Route path="/profiles" element={<ProfilesScreen />} /></Route></Routes>
        </MemoryRouter>
      </AppContext.Provider>,
    );
    const link = within(screen.getByRole('navigation', { name: 'Secondary' })).getByRole('link', { name: 'Active profile: Me. Manage profiles' });
    expect(link.getAttribute('href')).toBe('/profiles');
  });
});

describe('[T016][FR-001][FR-002] list and switch (US1 scenario 2)', () => {
  it('lists every live profile by name and marks only the active one "In use"', async () => {
    const { app } = await makeApp('Bo', 'Cy');
    await renderScreen(app);
    for (const n of ['Me', 'Bo', 'Cy']) expect(norm(rowOf(n).textContent)).toContain(n);
    const inUse = (li: HTMLElement) => /In use/.test(li.textContent ?? ''); // T016d: visible text, not only aria-current
    expect(inUse(rowOf('Me'))).toBe(true);
    expect(inUse(rowOf('Bo'))).toBe(false);
    expect(inUse(rowOf('Cy'))).toBe(false);
  });

  it('offers "Switch to <name>" only for profiles that are not in use', async () => {
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    expect(within(rowOf('Bo')).getByRole('button', { name: 'Switch to Bo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Switch to Me' })).toBeNull();
  });

  it('switching changes the app profile and announces "Now using Bo."', async () => {
    const user = userEvent.setup();
    const { app, made } = await makeApp('Bo');
    await renderScreen(app);
    await user.click(screen.getByRole('button', { name: 'Switch to Bo' }));
    const msg = await screen.findByText('Now using Bo.');
    expect(msg.closest('[role="status"]') ?? msg.getAttribute('role')).toBeTruthy();
    expect(app.getState().profile!.id).toBe(made['Bo']);
    expect(screen.queryByRole('button', { name: 'Switch to Bo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Switch to Me' })).toBeTruthy();
  });
});

describe('[T016][FR-001] add (US1 scenario 1)', () => {
  it('an empty name shows the service reason as a field error and creates nothing', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    await renderScreen(app);
    await user.click(btn('Add profile'));
    const input = screen.getByLabelText('Profile name');
    await waitFor(() => expect(input.getAttribute('aria-invalid')).toBe('true'));
    const describedBy = input.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const err = document.getElementById(describedBy!.split(' ')[0]!)!;
    expect(err.textContent).toContain('Give the profile a name.');
    const live = [...document.querySelectorAll('[role="alert"],[role="status"]')].some((e) => (e.textContent ?? '').includes('Give the profile a name.'));
    expect(live || ['alert', 'status'].includes(err.getAttribute('role') ?? '') || err.getAttribute('aria-live') !== null).toBe(true);
    expect(await app.profiles.list()).toHaveLength(1);
  });

  it('a valid name creates the profile, switches to it, and asks for an instrument first', async () => {
    const user = userEvent.setup();
    const { app, meId } = await makeApp();
    await renderScreen(app);
    await user.type(screen.getByLabelText('Profile name'), 'Dee');
    await user.click(btn('Add profile'));
    await screen.findByText(/^Now using Dee./);
    expect(app.getState().profile!.displayName).toBe('Dee');
    expect(app.getState().instruments).toHaveLength(0);
    expect(await screen.findByRole('heading', { name: 'What do you play?' })).toBeTruthy();
    expect((await app.profiles.list()).map((p) => p.displayName).sort()).toEqual(['Dee', 'Me']);
    // the previous profile's data is unchanged
    await app.profiles.switchTo(meId);
    expect(app.getState().instruments).toHaveLength(1);
    expect(app.getState().profile!.displayName).toBe('Me');
  });
});

describe('[T016][FR-001] rename', () => {
  it('opens an inline input prefilled with the name; Save renames', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    const row = rowOf('Bo');
    await user.click(within(row).getByRole('button', { name: /^Rename/ }));
    const input = within(row).getByRole('textbox') as HTMLInputElement;
    expect(input.value).toBe('Bo');
    expect(input.labels?.length ?? 0).toBeGreaterThan(0);
    await user.clear(input);
    await user.type(input, 'Boo');
    await user.click(within(row).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(row).queryByRole('textbox')).toBeNull());
    expect(norm(row.textContent)).toContain('Boo');
    expect((await app.profiles.list()).map((p) => p.displayName)).toContain('Boo');
  });

  it('an invalid name shows the reason as a field error and keeps the old name', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    const row = rowOf('Bo');
    await user.click(within(row).getByRole('button', { name: /^Rename/ }));
    const input = within(row).getByRole('textbox');
    await user.clear(input);
    await user.click(within(row).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(input.getAttribute('aria-invalid')).toBe('true'));
    const err = document.getElementById(input.getAttribute('aria-describedby')!.split(' ')[0]!)!;
    expect(err.textContent).toContain('Give the profile a name.');
    expect((await app.profiles.list()).map((p) => p.displayName)).toContain('Bo');
  });

  it('Cancel closes the input without renaming', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    const row = rowOf('Bo');
    await user.click(within(row).getByRole('button', { name: /^Rename/ }));
    await user.type(within(row).getByRole('textbox'), 'xyz');
    await user.click(within(row).getByRole('button', { name: 'Cancel' }));
    expect(within(row).queryByRole('textbox')).toBeNull();
    expect((await app.profiles.list()).map((p) => p.displayName)).toContain('Bo');
  });
});

describe('[T016][FR-003] delete (US1 scenario 3)', () => {
  async function openDelete(m: Made) {
    const user = userEvent.setup();
    await renderScreen(m.app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Delete/ }));
    return user;
  }

  it('opens a dialog "Delete Bo?" that says hidden, not erased and names Erase permanently', async () => {
    await openDelete(await makeApp('Bo'));
    const d = dialog();
    expect(d.getAttribute('aria-modal')).toBe('true');
    const h = within(d).getByRole('heading', { name: 'Delete Bo?' });
    await waitFor(() => expect(document.activeElement).toBe(h));
    expect(norm(d.textContent)).toContain('hidden, not erased');
    expect(norm(d.textContent)).toContain('Erase permanently');
  });

  it('puts the safe choice first: "Keep profile", then "Delete profile"', async () => {
    await openDelete(await makeApp('Bo'));
    expect(buttonNames(dialog())).toEqual(['Keep profile', 'Delete profile']);
  });

  it('Escape closes it and deletes nothing', async () => {
    const m = await makeApp('Bo');
    const user = await openDelete(m);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await m.app.profiles.list()).map((p) => p.displayName)).toContain('Bo');
    expect(await m.app.profiles.listDeleted()).toHaveLength(0);
  });

  it('"Keep profile" closes it and deletes nothing', async () => {
    const m = await makeApp('Bo');
    const user = await openDelete(m);
    await user.click(within(dialog()).getByRole('button', { name: 'Keep profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await m.app.profiles.listDeleted()).toHaveLength(0);
  });

  it('confirming hides the profile: gone from the live list, listed under "Deleted profiles"', async () => {
    const m = await makeApp('Bo');
    const user = await openDelete(m);
    await user.click(within(dialog()).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Switch to Bo' })).toBeNull());
    expect(norm((await findDeletedSection()).textContent)).toContain('Bo');
    expect((await m.app.profiles.listDeleted()).map((p) => p.displayName)).toEqual(['Bo']);
    expect((await m.app.profiles.list()).map((p) => p.displayName)).toEqual(['Me']);
  });

  it('a deleted profile offers Restore and "Erase permanently…" (no switch, rename or export)', async () => {
    const m = await makeApp('Bo');
    const user = await openDelete(m);
    await user.click(within(dialog()).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const section = (await findDeletedSection());
    expect(within(section).getByRole('button', { name: /^Erase permanently…/ })).toBeTruthy();
    expect(within(section).getByRole('button', { name: 'Restore Bo' })).toBeTruthy();
    expect(within(section).queryByRole('button', { name: /^(Switch|Rename|Export)/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Erase permanently…/ })).toHaveLength(1);
  });

  it('there is no "Deleted profiles" section and no erase button while nothing is deleted', async () => {
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    expect(screen.queryByRole('region', { name: /Deleted profiles/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Erase permanently/ })).toBeNull();
  });
});

describe('[T016][FR-003] erase permanently (double confirm)', () => {
  async function deletedBo() {
    const m = await makeApp('Bo');
    await m.app.profiles.delete(m.made['Bo']!);
    const user = userEvent.setup();
    await renderScreen(m.app);
    await user.click(within((await findDeletedSection())).getByRole('button', { name: /^Erase permanently…/ }));
    return { m, user };
  }

  it('step 1: "Erase Bo permanently?" says it can\'t be undone and exports are not removed; Cancel comes first', async () => {
    await deletedBo();
    const d = dialog();
    const h = within(d).getByRole('heading', { name: 'Erase Bo permanently?' });
    await waitFor(() => expect(document.activeElement).toBe(h));
    expect(norm(d.textContent)).toContain("can't be undone");
    expect(norm(d.textContent)).toContain('Files you exported are not removed');
    expect(buttonNames(d)).toEqual(['Cancel', 'Continue']);
  });

  it('Cancel (and Escape) at step 1 erases nothing', async () => {
    const { m, user } = await deletedBo();
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await m.app.profiles.listDeleted()).map((p) => p.displayName)).toEqual(['Bo']);
    await user.click(within((await findDeletedSection())).getByRole('button', { name: /^Erase permanently…/ }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await m.app.profiles.listDeleted()).toHaveLength(1);
  });

  it('step 2 needs a final "Erase permanently" (Cancel first); only then is the profile gone from both lists', async () => {
    const { m, user } = await deletedBo();
    await user.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    expect(await m.app.profiles.listDeleted()).toHaveLength(1); // not yet
    const d2 = dialog();
    const names = buttonNames(d2);
    expect(names[0]).toBe('Cancel');
    expect(names).toContain('Erase permanently');
    await user.click(within(d2).getByRole('button', { name: 'Erase permanently' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await m.app.profiles.listDeleted()).toHaveLength(0);
    expect((await m.app.profiles.list()).map((p) => p.displayName)).toEqual(['Me']);
    expect(screen.queryByRole('region', { name: /Deleted profiles/ })).toBeNull();
    expect(screen.queryAllByRole('listitem').some((li) => norm(li.textContent).includes('Bo'))).toBe(false);
  });

  it('Cancel at step 2 erases nothing', async () => {
    const { m, user } = await deletedBo();
    await user.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await m.app.profiles.listDeleted()).toHaveLength(1);
  });
});

describe('[T016][FR-004] export', () => {
  let create: ReturnType<typeof vi.fn>;
  let clicks: { mock: { calls: unknown[] } };
  beforeEach(() => {
    create = vi.fn(() => 'blob:fake');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
    clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  async function openExport() {
    const user = userEvent.setup();
    const m = await makeApp('Bo');
    await renderScreen(m.app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Export/ }));
    return { m, user };
  }

  it('lists the contents in plain words and warns it is not encrypted, with the shared-device advice', async () => {
    await openExport();
    const d = dialog();
    expect(within(d).getByRole('heading', { level: 2 })).toBeTruthy();
    const t = norm(d.textContent).toLowerCase();
    for (const w of ['gear', 'settings', 'paths', 'packs', 'onboarding answers', 'progress']) expect(t, w).toContain(w);
    expect(t).toContain("isn't encrypted");
    expect(t).toContain('shared device');
    expect(t).toMatch(/delete the downloaded/);
  });

  it('Escape closes it without downloading', async () => {
    const { user } = await openExport();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(create).not.toHaveBeenCalled();
  });

  it('"Download file" builds a Blob of the v2 export for that profile and clicks a download link', async () => {
    const { m, user } = await openExport();
    await user.click(within(dialog()).getByRole('button', { name: 'Download file' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    const blob = create.mock.calls[0]![0] as Blob;
    expect(blob).toBeInstanceOf(Blob);
    const body = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsText(blob); });
    const parsed = JSON.parse(body);
    expect(parsed.format).toBe('fretsense-profile-export');
    expect(parsed.schemaVersion).toBe(2);
    expect(parsed.localProfile.id).toBe(m.made['Bo']);
    await waitFor(() => expect(clicks.mock.calls.length).toBeGreaterThan(0));
  });
});

describe('[T016][FR-004] import', () => {
  const imported = (): FileJson => {
    const f = validFileV2();
    // one more step than the base fixture: 2 paths, 4 path steps
    f.pathItems.push({ ...f.pathItems[1], id: uid(0x73), orderKey: 'q', reason: 'Extra' });
    return f;
  };

  it('has an "Import a profile file" button and a file input, and NO mode radios before a file is chosen (T016c)', async () => {
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    expect(btn('Import a profile file')).toBeTruthy();
    expect(fileInput(container)).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('refuses a file over 50 MB with a plain message and never reads it', async () => {
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const { file, read } = mkFile('{}', 'big.json', 50 * 1024 * 1024 + 1);
    const reader = vi.spyOn(FileReader.prototype, 'readAsText');
    pick(container, file);
    expect(await screen.findByText(/50 MB/)).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
    expect(reader).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await app.profiles.list()).toHaveLength(1);
  });

  it('a hostile file shows the service reason and writes nothing', async () => {
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const bad = '{ this is not json';
    const expected = await app.profiles.previewImport(bad, 'create');
    expect(expected.ok).toBe(false);
    const write = vi.spyOn(app.profiles, 'applyImport');
    pick(container, mkFile(bad).file);
    await waitFor(() => expect(norm(container.textContent)).toContain(norm((expected as { reason: string }).reason)));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(await app.profiles.list()).toHaveLength(1);
  });

  it('a new profile id previews as "Add Imported Ivy", with counts as plain sentences naming kinds', async () => {
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    pick(container, mkFile(jsonText(imported())).file);
    const d = await screen.findByRole('dialog');
    const t = norm(d.textContent);
    expect(within(d).getByRole('heading', { name: 'Add Imported Ivy' })).toBeTruthy();
    expect(t).toContain('2 paths');
    expect(t).toContain('4 path steps');
    expect(t).not.toContain('pathItems');
    expect(within(d).queryByRole('checkbox', { name: 'Apply settings from this file' })).toBeNull(); // create: everything is taken
  });

  it('a profile that is on this device previews as "Restore" and offers "Apply settings from this file", off by default', async () => {
    const { app, made } = await makeApp('Bo');
    const body = await exportText(app, made['Bo']!);
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    expect(norm(d.textContent)).toContain('Restore');
    const cb = within(d).getByRole('checkbox', { name: 'Apply settings from this file' }) as HTMLInputElement;
    expect(cb.checked).toBe(false);
  });

  it('the checkbox is not shown when the file has no settings', async () => {
    const { app, made } = await makeApp('Bo');
    const f = JSON.parse(await exportText(app, made['Bo']!));
    delete f.profileSettings;
    const { container } = await renderScreen(app);
    pick(container, mkFile(JSON.stringify(f)).file);
    const d = await screen.findByRole('dialog');
    expect(norm(d.textContent)).toContain('Restore');
    expect(within(d).queryByRole('checkbox')).toBeNull();
  });

  it('"Import as a separate copy instead" previews as "Copy Imported Ivy as a new profile", offers the settings checkbox, and applies mode copy', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const apply = vi.spyOn(app.profiles, 'applyImport');
    pick(container, mkFile(jsonText(imported())).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    expect(await within(d).findByRole('heading', { name: 'Copy Imported Ivy as a new profile' })).toBeTruthy();
    expect(within(d).getByRole('checkbox', { name: 'Apply settings from this file' })).toBeTruthy();
    await user.click(within(d).getByRole('button', { name: 'Import' }));
    await screen.findByText(/^Import finished: /);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]![1]).toBe('copy');
    expect((await app.profiles.list()).filter((p) => p.displayName === 'Imported Ivy')).toHaveLength(1);
  });

  it('Import applies, closes the dialog and announces "Import finished."; the settings option is passed as chosen', async () => {
    const user = userEvent.setup();
    const { app, made } = await makeApp('Bo');
    const body = await exportText(app, made['Bo']!);
    const { container } = await renderScreen(app);
    const apply = vi.spyOn(app.profiles, 'applyImport');
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('checkbox', { name: 'Apply settings from this file' }));
    await user.click(within(d).getByRole('button', { name: 'Import' }));
    const msg = await screen.findByText(/^Import finished: /);
    expect(msg.closest('[role="status"]') ?? msg.getAttribute('role')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]![2]).toMatchObject({ applySettings: true });
  });

  it('without ticking the box, applySettings is not requested', async () => {
    const user = userEvent.setup();
    const { app, made } = await makeApp('Bo');
    const body = await exportText(app, made['Bo']!);
    const { container } = await renderScreen(app);
    const apply = vi.spyOn(app.profiles, 'applyImport');
    pick(container, mkFile(body).file);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import' }));
    await screen.findByText(/^Import finished: /);
    expect(Boolean((apply.mock.calls[0]![2] as { applySettings?: boolean } | undefined)?.applySettings)).toBe(false);
  });

  it('Cancel (and Escape) writes nothing', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const apply = vi.spyOn(app.profiles, 'applyImport');
    pick(container, mkFile(jsonText(imported())).file);
    const d = await screen.findByRole('dialog');
    expect(buttonNames(d).indexOf('Cancel')).toBeLessThan(buttonNames(d).indexOf('Import'));
    await user.click(within(d).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    pick(container, mkFile(jsonText(imported())).file);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(apply).not.toHaveBeenCalled();
    expect(await app.profiles.list()).toHaveLength(1);
  });
});

describe('[T016][FR-018] privacy: no network during export or import', () => {
  it('makes no fetch, XMLHttpRequest or beacon call', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const xhrOpen = vi.spyOn(XMLHttpRequest.prototype, 'open');
    const xhrSend = vi.spyOn(XMLHttpRequest.prototype, 'send');
    const beacon = vi.fn();
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, writable: true, value: beacon });
    const create = vi.fn(() => 'blob:x');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const user = userEvent.setup();
    const { app, made } = await makeApp('Bo');
    const body = await exportText(app, made['Bo']!);
    const { container } = await renderScreen(app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Export/ }));
    await user.click(within(dialog()).getByRole('button', { name: 'Download file' }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    await user.keyboard('{Escape}');
    pick(container, mkFile(body).file);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import' }));
    await screen.findByText(/^Import finished: /);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrOpen).not.toHaveBeenCalled();
    expect(xhrSend).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
  });
});

describe('[T016] accessibility: axe, keyboard, 390 px', () => {
  it('list: no axe violations', async () => {
    const { app } = await makeApp('Bo');
    const { container } = await renderScreen(app);
    await expectNoAxeViolations(container);
  });

  it('add error: no axe violations', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    await user.click(btn('Add profile'));
    await waitFor(() => expect(screen.getByLabelText('Profile name').getAttribute('aria-invalid')).toBe('true'));
    await expectNoAxeViolations(container);
  });

  it('rename open: no axe violations', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    const { container } = await renderScreen(app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Rename/ }));
    await expectNoAxeViolations(container);
  });

  it('delete dialog, erase dialogs and the deleted list: no axe violations', async () => {
    const user = userEvent.setup();
    const m = await makeApp('Bo', 'Cy');
    const { container } = await renderScreen(m.app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Delete/ }));
    await expectNoAxeViolations(container);
    await user.click(within(dialog()).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await expectNoAxeViolations(container);
    await user.click(within((await findDeletedSection())).getByRole('button', { name: /^Erase permanently…/ }));
    await expectNoAxeViolations(container);
    await user.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    await expectNoAxeViolations(container);
  });

  it('export dialog: no axe violations', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:x') });
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    const { container } = await renderScreen(app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Export/ }));
    await expectNoAxeViolations(container);
  });

  it('import preview dialog and a refused file: no axe violations', async () => {
    const { app, made } = await makeApp('Bo');
    const body = await exportText(app, made['Bo']!);
    const { container } = await renderScreen(app);
    pick(container, mkFile('{}', 'big.json', 60 * 1024 * 1024).file);
    await screen.findByText(/50 MB/);
    await expectNoAxeViolations(container);
    pick(container, mkFile(body).file);
    await screen.findByRole('dialog');
    await expectNoAxeViolations(container);
  });

  it('every control is reachable with Tab', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    const seen: string[] = [];
    for (let i = 0; i < 40; i++) {
      await user.tab();
      const el = document.activeElement as HTMLElement;
      if (!el || el === document.body) break;
      seen.push(norm(el.getAttribute('aria-label') ?? el.textContent ?? '').trim());
    }
    for (const want of ['Switch to Bo', 'Rename', 'Delete', 'Export', 'Add profile', 'Import a profile file']) {
      expect(seen.some((s) => s.startsWith(want)), `Tab reaches "${want}" (saw: ${seen.join(' | ')})`).toBe(true);
    }
  });

  it('keyboard: a dialog opened with Enter keeps focus inside while tabbing', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    within(rowOf('Bo')).getByRole('button', { name: /^Delete/ }).focus();
    await user.keyboard('{Enter}');
    const d = dialog();
    for (let i = 0; i < 6; i++) { await user.tab(); expect(d.contains(document.activeElement), `Tab ${i + 1}`).toBe(true); }
  });

  it('no inline fixed width over 390 px on the screen or in its dialogs (the layout itself is checked by user-tester)', async () => {
    const restore = installLayoutMock();
    try {
      const user = userEvent.setup();
      const { app } = await makeApp('Bo');
      await renderScreen(app);
      await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Delete/ }));
      for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
        for (const prop of ['width', 'minWidth'] as const) {
          const m = /^([\d.]+)px$/.exec(el.style[prop]);
          if (m) expect(parseFloat(m[1]!), `${el.tagName}.style.${prop}`).toBeLessThanOrEqual(390);
        }
      }
    } finally {
      restore();
    }
  });
});

/* ---------------------------------------------------------------------------------------------
 * Round 2 (gate findings): focus, accessible names, the import race, errors, partial failure.
 * ------------------------------------------------------------------------------------------- */
/* eslint-disable @typescript-eslint/no-explicit-any */
const liveText = () => [...document.querySelectorAll('[role="alert"],[role="status"]')].map((e) => norm(e.textContent).trim()).filter(Boolean).join(' | ');
const settle = () => new Promise<void>((r) => setTimeout(r, 60));
/** profiles.discardImportCache is a new service method: wrap it (or a no-op if absent) so the call is observable. */
function spyDiscard(app: FretSenseApp) {
  const p = app.profiles as any;
  const orig = p.discardImportCache;
  const spy = vi.fn((...a: unknown[]) => orig?.apply(p, a));
  Object.defineProperty(p, 'discardImportCache', { value: spy, configurable: true, writable: true });
  return spy;
}
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};

describe('[T016][FR-001] focus after row actions (WCAG 2.4.3)', () => {
  const renameButton = (row: HTMLElement) => within(row).getByRole('button', { name: /^Rename/ });

  it('after rename Save, focus is on that row\'s Rename button', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    const row = rowOf('Bo');
    await user.click(renameButton(row));
    await user.type(within(row).getByRole('textbox'), 'o');
    await user.click(within(row).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(document.activeElement).toBe(renameButton(row)));
  });

  it('after rename Cancel, focus is on that row\'s Rename button', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    const row = rowOf('Bo');
    await user.click(renameButton(row));
    await user.click(within(row).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(renameButton(row)));
  });

  it('after rename Escape, focus is on that row\'s Rename button', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    const row = rowOf('Bo');
    await user.click(renameButton(row));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(within(row).queryByRole('textbox')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(renameButton(row)));
  });

  it('after "Switch to Bo", focus is on the status message (tabindex -1, inside role=status)', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    await user.click(screen.getByRole('button', { name: 'Switch to Bo' }));
    const msg = await screen.findByText('Now using Bo.');
    expect(msg.getAttribute('tabindex')).toBe('-1');
    expect(msg.closest('[role="status"]')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(msg));
  });

  it('after adding a profile, the status says to choose the instrument below and focus moves to the picker heading (T016d)', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    await renderScreen(app);
    await user.type(screen.getByLabelText('Profile name'), 'Dee');
    await user.click(btn('Add profile'));
    const msg = await screen.findByText(/^Now using Dee./);
    expect(norm(msg.textContent)).toBe("Now using Dee. Choose Dee's instrument below.");
    expect(msg.closest('[role="status"]')).toBeTruthy();
    const h = await screen.findByRole('heading', { name: 'What do you play?' });
    await waitFor(() => expect(document.activeElement).toBe(h));
  });
});

describe('[T016][FR-001] accessible names start with the visible text (WCAG 2.5.3)', () => {
  it('row buttons are named exactly "Rename Bo", "Export… Bo" and "Delete… Bo"', async () => {
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    const row = rowOf('Bo');
    expect(within(row).getByRole('button', { name: 'Rename Bo' })).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Export… Bo' })).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Delete… Bo' })).toBeTruthy();
  });
});

describe('[T016][FR-004] import dialog and the service cache', () => {
  async function restoreFile() {
    const m = await makeApp('Bo');
    const body = await exportText(m.app, m.made['Bo']!);
    return { ...m, body };
  }

  it('Cancel on the preview calls profiles.discardImportCache', async () => {
    const user = userEvent.setup();
    const { app, body } = await restoreFile();
    const discard = spyDiscard(app);
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(discard).toHaveBeenCalled();
  });

  it('Escape on the preview calls profiles.discardImportCache', async () => {
    const user = userEvent.setup();
    const { app, body } = await restoreFile();
    const discard = spyDiscard(app);
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(discard).toHaveBeenCalled();
  });

  /** previewImport: the first call is real; later calls wait on `gate`, then return `then` (or the real result). */
  function holdRepreviews(app: FretSenseApp, gate: Promise<void>, then?: { ok: false; reason: string }) {
    const real = app.profiles.previewImport.bind(app.profiles);
    let n = 0;
    return vi.spyOn(app.profiles, 'previewImport').mockImplementation(async (t, mode, o) => {
      if (++n === 1) return real(t, mode, o);
      await gate;
      return then ?? real(t, mode, o);
    });
  }

  it('ticking "Apply settings from this file" while a re-preview is pending disables Import until it lands', async () => {
    const user = userEvent.setup();
    const { app, body } = await restoreFile();
    const gate = deferred<void>();
    holdRepreviews(app, gate.promise);
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('checkbox', { name: 'Apply settings from this file' }));
    await waitFor(() => expect((within(d).getByRole('button', { name: 'Import' }) as HTMLButtonElement).disabled).toBe(true));
    gate.resolve();
    await waitFor(() => expect((within(d).getByRole('button', { name: 'Import' }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('a failed re-preview closes the dialog and shows the reason', async () => {
    const user = userEvent.setup();
    const { app, body } = await restoreFile();
    const gate = deferred<void>();
    holdRepreviews(app, gate.promise, { ok: false, reason: 'The file changed under us. Nothing was changed.' });
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('checkbox', { name: 'Apply settings from this file' }));
    gate.resolve();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(norm(container.textContent)).toContain('The file changed under us.');
  });

  it('Cancel while a re-preview is pending closes the dialog, and the late result does not reopen it', async () => {
    const user = userEvent.setup();
    const { app, body } = await restoreFile();
    const gate = deferred<void>();
    holdRepreviews(app, gate.promise);
    const apply = vi.spyOn(app.profiles, 'applyImport');
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('checkbox', { name: 'Apply settings from this file' }));
    await user.click(within(d).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    gate.resolve();
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(apply).not.toHaveBeenCalled();
  });

  it('picking two files quickly uses the second file even when the first finishes reading last', async () => {
    const user = userEvent.setup();
    const { app, body } = await restoreFile();
    const apply = vi.spyOn(app.profiles, 'applyImport');
    const { container } = await renderScreen(app);
    const slow = deferred<string>();
    const fast = deferred<string>();
    const f1 = new File(['x'], 'one.json');
    const f2 = new File(['x'], 'two.json');
    Object.defineProperty(f1, 'text', { value: () => slow.promise });
    Object.defineProperty(f2, 'text', { value: () => fast.promise });
    pick(container, f1);
    pick(container, f2);
    fast.resolve(body); // the second file (a restore of Bo) lands first
    await screen.findByRole('dialog');
    slow.resolve(jsonText(validFileV2())); // the first file (a different, new profile) lands late
    await settle();
    const d = screen.getByRole('dialog');
    expect(norm(d.textContent)).toContain('Restore');
    await user.click(within(d).getByRole('button', { name: 'Import' }));
    await screen.findByText(/^Import finished: /);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]![0]).toBe(body);
  });
});

describe('[T016][FR-004][FR-018] export download details', () => {
  it('says the file name includes the profile name', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:x') });
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Export/ }));
    expect(norm(dialog().textContent)).toContain('The file name includes the profile name.');
  });

  it('attaches the link to document.body for the click, removes it afterwards, and revokes the object URL', async () => {
    const revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:x') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke });
    let atClick: { parent: Element | null; connected: boolean } | undefined;
    let anchor: HTMLAnchorElement | undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      anchor = this;
      atClick = { parent: this.parentElement, connected: this.isConnected };
    });
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Export/ }));
    await user.click(within(dialog()).getByRole('button', { name: 'Download file' }));
    await waitFor(() => expect(atClick).toBeDefined());
    expect(atClick!.connected).toBe(true);
    expect(atClick!.parent).toBe(document.body);
    await waitFor(() => expect(anchor!.isConnected).toBe(false), { timeout: 1500 });
    await waitFor(() => expect(revoke).toHaveBeenCalled(), { timeout: 1500 });
  });
});

describe('[T016][FR-003] a service that throws leaves the dialog closable and says so', () => {
  it('delete rejecting: a message shows and Escape (or the dialog itself) closes it', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    vi.spyOn(app.profiles, 'delete').mockRejectedValue(new Error('boom'));
    await renderScreen(app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Delete/ }));
    await user.click(within(dialog()).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(liveText()).not.toBe(''));
    if (screen.queryByRole('dialog')) await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(liveText()).not.toBe('');
    expect((await app.profiles.list()).map((p) => p.displayName)).toContain('Bo');
  });

  it('erase rejecting: a message shows and Escape (or the dialog itself) closes it', async () => {
    const user = userEvent.setup();
    const { app, made } = await makeApp('Bo');
    await app.profiles.delete(made['Bo']!);
    vi.spyOn(app.profiles, 'erase').mockRejectedValue(new Error('boom'));
    await renderScreen(app);
    await user.click(within(await findDeletedSection()).getByRole('button', { name: /^Erase permanently…/ }));
    await user.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Erase permanently' }));
    await waitFor(() => expect(liveText()).not.toBe(''));
    if (screen.queryByRole('dialog')) await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(liveText()).not.toBe('');
  });
});

describe('[T016][FR-001] create succeeds but switching fails', () => {
  it('keeps the new profile in the list and the typed name in the input, and shows the reason', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    vi.spyOn(app.profiles, 'switchTo').mockResolvedValue({ ok: false, reason: 'Could not open that profile right now.' });
    const { container } = await renderScreen(app);
    await user.type(screen.getByLabelText('Profile name'), 'Dee');
    await user.click(btn('Add profile'));
    await waitFor(() => expect(norm(container.textContent)).toContain('Could not open that profile right now.'));
    expect((await app.profiles.list()).map((p) => p.displayName)).toContain('Dee');
    await waitFor(() => expect(screen.getAllByRole('listitem').some((li) => norm(li.textContent).includes('Dee'))).toBe(true));
    expect((screen.getByLabelText('Profile name') as HTMLInputElement).value).toBe('Dee');
  });
});

describe('[T016][FR-004] after apply, the service cache is discarded', () => {
  async function previewOpen() {
    const m = await makeApp('Bo');
    const body = await exportText(m.app, m.made['Bo']!);
    const discard = spyDiscard(m.app);
    const { container } = await renderScreen(m.app);
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    return { ...m, discard, container, d, user: userEvent.setup() };
  }

  it('a failed apply shows the reason, closes the preview and then calls discardImportCache', async () => {
    const { app, discard, container, d, user } = await previewOpen();
    const order: string[] = [];
    vi.spyOn(app.profiles, 'applyImport').mockImplementation(async () => { order.push('apply'); return { ok: false, reason: 'Nope.' }; });
    discard.mockImplementation(() => { order.push('discard'); });
    await user.click(within(d).getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(norm(container.textContent)).toContain('Nope.'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(discard).toHaveBeenCalled();
    expect(order.indexOf('discard')).toBeGreaterThan(order.indexOf('apply'));
  });

  it('a successful apply calls discardImportCache too', async () => {
    const { discard, d, user } = await previewOpen();
    await user.click(within(d).getByRole('button', { name: 'Import' }));
    await screen.findByText(/^Import finished: /);
    expect(discard).toHaveBeenCalled();
  });
});

/* ---------------------------------------------------------------------------------------------
 * Loop D (spec Clarifications 2026-12-18): T016b Restore, T016c import preview redesign, T016d defects.
 * ------------------------------------------------------------------------------------------- */
const KIND_LIST = ['profile', 'settings', 'instruments', 'attempts', 'lesson progress', 'gear', 'onboarding answers', 'paths', 'path steps', 'packs'] as const;
const zeroKinds = () => Object.fromEntries(KIND_LIST.map((k) => [k, 0])) as Record<(typeof KIND_LIST)[number], number>;
const importCard = () => screen.getByRole('region', { name: 'Import a profile' });
const polite = (d: HTMLElement) => d.querySelector('[aria-live="polite"]') as HTMLElement | null;
/** A Bo profile exported, then (optionally) deleted: the file a user would restore from. */
async function boFile(opts: { deleteIt?: boolean } = {}) {
  const m = await makeApp('Bo');
  const body = await exportText(m.app, m.made['Bo']!);
  if (opts.deleteIt) await m.app.profiles.delete(m.made['Bo']!);
  return { ...m, body };
}
const importedFile = () => {
  const f = validFileV2();
  f.pathItems.push({ ...f.pathItems[1], id: uid(0x73), orderKey: 'q', reason: 'Extra' });
  return f;
};

describe('[T016b][FR-003] Restore a deleted profile', () => {
  async function withDeletedBo() {
    const m = await makeApp('Bo');
    await m.app.profiles.delete(m.made['Bo']!);
    const user = userEvent.setup();
    await renderScreen(m.app);
    const section = await findDeletedSection();
    return { ...m, user, section };
  }

  it('each deleted row has a "Restore Bo" button', async () => {
    const { section } = await withDeletedBo();
    expect(within(section).getByRole('button', { name: 'Restore Bo' })).toBeTruthy();
  });

  it('Restore moves the profile back to the live list and says "Bo is back."', async () => {
    const { app, made, user, section } = await withDeletedBo();
    await user.click(within(section).getByRole('button', { name: 'Restore Bo' }));
    const msg = await screen.findByText('Bo is back.');
    expect(msg.closest('[role="status"]') ?? msg.getAttribute('role')).toBeTruthy();
    expect(within(rowOf('Bo')).getByRole('button', { name: 'Switch to Bo' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('region', { name: /Deleted profiles/ })).toBeNull());
    expect((await app.profiles.list()).map((p) => p.id)).toContain(made['Bo']);
    expect(app.getState().profile!.displayName).toBe('Me'); // Restore does not switch
  });

  it('focus moves to the restored row\'s "Switch to Bo" button', async () => {
    const { user, section } = await withDeletedBo();
    await user.click(within(section).getByRole('button', { name: 'Restore Bo' }));
    await screen.findByText('Bo is back.');
    await waitFor(() => expect(document.activeElement).toBe(within(rowOf('Bo')).getByRole('button', { name: 'Switch to Bo' })));
  });

  it('the delete dialog says the profile is hidden, not erased and can be restored from "Deleted profiles"', async () => {
    const m = await makeApp('Bo');
    const user = userEvent.setup();
    await renderScreen(m.app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Delete/ }));
    const t = norm(dialog().textContent);
    for (const s of ['hidden, not erased', 'You can restore it from', 'Deleted profiles', 'Erase permanently']) expect(t, s).toContain(s);
  });
});

describe('[T016c][FR-004] import preview redesign (file first)', () => {
  it('opens as "Restore Bo" when the profile is live on this device', async () => {
    const { app, body } = await boFile();
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    expect(within(d).getByRole('heading', { name: 'Restore Bo' })).toBeTruthy();
    expect(within(d).queryAllByRole('radio')).toHaveLength(0);
  });

  it('opens as "Restore Bo" when the profile is on this device but deleted', async () => {
    const { app, body } = await boFile({ deleteIt: true });
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    expect(await screen.findByRole('heading', { name: 'Restore Bo' })).toBeTruthy();
  });

  it('opens as "Add Imported Ivy" when the profile is not on this device, and shows the export date as a local date', async () => {
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    pick(container, mkFile(jsonText(importedFile())).file);
    const d = await screen.findByRole('dialog');
    expect(within(d).getByRole('heading', { name: 'Add Imported Ivy' })).toBeTruthy();
    // fixture exportedAt = 2026-11-22T12:01:00.000Z (its HLC's physical time)
    expect(norm(d.textContent)).toContain(new Date(Date.UTC(2026, 10, 22, 12, 1, 0)).toLocaleDateString());
  });

  it('the export date of a real export is the physical time of its exportedAt', async () => {
    const { app, body } = await boFile();
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    const wall = new Date(JSON.parse(body).exportedAt.slice(0, 24));
    expect(norm(d.textContent)).toContain(wall.toLocaleDateString());
  });

  it('"Import as a separate copy instead" switches in place: new heading, recomputed counts, announced, no re-pick', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const preview = vi.spyOn(app.profiles, 'previewImport');
    const f = mkFile(jsonText(importedFile()));
    pick(container, f.file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    expect(await within(d).findByRole('heading', { name: 'Copy Imported Ivy as a new profile' })).toBeTruthy();
    expect(preview.mock.calls.some((c) => c[1] === 'copy')).toBe(true);
    expect(f.read).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    const live = polite(d);
    expect(live, 'a polite live region inside the dialog').toBeTruthy();
    await waitFor(() => { expect(norm(live!.textContent)).toContain('2 paths'); expect(norm(live!.textContent)).toContain('4 path steps'); });
  });

  it('after switching to the copy view, Import applies mode "copy"', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const apply = vi.spyOn(app.profiles, 'applyImport');
    pick(container, mkFile(jsonText(importedFile())).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    await within(d).findByRole('heading', { name: 'Copy Imported Ivy as a new profile' });
    await user.click(within(d).getByRole('button', { name: 'Import' }));
    await screen.findByText(/^Import finished: /);
    expect(apply.mock.calls[0]![1]).toBe('copy');
  });

  it('"Back to Add Imported Ivy" returns to the derived mode', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    pick(container, mkFile(jsonText(importedFile())).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    await user.click(await within(d).findByRole('button', { name: 'Back to Add Imported Ivy' }));
    expect(await within(d).findByRole('heading', { name: 'Add Imported Ivy' })).toBeTruthy();
    expect(within(d).getByRole('button', { name: 'Import as a separate copy instead' })).toBeTruthy();
  });

  it('"Back to Restore Bo" returns to restore', async () => {
    const user = userEvent.setup();
    const { app, body } = await boFile();
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    await user.click(await within(d).findByRole('button', { name: 'Back to Restore Bo' }));
    expect(await within(d).findByRole('heading', { name: 'Restore Bo' })).toBeTruthy();
  });

  it('the settings checkbox is described by help text: restore wording', async () => {
    const { app, body } = await boFile();
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    const cb = within(d).getByRole('checkbox', { name: 'Apply settings from this file' });
    const helpId = cb.getAttribute('aria-describedby');
    expect(helpId).toBeTruthy();
    expect(norm(document.getElementById(helpId!.split(' ')[0]!)!.textContent)).toContain(
      "Replaces this profile's current settings with the ones in the file, field by field where the file is newer. Off keeps your current settings.",
    );
  });

  it('the settings checkbox help text in the copy view says "Off gives the new profile default settings."', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    pick(container, mkFile(jsonText(importedFile())).file);
    const d = await screen.findByRole('dialog');
    expect(within(d).queryByRole('checkbox')).toBeNull(); // create: no toggle
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    const cb = await within(d).findByRole('checkbox', { name: 'Apply settings from this file' });
    expect(norm(document.getElementById(cb.getAttribute('aria-describedby')!.split(' ')[0]!)!.textContent)).toContain('Off gives the new profile default settings.');
  });

  it('toggling the checkbox recomputes the preview with applySettings and announces the counts', async () => {
    const user = userEvent.setup();
    const { app, body } = await boFile();
    const { container } = await renderScreen(app);
    const preview = vi.spyOn(app.profiles, 'previewImport');
    pick(container, mkFile(body).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('checkbox', { name: 'Apply settings from this file' }));
    await waitFor(() => expect(preview.mock.calls.some((c) => (c[2] as { applySettings?: boolean } | undefined)?.applySettings === true)).toBe(true));
    await waitFor(() => expect(norm(polite(d)?.textContent).trim()).not.toBe(''));
  });

  it('uses plain wording for removals and updates', async () => {
    const { app, body } = await boFile();
    const { container } = await renderScreen(app);
    vi.spyOn(app.profiles, 'previewImport').mockResolvedValue({
      ok: true,
      preview: {
        mode: 'restore', hasSettings: true, settingsChoice: true,
        counts: { added: 0, restored: 0, updated: 2, hidden: 1, unchanged: 3 },
        byKind: {
          added: zeroKinds(), restored: zeroKinds(), unchanged: { ...zeroKinds(), 'path steps': 3 },
          updated: { ...zeroKinds(), paths: 2 }, hidden: { ...zeroKinds(), gear: 1 },
        },
      },
    } as never);
    pick(container, mkFile(body).file);
    const t = norm((await screen.findByRole('dialog')).textContent);
    expect(t).toContain('Will be removed here, because they were deleted on the device the file came from');
    expect(t).toContain('Will be updated with newer changes from the file');
  });
});

describe('[T016c][FR-004] result messages name the profile', () => {
  it('restore: "Import finished: Bo restored."', async () => {
    const user = userEvent.setup();
    const { app, body } = await boFile();
    const { container } = await renderScreen(app);
    pick(container, mkFile(body).file);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import' }));
    const msg = await screen.findByText('Import finished: Bo restored.');
    expect(msg.closest('[role="status"]') ?? msg.getAttribute('role')).toBeTruthy();
  });

  it('add: the two highest "added" kinds, ties in preview kind order (fixture: 4 path steps; gear and paths tie at 2, gear first)', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    pick(container, mkFile(jsonText(importedFile())).file);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Import finished: Imported Ivy added, with 4 path steps and 2 gear.')).toBeTruthy();
  });

  it('copy: "Import finished: <name> added, with 4 path steps and 2 gear."', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    pick(container, mkFile(jsonText(importedFile())).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    await within(d).findByRole('heading', { name: /^Copy / });
    await user.click(within(d).getByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/^Import finished: .+ added, with 4 path steps and 2 gear\.$/)).toBeTruthy();
  });
});

describe('[T016d][FR-004] import errors live inside the import card', () => {
  it('a refused (over 50 MB) file shows its reason in the card as role=alert, not in the page-top status', async () => {
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    pick(container, mkFile('{}', 'big.json', 60 * 1024 * 1024).file);
    const alert = await within(importCard()).findByRole('alert');
    expect(norm(alert.textContent)).toContain('50 MB');
    expect([...document.querySelectorAll('[role="status"]')].some((e) => (e.textContent ?? '').includes('50 MB'))).toBe(false);
  });

  it('an invalid file shows the service reason in the card as role=alert, not in the status', async () => {
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const bad = '{ this is not json';
    const expected = await app.profiles.previewImport(bad, 'create');
    pick(container, mkFile(bad).file);
    const alert = await within(importCard()).findByRole('alert');
    expect(norm(alert.textContent)).toContain(norm((expected as { reason: string }).reason));
    expect([...document.querySelectorAll('[role="status"]')].some((e) => (e.textContent ?? '').includes(norm((expected as { reason: string }).reason)))).toBe(false);
  });

  it('the error clears when the next file is picked', async () => {
    const { app, body } = await boFile();
    const { container } = await renderScreen(app);
    pick(container, mkFile('{ nope').file);
    await within(importCard()).findByRole('alert');
    pick(container, mkFile(body).file);
    await screen.findByRole('dialog');
    expect(within(importCard()).queryByRole('alert')).toBeNull();
  });
});

describe('[T016d][FR-001][FR-003][FR-018] defects', () => {
  it('after download the status honestly says the browser is saving the file (the anchor\'s download name)', async () => {
    let name = '';
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:x') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { name = this.download; });
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    await user.click(within(rowOf('Bo')).getByRole('button', { name: /^Export/ }));
    await user.click(within(dialog()).getByRole('button', { name: 'Download file' }));
    const msg = await screen.findByText(/^Your browser is saving /);
    expect(name).not.toBe('');
    expect(norm(msg.textContent)).toBe(`Your browser is saving ${name}. Check your downloads.`);
    expect(liveText()).not.toMatch(/Saved/);
  });

  it('deleting the ACTIVE profile: status says it is hidden, not erased and which profile is now in use', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp('Bo');
    await renderScreen(app);
    await user.click(within(rowOf('Me')).getByRole('button', { name: /^Delete/ }));
    await user.click(within(dialog()).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(liveText()).toContain('Me is hidden, not erased.'));
    expect(liveText()).toContain('Now using Bo.');
    expect(app.getState().profile!.displayName).toBe('Bo');
  });

  it('deleting the LAST profile creates a new profile named "Me" in the live list', async () => {
    const user = userEvent.setup();
    const { app, meId } = await makeApp();
    await renderScreen(app);
    await user.click(within(rowOf('Me')).getByRole('button', { name: /^Delete/ }));
    await user.click(within(dialog()).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(async () => {
      const live = await app.profiles.list();
      expect(live).toHaveLength(1);
      expect(live[0]!.displayName).toBe('Me');
      expect(live[0]!.id).not.toBe(meId);
    });
    expect(within(rowOf('Me')).getByRole('button', { name: /^Rename/ })).toBeTruthy();
  });

  it('erasing the last profile after deleting it keeps a live profile in the list (never empty)', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    await renderScreen(app);
    await user.click(within(rowOf('Me')).getByRole('button', { name: /^Delete/ }));
    await user.click(within(dialog()).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(within(await findDeletedSection()).getByRole('button', { name: /^Erase permanently…/ }));
    await user.click(within(dialog()).getByRole('button', { name: 'Continue' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Erase permanently' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await app.profiles.listDeleted()).toHaveLength(0);
    expect(await app.profiles.list()).toHaveLength(1);
    await waitFor(() => expect(within(rowOf('Me')).getByRole('button', { name: /^Rename/ })).toBeTruthy());
  });

  it('service: erasing the only live profile creates a new one (FR-003)', async () => {
    const { app, meId } = await makeApp();
    expect((await app.profiles.erase(meId)).ok).toBe(true);
    const live = await app.profiles.list();
    expect(live).toHaveLength(1);
    expect(live[0]!.id).not.toBe(meId);
  });
});

/* ---------------------------------------------------------------------------------------------
 * Loop D gate findings, round 2.
 * ------------------------------------------------------------------------------------------- */
describe('[T016d][US1] picker focus when the picker mounts late', () => {
  async function addDee(hold: 'list' | 'switch') {
    const user = userEvent.setup();
    const { app } = await makeApp();
    await renderScreen(app);
    const gate = deferred<void>();
    if (hold === 'list') {
      const real = app.profiles.list.bind(app.profiles);
      vi.spyOn(app.profiles, 'list').mockImplementation(async () => { await gate.promise; return real(); });
    } else {
      const real = app.profiles.switchTo.bind(app.profiles);
      vi.spyOn(app.profiles, 'switchTo').mockImplementation(async (id) => { const r = await real(id); await gate.promise; return r; });
    }
    await user.type(screen.getByLabelText('Profile name'), 'Dee');
    await user.click(btn('Add profile'));
    await settle();
    gate.resolve();
    return { app };
  }

  it.each(['list', 'switch'] as const)('after Add with a slow %s step, focus ends on the "What do you play?" heading', async (hold) => {
    await addDee(hold);
    const h = await screen.findByRole('heading', { name: 'What do you play?' });
    await waitFor(() => expect(document.activeElement).toBe(h));
    await settle();
    expect(document.activeElement).toBe(h);
  });
});

describe('[T016b] restore: focus intent does not outlive a failed reload', () => {
  it('after a failed list reload, a later re-render does not pull focus to the restored profile\'s Switch button', async () => {
    const user = userEvent.setup();
    const m = await makeApp('Bo');
    await m.app.profiles.delete(m.made['Bo']!);
    await renderScreen(m.app);
    const section = await findDeletedSection();
    vi.spyOn(m.app.profiles, 'list').mockRejectedValueOnce(new Error('reload failed'));
    await user.click(within(section).getByRole('button', { name: 'Restore Bo' }));
    await settle();
    // restore itself succeeded; the screen could not reload its list
    expect((await m.app.profiles.list()).map((p) => p.displayName)).toContain('Bo');
    btn('Add profile').focus();
    // a later successful action re-renders the list (now with Bo's Switch button)
    const row = rowOf('Me');
    await user.click(within(row).getByRole('button', { name: /^Rename/ }));
    await user.type(within(row).getByRole('textbox'), 'a');
    await user.click(within(row).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await m.app.profiles.list()).map((p) => p.displayName)).toContain('Mea'));
    await settle();
    const bosSwitch = screen.queryByRole('button', { name: 'Switch to Bo' });
    if (bosSwitch) expect(document.activeElement).not.toBe(bosSwitch);
  });
});

describe('[T016c] copy toggle follows the landed preview; settings choice does not leak across modes', () => {
  it('the toggle still reads "Import as a separate copy instead" while the copy preview is pending, then flips', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const gate = deferred<void>();
    const real = app.profiles.previewImport.bind(app.profiles);
    vi.spyOn(app.profiles, 'previewImport').mockImplementation(async (t, mode, o) => { if (mode === 'copy') await gate.promise; return real(t, mode, o); });
    pick(container, mkFile(jsonText(importedFile())).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    await settle();
    expect(within(d).getByRole('button', { name: 'Import as a separate copy instead' })).toBeTruthy();
    expect(within(d).queryByRole('button', { name: /^Back to / })).toBeNull();
    gate.resolve();
    expect(await within(d).findByRole('button', { name: 'Back to Add Imported Ivy' })).toBeTruthy();
  });

  it('a failed copy preview shows its reason in the import card', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const real = app.profiles.previewImport.bind(app.profiles);
    vi.spyOn(app.profiles, 'previewImport').mockImplementation(async (t, mode, o) => (mode === 'copy' ? { ok: false, reason: 'Copy failed here.' } : real(t, mode, o)));
    pick(container, mkFile(jsonText(importedFile())).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    expect(await within(importCard()).findByText(/Copy failed here\./)).toBeTruthy();
  });

  it('ticking "Apply settings" in the copy view, then going back to Add, imports as create without applySettings', async () => {
    const user = userEvent.setup();
    const { app } = await makeApp();
    const { container } = await renderScreen(app);
    const preview = vi.spyOn(app.profiles, 'previewImport');
    const apply = vi.spyOn(app.profiles, 'applyImport');
    pick(container, mkFile(jsonText(importedFile())).file);
    const d = await screen.findByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Import as a separate copy instead' }));
    await user.click(await within(d).findByRole('checkbox', { name: 'Apply settings from this file' }));
    await user.click(await within(d).findByRole('button', { name: 'Back to Add Imported Ivy' }));
    await within(d).findByRole('heading', { name: 'Add Imported Ivy' });
    await waitFor(() => expect(preview.mock.calls.at(-1)![1]).not.toBe('copy'));
    const last = preview.mock.calls.at(-1)!;
    expect(['create', 'same']).toContain(last[1]);
    expect(Boolean((last[2] as { applySettings?: boolean } | undefined)?.applySettings)).toBe(false);
    await user.click(within(d).getByRole('button', { name: 'Import' }));
    await screen.findByText(/^Import finished: /);
    expect(apply.mock.calls[0]![1]).toBe('create');
    expect(Boolean((apply.mock.calls[0]![2] as { applySettings?: boolean } | undefined)?.applySettings)).toBe(false);
  });
});

describe('[T016b][FR-018] deleted-profiles note wording; refused picks drop the cache', () => {
  it('the "Deleted profiles" note says what Restore brings back, and not "with everything in it"', async () => {
    const m = await makeApp('Bo');
    await m.app.profiles.delete(m.made['Bo']!);
    await renderScreen(m.app);
    const t = norm((await findDeletedSection()).textContent);
    expect(t).toContain('Restore brings it back as it was when you deleted it');
    expect(t).toContain('Records you deleted yourself stay deleted');
    expect(t).not.toContain('with everything in it');
  });

  it('a refused (over 50 MB) pick calls discardImportCache', async () => {
    const { app } = await makeApp();
    const discard = spyDiscard(app);
    const { container } = await renderScreen(app);
    pick(container, mkFile('{}', 'big.json', 60 * 1024 * 1024).file);
    await within(importCard()).findByRole('alert');
    expect(discard).toHaveBeenCalled();
  });
});
