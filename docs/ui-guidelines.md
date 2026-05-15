# TKCCLTO UI Guidelines

This document is the execution checklist for UI work in TKCCLTO.

Hard boundary: unless a separate approved plan says otherwise, UI tasks may only change layout, copy, typography, color, spacing, component structure, visual hierarchy, and browser-visible presentation. UI tasks must not change business logic, API behavior, state management, task lifecycle, database schema, evidence-gating behavior, crawler behavior, worker startup behavior, review workflow, or data ownership rules.

## 1. Operating Rule For UI Work

Before editing UI:

1. Read `docs/design-system.md`.
2. Read `docs/product-spec.md`.
3. Read `docs/acceptance-criteria.md`.
4. Read `docs/exec-plan.md`.
5. Read `docs/status.md`.
6. Inspect the target page in the browser when the page is available.
7. Capture before and after screenshots for visible user-facing changes when practical.

Do not start by changing code. First identify:

- What the user needs to do on this page.
- What status they must understand.
- What evidence they need to trust.
- What action they can take next.
- What can be hidden until needed.
- Which behavior must remain unchanged.

## 2. UI-Only Change Contract

Allowed in UI-only work:

- CSS and layout.
- Component decomposition that preserves behavior.
- Copy changes.
- Button grouping and visual hierarchy.
- Display formatting.
- Progressive disclosure.
- Existing data presentation.
- Existing image sizing, preview, or lightbox UI when it uses already-generated image URLs.
- Existing form placement and grouping when action, method, hidden inputs, and submitted values remain unchanged.

Not allowed without a separate implementation plan:

- New database tables or columns.
- New crawler behavior.
- New task statuses.
- New API contracts.
- New workflow states.
- Changing when a run pauses, resumes, advances, or completes.
- Changing evidence-gated per-video requirements.
- Changing review approval logic.
- Changing AI/OCR provider execution logic.
- Changing worker startup or process management.
- Introducing graph/triple persistence.
- Exposing secrets, local paths, stack traces, or raw provider payloads in the primary UI.

If a UI need appears to require business logic, stop and split the work:

- UI affordance or copy now.
- Behavior change later under a separate approved plan.

## 3. Current UI Baselines To Preserve

The following improvements are part of the current mainline and should be preserved unless a later approved phase replaces them:

- AI key fields are write-only in the UI: do not render real keys in SSR HTML, props, DOM values, hidden inputs, console output, or error text.
- Worker startup failures must show clear user-facing failure state and must not masquerade as successful starts.
- Server action validation failures use existing query-param notice patterns rather than silent returns.
- Persisted JSON fields must fail safely and not crash full pages.
- Route-level `loading.tsx` and `error.tsx` provide minimal fallback boundaries.
- Write forms use pending and disabled submit buttons where appropriate.
- Existing frame lightbox behavior supports keyboard close, backdrop close, focus restore, scroll lock, and ARIA dialog semantics.

Do not restore old stash-only page structures, old lightbox components, or old global CSS as a shortcut for UI work.

## 4. Global UI Cleanup Checklist

Apply these across all pages:

- Keep page headers compact and operational.
- Reduce long explanatory copy in primary views.
- Replace internal jargon with operator-facing labels where possible.
- Use compact chips for state and counts.
- Clamp long text in primary views.
- Put raw details in `details`.
- Keep action failures visible near the workflow.
- Preserve pending and disabled states for write actions.
- Ensure primary controls are reachable without scrolling past large history or diagnostics.
- Use local scroll for logs, evidence, and history lists.
- Keep screenshot evidence large enough to inspect.

## 5. Long Text Policy

Any field that can contain provider errors, AI prompts, OCR dumps, event messages, URLs, stack traces, raw JSON, or long IDs must follow this policy.

Primary display:

- Human summary, maximum 1 line where possible.
- If more context is necessary, maximum 2-3 lines.
- Do not let a long string define card width.

Secondary display:

- `details` with a label such as `查看原始错误`, `查看完整 JSON`, or `查看诊断详情`.
- Bounded height and local scroll.
- Smaller typography than page titles.

Never:

- Render raw provider output as a huge headline.
- Place full error payloads inside progress strips.
- Put secrets, API keys, stack traces, or local absolute paths in primary UI text.

## 6. Component Patterns

### Status Strip

Use for current run or task status.

Must include:

- Main status.
- Current stage.
- Current action.
- Blocking or waiting reason.
- Progress counts when available.

Must not include:

- Full provider error.
- Full UUID list.
- Raw JSON.

### Progress Card

Use when a process has countable progress.

Required:

- Label.
- Numeric current and target when available.
- Progress bar when it adds meaning.
- Last meaningful event or next action.

### Evidence Card

Use for candidate, video, or evaluation evidence.

Required:

- Screenshot strip or page-context preview when evidence exists.
- OCR summary.
- AI summary.
- Candidate state.
- Decision reason.
- Raw details collapsed.

### Review Action Group

Use for manual decisions.

Required states:

- Selected.
- Unselected.
- Pending or saving.
- Saved.
- Error when save fails.

Manual decisions must not look stateless after click. If a form has multiple submitter buttons, preserve each button's `name` and `value`.

### Compact History Item

Use for previous runs, tasks, or events.

Visible by default:

- Name or keyword.
- Status.
- Counts.
- Created or updated time.
- One-line summary.
- Primary next action if applicable.

Collapsed/details:

- Full error.
- Full IDs.
- Diagnostics.

## 7. Page Work Instructions

### `/` Runtime / Overview

Goal: make environment readiness obvious and safe.

Rules:

- Keep runtime settings compact.
- Keep AI keys write-only and masked.
- Show configured/unconfigured state without rendering the secret value.
- Runtime readiness and AI/OCR probe controls are future optional work; do not bind them to stash-only `RuntimeReadinessPanel` code.

### `/sessions`

Goal: make session creation and readiness simple.

Rules:

- Clearly distinguish display name, TikTok username, browser profile, and login readiness.
- Long diagnostic text must be collapsed.
- Ready vs login required vs blocked state must be visually distinct.

### `/tasks`

Goal: make task start and monitoring feel like a cockpit.

Rules:

- Current run and current task state come before history.
- Start or continue controls must remain easy to find.
- Current run should show progress, stage, and blockers without requiring raw event reading.
- If paused, show why it paused and what the user can safely try next.
- Do not imply page navigation paused the run unless backend data says so.
- Evidence must stay anchored to the focused run.

### `/videos`

Goal: make human review fast and trustworthy.

Rules:

- Keep evidence thumbnails inspectable.
- Use the existing lightbox behavior for larger frame/page-context preview.
- Do not change image URL generation or image data structure in UI-only work.
- Manual decision buttons must preserve submitted values and selected state.
- Keep AI/OCR failures visible but not overwhelming.

### `/evaluations`

Goal: make quality review task-scoped and evidence-rich.

Rules:

- AI status, OCR status, and human judgment must be visually distinct.
- Manual decision buttons must preserve `evaluationStatus` submit values.
- Task scoping is a future optional enhancement and should be implemented in its own small phase if needed.

### `/accounts`

Goal: make accounts useful as monitored creators or material sources.

Rules:

- Empty states should explain what to do next.
- Future material-library behavior is optional and must use an approved data model before adding persistence.
- Do not turn an accounts UI task into graph schema or crawler behavior work.

## 8. Future UI Directions

These ideas are accepted as possible future directions, but are not current implementation requirements:

- Independent runtime readiness checks for OCR, local AI, and cloud AI.
- Task-scoped evaluation filtering.
- More explicit manual review selected-state styling.
- Accounts as a richer creator/material library.
- Material graph or relationship previews based only on existing data until a real schema is approved.

Each should be planned and validated as a separate small phase.

## 9. Validation Checklist For UI Changes

Every UI task should report:

- What pages changed.
- What behavior was intentionally not changed.
- What screenshots or DOM evidence were checked.
- What viewport sizes were checked when visual layout changed.
- Whether console errors appeared.
- Whether the relevant automated tests passed.
- Any remaining UI risks.

Standard validation commands:

- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run build`

Minimum browser checks when the touched page is visible:

- Desktop wide viewport.
- Narrow viewport.
- At least one page with real data when available.
- At least one empty or error state if that state was touched.

If a task touches `/tasks`, also check:

- `/tasks`
- `/tasks?crawlSessionId=<known-run>` when a known run exists.
- Missing or hidden run URL behavior if focus logic changed.
- Current status strip.
- Evidence rail.
- Local scroll areas.

If a task touches `/videos`, also check:

- Thumbnail readability.
- Existing lightbox preview if image display changed.
- Manual decision selected state.
- Filter controls if touched.

If a task touches `/evaluations`, also check:

- Provider/manual filters if touched.
- AI vs human label distinction.
- Sample evidence density.
- Manual submitter `name` and `value` preservation.

## 10. Completion Gate

A UI phase is not complete until:

1. The UI change follows `docs/design-system.md`.
2. The UI-only boundary was respected.
3. The affected pages were checked in the browser when practical.
4. Long text, errors, and IDs do not dominate the screen.
5. Secrets, stack traces, local paths, and raw payloads are not exposed in primary UI.
6. The standard validation commands pass or any missing command/failure is documented.
7. Docs are updated if the page role or UI standard changed.
