# How FretSense Is Built: Spec-Driven Development With AI Agents

> **For reviewers and recruiters.** FretSense is built with AI agents, but not by "vibe coding".
> Every line of code traces back to an approved requirement. AI agents write the code and the
> lesson content, including the core algorithms (YIN, chromagram, camera homography, Viterbi
> fingering, knowledge tracing), from specs, plans and task groups I approve. Separate reviewer
> agents with narrow permissions gate every step, every algorithm is verified against independent
> references, and I make every product decision and every commit. This page explains the
> process, shows the measured results, and keeps an honest log of where the AI got things wrong.
> The skills these features demonstrate are listed in [SKILLS-MATRIX.md](SKILLS-MATRIX.md).

## 1. Principles

These are summarised from [the constitution](../.specify/memory/constitution.md), v3.0.0. The product vision and release plan are in [PRODUCT.md](PRODUCT.md).

- **Specs are the source of truth.** Code that disagrees with the spec is a bug, or a spec change
  that must be approved *first*.
- **Traceability:** `FR-xxx` → task `Txxx` → test or eval → commit `[Txxx][FR-xxx]` → PR.
- **Tests first.** For ML, the dataset card, split, eval harness and baseline come before any model.
- **ML rigor.** Held-out test sets, confusion matrices, per-instrument metrics, model cards, and
  reproducible runs. A model ships only if it beats its baseline.
- **Instrument-agnostic, private, degradable.** Guitar and bass are equal citizens. Camera and mic
  data stay on the device. Everything works audio-only, and the DSP baselines remain available.
- **One task group at a time,** each approved by me, with every decision recorded as an [ADR](adr/).
- **Honest authorship.** Agents write the code and content; this page records what they generated
  and what I changed or rejected (constitution v3.0.0, [ADR-0012](adr/0012-constitution-v3-ai-authored.md)).

## 2. Subagent gate diagram

```mermaid
flowchart LR
    C[constitution] --> S[specify]
    S --> SR{{spec-reviewer}}
    SR --> LA

    subgraph LA [team loop A: after every specify or spec change]
      direction LR
      PO1{{product-owner<br/>review}} --> UTA{{user-tester<br/>Mode A walkthrough}} --> PO2{{product-owner<br/>triage}} --> ED[apply spec edits]
    end

    LA --> CL[clarify]
    CL --> PO3{{product-owner<br/>proposes answers}} --> OWN[owner answers<br/>NEEDS MAHMOUD]
    OWN --> SR2{{spec-reviewer<br/>no BLOCKERs}}
    SR2 --> PO4{{product-owner<br/>APPROVE}} --> P[plan]
    PO4 -.REVISE/REJECT.-> LA
    P --> AR{{architecture-reviewer}}
    P -.camera/mic/network.-> PA{{privacy-auditor}}
    P -.auth/input/backend.-> SE{{security-reviewer}}
    AR --> CK[checklist] --> T[tasks] --> AN[analyze<br/>no CRITICAL/HIGH]
    AN --> IMPL

    subgraph IMPL [implement: one approved task group at a time]
      direction LR
      TW{{test-writer<br/>red}} --> OK[owner OK] --> I[implement] --> G[green] --> CR{{code-reviewer}}
      CR -.theory/fingering.-> TC{{theory-checker}}
      CR -.DSP/vision/inference.-> PF{{perf-auditor}}
      CR -.models/exports.-> ME{{ml-evaluator}}
      CR -.data/.-> DC{{dataset-curator}}
      CR -.media/network.-> PA2{{privacy-auditor}}
      CR -.auth/deps/CI.-> SE2{{security-reviewer}}
    end

    IMPL -.user-facing task group.-> LB

    subgraph LB [team loop B: after each user-facing task group or release]
      direction LR
      UTB{{user-tester<br/>Mode B hands-on}} --> PO5{{product-owner<br/>fix now / backlog / won't do}} --> CRQ[spec change requests<br/>owner approves before code]
    end

    LB -.approved change.-> S
    IMPL --> CV[converge] --> DK{{docs-keeper}} --> PR[PR + AI involvement]
```

The two team loops add a product view to the technical gates. **product-owner** is a stand-in
for me on *what* to build and *why*: its decisions are proposals, and anything it marks
**NEEDS MAHMOUD** is answered by me, never by an agent. **user-tester** plays five personas
(beginner guitarist, intermediate bassist, self-taught book learner, recruiter with no guitar,
accessibility user) and writes its reports to [`docs/feedback/`](feedback/). Feedback never turns
into code directly: a "fix now" item becomes a spec change request that I approve first.

| Step | Skill | Gated by | What gets checked |
|------|-------|----------|-------------------|
| Principles | `/speckit-constitution` | Owner + ADR | Non-negotiable rules, version bump |
| Requirements | `/speckit-specify`, `/speckit-clarify` | **spec-reviewer**, **product-owner** (APPROVE), **user-tester** (Mode A) + owner | Testable, measurable, per instrument, no conflicts; real user value, scope, personalisation, works gear-free |
| Design | `/speckit-plan` | **architecture-reviewer**, **privacy-auditor**, **security-reviewer**, ADRs | Layering, alternatives, data flows, threat model |
| Requirement quality | `/speckit-checklist` | Owner | Domain checklists (theory, UX/a11y, performance, ML, privacy) |
| Work breakdown | `/speckit-tasks`, `/speckit-analyze` | Owner | Every task → FR, every FR → test or eval, no CRITICAL/HIGH findings |
| Build | `/speckit-implement` | **test-writer** → **code-reviewer** + area gates | Red/green, spec drift, ownership, correctness, regressions |
| Usability | after each user-facing task group or release | **user-tester** (Mode B) → **product-owner** triage → owner | Persona flows, first impression, demo mode, guitar/bass parity, accessibility; "fix now" → spec change request |
| Close-out | `/speckit-converge` | **code-reviewer**, area gates, **docs-keeper** | Nothing unbuilt; docs and skills matrix in sync |

### Subagent roles

| Agent | Permissions | Job |
|-------|-------------|-----|
| [`spec-reviewer`](../.claude/agents/spec-reviewer.md) | Read-only | Finds vague, untestable or missing requirements before planning |
| [`architecture-reviewer`](../.claude/agents/architecture-reviewer.md) | Read-only | Enforces clean-architecture layers and dependency direction |
| [`test-writer`](../.claude/agents/test-writer.md) | Test, fixture, bench and eval-harness files only | Turns FRs into failing tests before implementation |
| [`code-reviewer`](../.claude/agents/code-reviewer.md) | Read-only | Checks diffs against the constitution, spec and tasks, ranked by severity |
| [`theory-checker`](../.claude/agents/theory-checker.md) | Read-only | Spelling, modes, Roman numerals, fretboard math for every instrument, bass patterns |
| [`perf-auditor`](../.claude/agents/perf-auditor.md) | Read-only + runs benchmarks | Per-instrument latency (ADR-0002), fps, inference time |
| [`ml-evaluator`](../.claude/agents/ml-evaluator.md) | Read-only + runs evals | Blocks models without metrics, a confusion matrix, a baseline win or a model card |
| [`dataset-curator`](../.claude/agents/dataset-curator.md) | `data/` and dataset cards only | Label validity, split leakage, card accuracy, consent |
| [`privacy-auditor`](../.claude/agents/privacy-auditor.md) | Read-only | No camera or mic data leaves the device without opt-in |
| [`security-reviewer`](../.claude/agents/security-reviewer.md) | Read-only | Auth, input validation, secrets, supply chain |
| [`docs-keeper`](../.claude/agents/docs-keeper.md) | `README.md` and `docs/` only | Keeps the README, skills matrix, ADR index and diagrams in sync |
| [`product-owner`](../.claude/agents/product-owner.md) | Read-only | My stand-in on WHAT and WHY: reviews specs (APPROVE / REVISE / REJECT), proposes clarify answers, triages feedback; flags NEEDS MAHMOUD; never writes code |
| [`user-tester`](../.claude/agents/user-tester.md) | Read-only + `docs/feedback/` only | Five simulated personas; Mode A spec walkthroughs, Mode B hands-on tests |

## 3. Roadmap: one spec per feature

Specs ship in **product releases** ([PRODUCT.md](PRODUCT.md#release-plan) has each release's goal,
exit criteria and 2-minute demo script). Spec numbers record the order the specs were written.

| # | Feature | Release | Instruments | Status |
|---|---------|---------|-------------|--------|
| 001 | Theory engine, fretboard and lessons; profile-scoped sync-ready data, My Gear instruments, packs format, stage choice | v0.1 | guitar + bass | Plan and tasks drafted; team loop A + spec-reviewer re-review 2026-11-22 folded in; owner decisions and approval pending; data-model/tasks re-sync and `/speckit-analyze` re-run due after them |
| 016 | Personalisation: local profiles, My Gear, onboarding, learning paths, curriculum packs, quality tiers | v0.1 | guitar + bass | Specified; under review |
| 017 | Reference handbook: scales, modes, chords, voicings, arpeggios, intervals, progressions, keys, circle of fifths, glossary; search, favourites, cheat sheets | v0.1 core, v0.3 complete | guitar + bass | Clarified; spec-reviewer PASS WITH NOTES; product-owner APPROVE; owner approval pending |
| 018 | Product shell and launch: landing page, onboarding flow, navigation, design system, states, PWA, deploy, docs; demo mode, opt-in telemetry | v0.1 shell, v1.0 launch | guitar + bass | Clarified; spec-reviewer PASS WITH NOTES; product-owner REVISE on consent scope (owner decision) |
| 015 | Audio I/O and device management | v0.2 | guitar + bass | Clarified; amended for v2.2.0 |
| 002 | DSP pitch detection (YIN) | v0.2 | guitar + bass | Planned |
| 003 | Play-along drills + timing/onset detection | v0.2 | guitar + bass | Planned |
| 006 | Adaptive curriculum: concept DAG, knowledge tracing, spaced repetition, planner (recommends, never locks) | v0.3 | both | Clarified; amended for v2.2.0 |
| 004 | Chord recognition baseline (chromagram templates) | v0.3 | guitar | Planned |
| 005 | Chord sheet analyzer + Viterbi fingering optimizer | v0.3 | guitar + bass | Planned |
| 007 | ML data platform: labelling tool, dataset versioning, training pipeline, tracking, registry | v0.4 | both | Clarified |
| 008 | Vision I: guided camera setup, hand + neck tracking → (string, fret), live highlighting | v0.4 | both | Clarified; amended for v2.2.0 |
| 010 | Audio-visual fusion + camera coaching (009 optional) | v0.4 | both | Specified (draft) |
| 009 | ML audio models: chord CNN + polyphonic transcription (ONNX, int8, browser) | v1.0 | both | Specified (draft) |
| 011 | Vision II: picking hand, posture, technique events | v1.0 | both | Specified (draft) |
| 012 | Studio: transcription to tab and notation (live or recorded; edit, play back, export) | v1.0 | both | Amended and clarified 2026-11-22; spec-reviewer PASS WITH NOTES; product-owner edits applied |
| 013 | Optional sync backend: FastAPI, PostgreSQL, auth | Later | — | Specified (draft) |
| 014 | ESP32 LED fretboard (stretch goal) | Later | guitar | Planned |

Development test tooling (not a feature): an ESP32 LED-flash + piezo-click A/V sync reference (015 FR-027), under `bench/`.

### Dependency graph

Solid arrows are hard dependencies; dotted arrows are optional or "uses when available". Boxes are
grouped by release.

```mermaid
flowchart TD
    subgraph R01 [v0.1 Fretboard]
      F001[001 Theory + fretboard + lessons]
      F016[016 Personalisation]
      F017a[017 Handbook core]
      F018a[018 Shell + onboarding]
    end
    subgraph R02 [v0.2 It hears you]
      F015[015 Audio I/O + devices]
      F002[002 YIN pitch]
      F003[003 Play-along + onsets]
    end
    subgraph R03 [v0.3 It teaches you]
      F006[006 Adaptive curriculum]
      F004[004 Chord baseline]
      F005[005 Chord sheets + fingering]
      F017b[017 Handbook complete]
    end
    subgraph R04 [v0.4 It sees you]
      F007[007 ML data platform]
      F008[008 Vision I]
      F010[010 AV fusion + coaching]
    end
    subgraph R10 [v1.0 It writes it down]
      F009[009 Audio ML models]
      F011[011 Vision II]
      F012[012 Studio transcription]
      F018b[018 Launch + demo mode]
    end
    subgraph RL [Later]
      F013[013 Sync backend]
      F014[014 ESP32 LED fretboard]
    end

    F001 --> F016
    F001 --> F017a
    F016 --> F017a
    F016 --> F018a
    F017a --> F018a
    F016 --> F015
    F001 --> F002
    F015 --> F002
    F015 --> F003
    F002 --> F003
    F001 --> F006
    F016 --> F006
    F003 -.optional.-> F006
    F002 --> F004
    F001 --> F005
    F017a --> F017b
    F005 --> F017b
    F003 -.practice links.-> F017b
    F001 --> F007
    F015 --> F007
    F007 --> F008
    F016 --> F008
    F015 -.A/V offset.-> F008
    F008 --> F010
    F015 --> F010
    F002 --> F010
    F003 --> F010
    F009 -.optional.-> F010
    F007 --> F009
    F002 --> F009
    F004 --> F009
    F015 --> F009
    F007 --> F011
    F008 --> F011
    F003 --> F012
    F005 --> F012
    F009 --> F012
    F010 -.positions.-> F012
    F011 -.techniques.-> F012
    F018a --> F018b
    F012 --> F018b
    F010 --> F018b
    F016 -.sync-ready records.-> F013
    F006 --> F013
    F007 --> F013
    F001 --> F014
```

Build order: **v0.1** 001 → 016 → 017 core → 018 shell · **v0.2** 015 → 002 → 003 · **v0.3** 006,
004, 005 → 017 complete · **v0.4** 007 → 008 → 010 · **v1.0** 009 → 011 → 012 → 018 launch ·
**Later** 013, 014.

### Where each employer skill shows up

✔ = a primary demonstration, · = also used. Details and tests are in [SKILLS-MATRIX.md](SKILLS-MATRIX.md).

| Skill | 001 | 016 | 017 | 018 | 015 | 002 | 003 | 006 | 004 | 005 | 007 | 008 | 010 | 009 | 011 | 012 | 013 | 014 |
|-------|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|
| Data structures & algorithms | ✔ graph | · order keys | ✔ fuzzy search, voicing search | | · ring buffer | · | · ring buf | ✔ DAG, heap | · | ✔ DP/Viterbi, trie | | · | ✔ HMM | | · | ✔ | · | |
| Systems & concurrency |  |  | · audio scheduling | · service worker | ✔ worklet, SAB ring | ✔ Rust/WASM | · |  |  |  | ✔ workers | ✔ WebGPU | · | ✔ | · | · live pipeline |  | ✔ embedded |
| OOP & design patterns | ✔ clean arch, DI | ✔ configurable architecture | · | ✔ component library | ✔ strategy, state machine | ✔ strategy | ✔ event bus | · | ✔ strategy | · | · | ✔ strategy | ✔ observer | ✔ strategy | · | ✔ command (undo/redo) | · | |
| Backend & databases | · IndexedDB | ✔ schema design, sync-ready records | · favourites, sheets | | · IndexedDB prefs | | | · IndexedDB | | | · | | | | | · library | ✔ | |
| Testing | ✔ unit, property, E2E, visual | ✔ property, isolation | ✔ theory fixtures, search fixture | ✔ a11y, visual regression, Lighthouse CI | ✔ mock devices, hot-plug sim, golden audio | ✔ golden audio | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ golden video | ✔ | ✔ ML eval | ✔ | ✔ round-trip, schema | ✔ contract | · |
| DevOps / CI/CD | ✔ CI, preview deploys |  | | ✔ deploy, perf budget gate, releases | · bench CI | · bench CI | | | | | ✔ Docker, ML pipeline | | | ✔ ML eval CI | | | ✔ docker-compose | |
| Performance & observability | · | · tier benchmark | · search/render budgets | ✔ perf budget, opt-in error tracking | ✔ latency bench, overlay | ✔ benchmarks | ✔ | | · | | | ✔ perf overlay | ✔ | ✔ | · | · live latency | · | |
| ML / MLOps |  |  | | · demo through real pipeline | · resampling to model rate |  | · baseline | ✔ KT |  |  | ✔ | ✔ | ✔ | ✔ | ✔ | · |  |  |
| Machine vision |  |  | | | · A/V sync |  |  |  |  |  | · labelling | ✔ | ✔ | | ✔ | · positions |  |  |
| Security & privacy | · CSP, input validation | ✔ import validation | | ✔ opt-in telemetry, scrubbing | ✔ mic indicator, COOP/COEP | | | | | · parser fuzzing | ✔ consent | ✔ on-device | ✔ | | · | · import validation, recording opt-in | ✔ auth, rate limits | |
| Accessibility | ✔ | ✔ keyboard reorder | ✔ text alternatives | ✔ WCAG 2.2 AA, colour-blind tokens | · | | · | · | | · | · | · | · | | | · | | |
| Documentation | ✔ C4, ADRs | · | · | ✔ user guide, FAQ, changelog | · ADR-0005 | · | · | · | · | · | ✔ cards | · | · | ✔ model cards | · | · | ✔ OpenAPI | · |
| Signal processing & hardware |  |  | · synthesis | | ✔ hum, level, clean/effected, resampler | ✔ | ✔ onsets | | ✔ chroma |  |  |  | | ✔ | | · tempo, quantisation |  | ✔ ESP32 |
| Product, UX & release management | · | ✔ onboarding | ✔ interactive reference | ✔ landing, design system, demo mode, releases | · | | | · | | | | · guided setup | | | | ✔ Studio | | |

## 4. Metrics

These come from **measured runs only**, from CI, perf-auditor or ml-evaluator reports linked by
commit, and are reported **per instrument** where it applies. A dash means "not measured yet".
Targets come from the specs and ADR-0002.

| Metric | Instrument | Target | Current | Measured on | Commit / report |
|--------|------------|--------|---------|-------------|-----------------|
| Theory fixtures passing | all | 100% (001 SC-001) | — | — | — |
| Theory engine line / branch coverage | — | ≥ 90% | — | — | — |
| Drill tap → feedback (p95) | — | < 100 ms (001) | — | — | — |
| Onset acknowledgement (p95) | each | ≤ 30 ms (ADR-0002) | — | — | — |
| Pitch-confirmed feedback (p95) | guitar / 4-string bass / 5-string bass | ≤ 50 / 80 / 90 ms (ADR-0002, proposed) | — | — | — |
| Pitch accuracy (± cents, labelled set) | each | spec 002 | — | — | — |
| Chord accuracy: templates vs CNN | each | spec 004 / 009 | — | — | — |
| Fingertip → (string, fret) accuracy | each | spec 008 | — | — | — |
| Vision pipeline fps / latency | each | spec 008 | — | — | — |
| Mastery prediction AUC (KT vs baseline) | — | spec 006 | — | — | — |
| Model size and latency, fp32 vs int8 | — | spec 009 | — | — | — |
| Handbook search: exact top-1 / fuzzy top-3 / per-keystroke p95 | — | 100% / ≥ 95% / ≤ 100 ms (017 SC-002) | — | — | — |
| Lighthouse (Performance, Accessibility, Best Practices, SEO) on named pages | — | ≥ 90 each (018 FR-026) | — | — | — |
| First-time user: landing → first drill answer (median) | — | ≤ 2 min (018 SC-001) | — | — | — |
| Demo mode: Try the demo → transcribed tab | — | ≤ 60 s (018 SC-007) | — | — | — |
| Studio Live: onset → note in tab (p95) | each | ≤ 500 ms (012 FR-011) | — | — | — |
| FRs with ≥1 test or eval | — | 100% | — | — | — |
| Tasks traced to an FR | — | 100% | — | — | — |

## Token budget

Token and cost work is governed by [ADR-0013](adr/0013-token-budget.md) (Status: Accepted by the owner, 2026-11-25). Measurements are in [`docs/token-budget/`](token-budget/).

**Approach**

- **Model tiering:** opus for spec-reviewer, architecture-reviewer and product-owner; sonnet for code-reviewer, test-writer, user-tester, theory-checker, ml-evaluator, privacy-auditor and security-reviewer; haiku for docs-keeper, dataset-curator and perf-auditor.
- **Scoped reads:** reviewers read only the FR-IDs and spec parts their task names.
- **Diff-only re-reviews:** a re-review resumes the same reviewer with SendMessage instead of starting fresh.
- **Gate selection:** `scripts/select-gates.mjs` picks the gates from the changed paths.
- **Proportional loop A:** a spec change with 5 or fewer FR-IDs runs spec-reviewer and product-owner only.
- **Trimmed CLAUDE.md:** detailed rules moved to path-scoped `.claude/rules/`.
- **Spec 001 split** into an index plus parts.

**Tools:** RTK, Serena, Context7 and ccusage (see [README "Dev tooling"](../README.md#dev-tooling)).

**Before and after**

| Measure | Baseline | After |
|---|---|---|
| Tokens and cost | 305,492,921 tokens, $192.43 (7 days) | 5,763,664 tokens, $2.0025 (T099a task cycle) |
| Model share of cost | Opus 99.1% (7 days) | Opus 81.6% / Sonnet 18.4% (T099a) |
| CLAUDE.md size | 2,583 words | 981 words |
| Subagent tokens per sonnet gate, r1 | not measured | 23,689 – 24,416 |

The per-task baseline was not measured, so the cycle figure has no before value.

**Key finding:** 91% of the T099a cycle's tokens were main-session Opus cache reads. The recommendation (not measured) is a fresh session per `/task-cycle`. RTK, Serena and Context7 were not active during the measurement (restart and approval pending).

## 5. Where the AI got it wrong

This is an honest log of AI output that was rejected, corrected, or caught by a gate. Catching
these mistakes is the point of the process.

| Date | Step / task | Agent | What it produced | What was wrong | How it was caught | What I did |
|------|-------------|-------|------------------|----------------|-------------------|------------|
| 2026-11-25 | T098 | test-writer | Red test expecting "C#" and "an augmented octave" for 13 semitones above C in C major | FR-060 spells that pitch class Db in C (so "a minor 9th") | Implementation run; theory-checker confirmed | Main agent corrected the test to FR-060 and added an augmented-octave case in D major |
| 2026-11-25 | T098 | main agent | Replaced the walking-bass generator but left 10 old generator tests and the lesson-schema "not available yet" refine | Suite red; lesson walking-bass drills unreachable (tsc TS2367) | code-reviewer r1 BLOCKERs #1, #2 | Ported the tests to the line API; removed the refine and required a key (FR-058); added schema tests |
| 2026-11-25 | T098 | main agent | Walking-bass slots disabled after Check line | Broken notes' rules could not be reviewed (FR-058) | code-reviewer r1 MAJOR #3 | Slots stay selectable after check; test added |
| 2026-11-21 | 001 specify | AI agent (main session) | First draft of spec 001 | Didn't name a book part (it conflicted with constitution v1). FR-032 said "within 100 ms" on every tap but SC-002 said p95. No octave rule for Cb/B#. No canonical chord-symbol format. Drill questions could be unanswerable. 23 findings in total | **spec-reviewer** returned BLOCK | Findings folded into the amended spec; the book-mapping conflict was resolved in constitution v2.0.0 (ADR-0001) |
| 2026-11-21 | constitution v1 | AI agent (main session) | Wrote "< 30 ms note → screen" as a single budget, from the owner's brief | Never checked it against physics: two periods of a 5-string bass's low B ≈ 69 ms before any processing | Caught while writing the bass amendment | ADR-0002 splits the budget (onset ≤ 30 ms; per-instrument pitch budget); waiting on owner confirmation |
| 2026-11-21 | 006 / 007 / 008 specify | AI agent (main session) | First drafts of the curriculum, data-platform and vision specs | 006: BKT fit could see held-out data, and the split cut sessions in two. 007: no leakage unit for a single performer, owner media could reach CI, the baseline needed the human-owned chromagram. 008: stabilisation alone exceeded the latency budget, v2 was scored against v1's own labels, and press/hover had no ground truth | **spec-reviewer** returned BLOCK on all three (12 blockers) | All findings folded in; the single-performer rule went into constitution v2.1.0 (ADR-0004) |
| 2026-11-21 | repo setup | AI agent (main session) | Made 10 local git commits carrying an AI co-author trailer | The owner commits everything and doesn't want AI credited as a contributor | Owner review | Commits undone with the content kept as uncommitted changes (nothing was pushed); "Git rules" added to CLAUDE.md and the constitution (VII) |
| 2026-11-21 | summary to owner | AI agent (main session) | Reported "9 commits" while listing 10 hashes | Miscounted (two 006 commits) | Owner review | Corrected to 10 |
| 2026-11-21 | all specs | AI agent (main session) | Specs built around the owner's gear and book (Scarlett/Katana defaults, book-part tracks, mastery locks) | Didn't question whether a single-owner design was what the product needed | Owner direction change | Constitution v2.2.0 (ADR-0006), new feature 016, and every spec amended |
| 2026-11-21 | 001 plan | AI agent (main session) | Plan, data model and contracts for 001 | Claimed "the device id is never exported" while every HLC embedded it. Settings were one LWW record although 013 merges per field. Natural-key records (settings, completion) could be duplicated by copy-import or sync. No HLC receive rule. Payload hash and itemKey encodings weren't frozen. "Raw HTML is a build error" had no mechanism. CSP was incomplete, and there was no framing defence | **privacy-auditor**, **architecture-reviewer** and **security-reviewer** all returned CHANGES REQUESTED | All fixed (per-profile writer id, per-field HLC, natural keys, frozen encodings, explicit sanitiser, full CSP, T14–T17); 013 amended to match |
| 2026-11-21 | 001 tasks | AI agent (main session) | tasks.md | A test-writer task edited CI config (outside test-writer scope); several data-model fields lacked explicit citations; FR-043 copy rule contradicted the new natural-key rule | `/speckit-analyze` | Fixed in tasks.md and spec FR-043/FR-066a |
| 2026-11-22 | 017 / 018 / 012 specify | AI agent (main session) | First drafts of the handbook and product-shell specs, and the Studio amendment of 012 | 017: new scales and chords listed by name with no formulas; a wrong edge case (G♯ major does *not* need a triple accidental); "30 keys in the mode it is written for" is self-contradictory; "Practice this" relied on drill sets 001 doesn't have. 018: opt-in telemetry contradicted 001 FR-050 unamended; a "≤ 4 taps" onboarding target that the required steps can't meet; instrument asked twice (016 FR-010 already asks it). 012: the octave convention for notation contradicted itself; "exact" MusicXML round trip included fields MusicXML can't carry | **spec-reviewer** returned BLOCK on all three (9 blockers) | Folded into the specs where the fix is unambiguous; owner decisions batched into the clarify message |
| 2026-11-22 | 017 / 018 clarify | AI agent (main session) | Clarify answers and their fold-in | Left "all 30 keys" in 017 US7's Independent Test after fixing the FRs; the Key row of "Practice this" still had no drill 001 can express; recommended per-device telemetry consent, which sits outside Constitution XIII's "all user data is profile-scoped" | **spec-reviewer** re-review BLOCK (017); **product-owner** flagged the consent scope | 017 fixed; consent scope sent back to the owner |
| 2026-11-22 | 001 checklist → tasks | AI agent (main session, earlier) | `tasks.md` for 001 | Generated while 58 items in 001's accessibility, data and personalisation checklists were still open (workflow step 4 requires them resolved or deferred first); the spec also lacked the release line constitution v2.3.0 requires | Setup audit, then **spec-reviewer** re-review (BLOCK) | Checklists verified (33 satisfied, 2 deferred, 19 gaps, 4 owner items); gaps answered by **product-owner** and folded into the spec; tasks re-sync pending owner decisions |
| 2026-11-22 | 001 implement (v0.1 build) | AI agent (main session) | `packages/theory` engine and the whole `apps/web` app | Theory engine was written in parallel with **test-writer**'s tests instead of after them; it replaced the natural-minor v/VII with the harmonic-minor V/vii° instead of showing them as well (US5-2 says "also shown"), exported undocumented helpers, and accepted malformed tuning notes. The web app was written before its tests (test-after, not tests-first) | **test-writer**'s independent fixtures (18 failures) | Engine fixed (all 1200 theory tests pass); helper exports added to the contract as v1.1; web tests commissioned from **test-writer** after the fact and recorded as a process deviation |
| 2026-11-22 | 001 implement (v0.1 build) | AI agent (main session) | A first lesson draft for the walking-bass lesson | Contained a self-contradicting example sentence ("C♯ leads into D? no, into G") | Main-agent self-review before saving | Not saved; lessons are blocked by the project's permission deny rule until the owner changes it |
| 2026-11-22 | 001 implement (v0.1 fixes) | AI agent (main session) | `apps/web` domain and UI | Put lesson-completion tombstone rules into `merge.ts` before the spec recorded them (spec-first rule); hardcoded 7/8-string guitar and 6-string bass starting tunings in the UI (ADR-0003); also mis-built FR-030 qualifiers, FR-035/036 defaults, FR-056 span and walking-bass R2/R3 | **code-reviewer** r1/r2, **test-writer**'s spec-derived suites (39 failures at first run) | Tombstone rule recorded as a provisional Clarification; tunings moved to `packages/theory` (`SUGGESTED_TUNINGS`); all other failures fixed (320/320 web tests pass) |
| 2026-11-22 | 001 implement (v0.1 run) | AI agent (main session) | `apps/web/content-plugin/index.ts` | Reported the app as working after checking only the production build (`vite build` + preview); `pnpm dev` returned a 500 for the content module because `addWatchFile()` was given a directory, so the owner saw an error page | The owner running `pnpm dev` | Watch content/ through the dev server's watcher; the dev server is now part of the smoke check |
| 2026-11-22 | 001 implement (T091/T093) | AI agent (main session) | `feedback.ts`, the copy-import rules in `app.ts`, and the privacy-auditor r1 fixes | Wrote `feedbackText` but never wired it into DrillRunner, so the UI kept showing "Correct: G#3" (FR-032/FR-049). Took feedback octaves from MIDI, not the spelling (Cb4 shown as "Cb3"). Let copied records keep source writer ids and the source active-instrument id. Then wrote the privacy fixes before test-writer's tests for them, a test-first breach | theory-checker r1 (BLOCKER), code-reviewer r1 (MAJOR), privacy-auditor r1 (MAJOR); test-writer reported its tests were green on arrival | Red tests come first for the remaining fixes; the privacy tests were mutation-checked (each fails with its fix reverted) |
| 2026-11-22 | 001 implement (T091/T095) | AI agent (main session + implementer agent) | Interval drill wiring; T091a/T093a task ticks | Fixed the interval spelling only on the feedback-text path; the board's reference and revealed labels still used sharp spellings ("A#2" under a "B♭" prompt). Also ticked T091a/T093a before their gates passed, and told the implementer to name the whole settings range "inside window" | code-reviewer r2 (MAJOR #1, MINOR #12); implementer gap report | Unticked the tasks; red tests first for the board spelling; "inside window" limited to questions that state one |
| 2026-11-22 | 001 implement (T091 r2 #1 fix) | AI agent (implementer) | `ui/markers.ts` spelledAt | Second partial fix of the interval board spelling: only the question's own notes got its spelling; every other revealed position, including the user's wrong tap, still fell back to sharp defaults. The red test only checked for "G#", so it passed | code-reviewer r3 (MAJOR #1) | Red test for the tapped position name and other revealed positions; escalated to owner at the round limit |
| 2026-11-22 | 001 implement (T100b) | AI agent (main session + implementer agent) | FR-040 arpeggio attempts; T100b US6 tests | Implemented FR-040's per-step arpeggio recording without first checking its effect on weighting, Progress totals, pause/resume and End drill, so the change had to be reversed by a spec change (one attempt per question). Also several new US6 tests were written while the implementation was landing, so they were never seen red | implementer side-effect report; product-owner review; test-writer report | Check a spec rule's downstream effects with product-owner before implementing; red tests for the reversal come first; code-reviewer r3 asked to judge whether green-on-arrival tests can catch regressions |
| 2026-11-25 | Token budget: `select-gates.mjs` v1 | AI agent (main session) | `scripts/select-gates.mjs` v1 | No rule for `apps/web/src/domain/drills/**`, so on T099a it printed only code-reviewer, while tasks.md tagged theory-checker | Comparison with tasks.md | Fixed test-first: drills and `ui/fretboard` now map to theory-checker |
| 2026-11-25 | Token budget: `/loop-a` FR count | AI agent (main session) | FR-count grep `^[+-][^+-]` | Would skip markdown bullet lines such as `+- **FR-001**`, and missed untracked spec files | Synthetic-diff self-test before use | Fixed before use |
| 2026-11-25 | Token budget: Context7 in `.mcp.json` | AI agent (main session) | Context7 entry written from memory | Wrong header name | Checked upstash/context7's README | Now uses `Authorization: Bearer ${CONTEXT7_API_KEY:-}` |
| 2026-11-25 | Token budget: baseline ccusage run | AI agent (main session) | First ccusage run | Sent its anonymous daily ping (telemetry on by default) before telemetry was disabled | Recorded in `baseline.md` | Later runs set `CCUSAGE_TELEMETRY_DISABLED=1` |
| 2026-11-25 | Token budget: RTK setup | AI agent (main session) | Assumed `rtk init` for a project installs a hook | Wrong: in project mode it only adds instructions to CLAUDE.md, and only `-g` installs the hook. Bare `pnpm test` is not rewritten (`pnpm vitest run` is) | Found during setup | Hook added by hand to the project `.claude/settings.json` |
| 2026-11-25 | 001 spec split review | spec-reviewer | Split-structure review without a verbatim check | Has only Read, Grep and Glob, so it could not run `git show` for the verbatim spot-check of the split | Review gap recorded in `specs/001-theory-fretboard-lessons/reviews/2026-11-25-spec-reviewer-split-r1.md` | Main agent ran a line-by-line check: 928/928 lines unchanged |
| 2026-11-27 | 001 Phase 12 T109 drill-setup errors | AI agent (main session, implementer) | Linked each setup error to its field by matching a regex on the English message text | Brittle: rewording a message would silently unlink the error, and `/frets/` matched unrelated text | code-reviewer Phase 12 r1 #1 (MAJOR) | `validateSettings` now returns a structured `field`; `validate.field.t109.test.ts` pins every drill type's mapping |
| 2026-11-27 | 001 Phase 12 T108 editor save guard | AI agent (main session, implementer) | First draft of the double-submit guard used a no-op `.finally(() => undefined)` that wouldn't reset the guard on a thrown save | Self-caught on read-back before tests ran | Main agent | Replaced with try/finally |
| 2026-11-27 | 001 Phase 12 T110 / T104 CSS fixes | AI agent (implementer) and test-writer | Added `.radio-row` and focus rules that passed CSS-text tests but lost on specificity in a real browser (`.form label` won; `.root[aria-pressed]` outline hid the focus ring); fret numbers and nut names were left at 19 px though T103 named them | Unit tests read declarations, not the cascade; the contract set a 0.75 ratio instead of T103's 24 px | user-tester Phase 12 Mode B (MAJOR ×3, MINOR) | Specificity-aware `winningDecl` tests, `:focus-visible` overrides, 24 px at Large; verified with Playwright computed styles |
| 2026-11-27 | 016 Phase 2 T005 settings schema | AI agent (implementer) | Added the 4 v2 fields to the enum keying `z.record(z.enum(SETTINGS_FIELDS), hlc)` | In zod v4 a record keyed by an enum is exhaustive, so every v1 settings record stopped parsing | test-writer's T005 "v1 still parses" test (red during implementation) | `fieldUpdated` is now an explicit strict object: 8 required stamps, 4 optional |
| 2026-11-27 | 016 Phase 2 T006 / T009 | AI agent (implementer) | Wrote `migrateSettings` but never called it; purge listed its stores by hand instead of deriving them from the one store constant | Settings stayed v1 on read; a future store would survive "Erase permanently" | code-reviewer #1, architecture-reviewer #1–#2 (MAJOR) | Read-time migration wired in; purge and load driven by a table typed over `StoreName` |
| 2026-11-27 | 016 Phase 2 T004 safeText fix | AI agent (implementer) | Wrote the forbidden-character regex through a shell heredoc and then a file tool, both of which turned its Unicode escapes into the real characters (NUL, U+2028 and others) | The source file held raw control characters; a literal U+2028 ended the regex mid-line and the test run failed to parse it | Vite/Oxc parse error; a code-point scan of the file | The regex line is now pure ASCII escapes, checked with a non-ASCII scan |
| 2026-11-27 | 016 T012/T013 gate round 1 | AI agent (implementer) | Applied the round-1 fixes while test-writer was still writing the red tests for them | Most of the new tests never ran red, so they don't show they catch the bugs (Constitution: tests first) | test-writer's report | Only the delete-serialisation and test-setup failures were seen red. Next rounds wait for test-writer's red run before touching implementation |
| 2026-11-27 | 016 T012/T013 ProfileService | AI agent (implementer) | Changed meta in memory before the purge was known to succeed, read and stamped outside the save queue in delete, and compared whole HLC strings (writer id included) to find the newest profile | A failed purge broke later saves; a late save could leave a live record in a deleted profile; equal-time profiles never tied | code-reviewer #1–#2, architecture-reviewer #2, test-writer tie tests | Meta restored on a failed purge, delete runs inside the queue, closed profiles refuse writes, ties compare time and counter only |
| 2026-12-17 | 016 T014/T015 ProfileService | AI agent (implementer) | Declared the preview/apply cache (`let lastChecked`) after the service's `return` statement | Every import threw a TDZ ReferenceError, caught as "couldn’t be read"; 94 tests failed | Full test run after the round-2 fixes; a temporary error log | Declaration moved above the returned object; the catch-all reason hid the cause, so debugging needed a temporary log |
| 2026-12-17 | 016 T014/T015 tests | AI agent (test-writer) | Gave the T015 fixtures fake attempt checksums and wrote a settings fixture with `autoAdvanceMs: 1234`, which the schema forbids | The spec keeps the 001 checksum check, so the fixtures could never pass a correct implementation; the 1234 fixture was rejected by the parser | Implementer read of data-model §4; the parser's own reason in the test output | Real node:crypto hashes in the fixtures; 1500 used instead |
| 2026-12-17 | 016 T014/T015 gate round 1 → 2 | AI agent (implementer) | Repeated the 2026-11-27 mistake: applied the round-2 fixes while test-writer was still writing their red tests | The new tests weren't seen red against the old code | This log | Same remedy as before; still not followed. A round now waits for test-writer's red run |
| 2026-12-17 | 016 T014/T015 first implementation | AI agent (implementer) | Made restore always merge settings and copy keep tombstones, reversing two owner decisions of 2026-11-22 (001 FR-043) without asking | Spec drift; deleted content would have moved into copied profiles | code-reviewer r1 #1 and #5; product-owner | Spec Clarifications 2026-12-17 restore 001's opt-in toggle and drop tombstones in copy |
| 2026-12-17 | 016 T016 ProfileService | AI agent (implementer) | A shell script wrote a raw NUL byte into a TypeScript source file (the pack-id cache key), so grep treated the file as binary | A tool-hostile source file; the key itself worked, so tests stayed green | `grep` reporting "Binary file matches" during round 2 | The key was removed with architecture MAJOR #1; a grep for NUL bytes over `src` is now part of the round's checks |
| 2026-12-17 | 016 T016 /profiles screen | AI agent (implementer) | Inline rename and switch unmounted the focused control and left focus on `body`; the built-in pack ids were passed per call from the screen, with a silent hardcoded fallback in the domain | Keyboard and screen-reader users lost their place (FR-048); a second built-in pack would have made other callers reject valid files | code-reviewer r1 MAJOR #1; architecture-reviewer r1 MAJOR #1 | Focus returns to the row or the status message; the ids are injected once at the composition root (main.tsx) |
| 2026-12-17 | 016 T016 tests | AI agent (main session, test brief) | The test brief didn't say the profile list loads asynchronously, so the first screen tests queried rows straight after render | 25 tests failed for a harness reason, not a behaviour reason | The first green run | test-writer made `renderScreen` wait for the list; no assertion changed |
| 2026-12-18 | 016 T016a–d /profiles | AI agent (implementer) | Focused the instrument picker in the same effect as the status message, before the picker was sure to be mounted; and carried an "Apply settings" tick from copy mode back into create mode, where the choice isn't offered | Focus could be lost after adding a profile (US1 scenario 1, FR-048); a hidden stale flag reached the create-mode preview | code-reviewer T016a-d r1 #1 and #6 | A pending-focus ref retried on every render; settings reset in modes without the choice. The late-mount case is covered only by guard tests (it couldn't be forced red) |
| 2026-12-18 | 016 spec edits (loop D) | AI agent (main session) | A Node edit script matched LF text against a spec file with mixed CRLF/LF line endings and failed | No harm: the script threw before writing; it cost a retry | The script's own "missing" error | Edits now normalise to LF, apply, then write the file back as CRLF |

## 6. AI involvement per PR

Every PR description has an **AI involvement** section listing what the agents generated, what I
changed, what I rejected, and the gate verdicts. The PR history is the full audit trail.
