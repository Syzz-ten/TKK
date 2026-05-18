# Acceptance Criteria

## Global acceptance
- [x] Project can run locally with a usable single-operator UI
- [x] Approval-driven mainline remains intact
- [x] No new work in this round drifts into anti-detection or unrelated platform expansion
- [x] Code changes remain scoped to the Phase 1 evidence-gated per-video mainline and its minimal observability support

## Engineering acceptance
- [x] Lint passes
- [x] Tests pass
- [x] Build passes
- [x] Docs are updated to reflect the stabilized behavior
- [x] Real-page validation is performed, not just code inspection

## Stability acceptance

### Session stability
- [x] A session profile represents a reusable browser environment, not just a name
- [x] One account can be bound to one reusable session profile
- [x] Session state can distinguish at least:
  - `checking`
  - `ready`
  - `login_required`
  - `login_blocked`
  - `rate_limited`
  - `restricted`
  - `expired`
  - `uncertain`
- [x] Opening a browser window alone is no longer treated as success
- [x] A login overlay or login prompt is never treated as `ready`
- [x] Session UI clearly shows which session is active, what its last check result was, and whether it is recommended for reuse

### Page classification and search/playback stability
- [x] Browser actions run only after page classification
- [x] Search page can be distinguished from playback page, login page, and blocked/abnormal states
- [x] Search-page entry to playback follows a deterministic chain instead of a loose heuristic
- [x] The system can confirm that playback context is truly entered before continuing collection
- [x] A page with visible content but blocked interaction is not treated as runnable

### Next-video stability
- [x] Primary navigation path uses explicit next/up-down playback controls when available
- [x] Wheel or keyboard remain fallback only
- [x] Success requires confirmed video change, not shallow DOM movement
- [x] Navigation failures are classified and visible
- [x] Real-page validation shows navigation behavior clearly better than the earlier 1-2 page behavior baseline

### Screenshot stability
- [x] `video_evidence` and `page_context` captures are kept separate
- [x] Screenshot timing is deterministic and script-driven
- [x] Screenshot result states are explicit:
  - `success`
  - `success_with_fallback`
  - `blocked_by_overlay`
  - `page_not_stable`
  - `region_not_found`
  - `failed`
- [x] Screenshot outputs are useful for review or diagnosis, not merely present as files
- [x] Blocked login or abnormal page states can produce diagnostic screenshots

## Approval-driven regression acceptance
- [x] `sourcing task > crawl run` remains true
- [x] Candidate workflow states remain explicit
- [x] Main browser loop defaults to evidence-gated per-video真人测试 mode
- [x] `collection-first` is not used as the default真人测试 mode in this phase
- [x] Review queue remains the business approval surface
- [x] `approved_count_target + collected_count_limit` remains the stop logic
- [x] Approval can still move a sourcing task to `approval_target_reached`
- [x] `collected_limit_reached` is not treated as final business completion by itself
- [x] `ready_for_review` is not treated as `approved`
- [x] If a sourcing task still has `queued` backlog, continuing that task prioritizes backlog recovery before new collection
- [x] Backlog recovery can finish queued candidates without creating new collection candidates
- [x] Recovery runs can be audited by task/run id with database-backed counts for snapshots, frame captures, and AI analyses
- [x] Recovery audit is parameterized by `--task-id` and `--run-id`, not hard-coded to one acceptance object
- [x] Recovery audit proves backlog-only semantics through the combined signals `seen_total_count=0`, `discovered_unique_count=0`, no new recovery-run candidates, no `queued_candidate` / `advanced_video`, and recovery-owned evidence snapshots; `collected_count` is not treated as a standalone backlog-only proof field
- [x] Recovery evidence ownership is proven strictly through `snapshot_id -> video_snapshots.crawl_session_id = recoveryRunId`
- [x] Recovery audit can show whether recovered candidates now point at recovery-run-owned snapshots instead of old collection snapshots
- [x] `collected_limit_reached` is not treated as business completion while review work remains outstanding
- [x] `ready_for_review` is not treated as `approved`

## Backlog recovery closure acceptance
- [x] If enrichment loses the original collection page/context, the same sourcing task can resume queued backlog on a recovery run
- [x] Recovery success clears queued backlog without emitting new `queued_candidate` / `advanced_video` collection events
- [x] Recovery failure leaves untouched backlog in `queued`
- [x] Recovery failure emits one explicit `enrichment_session_lost` summary instead of duplicate failure spam
- [x] Recovery tests cover both success and failure semantics

## Runtime observability acceptance
- [x] `/tasks` can focus the current run from `crawlSessionId` before falling back to recent runs
- [x] `/tasks?crawlSessionId=...` only focuses the requested visible run and does not silently substitute another run
- [x] Missing or hidden requested runs show an explicit notice instead of falling back
- [x] `/tasks` without a `crawlSessionId` never defaults to an old failed run
- [x] Actionable paused work is distinguished from historical paused exception residue through test-covered logic
- [x] Recent events are shown separately from global run milestones
- [x] Global milestones are computed from the full event chain, not only the recent event slice
- [x] The panel shows run status, task status, progress note, last error, and key task counters
- [x] The panel shows Phase A milestones including browser attach, playback entry, video stability activity, queued candidates, advanced videos, and ownership blocks
- [x] The panel surfaces downstream `analysis_failed: fetch failed` as an AI provider/config/network issue without changing AI behavior
- [x] Long-run coverage ensures early `browser_attached` and `entered_playback_page` are still visible after recent events no longer include them
- [x] `/tasks` now exposes a sticky status bar, focused main panel, focused evidence rail, collapsed controls area, and locally scrollable event/task/evidence sections
- [x] Sticky bar, main panel, evidence panel, event stream, run list, and controls area expose stable `data-testid` or equivalent selectors for regression tests

## Evidence-gated per-video acceptance
- [x] New Phase 1 crawl events can carry backward-compatible `event_data_json`
- [x] Historical events with missing or invalid `event_data_json` do not break repository, API, summary, or `/tasks`
- [x] New per-video events include enough metadata to audit by `platformVideoId`, `candidateId`, and `snapshotId`
- [x] A live video emits, for the same candidate/video, `video_stability_passed` before `candidate_recorded`
- [x] `captured_frames` happens before `advanced_video` for the same candidate/video
- [x] `ocr_completed`, `ocr_failed`, or `ocr_skipped` happens before `advanced_video` for the same candidate/video
- [x] `analysis_completed` or `analysis_failed` happens before `advanced_video` for the same candidate/video
- [x] Candidate final state event happens before `advanced_video` for the same candidate/video
- [x] AI provider unavailable, timeout, or invalid response pauses the run instead of silently advancing
- [x] AI-gated failure moves the current candidate to `retry_needed` or another explicit recoverable state
- [x] `triaged_out` remains conservative and is not based on sensitive appearance inference
- [x] `/tasks` minimally shows current video phase, OCR/AI status, candidate state, and blocking reason
- [x] A real 3-5 video run proves `advanced_video` occurs only after same-candidate evidence closure
- [x] Focused evidence selection only uses the focused run's own latest auditable metadata and never guesses from another run or a global latest video
- [x] If the latest focused-run event has no auditable `platformVideoId/candidateId/snapshotId`, `/tasks` shows an explicit no-evidence state instead of misleading fallback evidence
- [x] Focused evidence images render only through `/api/frame-captures?path=...` rather than exposing local absolute paths

## Review metric refresh acceptance
- [x] `/videos` review cards show a safe, clickable, copyable full source-video link, with wrapping/styles preventing layout breakage
- [x] Review cards show previous and current snapshot timestamps as `上次采集 / 本次采集`
- [x] Review cards preserve view count, view delta, and ratio fields, and display `—` when values are unavailable
- [x] Review cards show latest like, comment, and favorite counts from the latest snapshot without backfilling missing latest values from older snapshots
- [x] Like, comment, and favorite deltas are computed as latest snapshot value minus previous snapshot value
- [x] Positive deltas render as `+XX`; zero, negative, or null deltas do not render as `+0`
- [x] Single-video metric refresh reads TikTok DOM counts for likes, comments, and favorites instead of OCR
- [x] Metric refresh writes a new metric-only `video_snapshots` row with `crawl_session_id = null` when at least one of like/comment/favorite is available
- [x] Metric refresh does not screenshot, OCR, run AI, enqueue a candidate, change candidate workflow, or increment sourcing-task collection counters
- [x] Metric refresh refuses to navigate a session with an active/busy crawl run and returns a visible action error
- [x] If all three refreshed metrics are null, metric refresh returns a visible error and does not write an empty snapshot
- [x] Manual review does not rebind `candidate.last_snapshot_id` to a metric-only snapshot when an evidence or AI-analysis snapshot exists
- [x] Metric-only snapshots still participate in growth calculations for the review summary

## Real-page validation acceptance
- [x] Clean-start validation from a real session has been performed
- [x] Blocked-session validation has been performed and no longer misclassifies the run as completed success
- [x] Search-to-playback entry has been re-validated on a real TikTok page
- [x] Screenshot output has been re-validated on a real TikTok page
- [x] A repeated ready-session validation has been completed on the clean Chrome session
- [x] Historical pre-fix validation runs/tasks no longer interfere with current operator-facing lists
- [x] Session, task, and review pages still load after the stability changes
- [x] Attach-failure behavior is explicitly covered:
  - delayed or missing `DevToolsActivePort`
  - CDP endpoint unavailable even when a normal browser window appears
  - CDP attach failure is diagnosable instead of collapsing into a generic timeout
  - attach failure does not falsely mark the whole business task as terminally failed

## Final review
- [x] Remaining risks are explicitly documented
- [x] It is explicitly stated whether the app is ready for controlled真人测试
- [x] Backlog recovery can be re-audited with script output instead of one-off manual explanation
