# ADR-0015: axe-core directly for component accessibility tests

- **Status**: Proposed (awaiting owner approval; Claude never marks an ADR Accepted)
- **Date**: 2026-12-17
- **Deciders**: the owner (Mahmoud); drafted by the main AI agent for 016 T016
- **Related**: ADR-0007 (web stack), `specs/016-personalization/plan.md` ("Testing Library + jest-axe"),
  016 FR-018, 001 FR-048

## Context

ADR-0007 and both feature plans name **jest-axe** for automated accessibility checks of components.
It was never installed: no test uses it, and `apps/web/package.json` has no axe package. 016 T016
(the `/profiles` screen) is the first task whose text requires it ("jest-axe, 390 px, keyboard").

jest-axe 11.0.0 (2026-07-26) depends on `axe-core`, `chalk`, `lodash.merge` and `jest-matcher-utils`
(Jest 30 internals). The project runs Vitest, not Jest. The checking engine itself is `axe-core`
(4.14.1, 2026-11-16, MPL-2.0, **no runtime dependencies**).

## Decision

Add **`axe-core` 4.14.1** as an `apps/web` **devDependency** (pinned exactly), and a small test helper
(`apps/web/src/ui/__tests__/axe.ts`) that runs `axe.run(container)` and fails the test with a readable
list of violations (rule id, impact, target selectors). The helper runs only in tests; nothing ships to
users. Rules that can't work in jsdom (`color-contrast`, which needs layout) are disabled in the helper,
because contrast is already covered by the project's own token-contrast tests (T101–T106).

## Alternatives rejected

- **jest-axe** (as ADR-0007 says): brings Jest matcher internals and three more packages into a Vitest
  workspace for a one-line matcher; more supply-chain surface (Constitution XII) for no added check.
- **vitest-axe**: a thin wrapper over axe-core as well; its latest release is 0.1.0, last published 2025-01-22 (npm registry,
  checked 2026-12-17), and it is still an extra package for the same check.
- **No automated check, manual NVDA only**: FR-018 requires automated checks plus the manual pass.

## Consequences

- One new dev dependency, gated by security-reviewer and architecture-reviewer at T016.
- Licence: MPL-2.0 is file-level copyleft. axe-core is used unmodified and only in tests, and nothing from it
  ships to users (checked: not present in the `pnpm build` output, 2026-12-17), so it creates no obligation.
- The 016 plan and task T016 say "axe-core via `ui/__tests__/axe.ts`" (changed with this ADR). When the owner
  approves it, ADR-0007 gets an "Amended by ADR-0015" note and docs-keeper updates the 001 plan's "jest-axe" lines.
- Playwright + `@axe-core/playwright` for E2E stays as planned (ADR-0007) and is unaffected.

## Owner approval

_(blank until the owner signs)_
