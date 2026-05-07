# Execution Plan

## Current task
Phase 2.1 `/tasks` ordered close-out is complete. Step 1 now lets the evidence rail walk backward only within the focused run to find the latest auditable evidence anchor when terminal events lack metadata. Step 2 then enhances the existing-data-only workbench presentation without changing the Phase 1 mainline or broadening backend scope.

## Scope
Files/directories that are allowed to change:
- `src/`
- `scripts/`
- `tests/`
- docs when needed

Files/directories to avoid unless necessary:
- Phase 1 mainline behavior
- OCR/AI precision upgrades
- review-platform redesign
- backlog recovery redesign
- unrelated runtime features
- anti-detection or evasion behavior

## Assumptions
- Approval-driven task completion remains fixed and is not redesigned in this phase.
- Phase 1 evidence-gated per-video behavior remains the accepted mainline and must not regress.
- `/tasks?crawlSessionId=...` must only focus the requested run when it is visible; if it is missing or hidden, the page must say so and must not impersonate another run.
- `/tasks` without a URL parameter must never default-focus an old failed run.
- `paused` runs must be classified as either actionable current work or historical exception residue through pure, testable logic that combines active task state, hidden state, recency, `lastErrorText`, `progressNote`, and recent blocking/manual-action events.
- Focused evidence must come only from the focused run's own auditable event chain; when the latest event has no auditable metadata, the UI may walk backward only within that same focused run to the newest auditable event.
- The explicit no-evidence state applies only when the focused run has no auditable event anywhere in its own event stream.
- Historical lists may still show non-focused tasks/runs, but they must be clearly marked as historical rather than current focus.

## Plan
1. Extract `/tasks` focus resolution and paused-state classification into pure runtime helpers with unit coverage.
2. Tighten repository evidence helpers so the workbench can resolve `snapshotId`, frame captures, page context, AI analysis, and candidate workflow state only from the focused run's evidence anchor.
3. Rebuild `/tasks` as a two-column operator workbench with:
   - sticky top status bar
   - main current-state column
   - focused evidence rail
   - collapsed controls/configuration area
   - historical run/task lists clearly marked as non-focused
4. Add stable test ids and layout classes for sticky bar, main panel, evidence panel, event stream, run list, and controls area.
5. Validate the new behavior with automated tests, `npm run check`, `npm run build`, and real browser screenshots for wide and narrow layouts.

## Risks
- If focus resolution is allowed to infer too much from stale runs, the operator workbench can still drift onto historical residue instead of current work.
- Strict evidence binding means some runs will still show an explicit "暂无当前视频证据" state when the focused run contains no auditable event anywhere in its own event stream; that is intentional, but operators may initially read it as a regression until the rationale is clear.
- Hidden task/run behavior remains one-way in this phase; there is still no restore entry on the page.
- Browser visual validation still depends on the local dev server and current database contents.

## Validation checklist
- [x] `npm run check`
- [x] `npm run build`
- [x] Focus resolver tests pass
- [x] Paused actionable vs historical exception tests pass
- [x] Focused evidence-selection tests pass
- [x] Stable test-id/layout marker tests pass
- [x] Requested-run screenshot validation completed
- [x] Default `/tasks` focus validation completed and reconciled with database state
- [x] Missing/hidden requested-run validation completed
- [x] Wide and narrow workbench screenshots completed
- [x] Console-error check completed

## Notes for Codex
Do not reintroduce fallback from a missing requested run to some other visible run.
Do not let `/tasks` default-focus a failed run.
Do not treat a historical paused exception as current actionable work.
Do not source evidence from a global latest video; it must be anchored to the focused run's auditable metadata.
Do not hide operator actions when the controls section is collapsed; direct entry points must remain visible.
The current accepted evidence rule now walks backward only within the same focused run to the latest auditable evidence anchor; it must never cross run boundaries, cross videos, or use a global latest-video fallback.
The current accepted default-focus behavior may select the latest visible run for an active sourcing task even if that run is already completed; future naming and UI text should make that "active task run" meaning explicit.
