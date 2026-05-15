# Execution Plan

## Current task
Phase E `Analysis Profile / 判断依据` and recovery UX close-out is the current implementation slice. The system now keeps a selectable, auditable analysis-profile snapshot at preset, task, run, and AI-analysis boundaries while standardizing `/tasks` AI failure recovery copy and `/sessions` uncertain-state wording.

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
- focused run resolver semantics
- evidence anchor rules
- missing/hidden fallback rules
- manual review judgment semantics

## Assumptions
- Approval-driven task completion remains fixed and is not redesigned in this phase.
- Phase 1 evidence-gated per-video behavior remains the accepted mainline and must not regress.
- Analysis profile storage must be idempotent and self-healing on startup through `CREATE TABLE IF NOT EXISTS` and `ensureColumn` style schema updates; no manual DB reset or migration step is allowed.
- The seeded default profile must stay behavior-equivalent to the previous hardcoded real-footage review rule set.
- `analysis_profile_snapshot_json` is mandatory for task creation, run creation, and AI-analysis persistence so later preset edits do not rewrite audit history.
- `json_schema_hint` is prompt guidance only. It must not replace or relax the system-enforced JSON keys the provider requires.
- Empty profile text fields must still produce a valid provider prompt by falling back to the fixed core rule set.
- Quick start must stay lightweight. Profile creation and editing stay inside collapsed detailed settings rather than the quick-start card.
- `/tasks` AI failure recovery uses standardized reason buckets instead of leading with raw provider errors, and raw details stay collapsed by default.
- `/sessions` uncertain/page-not-stable wording must explain that TikTok is open but not yet confirmed usable and must provide the next-step guidance explicitly.

## Plan
1. Add `analysis_profiles` plus profile snapshot fields on presets, sourcing tasks, crawl runs, and AI analyses using idempotent schema updates.
2. Route effective analysis profiles through repository/actions so presets bind a profile, tasks freeze the effective snapshot, runs inherit that snapshot, and AI analyses persist the exact prompt-bearing profile content they used.
3. Update the provider prompt builder so profile instructions, schema hints, and acceptance notes are additive guidance layered on top of fixed core JSON requirements.
4. Extend `/tasks` detailed settings with profile selection and a collapsed profile manager while keeping quick start lightweight and current run/profile trace visible.
5. Replace the `/tasks` AI failure card with bucketed recovery messaging and tighten `/sessions` uncertain-state wording without changing focused resolver, evidence anchor, or fallback semantics.
6. Validate with repository/provider/UI tests, full lint/typecheck/test/build, and browser smoke on `/tasks`, `/`, and `/sessions`.

## Risks
- Custom profile wording is intentionally constrained by the fixed JSON contract, so the profile manager is not a free-form schema editor.
- `/videos` and `/evaluations` may still omit visible profile trace in this phase even though the database and `/tasks` carry the audit data.
- Browser visual validation still depends on the local dev server and current database contents.

## Validation checklist
- [x] Targeted analysis-profile repository/provider/UI tests pass
- [ ] `git diff --check`
- [ ] `git diff --cached --check` when staged files exist
- [ ] `npm run lint`
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] Browser smoke for `/tasks`, `/`, and `/sessions`

## Notes for Codex
Do not reintroduce fallback from a missing requested run to some other visible run.
Do not let `/tasks` default-focus a failed run.
Do not treat a historical paused exception as current actionable work.
Do not source evidence from a global latest video; it must be anchored to the focused run's auditable metadata.
Do not hide operator actions when the controls section is collapsed; direct entry points must remain visible.
Do not loosen the fixed AI JSON keys even when a custom profile provides its own schema hint.
Do not omit `analysis_profile_snapshot_json` from task, run, or AI-analysis persistence.
