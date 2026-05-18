# Status

## Current phase
Phase 1 is complete. Phase 2.1 `/tasks` evidence-anchor and workbench enhancement remains complete. Phase E `Analysis Profile / 判断依据` and recovery UX close-out remains implemented. The latest completed slice adds `/videos` source links, metric-only refresh, and review summary reordering.

## Completed
- Approval-driven workflow remains intact:
  - `sourcing task` above `crawl run`
  - explicit candidate workflow states
  - review-driven approval path
  - `approved_count_target + collected_count_limit`
- Session profiles remain reusable browser environments rather than labels only.
- Session readiness is behavior-driven and distinguishes `checking`, `ready`, `login_required`, `login_blocked`, `rate_limited`, `restricted`, `expired`, and `uncertain`.
- TikTok login overlays and login prompts are not treated as reusable ready states.
- Search-to-playback entry remains stabilized around video-result selection and playback confirmation.
- Next-video handling still uses explicit playback controls first, with wheel or keyboard only as fallback.
- Screenshot evidence remains split into `video_evidence` and `page_context` capture scopes.
- Backlog recovery still prioritizes existing `queued` candidates before new collection, and recovery evidence ownership remains auditable through snapshot ownership by the recovery run.
- Phase 1 per-video evidence gating remains validated:
  - video stability precedes candidate recording
  - frame capture, OCR, AI analysis, and final candidate state precede advance
  - AI provider failure pauses instead of silently advancing
- `/tasks` still preserves strict focused-run evidence boundaries and no silent fallback for missing or hidden requested runs.
- Phase E analysis profile support is implemented:
  - `analysis_profiles` exists with a seeded default profile that preserves the previous hardcoded real-footage rule set
  - presets can bind an analysis profile
  - sourcing tasks freeze `analysis_profile_id`, `analysis_profile_name`, and `analysis_profile_snapshot_json`
  - crawl runs inherit the frozen task snapshot
  - saved AI analyses persist the exact profile id/name/snapshot used for that call
  - old rows without profile data fall back to the default profile automatically
- The AI provider now layers profile instructions, schema hints, and acceptance notes on top of fixed core JSON requirements.
- Empty profile prompt fields continue to work because the fixed core rules remain present even when optional profile text is blank.
- `/tasks` detailed settings now expose:
  - profile selection for task start and preset binding
  - a collapsed profile manager for create/edit/hide
  - current task/run profile trace in the operator workbench
- `/tasks` AI recovery messaging is standardized:
  - reason buckets distinguish invalid JSON, provider unavailable, timeout, and generic analysis failure
  - raw provider error text stays collapsed by default
  - recovery copy explains the issue is AI parsing/service failure rather than playback or OCR stalling
- `/sessions` uncertain-state wording now says `未确认可用 / Not yet confirmed usable` and `页面未稳定 / Page not stable`, with explicit next-step guidance.
- `/videos` review cards now show:
  - a safe `打开源视频 / Open source video` link
  - previous and current snapshot collection timestamps
  - latest like, comment, and favorite counts
  - positive-only like/comment/favorite deltas
  - existing view count, view delta, and ratio fields with `—` when unavailable
- Single-video metric refresh is implemented:
  - uses a ready TikTok session and an independent temporary page
  - reads visible DOM counts for likes, comments, and favorites
  - writes metric-only `video_snapshots` with `crawl_session_id = null`
  - waits briefly for TikTok metrics to render before deciding no metrics are available
  - refuses to write a snapshot when all three metrics are null
  - does not screenshot, OCR, run AI, enqueue candidates, change candidate workflow, or increment task collection counters
- Manual review snapshot binding now avoids metric-only snapshot pollution by preferring AI/evidence snapshots before falling back to latest snapshot.

## In progress
- No active implementation phase is currently in progress.

## Blockers
- TikTok account availability still matters. A blocked, expired, or rate-limited account can prevent ready-session validation even when code paths are healthy.
- AI provider or network failures remain surfaced as runtime readiness issues and are not hidden by configuration-only checks.
- Hidden task/run restore remains a future capability.
- `/videos` and `/evaluations` may still omit visible profile trace in this phase even though DB rows and `/tasks` carry the audit data.
- TikTok DOM selector or render timing changes can still cause metric refresh to return `metric_refresh_no_metrics`; this is intentionally safer than writing an empty latest snapshot.
- View-count deep collection is still not implemented for `/videos` refresh, so refreshed metric-only snapshots leave `view_count = null`.

## Next steps
1. Decide whether profile trace should also surface on `/videos` or `/evaluations` in a later phase.
2. Add restore/unhide behavior for hidden sourcing tasks and crawl runs.
3. Add metadata coverage to more late-stage events to reduce explicit no-evidence states.
4. Preserve strict focused-run evidence binding in future `/tasks` refinements.

## Latest summary
The accepted mainline remains the evidence-gated per-video workflow. Phase E adds auditable, configurable analysis profiles and clearer operator recovery wording without changing focused resolver behavior, evidence anchor rules, missing/hidden fallback semantics, or manual review judgment semantics. The latest `/videos` slice adds review source links and metric-only refresh without changing crawler collection behavior or evidence gating.

Final local validation for the `/videos` metric refresh slice:
- `npm run lint` passed
- `npm run typecheck` passed
- `npm test` passed with 246 tests
- `npm run build` passed
- `git diff --check` passed with only CRLF/LF warnings for existing working-copy line endings
- real smoke restored the active TikTok session to `ready/search_ready`, clicked `刷新指标` for video `7637233768633208078`, and observed `video_snapshots` increase from 843 to 844
- the new metric-only snapshot had `crawl_session_id = null`, `like_count = 32`, `comment_count = 9`, `favorite_count = 1`, `view_count = null`, and a fresh `snapshot_timestamp`
- candidate workflow stayed `approved`, and `candidate.last_snapshot_id` stayed on the prior evidence snapshot
- page display updated to `点赞: 32`, `评论: 9`, `收藏: 1`, `上次采集: 2026/05/14 17:27`, and `本次采集: 2026/05/16 09:58`
- the same video did not show `+0`; separate existing rows still showed positive delta examples `+3` and `+2`

Smoke cleanup note:
- During the real smoke, two local database rows from 2026-05-11 were stuck in `launching_browser` for session `f99a0a15-cbe7-4b95-922b-f2120878468f`: `7e01f292-0638-407a-8584-b20190b275f2` and `b21dfc9f-2bfa-4345-9724-005544cd56b6`.
- They were marked `failed` with a smoke-cleanup message because stale local run state blocked metric refresh's busy-session guard.
- This was local run-data cleanup for validation only, not product behavior and not a code-path change.

Local validation artifacts, account state, run identifiers, screenshots, browser profiles, and databases remain intentionally outside version control.
