import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { ImportChange, ProfileImportKind, ProfileImportPreview, ResolvedImportMode } from '../../application/ProfileService';
import { MAX_IMPORT_BYTES } from '../../domain/exportFormat';
import type { LocalProfileRecord } from '../../domain/records';
import { Dialog } from '../Dialog';
import { InstrumentPicker } from '../InstrumentGate';
import { useApp, useAppState } from '../hooks';

type Ui = { kind: 'delete' | 'erase' | 'export'; profile: LocalProfileRecord } | undefined;

/**
 * /profiles (016 T016; FR-001–FR-004, FR-018): list, add, rename, switch, delete, erase, export and
 * import local profiles. Nothing leaves the device: export is a local download, import reads a local file.
 */
export function ProfilesScreen() {
  const app = useApp();
  const s = useAppState();
  const activeId = s.profile?.id;
  const [live, setLive] = useState<LocalProfileRecord[]>([]);
  const [deleted, setDeleted] = useState<LocalProfileRecord[]>([]);
/** Where focus goes with a message: the message itself, the instrument picker, or nowhere (FR-048). */
  type FocusTo = 'status' | 'picker' | undefined;
  const [status, setStatus] = useState<{ text: string; focus: FocusTo; n: number }>();
  const statusRef = useRef<HTMLParagraphElement>(null);
  const say = useCallback((text: string, focus?: FocusTo) => setStatus((o) => ({ text, focus, n: (o?.n ?? 0) + 1 })), []);
  // After a switch the clicked control is gone, so focus moves to the message; after an add it moves to
  // the instrument picker, the next step (US1 scenario 1; loop D 2026-12-18).
  /** Picker focus waits until the picker is on screen; it may mount after the message (code-reviewer T016a-d r1 #1). */
  const pickerFocus = useRef(false);
  useEffect(() => {
    if (status?.focus === 'status') statusRef.current?.focus({ preventScroll: true });
    if (status?.focus === 'picker') pickerFocus.current = true;
  }, [status]);
  /** Switch buttons by profile id, so focus can land on a restored profile's row (T016b). */
  const switchBtns = useRef(new Map<string, HTMLButtonElement>());
  /** A restored profile whose "Switch to" should take focus once its row renders. */
  const focusSwitch = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = focusSwitch.current;
    if (!id) return;
    const b = switchBtns.current.get(id);
    if (b) { focusSwitch.current = undefined; b.focus({ preventScroll: true }); }
  });
  /** Rename buttons by profile id, so focus can return to the row after renaming (FR-048). */
  const renameBtns = useRef(new Map<string, HTMLButtonElement>());
  const [focusRename, setFocusRename] = useState<string>();
  useEffect(() => {
    if (!focusRename) return;
    renameBtns.current.get(focusRename)?.focus({ preventScroll: true });
    setFocusRename(undefined);
  }, [focusRename]);
  const [ui, setUi] = useState<Ui>();
  const [renaming, setRenaming] = useState<string>();
  const h1 = useRef<HTMLHeadingElement>(null);
  /** Where a dialog returns focus: its opener, or the h1 once the opener's row is gone (FR-048). */
  const backTo = useRef<HTMLElement | null>(null);

  /** Only the latest list may land (code-reviewer T016 r1 #3). */
  const listRequest = useRef(0);
  /** Reloads both lists; resolves to the live list it showed, or undefined if it showed none. */
  const reload = useCallback(async (): Promise<LocalProfileRecord[] | undefined> => {
    const n = ++listRequest.current;
    try {
      const [l, d] = await Promise.all([app.profiles.list(), app.profiles.listDeleted()]);
      if (n !== listRequest.current) return undefined;
      setLive(l);
      setDeleted(d);
      return l;
    } catch {
      if (n === listRequest.current) setStatus((o) => ({ text: 'Couldn’t load the profiles. Reload the page to try again.', focus: undefined, n: (o?.n ?? 0) + 1 }));
      return undefined;
    }
  }, [app]);
  // Reload whenever the active profile or its name changes (switch, rename, delete, import).
  useEffect(() => { void reload(); }, [reload, activeId, s.profile?.displayName]);

  const open = (kind: 'delete' | 'erase' | 'export', profile: LocalProfileRecord, opener: HTMLElement) => {
    backTo.current = opener;
    setUi({ kind, profile });
  };
  const close = () => setUi(undefined);

  async function switchTo(p: LocalProfileRecord) {
    const r = await app.profiles.switchTo(p.id);
    say(r.ok ? `Now using ${p.displayName}.` : r.reason, 'status');
    await reload();
  }

  async function restore(p: LocalProfileRecord) {
    let r: Awaited<ReturnType<typeof app.profiles.restore>>;
    try {
      r = await app.profiles.restore(p.id);
    } catch {
      r = { ok: false, reason: `Couldn’t restore ${p.displayName}. Nothing was changed. Try again.` };
    }
    if (!r.ok) { say(r.reason); return; }
    focusSwitch.current = undefined;
    const shown = await reload();
    // FR-003: Restore doesn't switch; the restored row's "Switch to" is the shortcut, so focus goes there.
    // Only when the reload shows that row: a pending focus never lingers to grab focus later (r1 #4).
    if (shown?.some((x) => x.id === p.id)) focusSwitch.current = p.id;
    say(`${p.displayName} is back.`);
  }

  const needsInstrument = s.status === 'ready' && !!s.profile && app.liveInstruments().length === 0;
  useEffect(() => {
    if (!pickerFocus.current) return;
    const h = document.getElementById('picker-h');
    if (!h) return; // not mounted yet: this runs again when it is
    pickerFocus.current = false;
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
    h.scrollIntoView?.({ block: 'nearest' });
  });

  return (
    <div className="page profiles">
      <h1 ref={h1} tabIndex={-1}>Profiles</h1>
      <p className="lede">
        Each profile keeps its own gear, settings, paths, packs and progress. Profiles are not a lock: anyone using this
        device can open any profile. Nothing leaves this device unless you export a file and share it yourself.
      </p>
      <div role="status">{status && <p key={status.n} ref={statusRef} tabIndex={-1} className="notice">{status.text}</p>}</div>

      {needsInstrument && <InstrumentPicker />}

      <section className="card" aria-labelledby="pf-live-h">
        <h2 id="pf-live-h">Your profiles</h2>
        <ul className="profile-list">
          {live.map((p) => {
            const inUse = p.id === activeId;
            return (
              <li key={p.id} aria-current={inUse ? 'true' : undefined}>
                {renaming === p.id ? (
                  <RenameForm profile={p} onDone={async (name) => {
                    setRenaming(undefined);
                    setFocusRename(p.id);
                    if (name !== undefined) { say(`Renamed to ${name}.`); await reload(); }
                  }} />
                ) : (
                  <>
                    <span className="profile-name"><strong>{p.displayName}</strong>{inUse && <span className="badge">In use</span>}</span>
                    <div className="row-actions">
                      {!inUse && <button ref={(el) => { if (el) switchBtns.current.set(p.id, el); else switchBtns.current.delete(p.id); }} onClick={() => void switchTo(p)}>Switch to {p.displayName}</button>}
                      <button ref={(el) => { if (el) renameBtns.current.set(p.id, el); else renameBtns.current.delete(p.id); }} aria-label={`Rename ${p.displayName}`} onClick={() => setRenaming(p.id)}>Rename</button>
                      <button aria-label={`Export… ${p.displayName}`} onClick={(e) => open('export', p, e.currentTarget)}>Export…</button>
                      <button className="danger" aria-label={`Delete… ${p.displayName}`} onClick={(e) => open('delete', p, e.currentTarget)}>Delete…</button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <AddForm onAdded={async (p) => { say(`Now using ${p.displayName}. Choose ${p.displayName}’s instrument below.`, 'picker'); await reload(); }} onListChanged={async () => { await reload(); }} />
      </section>

      <ImportSection onImported={async (m) => { say(m); await reload(); }} />

      {deleted.length > 0 && (
        <section className="card" aria-labelledby="pf-del-h">
          <h2 id="pf-del-h">Deleted profiles</h2>
          <p className="muted">These are hidden, not erased. Restore brings it back as it was when you deleted it. Records you deleted yourself stay deleted.</p>
          <ul className="profile-list">
            {deleted.map((p) => (
              <li key={p.id}>
                <span className="profile-name">{p.displayName}</span>
                <div className="row-actions">
                  <button aria-label={`Restore ${p.displayName}`} onClick={() => void restore(p)}>Restore</button>
                  <button className="danger" aria-label={`Erase permanently… ${p.displayName}`} onClick={(e) => open('erase', p, e.currentTarget)}>Erase permanently…</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ui?.kind === 'delete' && (
        <DeleteDialog profile={ui.profile} returnFocus={backTo} onClose={close} onDeleted={async () => {
          backTo.current = h1.current;
          close();
          // Deleting the profile in use moves to another one; say which (loop D 2026-12-18, #16).
          const now = app.getState().profile;
          const moved = ui.profile.id === activeId && now && now.id !== ui.profile.id ? ` Now using ${now.displayName}.` : '';
          say(`${ui.profile.displayName} is hidden, not erased.${moved}`);
          await reload();
        }} onError={(m) => say(m)} />
      )}
      {ui?.kind === 'erase' && (
        <EraseDialog profile={ui.profile} returnFocus={backTo} onClose={close} onErased={async () => {
          backTo.current = h1.current;
          close();
          say(`${ui.profile.displayName} was erased from this device.`);
          await reload();
        }} onError={(m) => say(m)} />
      )}
      {ui?.kind === 'export' && <ExportDialog profile={ui.profile} returnFocus={backTo} onClose={close} onDone={(m) => { close(); say(m); }} />}
    </div>
  );
}

function AddForm({ onAdded, onListChanged }: { onAdded: (p: { id: string; displayName: string }) => Promise<void>; onListChanged: () => Promise<void> }) {
  const app = useApp();
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const id = useId();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const r = await app.profiles.create(name);
      if (!r.ok) { setError(r.reason); return; }
      setError(undefined);
      // US1 scenario 1: the new profile opens straight away and asks for an instrument first.
      const sw = await app.profiles.switchTo(r.id);
      if (!sw.ok) {
        // The profile exists, so list it; keep the name so the user sees what was added (code-reviewer r1 #4).
        setError(sw.reason);
        await onListChanged();
        return;
      }
      setName('');
      await onAdded({ id: r.id, displayName: app.getState().profile?.displayName ?? name });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="profile-add" onSubmit={(e) => void submit(e)} noValidate>
      <label htmlFor={`${id}-name`}>Profile name</label>
      <div className="row-actions">
        <input id={`${id}-name`} value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : undefined} />
        <button type="submit" disabled={busy}>Add profile</button>
      </div>
      {error && <p className="field-error" id={`${id}-err`} role="alert">{error}</p>}
    </form>
  );
}

function RenameForm({ profile, onDone }: { profile: LocalProfileRecord; onDone: (name?: string) => Promise<void> }) {
  const app = useApp();
  const [name, setName] = useState(profile.displayName);
  const [error, setError] = useState<string>();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await app.profiles.rename(profile.id, name);
    if (!r.ok) { setError(r.reason); return; }
    await onDone(name.trim());
  }
  return (
    <form className="profile-rename" onSubmit={(e) => void submit(e)} noValidate>
      <label htmlFor={`${id}-name`}>New name for {profile.displayName}</label>
      <div className="row-actions">
        <input ref={input} id={`${id}-name`} value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') void onDone(); }}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : undefined} />
        <button type="submit">Save</button>
        <button type="button" onClick={() => void onDone()}>Cancel</button>
      </div>
      {error && <p className="field-error" id={`${id}-err`} role="alert">{error}</p>}
    </form>
  );
}

interface DialogBase {
  readonly profile: LocalProfileRecord;
  readonly returnFocus: React.RefObject<HTMLElement | null>;
  readonly onClose: () => void;
}

function DeleteDialog({ profile, returnFocus, onClose, onDeleted, onError }: DialogBase & { onDeleted: () => Promise<void>; onError: (m: string) => void }) {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  return (
    // FR-048: the safe choice first; focus starts on the heading, never on Delete.
    <Dialog titleId="pf-del-dlg-h" className="confirm" onClose={onClose} closeOnEscape={!busy} returnFocus={returnFocus}>
      <h2 id="pf-del-dlg-h">Delete {profile.displayName}?</h2>
      <p>{profile.displayName} will be hidden, not erased. You can restore it from “Deleted profiles” on this device until you choose Erase permanently.</p>
      <div className="row-actions">
        <button disabled={busy} onClick={onClose}>Keep profile</button>
        <button className="danger" disabled={busy} onClick={async () => {
          setBusy(true);
          let r: Awaited<ReturnType<typeof app.profiles.delete>>;
          try {
            r = await app.profiles.delete(profile.id);
          } catch {
            r = { ok: false, reason: `Couldn’t delete ${profile.displayName}. Nothing was changed. Try again.` };
          } finally {
            setBusy(false);
          }
          if (r.ok) await onDeleted();
          else { onClose(); onError(r.reason); }
        }}>Delete profile</button>
      </div>
    </Dialog>
  );
}

function EraseDialog({ profile, returnFocus, onClose, onErased, onError }: DialogBase & { onErased: () => Promise<void>; onError: (m: string) => void }) {
  const app = useApp();
  const [step, setStep] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // The step-1 buttons unmount at step 2, so focus moves to the new heading (FR-048).
  useEffect(() => { if (step === 2) heading.current?.focus({ preventScroll: true }); }, [step]);
  return (
    <Dialog titleId="pf-erase-h" className="confirm" onClose={onClose} closeOnEscape={!busy} returnFocus={returnFocus}>
      {step === 1 ? (
        <>
          <h2 id="pf-erase-h" ref={heading} tabIndex={-1}>Erase {profile.displayName} permanently?</h2>
          <p>This can’t be undone. Every record of {profile.displayName} is removed from this device, hidden ones included.</p>
          <p>Files you exported are not removed: delete them yourself if you want them gone.</p>
          <div className="row-actions">
            <button onClick={onClose}>Cancel</button>
            <button className="danger" onClick={() => setStep(2)}>Continue</button>
          </div>
        </>
      ) : (
        <>
          <h2 id="pf-erase-h" ref={heading} tabIndex={-1}>Last check: erase {profile.displayName}?</h2>
          <p>After this, {profile.displayName} can only come back from a file you exported.</p>
          <div className="row-actions">
            <button disabled={busy} onClick={onClose}>Cancel</button>
            <button className="danger" disabled={busy} onClick={async () => {
              setBusy(true);
              let r: Awaited<ReturnType<typeof app.profiles.erase>>;
              try {
                r = await app.profiles.erase(profile.id);
              } catch {
                r = { ok: false, reason: `Couldn’t erase ${profile.displayName}. Nothing was changed. Try again.` };
              } finally {
                setBusy(false);
              }
              if (r.ok) await onErased();
              else { onClose(); onError(r.reason); }
            }}>Erase permanently</button>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** A file name from the profile name: letters, digits and dashes only. */
function fileName(name: string) {
  const slug = name.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).toLowerCase() || 'profile';
  return `fretsense-${slug}-${new Date().toISOString().slice(0, 10)}.json`;
}

function ExportDialog({ profile, returnFocus, onClose, onDone }: DialogBase & { onDone: (m: string) => void }) {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function download() {
    setBusy(true);
    let r: Awaited<ReturnType<typeof app.profiles.exportProfile>>;
    try {
      r = await app.profiles.exportProfile(profile.id);
    } catch {
      r = { ok: false, reason: 'Couldn’t export the profile. Try again.' };
    } finally {
      setBusy(false);
    }
    if (!r.ok) { setError(r.reason); return; }
    // FR-018: a local download only. The anchor is attached for the click (privacy T016 r1 #3), and the
    // object URL is revoked shortly after: the browser has taken the file by then.
    const url = URL.createObjectURL(new Blob([r.text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName(profile.displayName);
    a.hidden = true;
    document.body.appendChild(a);
    try {
      a.click();
    } finally {
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    // Honest wording: the browser saves the file, and this page can't see whether it finished (loop D #11).
    onDone(`Your browser is saving ${a.download}. Check your downloads.`);
  }
  return (
    <Dialog titleId="pf-exp-h" className="confirm" onClose={onClose} closeOnEscape={!busy} returnFocus={returnFocus}>
      <h2 id="pf-exp-h">Export {profile.displayName}</h2>
      <p>The file holds this profile’s:</p>
      <ul>
        <li>gear (instruments and devices)</li>
        <li>settings</li>
        <li>paths and their steps</li>
        <li>packs</li>
        <li>onboarding answers</li>
        <li>progress (answers and lessons)</li>
      </ul>
      <p>Nothing from other profiles, and nothing about this device. The file name includes the profile name.</p>
      <p className="notice">The file isn’t encrypted: anyone who has it can read it. On a shared device, delete the downloaded copy once you’ve moved it somewhere private.</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="row-actions">
        <button disabled={busy} onClick={onClose}>Cancel</button>
        <button className="primary" disabled={busy} onClick={() => void download()}>Download file</button>
      </div>
    </Dialog>
  );
}

const KIND_WORDS: Record<ProfileImportKind, [string, string]> = {
  profile: ['profile', 'profiles'],
  settings: ['set of settings', 'sets of settings'],
  instruments: ['instrument', 'instruments'],
  attempts: ['answer', 'answers'],
  'lesson progress': ['lesson’s progress', 'lessons’ progress'],
  gear: ['gear item', 'gear items'],
  'onboarding answers': ['set of onboarding answers', 'sets of onboarding answers'],
  paths: ['path', 'paths'],
  'path steps': ['path step', 'path steps'],
  packs: ['pack', 'packs'],
};
const CHANGE_WORDS: Record<ImportChange, string> = {
  added: 'Will be added',
  restored: 'Will come back (deleted earlier)',
  updated: 'Will be updated with newer changes from the file',
  hidden: 'Will be removed here, because they were deleted on the device the file came from',
  unchanged: 'Already up to date',
};
const CHANGE_ORDER: readonly ImportChange[] = ['added', 'restored', 'updated', 'hidden', 'unchanged'];
const KIND_ORDER = Object.keys(KIND_WORDS) as ProfileImportKind[];

/** One plain sentence per kind of change, naming the record kinds and their counts (FR-004 preview). */
export function previewSentences(p: ProfileImportPreview): string[] {
  const out: string[] = [];
  for (const c of CHANGE_ORDER) {
    const parts = KIND_ORDER.filter((k) => p.byKind[c][k] > 0).map((k) => {
      const n = p.byKind[c][k];
      return `${n} ${KIND_WORDS[k][n === 1 ? 0 : 1]}`;
    });
    if (!parts.length) continue;
    const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
    out.push(`${CHANGE_WORDS[c]}: ${list}.`);
  }
  return out;
}

/** Kind names in the result message (Clarifications 2026-12-18: "N <kind>"). */
const RESULT_WORDS: Partial<Record<ProfileImportKind, [string, string]>> = {
  instruments: ['instrument', 'instruments'],
  attempts: ['answer', 'answers'],
  'lesson progress': ['lesson’s progress', 'lessons’ progress'],
  gear: ['gear', 'gear'],
  'onboarding answers': ['set of onboarding answers', 'sets of onboarding answers'],
  paths: ['path', 'paths'],
  'path steps': ['path step', 'path steps'],
  packs: ['pack', 'packs'],
};

/**
 * The result message (Clarifications 2026-12-18): restore names the profile; create and copy add the two
 * kinds with the most added records (profile and settings left out), ties in the preview's kind order.
 */
export function resultMessage(p: ProfileImportPreview): string {
  const name = p.profileName;
  if (p.mode === 'restore') return `Import finished: ${name} restored.`;
  const kinds = (Object.keys(RESULT_WORDS) as ProfileImportKind[])
    .map((k, i) => ({ k, i, n: p.byKind.added[k] }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, 2)
    .map(({ k, n }) => `${n} ${RESULT_WORDS[k]![n === 1 ? 0 : 1]}`);
  return `Import finished: ${name} added${kinds.length ? `, with ${kinds.join(' and ')}` : ''}.`;
}

const titleOf = (p: ProfileImportPreview) =>
  p.mode === 'restore' ? `Restore ${p.profileName}` : p.mode === 'create' ? `Add ${p.profileName}` : `Copy ${p.profileName} as a new profile`;
const MODE_TEXT: Record<ResolvedImportMode, string> = {
  restore: 'This profile is already on this device, so the file’s records merge back in. Nothing newer on this device is lost.',
  create: 'This profile isn’t on this device yet, so it’s added as it is, settings included.',
  copy: 'The file is added as a new profile with new ids. Records deleted in the file are left out. Importing it again adds another copy.',
};
const SETTINGS_HELP: Record<'restore' | 'copy', string> = {
  restore: 'Replaces this profile’s current settings with the ones in the file, field by field where the file is newer. Off keeps your current settings.',
  copy: 'Uses the settings in the file for the new profile. Off gives the new profile default settings.',
};

/**
 * Import (FR-004; Clarifications 2026-12-18): the file comes first; the preview opens in the mode the
 * file's profile id gives (restore or create) and offers "Import as a separate copy instead" in place.
 */
function ImportSection({ onImported }: { onImported: (m: string) => Promise<void> }) {
  const app = useApp();
  const [preview, setPreview] = useState<ProfileImportPreview>();
  /** The mode the file's profile id gave (restore or create), for "Back to …". */
  const [derived, setDerived] = useState<ResolvedImportMode>();
  const [applySettings, setApplySettings] = useState(false);
  const [pending, setPending] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string>();
  const text = useRef<string | undefined>(undefined);
  const request = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const helpId = useId();
  // Leaving the screen drops any cached file in the service (privacy, security and code-reviewer T016 r1).
  useEffect(() => () => app.profiles.discardImportCache(), [app]);

  async function loadPreview(t: string, copy: boolean, on: boolean) {
    const n = ++request.current;
    setPending(true);
    let r: Awaited<ReturnType<typeof app.profiles.previewImport>>;
    try {
      r = await app.profiles.previewImport(t, copy ? 'copy' : 'same', { applySettings: on });
    } catch {
      r = { ok: false, reason: 'The file couldn’t be read as a FretSense export. Nothing was changed.' };
    }
    if (n !== request.current) return; // only the latest preview may land
    setPending(false);
    if (r.ok) {
      setPreview(r.preview);
      if (!copy) setDerived(r.preview.mode);
      // A mode without the settings choice (create) never keeps a tick from another mode (r1 #6).
      if (!r.preview.settingsChoice) setApplySettings(false);
    } else {
      text.current = undefined;
      setPreview(undefined);
      app.profiles.discardImportCache();
      setError(r.reason);
    }
  }

  /** Closing drops the file text here and in the service, so up to 50 MB doesn't stay in memory. */
  const closePreview = () => {
    if (applying) return;
    request.current++;
    text.current = undefined;
    app.profiles.discardImportCache();
    setPending(false);
    setPreview(undefined);
  };

  async function onFile(f: File) {
    // Security (T014/T015 gates): refuse an oversize file before reading a byte of it.
    // A later pick wins even if this file's read finishes last (security-reviewer T016 r1 #1), and an
    // earlier preview still loading never lands over a refused pick (code-reviewer T016 r2 #2).
    const n = ++request.current;
    setError(undefined);
    if (f.size > MAX_IMPORT_BYTES) { text.current = undefined; app.profiles.discardImportCache(); setError('This file is larger than 50 MB, so FretSense can’t import it. Nothing was read or changed.'); return; }
    let t: string;
    try {
      t = await f.text();
    } catch {
      if (n === request.current) setError('The file couldn’t be read. Nothing was changed.');
      return;
    }
    if (n !== request.current) return;
    text.current = t;
    setApplySettings(false);
    setDerived(undefined);
    setPreview(undefined);
    await loadPreview(t, false, false);
  }

  /** The copy toggle follows the preview on screen; the label changes only when the new preview lands (r1 #5). */
  const asCopy = preview?.mode === 'copy';
  function toggleCopy() {
    const t = text.current;
    if (!t || applying || pending) return;
    const next = !asCopy;
    // Settings carry over only into a mode that offers them: never into create (r1 #6).
    const on = applySettings && (next || derived !== 'create');
    if (!on) setApplySettings(false);
    void loadPreview(t, next, on);
  }

  async function apply() {
    const t = text.current;
    if (!t || !preview || applying) return;
    setApplying(true);
    request.current++;
    document.getElementById('pf-imp-h')?.focus({ preventScroll: true });
    const done = preview;
    let r: Awaited<ReturnType<typeof app.profiles.applyImport>>;
    try {
      r = await app.profiles.applyImport(t, done.mode, { applySettings: applySettings && done.settingsChoice });
    } catch {
      r = { ok: false, reason: 'Couldn’t import the file. Nothing was changed. Try again.' };
    }
    setApplying(false);
    text.current = undefined;
    app.profiles.discardImportCache(); // success or failure, the file doesn't outlive the import (code-reviewer T016 r2 #1)
    setPreview(undefined);
    if (r.ok) await onImported(resultMessage(done));
    else setError(r.reason);
  }

  const sentences = preview ? previewSentences(preview) : [];
  const date = preview?.exportedAtMs ? new Date(preview.exportedAtMs).toLocaleDateString() : undefined;
  const helpMode = preview?.mode === 'copy' ? 'copy' : 'restore';

  return (
    <section className="card" aria-labelledby="pf-imp-sec-h">
      <h2 id="pf-imp-sec-h">Import a profile</h2>
      <p className="muted">Choose a file you exported from FretSense. It is read on this device and never uploaded. You can see what it holds before anything changes.</p>
      <div className="row-actions">
        <button ref={opener} onClick={() => input.current?.click()}>Import a profile file</button>
        <input ref={input} type="file" accept="application/json,.json" hidden aria-hidden="true" tabIndex={-1} onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void onFile(f);
        }} />
      </div>
      {/* Loop D #6: a refused file's reason sits next to the button that chose it. */}
      {error && <p className="field-error" role="alert">{error}</p>}
      {preview && (
        <Dialog titleId="pf-imp-h" className="confirm" onClose={closePreview} closeOnEscape={!applying} returnFocus={opener}>
          <h2 id="pf-imp-h">{titleOf(preview)}</h2>
          {date && <p className="muted">Exported on {date}.</p>}
          <p>{MODE_TEXT[preview.mode]}</p>
          <div aria-live="polite">
            {sentences.length ? <ul className="counts">{sentences.map((t) => <li key={t}>{t}</li>)}</ul> : <p>This file has nothing to import.</p>}
          </div>
          {preview.settingsChoice && (
            <>
              <label className="switch"><input type="checkbox" checked={applySettings} disabled={applying} aria-describedby={helpId} onChange={(e) => {
                const on = e.target.checked;
                setApplySettings(on);
                if (text.current) void loadPreview(text.current, asCopy, on);
              }} /> Apply settings from this file</label>
              <p className="muted" id={helpId}>{SETTINGS_HELP[helpMode]}</p>
            </>
          )}
          {derived && (
            <p>
              <button type="button" disabled={applying || pending} onClick={toggleCopy}>
                {asCopy ? `Back to ${derived === 'restore' ? 'Restore' : 'Add'} ${preview.profileName}` : 'Import as a separate copy instead'}
              </button>
            </p>
          )}
          <div className="row-actions">
            <button disabled={applying} onClick={closePreview}>Cancel</button>
            <button className="primary" disabled={pending || applying} onClick={() => void apply()}>Import</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
