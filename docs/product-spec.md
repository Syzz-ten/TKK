# Product Spec

## Project name
TKCCLTO

## Goal
Build a single-user, approval-driven TikTok sourcing tool that can be used by a real operator continuously. The tool must not only discover videos; it must keep a reusable login environment, navigate TikTok search and playback reliably, capture review-grade evidence, and help the operator finish with a target number of approved videos.

## Product definition
TKCCLTO is a desktop-first operations tool that runs against a normal browser session chosen by the user. The system is already approval-driven and must stay that way:
- `sourcing task` is the business-task container
- `crawl run` is one execution attempt under that task
- the default真人测试 browser loop is evidence-gated per video
- review and `approved_count_target` remain the business completion driver

The current product focus is no longer fast collection. It is per-video evidence closure for真人测试:
- each video must reach a stable playback state before processing
- each video must capture evidence before advancing
- OCR and local AI analysis are part of the default evidence gate
- next-video navigation is allowed only after the current video's evidence chain is closed

The product is not a stealth browser, anti-detection project, proxy-rotation system, or fingerprint-spoofing tool.

## Target users
- Primary users: internal operators sourcing candidate videos from TikTok web search/player flows
- Secondary users: reviewers approving or rejecting candidates in the review queue

## Core user flow
1. User selects or creates a browser session profile bound to one account and one browser engine.
2. User opens a normal browser window from the app, logs in manually, and keeps that profile reusable for later runs.
3. User refreshes session state in the app and confirms the session is truly usable.
4. User starts a sourcing task with a keyword or phrase, `approved_count_target`, and `collected_count_limit`.
5. The run attaches to the reusable browser session, opens TikTok search, enters playback, and processes one video at a time.
6. For each video, the system records the candidate, captures evidence, runs OCR and local AI analysis, updates workflow state, and only then advances to the next video.
7. Operators review candidates and drive the task toward `approved_count_target`.

## Core features

### 1. Stable session management
- One account maps to one reusable session profile.
- A session profile represents a stable browser environment, not just a label.
- Manual login must reopen or reuse one clean browser environment for that session instead of piling up confusing extra windows.
- Session state must be behavior-driven, not inferred from whether a window opened.
- Session UI must clearly show:
  - bound account
  - browser engine
  - profile identifier
  - last checked state
  - whether it is recommended for reuse

Supported session behavior states in v1:
- `checking`
- `ready`
- `login_required`
- `login_blocked`
- `rate_limited`
- `restricted`
- `expired`
- `uncertain`

A session is `ready` only when TikTok is actually operable in search or playback context. A login page, login overlay, login prompt, or blocked modal must never be treated as `ready`.

### 2. Stable page classification before actions
Before any key browser action, the system must classify the page as one of:
- operable search page
- operable playback page
- login page
- login-blocked overlay page
- rate-limited/restricted page
- page not stable / structure incomplete
- navigation error / uncertain page

The browser loop must not treat “page has content” as “page can continue”.

### 3. Stable search-to-playback entry
Search entry must be deterministic:
1. confirm search page is operable
2. switch to the `视频 / Videos` result view
3. locate a real video candidate
4. try click first
5. fall back to `goto(videoUrl)` only when needed
6. strongly confirm playback context before continuing

The stabilized真人测试 flow assumes the app can:
- reopen the reusable session on a clean TikTok search page
- detect when that session is truly `ready/search_ready`
- enter playback without operator clicking the first video manually

### 4. Stable next-video navigation
Next-video handling must be element-driven:
- primary path: explicit next/up-down playback control click
- fallback: wheel or keyboard only when primary control is unavailable
- success must mean the current video really changed
- failure must be classified, not hidden
- in default真人测试 mode, next-video navigation cannot run until the current video's evidence gate has closed

Expected failure families include:
- no next control found
- control not clickable
- click but video unchanged
- blocked by login overlay
- blocked by another overlay
- not in playback context
- navigation failed

### 5. Stable screenshot evidence
Screenshot capture is defined for review and diagnostics, not for technical demonstration.

Two capture scopes exist and must stay separate:
- `video_evidence`: the video body / frame evidence
- `page_context`: author, caption, right-side metrics, comment context, or abnormal page evidence

Screenshot capture is fixed to defined moments:
- after a new video is confirmed
- after lightweight candidate recording succeeds
- when login/intercept/abnormal page states are detected
- when navigation failure needs context

Screenshot result states must be explicit:
- `success`
- `success_with_fallback`
- `blocked_by_overlay`
- `page_not_stable`
- `region_not_found`
- `failed`

### 6. Approval-driven business loop
The approval-driven model remains fixed:
- `sourcing task` stays above `crawl run`
- candidate workflow state remains explicit
- review queue remains central
- stop logic remains `approved_count_target + collected_count_limit`
- when approval target is reached, stop new collection and new queueing but allow in-flight evidence work to finish

Important business boundary:
- `collected_limit_reached` means collection has stopped at the current ceiling; it does **not** mean the sourcing task has achieved its business goal.
- If a task still has `queued` backlog, continuing the same task must process that backlog first before any new collection attempt.
- `ready_for_review` means evidence and analysis are prepared for operator review; it does **not** mean the candidate is already approved.
- Final business completion is still determined by review outcomes and `approved_count_target`.

### 7. Candidate workflow states
Candidates continue to use explicit workflow states:
- `seen`
- `queued`
- `triaged_out`
- `enriching`
- `ready_for_review`
- `approved`
- `rejected`
- `retry_needed`

Boundary rules:
- `triaged_out` = lightweight automatic rejection before formal review
- `rejected` = rejected after review or clear business rejection logic
- a candidate may remain `queued` when backlog enrichment is interrupted and should be resumed before the task collects again
- backlog recovery may advance pre-existing `queued` candidates to `ready_for_review`, `triaged_out`, or `retry_needed` without creating new collection candidates

### 8. Backlog recovery behavior
When enrichment loses the original collection page or browser context, the system must treat the remaining `queued` candidates as resumable backlog:
- enrichment recovery must attempt to reopen a controllable page/context before continuing queued work
- recovery runs must prioritize the existing `queued` backlog over new collection
- recovery runs must create recovery-run-owned evidence snapshots before saving new frame captures or AI analyses
- recovery evidence must be auditable through `snapshot_id -> video_snapshots.crawl_session_id = recoveryRunId`, not only by task/video association
- successful backlog recovery should clear the queued backlog and leave the task in a stable state such as `collected_limit_reached`
- failed recovery must surface what happened and how to continue, instead of silently leaving the task half-finished

Expected operator-facing failure behavior:
- the affected run may stop in `paused`
- the task may remain `active` while backlog is still pending
- the operator should see that backlog recovery was interrupted, not that the task magically completed
- the next safe continuation path is to reopen the saved session and rerun the same sourcing task so the existing backlog is handled first

Audit boundary:
- `collected_limit_reached` means collection stopped at the current ceiling; it does not mean review is done or approval target is satisfied
- if a recovery run finishes queued backlog, the task may stay `collected_limit_reached` while candidates wait in `ready_for_review`
- `ready_for_review` is still only review input, not approval output

### 9. Minimal runtime observability
Operators must be able to understand the current run from `/tasks` without guessing from the browser window alone.

The runtime panel must show:
- the focused crawl run and sourcing task
- run status and task status
- progress note and full last error text when present
- collected, approved, ready-for-review, triaged-out, and retry-needed counts
- recent chronological events for what is happening now
- full-run milestone counts so early browser-control events are not lost in long runs
- issue attribution for waiting-for-video-stability, ownership-blocked, attach-failed, AI fetch failures, enrichment-session-lost, and run-blocked states

Recent events are only a live activity stream. Phase A success indicators must come from full-run aggregation.

### 10. Evidence-gated per-video mode
Default真人测试 mode is no longer collection-first. The live browser loop must process one video to an auditable evidence state before requesting the next video.

For each video, the minimum event chain is:
1. `video_stability_passed`
2. `candidate_recorded`
3. `evidence_capture_started`
4. `captured_frames`
5. `ocr_completed`, `ocr_failed`, or `ocr_skipped`
6. `analysis_started`
7. `analysis_completed` or `analysis_failed`
8. `candidate_ready_for_review`, `candidate_triaged_out`, or `candidate_retry_needed`
9. `advance_requested`
10. `advanced_video`

`advanced_video` must be auditable against the same `platformVideoId` and `candidateId` as the evidence events before it. New Phase 1 events must carry structured event data where available. Historical events may not have this metadata and are treated as not strictly auditable.

Local AI is a hard gate in default真人测试 mode:
- provider unavailable, timeout, invalid JSON, or repeated analysis failure pauses the run
- the current candidate moves to `retry_needed` or another explicit recoverable state
- the run must not silently continue to the next video
- evidence-incomplete candidates must not be promoted to `ready_for_review`

Automatic triage must remain conservative. For pregnancy/postpartum or other sensitive states, the system must prefer caption, OCR/on-screen text, spoken/self-description, or explicit semantic evidence. It must not infer sensitive states from body shape or appearance alone. If evidence is insufficient or uncertain, the candidate should remain `ready_for_review` for human judgment or `retry_needed` if the evidence chain is incomplete.

`collection-first` is retained only as a possible future fast-sampling mode. It is not the default真人测试 mode in this phase.

### 11. Review-page source links and metric refresh
The `/videos` review page is also the operator surface for lightweight post-collection metric checks. Each review card must keep the evidence review context visible while exposing:
- a safe source-video link labeled `打开源视频 / Open source video`
- latest visible like, comment, and favorite counts when available
- previous and current snapshot collection timestamps
- positive-only deltas for likes, comments, and favorites
- existing view-count, view-delta, and ratio fields, with `—` when the product has not collected a reliable value

Single-video metric refresh is intentionally not a crawl run. It may write a metric-only `video_snapshots` row with `crawl_session_id = null`, but it must not:
- capture screenshots
- run OCR
- run AI analysis
- create or enqueue candidates
- change candidate workflow state
- update candidate evidence snapshot ownership
- increment sourcing-task or crawl-run collection counters

Metric refresh uses a ready reusable TikTok browser session and opens an independent temporary page for the source video. It reads only visible DOM counts for likes, comments, and favorites. If all three metrics are missing, the refresh must fail visibly and must not write an empty snapshot that would replace the latest review display. Metric-only snapshots can participate in growth calculations, but manual review and candidate evidence binding must continue to prefer AI/evidence snapshots over metric-only snapshots.

## Non-goals
- proxy rotation, stealth browsing, or anti-detection evasion
- fingerprint spoofing
- embedded browser as a v1 requirement
- model training as the core product
- visual-only sensitive personal-state classification
- multi-user collaboration in v1
- automatic video downloading in this stability phase
- expanding OCR/AI precision as the main goal of this round
- repairing AI provider/config/network failures as part of the runtime panel phase
- collection-first operation as the default真人测试 mode
- video downloading
- account-page deep collection for view counts in the review metric refresh flow

## Constraints
- TikTok page structure and login gating may still change over time.
- A valid logged-in browser environment is still required for the strongest player-flow behavior.
- Browser automation must stay subordinate to a normal user-controlled browser session.
- Default真人测试 intentionally performs screenshot/OCR/AI before advancing each video. This makes the loop slower but auditable.

## Success criteria
- The operator can keep and reuse a stable session profile.
- The app no longer confuses blocked login states with reusable ready states.
- The system can reliably move from search page to playback page.
- Each video remains on screen long enough for evidence capture, OCR, and local AI analysis before the app advances.
- Screenshot evidence is deterministic, diagnosable, review-usable, and tied to the same candidate/video before `advanced_video`.
- Approval-driven completion remains intact and review can still move tasks to `approval_target_reached`.
- The product is ready for controlled真人测试, not just code-level demo validation.
- Operator-facing pages are not polluted by stale historical validation runs/tasks that would confuse current test results.
- The `/tasks` page clearly shows whether Phase A browser control passed and whether later AI/enrichment issues occurred.

## Notes
- This round is specifically about stability closure, not platform expansion.
- OCR and local AI are part of the default per-video evidence gate. They are not being tuned for precision in this phase, but their completion or explicit failure controls whether the run may advance.
- Real validation must keep using a normal browser session and avoid anti-detection directions.
