# Status

## Current phase
Phase 1 is complete. Phase 2.1 `/tasks` evidence-anchor and workbench enhancement is complete.

## Completed
- Approval-driven workflow remains intact:
  - `sourcing task` above `crawl run`
  - explicit candidate workflow states
  - review-driven approval path
  - `approved_count_target + collected_count_limit`
- Session profiles now represent reusable browser environments rather than labels only.
- Session readiness is behavior-driven and distinguishes `checking`, `ready`, `login_required`, `login_blocked`, `rate_limited`, `restricted`, `expired`, and `uncertain`.
- TikTok login overlays and login prompts are not treated as reusable ready states.
- Search-to-playback entry is stabilized around video-result selection and playback confirmation.
- Next-video handling uses explicit playback controls first, with wheel or keyboard only as fallback.
- Screenshot evidence is split into `video_evidence` and `page_context` capture scopes.
- Capture result states are explicit: `success`, `success_with_fallback`, `blocked_by_overlay`, `page_not_stable`, `region_not_found`, and `failed`.
- Blocked or abnormal browser states save diagnostic evidence under the local ignored data directory.
- Backlog recovery prioritizes existing `queued` candidates before new collection.
- Recovery evidence ownership is auditable through snapshot ownership by the recovery run.
- Phase 1 per-video evidence gating is validated through automated audit logic:
  - video stability precedes candidate recording
  - frame capture, OCR, AI analysis, and final candidate state precede advance
  - AI provider failure pauses instead of silently advancing
- `event_data_json` is a backward-compatible metadata channel for new crawl events.
- `/tasks` has a focused operator workbench:
  - explicit requested-run handling
  - no silent fallback for missing or hidden requested runs
  - default focus avoids stale failed runs
  - paused runs are classified as actionable or historical
  - focused evidence is resolved only inside the focused run
  - evidence images render through the frame-capture API rather than exposing absolute local paths
  - sticky status, main panel, evidence rail, local scroll areas, and stable test selectors are present
- Phase 2.1 evidence-anchor fallback is implemented:
  - terminal events without metadata can walk backward only within the same focused run
  - no cross-run, cross-video, or global latest-video fallback is allowed
- Phase 2.1 presentation work keeps the existing data path and makes current status, evidence, OCR, and AI summaries easier to inspect.

## In progress
- No active implementation phase is currently in progress.

## Blockers
- TikTok account availability still matters. A blocked, expired, or rate-limited account can prevent ready-session validation even when code paths are healthy.
- AI provider or network failures remain surfaced as runtime readiness issues and are not hidden by configuration-only checks.
- Hidden task/run restore remains a future capability.
- Some runs intentionally show an explicit no-evidence state when the focused run contains no auditable evidence metadata.

## Next steps
1. Clarify wording around default `/tasks` focus when the selected run belongs to an active task but the run itself has completed.
2. Add restore/unhide behavior for hidden sourcing tasks and crawl runs.
3. Add metadata coverage to more late-stage events to reduce explicit no-evidence states.
4. Preserve strict focused-run evidence binding in future `/tasks` refinements.

## Latest summary
The accepted mainline is the evidence-gated per-video workflow. The `/tasks` workbench now preserves strict focused-run boundaries while giving operators a clearer current-state and evidence view. Local validation artifacts, account state, run identifiers, screenshots, browser profiles, and databases are intentionally kept outside version control.
