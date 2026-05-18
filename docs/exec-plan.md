# Execution Plan

## Current task
The current implementation slice is `/videos` review metric refresh and source-link close-out. Phase E `Analysis Profile / 判断依据` remains implemented; this slice adds review-page source links, metric-only snapshot refresh, and summary reordering without changing crawler collection, evidence gates, AI prompts, or manual review semantics.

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
- `/videos` metric refresh is not a crawl run and must not write screenshots, OCR, AI analysis, candidate queue entries, workflow changes, or collection-count changes.
- Metric-only snapshots may be used for growth calculations, but candidate evidence binding and manual review snapshot ownership must prefer evidence/AI snapshots.
- If TikTok DOM metrics are all null, metric refresh must not write a snapshot and must return a visible error.
- TikTok DOM metric rendering can lag after navigation, so the refresh action may wait briefly for visible like/comment/favorite counts before deciding no metrics are available.

## Plan
1. Keep Phase E analysis-profile behavior stable and do not modify AI prompt/profile semantics.
2. Reorder `/videos` review summaries to show full caption access, source link, latest metrics, previous/current collection timestamps, view growth fields, and overlay text.
3. Add a `refreshVideoMetricsAction` that opens the existing source URL in an independent temporary page for a ready TikTok session and reads visible DOM counts for likes, comments, and favorites.
4. Persist successful refreshes as metric-only `video_snapshots` rows with `crawl_session_id = null`.
5. Prevent evidence-chain pollution by keeping manual evaluation snapshot selection anchored to AI/evidence snapshots before falling back to the latest snapshot.
6. Refuse metric refresh when no source URL, no ready session, a busy crawl run, or no visible metrics are available.
7. Validate with domain, extractor, repository/action, page-static, full test/build, and real `/sessions` + `/videos` smoke.

## Risks
- Custom profile wording is intentionally constrained by the fixed JSON contract, so the profile manager is not a free-form schema editor.
- `/videos` and `/evaluations` may still omit visible profile trace in this phase even though the database and `/tasks` carry the audit data.
- Browser visual validation still depends on the local dev server and current database contents.
- TikTok DOM selectors and render timing can change; refresh waits for visible metrics, but if TikTok exposes none, no snapshot is written.
- This slice does not implement account-page deep collection for view counts, so view count and view growth may remain `—`.

## Validation checklist
- [x] Targeted analysis-profile repository/provider/UI tests pass
- [x] Targeted review metric refresh tests pass
- [x] `git diff --check`
- [x] `git diff --cached --check` when staged files exist
- [x] `npm run lint`
- [x] `npm run typecheck`
- [x] `npm test`
- [x] `npm run build`
- [x] Browser smoke for `/sessions` ready state and `/videos` metric refresh success path

## Notes for Codex
Do not reintroduce fallback from a missing requested run to some other visible run.
Do not let `/tasks` default-focus a failed run.
Do not treat a historical paused exception as current actionable work.
Do not source evidence from a global latest video; it must be anchored to the focused run's auditable metadata.
Do not hide operator actions when the controls section is collapsed; direct entry points must remain visible.
Do not loosen the fixed AI JSON keys even when a custom profile provides its own schema hint.
Do not omit `analysis_profile_snapshot_json` from task, run, or AI-analysis persistence.
Do not let metric-only refresh snapshots replace evidence snapshot ownership for manual review.
Do not write an empty metric-only snapshot when TikTok exposes no like/comment/favorite counts.
