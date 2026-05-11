# TKCCLTO Design System

This document defines the long-lived visual and interaction direction for TKCCLTO.

Scope guard: this file governs UI, layout, typography, copy, colors, spacing, component structure, interaction affordances, and visual hierarchy only. It is not permission to change business logic, API contracts, state management, database schema, crawl behavior, review workflow, evidence-gating rules, worker behavior, or data ownership.

## 1. Product Design Direction

TKCCLTO is an operator console for finding, processing, reviewing, and reusing candidate TikTok videos. It should feel like a calm production cockpit, not a marketing landing page and not a raw database dump.

Core experience goals:

- Operators should know what is happening within 3 seconds.
- The current task, run, blocker, or review item should be visually dominant.
- Evidence should be easy to inspect without opening developer tools.
- Settings should be available before starting work, but should not dominate active work views.
- Errors, logs, JSON, URLs, IDs, and diagnostic details must be progressively disclosed.
- UI should show decisions, status, progress, and next action before implementation details.

## 2. Non-Negotiable UI Principles

### Evidence First

When a page is about a video, candidate, run, or evaluation, visible evidence must be more important than IDs and internal messages.

Required pattern:

- Show the video, candidate, task, or account identity first.
- Show meaningful screenshots at an inspectable size when evidence exists.
- Show OCR, AI, manual, and workflow status as compact labels or chips.
- Put raw IDs, raw JSON, long URLs, and diagnostic payloads behind `details`, tooltips, or compact metadata rows.

### Current State Before History

The current run, current candidate, current blocker, and current action must appear before history lists.

History remains useful, but it is secondary:

- History lists should be compact.
- Old failed or paused objects must not look like the current working object unless the URL or user action explicitly focuses them.
- Historical details should not repeat full error payloads by default.

### Settings Are Start-Time UI

Task and runtime settings matter most before a run starts. During a run, status and evidence matter more.

Required pattern:

- Quick-start controls should be reachable without hunting through long history.
- Detailed preset or runtime configuration should be grouped and progressively disclosed.
- A simple start flow should make session, preset, keyword, and start action obvious.
- Full configuration must not bury the current task state or evidence view.

### Long Text Must Never Become Layout

Raw provider errors, AI prompts, OCR dumps, URLs, stack traces, JSON, and long progress notes must not render as huge primary cards.

Required pattern:

- One-line human summary where possible.
- Compact status or reason chip.
- `details` disclosure for raw text.
- Maximum 2-3 visible lines before truncation.
- Local scroll inside expanded detail areas.

Forbidden:

- Huge error text as a headline.
- Full JSON or provider payload in a primary status card.
- Full UUIDs repeated in large type.
- One long string defining the page width.

### Feedback For Every Decision

Any user judgment or write action must show feedback.

Examples:

- Manual review controls should show selected, unselected, saving, saved, and error states where possible.
- Submit buttons should use pending and disabled states during writes.
- Action failures should be visible near the relevant page or workflow instead of silently returning.

## 3. Layout System

### App Shell

The navigation should remain short, stable, and visibly stateful.

Rules:

- Keep navigation labels short.
- Keep the active section visibly highlighted.
- Do not place essential controls only below the fold.
- Use unused shell space only for high-value quick actions that improve the current flow.

### Page Headers

TKCCLTO pages should use compact operational headers.

Rules:

- Avoid oversized decorative hero sections in core app pages.
- Use one short eyebrow label, one title, and at most one concise help line.
- Primary content should start close to the top of the viewport.
- Header copy should explain the next operator action, not re-market the product.

### Workbench Layout

For task and run monitoring, use an operator cockpit structure:

- Current status and progress are visible first.
- The focused run or task appears before history.
- Evidence sits near the current state.
- Event logs and diagnostics use bounded areas and progressive disclosure.
- Start or continuation controls remain easy to find.

### Dense Review Layout

For videos and evaluations, avoid sparse tables with tiny screenshots.

Preferred pattern:

- Candidate card or row with a strong evidence block.
- Thumbnail size large enough to inspect.
- Existing frame lightbox behavior may be used for larger preview; do not change image URL generation or data ownership in a UI-only task.
- Metadata remains compact and aligned.
- Manual decision controls remain grouped and stateful.

## 4. Typography

Use type scale to reflect operational importance.

Recommended scale:

- App display title: 40-48px, only for rare top-level branding.
- Page title: 28-36px.
- Section title: 20-24px.
- Card title: 16-18px.
- Body: 14-16px.
- Metadata, chips, and helper text: 12-13px.
- Raw IDs and logs: 11-12px mono or compact text.

Rules:

- Long diagnostic text must not use heading size.
- Metadata should be scannable and compact.
- Line length and wrapping must not break cards, buttons, or grids.

## 5. Color And Status

The product can keep a warm operator-console tone, but status must be semantic and readable.

Core roles:

- Background: neutral, low saturation.
- Surface: near-white or existing card surface.
- Border: low-contrast neutral.
- Text primary: high contrast.
- Text secondary: muted but readable.
- Primary action accent: used sparingly.

Status colors:

- Success or ready: green.
- Running or in progress: blue.
- Waiting or manual action: amber.
- Blocked or error: red.
- Hidden or archived: gray.
- AI-related: violet or blue-purple label when useful.

Rules:

- Never rely on color alone; include text.
- Do not use red for ordinary status.
- Do not tint whole cards unless the whole card represents that state.

## 6. Spacing And Density

The app should be dense enough for operations without becoming chaotic.

Base rhythm:

- 4px micro gap.
- 8px chip or button gap.
- 12px compact card padding.
- 16px normal card padding.
- 24px section gap.
- 32px major group gap.

Density rules:

- KPI and status bars should be compact.
- Evidence cards can be larger.
- Raw logs should be compact and scrollable.
- Empty space is acceptable when it supports grouping, not when it pushes primary controls or evidence out of view.

## 7. Component Rules

### Buttons

Button hierarchy:

- Primary: one per action cluster.
- Secondary: common safe actions.
- Ghost or subtle: details, filters, and view switches.
- Danger: destructive or hiding actions.

Required states:

- Default.
- Hover.
- Focus.
- Loading or pending.
- Disabled.
- Selected or active when the button represents a persistent choice.

### Chips

Use chips for compact state, not paragraphs.

Chip categories:

- Status: running, paused, failed, ready.
- Count: collected, ready_for_review, triaged_out, retry_needed.
- Evidence: OCR completed, AI failed, capture state, workflow state.
- Scope: task, run, provider, session.

### Progress Bars

Progress bars should appear where progress is central:

- Run candidate progress.
- Review backlog.
- Approved count toward target.
- Current evidence-gate stage.

Progress bars must include:

- Label.
- Current and target count when available.
- Status text.
- Optional short event summary.

### Evidence Preview

Images:

- Use real thumbnails when evidence exists.
- Keep review thumbnails large enough to inspect.
- Existing lightbox preview should preserve image URLs and data structure.
- Show page context separately when useful.

OCR and AI:

- OCR text should be readable but bounded.
- AI summary should show provider, status, decision, and reason first.
- Raw prompt, response, or JSON belongs in `details`.

## 8. Page-Level Information Organization

### `/` Overview

Purpose: runtime readiness and quick system health.

Rules:

- Keep runtime cards compact.
- Show configured vs unconfigured state without exposing secrets.
- Runtime readiness and AI/OCR probe improvements are future UI work unless separately planned.
- Do not bind future readiness UI to old experimental components or stash-only layouts.

### `/sessions`

Purpose: create and manage reusable browser login profiles.

Rules:

- Distinguish display name, TikTok username, browser profile, and login readiness.
- Session state should be compact and actionable.
- Long diagnostics should be collapsed.

### `/tasks`

Purpose: start tasks and monitor current operation.

Rules:

- Current run and current task state appear above history.
- Show progress, current stage, current action, and blockers clearly.
- If paused, explain why and what the operator can safely try next.
- Evidence must be anchored to the focused run, not guessed globally.
- History and event streams should be bounded and secondary.

### `/videos`

Purpose: review candidate videos.

Rules:

- Make frames and page context evidence inspectable.
- Preserve existing image URL generation and data ownership.
- Keep filters, export, and manual decision controls stable.
- Manual review state should be visually clear.

### `/evaluations`

Purpose: evaluate AI/OCR/human judgment quality.

Rules:

- Distinguish AI judgment, OCR evidence, and human judgment.
- Keep prompt/provider diagnostics compact.
- Task scoping is a future optional enhancement and should be handled in a separate behavior/data-aware phase.

### `/accounts`

Purpose: manage monitored accounts and future creator/material library use.

Rules:

- Empty states should explain the next useful action.
- Future material-library connections should use existing data until a real data model is approved.
- Do not introduce graph or account relationship persistence in a UI-only task.

## 9. Accessibility And Interaction

Minimum requirements:

- Interactive controls have keyboard focus states.
- Buttons and form controls have accessible labels.
- Selected manual review state is visible without color-only cues.
- Text contrast remains readable on warm backgrounds.
- Click targets should be at least 36px high, preferably 40px or more.
- Error messages explain what happened and what the user can do.
- Dialogs, including image previews, must support keyboard close and appropriate ARIA semantics.

## 10. References

These references inform the principles above; they are not templates to copy blindly.

- Material Design 3 typography and component system: https://m3.material.io/styles/typography/overview
- IBM Carbon data table usage and AI presence guidance: https://carbondesignsystem.com/components/data-table/usage/
- Nielsen dashboard principle summary: dashboards should be concise, scannable, and aligned to decisions: https://www.nielsen.com/insights/2019/7-key-features-of-a-marketing-kpi-dashboard/
