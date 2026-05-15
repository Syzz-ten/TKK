# TKCCLTO Design System Gate

TKCCLTO is an operations console, not a marketing page. The interface must help an operator answer: what is running, what evidence exists, what needs action, and what changed.

## Breakpoints

- `1664px`: desktop workbench. `/tasks` keeps quick start, monitoring summary, and current evidence visible as a console.
- `1277px`: medium desktop. Do not squeeze two workbench columns until they overlap. Evidence may move below the main workbench; quick start and monitoring summary must remain readable.
- `1010px`: compact desktop. The left navigation must collapse into a short top region so task content appears in the first viewport.

## Layout Order

1. Sticky/status context
2. Workbench action area
3. Evidence rail or evidence cards
4. History, configuration, and secondary controls

Configuration forms are collapsed by default. First screens show current state and key actions, not full settings.

## Overflow Rules

- Every grid child and card that can contain IDs, URLs, errors, OCR text, JSON, or logs must use `min-width: 0`.
- Long IDs, URLs, raw errors, JSON, and logs must use summary-first display. Show one short summary line, put full content in `details`.
- Raw AI/provider errors must never render as large hero text or expand the main visual column.
- Cards must not pierce or overlap neighboring columns at 1664, 1277, or 1010 widths.

## Evidence Rules

- Evidence-first pages put images before diagnostics when space is constrained.
- Candidate frame thumbnails need stable dimensions: portrait frames use a fixed ratio near `9 / 16`; page context frames use a landscape ratio near `16 / 9`.
- Evidence images must use `object-fit: cover` for thumbnails and `object-fit: contain` for expanded viewing.
- Missing evidence uses a compact empty state, not a large blank panel.

## Button States

- Submit buttons must show loading/pending and disable duplicate submission.
- Review buttons must show selected state when a decision already exists.
- Error buttons or failed probes must keep the next action visible.
- Focus must be visible on keyboard navigation.

## Accessibility Baseline

- Interactive controls need a visible focus ring.
- Click targets should remain clear at compact widths.
- Text contrast must stay readable over cards and status chips.
- Collapsible `details` must use meaningful summaries.
