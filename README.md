# TKK

## What this project is
TKCCLTO is a local single-user operations tool for discovering, recording, and reviewing TikTok candidate videos inside keyword-driven browsing workflows.

## Current status
- Phase 1 evidence-gated per-video workflow is complete and accepted
- Phase 2.1 `/tasks` evidence-anchor and workbench enhancement is complete
- Product, acceptance, execution, and status docs are updated under `docs/`
- Local runtime data is intentionally excluded from git through `.gitignore`

## Quick start

### Install
```bash
npm install
```

Create local environment values from the example when needed:

```bash
cp .env.example .env.local
```

Do not commit `.env.local`; it can contain local AI and OCR paths or secrets.

### Run locally
```bash
npm run dev
```

### Lint
```bash
npm run lint
```

### Type check
```bash
npm run typecheck
```

### Test
```bash
npm run test
```

### Build
```bash
npm run build
```

### Full validation
```bash
npm run check
npm run build
```

## Directory overview
- `src/app/` - Next.js App Router pages and API routes
- `src/components/` - UI building blocks
- `src/lib/` - local persistence, domain logic, and server actions
- `tests/` - automated tests for core domain logic
- `docs/` - product requirements, acceptance criteria, execution plan, and status
- `skills/` - reusable Codex workflows

## Development workflow
1. Refine the product spec when scope changes
2. Keep acceptance criteria aligned with behavior
3. Implement in narrow vertical slices
4. Validate with lint, typecheck, test, and build
5. Update docs and summarize risks after meaningful changes
