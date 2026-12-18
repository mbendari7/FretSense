/**
 * T016a (red) [FR-002a, FR-018]: the active-profile indicator in the top bar. A link to /profiles inside the
 * "Secondary" nav: visible text is the active profile's display name; accessible name is exactly
 * "Active profile: <name>. Manage profiles". It replaces the plain "Profiles" link and follows the active
 * profile with no reload (switch, rename of the active profile, delete, erase).
 */
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { FretSenseApp } from '../application/app';
import type { Hasher, IdGenerator } from '../application/ports';
import { memoryRepository } from '../infrastructure/idb';
import { AppContext } from './hooks';
import { Layout } from './Layout';
import { expectNoAxeViolations } from './__tests__/axe';
import { lastDecl } from './__tests__/css-parse';

const sha256: Hasher = { sha256Hex: async (t) => createHash('sha256').update(t, 'utf8').digest('hex') };
let seq = 0;
const ids = (): IdGenerator => {
  const prefix = (0xa000 + ++seq).toString(16).padStart(8, '0');
  let n = 0;
  return { uuid: () => `${prefix}-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}` };
};
async function makeApp(...extra: string[]) {
  let t = Date.UTC(2026, 10, 22, 12);
  const app = new FretSenseApp(memoryRepository(), { now: () => (t += 1000) }, ids(), sha256);
  await app.bootstrap();
  const made: Record<string, string> = {};
  for (const name of extra) {
    const r = await app.profiles.create(name);
    if (!r.ok) throw new Error(r.reason);
    made[name] = r.id;
  }
  return { app, made, meId: app.getState().profile!.id };
}
function renderShell(app: FretSenseApp) {
  return render(
    <AppContext.Provider value={app}>
      <MemoryRouter initialEntries={['/']}>
        <Routes><Route element={<Layout />}><Route path="/" element={<div><h1>Home</h1></div>} /></Route></Routes>
      </MemoryRouter>
    </AppContext.Provider>,
  );
}
const secondary = () => within(screen.getByRole('navigation', { name: 'Secondary' }));
const indicator = () => secondary().getByRole('link', { name: /^Active profile: / });
afterEach(cleanup);

describe('[T016a][FR-002a] active-profile link in the top bar', () => {
  it('shows the name as visible text, links to /profiles, and has the exact accessible name', async () => {
    const { app } = await makeApp();
    renderShell(app);
    const link = secondary().getByRole('link', { name: 'Active profile: Me. Manage profiles' });
    expect(link.getAttribute('href')).toBe('/profiles');
    expect(link.textContent?.trim()).toBe('Me');
  });

  it('replaces the plain "Profiles" link', async () => {
    const { app } = await makeApp();
    renderShell(app);
    expect(secondary().queryByRole('link', { name: 'Profiles' })).toBeNull();
    expect(secondary().queryAllByRole('link', { name: /profiles?$/i }).filter((l) => l.textContent?.trim() === 'Profiles')).toHaveLength(0);
  });

  it('follows a switch with no reload', async () => {
    const { app, made } = await makeApp('Bo');
    renderShell(app);
    await act(async () => { await app.profiles.switchTo(made['Bo']!); });
    await waitFor(() => expect(indicator().getAttribute('aria-label')).toBe('Active profile: Bo. Manage profiles'));
    expect(indicator().textContent?.trim()).toBe('Bo');
  });

  it('follows a rename of the ACTIVE profile', async () => {
    const { app, meId } = await makeApp('Bo');
    renderShell(app);
    await act(async () => { await app.profiles.rename(meId, 'Mia'); });
    await waitFor(() => expect(indicator().getAttribute('aria-label')).toBe('Active profile: Mia. Manage profiles'));
    expect(indicator().textContent?.trim()).toBe('Mia');
  });

  it('shows the fallback profile after the active one is deleted', async () => {
    const { app, meId } = await makeApp('Bo');
    renderShell(app);
    await act(async () => { await app.profiles.delete(meId); });
    await waitFor(() => expect(indicator().getAttribute('aria-label')).toBe('Active profile: Bo. Manage profiles'));
  });

  it('shows the fallback profile after the active one is erased', async () => {
    const { app, meId } = await makeApp('Bo');
    renderShell(app);
    await act(async () => { await app.profiles.erase(meId); });
    await waitFor(() => expect(indicator().getAttribute('aria-label')).toBe('Active profile: Bo. Manage profiles'));
    expect(indicator().textContent?.trim()).toBe('Bo');
  });

  it('a 60-character name: the label keeps the full name and the link truncates visually with an ellipsis', async () => {
    const long = 'A'.repeat(60);
    const { app, made } = await makeApp(long);
    await app.profiles.switchTo(made[long]!);
    renderShell(app);
    const link = indicator();
    expect(link.getAttribute('aria-label')).toBe(`Active profile: ${long}. Manage profiles`);
    const truncating = [...link.classList].filter((c) => lastDecl(`.${c}`, 'text-overflow') === 'ellipsis');
    expect(truncating.length, `classes on the link: ${[...link.classList].join(' ') || '(none)'}`).toBeGreaterThan(0);
  });

  it('has no axe violations', async () => {
    const { app } = await makeApp('Bo');
    const { container } = renderShell(app);
    await expectNoAxeViolations(container);
  });
});

describe('[T016a][FR-002a] fallback while the app has no profile', () => {
  it('no profile in state: the Secondary nav still has a plain "Profiles" link to /profiles and no "Active profile" link', async () => {
    let t = Date.UTC(2026, 10, 22, 12);
    const app = new FretSenseApp(memoryRepository(), { now: () => (t += 1000) }, ids(), sha256); // not bootstrapped
    expect(app.getState().profile).toBeUndefined();
    renderShell(app);
    expect(secondary().getByRole('link', { name: 'Profiles' }).getAttribute('href')).toBe('/profiles');
    expect(secondary().queryByRole('link', { name: /^Active profile: / })).toBeNull();
  });

  it('with a profile there is only the "Active profile: …" link, no plain "Profiles" link', async () => {
    const { app } = await makeApp();
    renderShell(app);
    expect(secondary().getAllByRole('link', { name: /profiles?\b/i }).filter((l) => l.getAttribute('href') === '/profiles')).toHaveLength(1);
    expect(secondary().queryByRole('link', { name: 'Profiles' })).toBeNull();
  });
});
