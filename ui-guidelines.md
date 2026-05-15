# TKCCLTO UI Guidelines

These rules are executable review gates for UI-only work. UI-only changes must not alter business logic, API response shapes, DB schema, crawler workflow, AI/OCR judgement, or review judgement.

## Responsive Gate

- Validate screenshots at `1664px`, `1277px`, and `1010px`.
- At `1664px`, preserve desktop workbench density and side-by-side evidence where practical.
- At `1277px`, prefer stacking secondary rails over allowing column collision.
- At `1010px`, navigation becomes compact and content must enter the first viewport.

## Summary-First Text

- Captions, OCR, AI reasons, provider failures, progress notes, URLs, IDs, JSON, and logs must be clamped or summarized.
- Full text belongs in `details`.
- Never place raw error text in large headings, metric cards, or first-screen hero areas.

## Card and Grid Safety

- Add `min-width: 0` to grid columns, cards, and cards' direct content wrappers.
- Use `overflow-wrap: anywhere` only for technical text, IDs, URLs, and error summaries.
- Use stable image dimensions and aspect ratios before images load.
- Cards cannot overlap, pierce, or visually cover other cards at the required breakpoints.

## Workbench Hierarchy

- Sticky/status context comes first.
- Current action and monitoring summary come before history.
- Evidence is high priority, but at medium widths evidence can move below the primary workbench to avoid overlap.
- History and advanced configuration are secondary and may be scrollable or collapsed.

## Runtime and Settings

- Runtime readiness cards show state, endpoint/model summary, masked key status, and primary probe actions.
- Configuration forms are collapsed by default and must stay collapsed after reload unless the user opens them.
- API keys are write-only in inputs. Show masked status like `•••••••• 已配置`; never render real key values.

## Buttons

- Pending submit buttons are disabled and visibly pending.
- Selected review buttons need a distinct selected style.
- Failed probe/action states must keep retry actions visible.
- Focus rings must remain visible for keyboard users.

## UI PR Checklist

- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run build`
- Screenshots at the required breakpoints.
- Console checked for errors.
- Confirmed no business/API/DB/crawler/AI/OCR/review logic changed.
