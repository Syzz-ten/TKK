# Status

## Current phase
Phase 1 is complete. Phase 2.1 `/tasks` evidence-anchor and workbench enhancement remains complete. Phase E `Analysis Profile / 判断依据` and recovery UX close-out is now implemented.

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

## In progress
- No active implementation phase is currently in progress.

## Blockers
- TikTok account availability still matters. A blocked, expired, or rate-limited account can prevent ready-session validation even when code paths are healthy.
- AI provider or network failures remain surfaced as runtime readiness issues and are not hidden by configuration-only checks.
- Hidden task/run restore remains a future capability.
- `/videos` and `/evaluations` may still omit visible profile trace in this phase even though DB rows and `/tasks` carry the audit data.

## Next steps
1. Decide whether profile trace should also surface on `/videos` or `/evaluations` in a later phase.
2. Add restore/unhide behavior for hidden sourcing tasks and crawl runs.
3. Add metadata coverage to more late-stage events to reduce explicit no-evidence states.
4. Preserve strict focused-run evidence binding in future `/tasks` refinements.

## Latest summary
The accepted mainline remains the evidence-gated per-video workflow. Phase E adds auditable, configurable analysis profiles and clearer operator recovery wording without changing focused resolver behavior, evidence anchor rules, missing/hidden fallback semantics, or manual review judgment semantics. Local validation artifacts, account state, run identifiers, screenshots, browser profiles, and databases remain intentionally outside version control.
