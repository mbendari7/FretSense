# Feedback: 016 US1 local profiles (/profiles screen, T017), Mode B, 2026-12-18

## What I could and could not exercise (honest scope)
- Could: read `ProfilesScreen.tsx` line by line, `Layout.tsx`, `Dialog.tsx` and `styles.css`; read spec US1, FR-001..004, FR-018. Ran `ProfilesScreen.t016.test.tsx`: **65/65 passed** (it drives the screen by role and label, the way a user or screen reader would).
- Could not: click in a real browser, resize to 390 px, hear a real screen reader, see real contrast, or complete a real file download or picker. I did not start the dev server (the screen is client-only, so curl would show nothing useful). The 390 px and contrast judgements below come from CSS reading only.
- Not checked: what happens when you delete the only or the active profile; the default profile's name; whether onboarding is offered after "Add" (scenario 1). The screen code does not show it.

## Summary
- Overall: 3.5 / 5. The safety copy is honest and well sequenced. But the screen is unstyled in places, and a deleted profile has no visible way back. Import is hard to understand, and nothing tells you who is using the device.
- Top 3 problems:
  1. No always-visible "who am I" and no restore button for a deleted profile (shared-device safety and recovery).
  2. Import: the mode choice is jargon, is made before you can see what it does, and the preview never names the profile. The "Apply settings" box is unexplained.
  3. Errors and results appear in a status line at the top of the page, far from the Import button, and several profile-specific classes have no CSS.
- What worked well:
  - The lede says plainly that profiles are not a lock and nothing leaves the device.
  - Delete says "hidden, not erased", and the safe button comes first ("Keep profile").
  - Erase takes two steps, with Cancel first and a note that exported files are not removed.
  - The export warning is concrete ("isn't encrypted... delete the downloaded copy").
  - The 50 MB refusal says "Nothing was read or changed".
  - Focus handling is thoughtful: returns to the opener, the heading, or the status line.
  - Buttons have accessible names that include the profile name, and every button is 44 px or taller.
  - No network calls (tested).

## Findings
| # | Persona | Severity | Where | What happened | What I expected | Suggested acceptance criterion |
|---|---------|----------|-------|---------------|-----------------|-------------------------------|
| 1 | Dev (family laptop), Maya | MAJOR | Layout top bar, all screens, FR-002 | Switching to a profile only changes the status line on /profiles. The top bar has only a "Profiles" link and no active-profile name. On a shared laptop a child could practise into Dev's progress without knowing. | A permanent "Playing as Sam" indicator on every screen, linking to /profiles. | The top bar shows the active profile's name on every route, and it is reachable by keyboard and has an accessible name. A switch updates it within 1 s (FR-002). |
| 2 | Maya, Dev | MAJOR | "Deleted profiles" section, US1 scenario 3 | A deleted profile only offers "Erase permanently…". "Hidden, not erased" and "brings it back" both depend on having exported a file first. Maya never exports, so a mis-tap on Delete means the profile is gone in practice. The copy says "hidden" but gives no way to see or recover it. | An obvious "Restore" button on a deleted profile, or at least a clear "you can only get it back with an exported file, so export first" line in the Delete dialog. | The Delete dialog states whether recovery needs an export. Either a deleted profile has a Restore action, or the Delete dialog offers "Export first" before confirming. (Needs an owner/spec decision: scenario 3 only specifies restore-by-import.) |
| 3 | Maya | MAJOR | Import card, `ImportSection` mode radios | "Keep it as the same profile" vs "Import as a new profile" is asked before any file is chosen, with no explanation. "Same profile" means nothing to her. Mode cannot be changed in the preview, so a wrong choice means Cancel, change the radio and pick the file again. The preview then renames it to "Restore", "Add" or "Copy", which differ from the radio labels. | Choose the file first, then see plain options with consequences, e.g. "Put it back (merges into the existing Sam)" or "Make a separate copy". | Each radio has one line of help text saying what happens. The dialog title names which radio produced it. The user can switch mode inside the preview without re-picking the file. |
| 4 | Dev, Priya | MAJOR | Import preview dialog (`MODE_TITLE`, `MODE_TEXT`) | The preview says "Restore this profile" or "Add this profile" but never names the profile, its instrument or its dates. On a shared device I can't tell whether this file is mine or my kid's. | "Restore Dev's profile: 2 paths..." | The preview heading includes the file's profile name. |
| 5 | Sam | MAJOR | "Apply settings from this file" checkbox | Off by default, which is safe. But there is no hint of what "settings" covers or whether it overwrites the settings I have now. It appears only for some files, so I can't predict it. | One line: "Replaces your current settings (for this profile) with the file's." | The checkbox has help text listing what changes. The preview counts change when it is toggled, and the change is announced to screen readers (it currently re-renders silently). |
| 6 | Maya, Alex | MAJOR | Bad file / too big file (`onMessage`, `say` without focus) | The error appears in the status line at the top of the page. The Import button is further down, and at 390 px the error is likely off-screen. A sighted user may see nothing happen. The polite live region may be announced, but nothing is shown near the control. | The error next to the Import button, or the page scrolls or focuses to it. | After a refused file, the message is visible without scrolling at 390 px, or focus moves to it. |
| 7 | Priya, Maya | MAJOR | Styling, `styles.css` | No CSS exists for `.profile-list`, `.profile-add`, `.profile-rename`, `.profile-name`, `.import-mode` or `.counts`. Lists show browser bullets and default padding, the fieldset has a default grey border, rows have no separators, and the name and four buttons just wrap. Functional, but it looks unfinished. This is the first thing a recruiter sees. | A tidy card per profile row with the In use badge clear. | Profile rows, the import fieldset and the count list are styled consistently with other cards. A 390 px screenshot shows no overflow. |
| 8 | Maya | MAJOR | Add flow, US1 scenario 1 | After "Add profile", the message says only "Now using Sam." The instrument picker appears above the list. Nothing says "pick an instrument next", and the page does not scroll to it. Whether onboarding is offered (scenario 1) is not visible on this screen. | "Now using Sam. Choose Sam's instrument below." Focus or scroll to the picker. | After adding, the message mentions the next step. The picker is in view, or focused, at 390 px. |
| 9 | Alex | MINOR | Success messages | Rename, delete, erase and import messages are polite and unfocused, which is fine. But the list items are not announced as changed. "Import finished." is generic and says nothing about what changed. | "Import finished: Sam restored, 2 paths added." | The import message repeats the main counts or the profile name. |
| 10 | Maya | MINOR | Preview wording (`KIND_WORDS`) | "1 set of settings", "1 lesson's progress" and "4 path steps" are readable, and the example sentence "Will be added: 1 profile, 2 paths and 4 path steps." makes sense. But "Will be hidden (deleted where the file came from)" and "updated with newer changes" are developer-ish. Zero-change imports are handled ("nothing to import"). | Plain words. | "Hidden" explains itself ("the file says these were deleted"). |
| 11 | Dev | MINOR | Export dialog | "Saved the file" is said after the click, but the browser may have blocked, asked or renamed the download. It does not tell you the file name or where to look. "The file name includes the profile name" is a good privacy hint. | Show the file name in the message. | The message includes the file name, and says "check your downloads" rather than claiming it is saved. |
| 12 | Alex | MINOR | Roles and focus | `aria-current="true"` is on the `<li>`, which is less useful than a text label. The "In use" badge is text, so no colour-only cue. Rename, Export and Delete labels contain the visible text, which is good. Dialog traps focus, restores it and gives the heading focus, not the destructive button. I could not hear it. | Real screen-reader pass (NVDA/VoiceOver). | A manual NVDA run is recorded for add, switch, delete and erase. |
| 13 | Alex | MINOR | Danger styling | Delete and Erase use `--danger-ink` text and border only. Colour plus the "…" and the word "Delete" is enough, but the danger button looks the same as normal buttons except for colour at a glance. Contrast was not measured. | Contrast ratios checked for danger-ink, ink-soft and the notice border in both themes. | Measured contrast of 4.5:1 or more for danger-ink on surface in light and dark. |
| 14 | Priya | IDEA | Whole screen | Nothing here is impressive in 60 seconds, and it need not be. But an empty or first-time state ("You have one profile. Add a family member.") would explain the idea quickly. | A short first-run hint. | When only one profile exists, a hint explains what profiles are for. |

## Persona walk-throughs (short)
- **Maya (beginner):** Adds "Sam" easily, since the label and button are clear. She does not know what to do next (#8). The delete versus erase explanation reads fine, but she has no idea she should have exported (#2). The import radios lose her (#3).
- **Dev (bassist, family laptop):** Likes "not a lock" and the honest warnings. Wants to know which profile is active everywhere (#1). The shared-device export advice is exactly right. The preview not naming the profile bothers him (#4).
- **Alex (keyboard, screen reader):** Tab order follows the visual order. Dialogs have focus-on-heading, Escape closes them (except while busy), and focus returns well. Messages are live regions. Concerns: #6 and #12, and that contrast is unverified.
- **Priya:** The page explains itself in the first paragraph. It looks rough because of the missing CSS (#7), and a one-profile state gives her nothing to do.

## Layout at 390 px (from CSS only)
- Good: `.row-actions` wraps, `.dialog` is `min(640px,100%)` and scrolls (`max-height: calc(100vh - 32px)`), and buttons and inputs are 44 px or taller. The bottom tab bar has `main` padding-bottom of 96 px, so content is not hidden.
- Risks: four buttons per profile row wrap to two or three lines with no divider (#7). The error line sits far from the Import button (#6). The bottom bar overlaps nothing in the dialog (z-index 20 over 5), which is fine.
- Not verified in a browser.

## Persona quotes
> Maya: "I clicked Delete and it said it's hidden. Hidden where? I can't find it, and I don't have a file."
> Dev: "Which profile am I actually in right now? I don't see my name anywhere unless I open Profiles."
> Alex: "The dialogs behave. I just don't hear anything useful when a bad file is refused near the button."
> Priya: "I get what it's for in one sentence. It just looks half-styled."

## Metrics (Mode B)
| Task | Persona | Time | Completed? |
|------|---------|------|-----------|
| Add "Sam" and see the confirmation | Maya | not timed (tests only) | Yes (test: create, switch, instrument picker shown) |
| Switch profile | Dev | not timed | Yes (test: announces "Now using Bo.") |
| Rename | Maya | not timed | Yes, plus cancel and invalid-name paths |
| Delete, then find it in "Deleted profiles" | Maya | not timed | Yes, but recovery needs a file (#2) |
| Erase permanently | Dev | not timed | Yes, two steps |
| Export and read the warning | Dev | not timed | Yes (Blob and link click tested; no real download seen) |
| Import restore, new profile, apply settings | Sam | not timed | Yes in tests; the real file picker was not exercised |
| Oversize and hostile file | Maya | not timed | Refused with a message, but the message placement is poor (#6) |

Test run: `ProfilesScreen.t016.test.tsx` 65 passed.

## Handoff
For product-owner triage. No source, test or spec was edited. README.md in this folder does not index reports, so no row was added.
