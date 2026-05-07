# AGENTS.md

## Project overview
This repository is a new project scaffold.
The goal is to build the project incrementally with clear specs, validation, and reviewable diffs.

## Project map
- `src/`: application source code
- `tests/`: automated tests
- `docs/`: product specs, acceptance criteria, execution plans, and status
- `skills/`: reusable agent workflows

## Working rules
- Read `docs/product-spec.md`, `docs/acceptance-criteria.md`, `docs/exec-plan.md`, and `docs/status.md` before making changes.
- Prefer small, reviewable changes over large rewrites.
- Do not introduce new dependencies unless required by the task and clearly justified.
- Reuse existing code patterns once the codebase grows.
- When requirements are unclear, update `docs/exec-plan.md` with assumptions before implementing.

## Coding rules
- Keep functions/modules small and readable.
- Prefer explicit names over short clever names.
- Add or update tests for behavior changes.
- Avoid touching unrelated files.

## Validation
Before marking work complete, run:
- install/setup command
- lint
- test
- build

If some commands are not available yet, add the missing scripts/config first.

## Done when
A task is complete only when:
1. The requested behavior is implemented.
2. Relevant tests pass.
3. Lint/build pass.
4. Docs are updated if behavior or scope changed.
5. A short summary of changes and risks is provided.

## Output format for each task
At the end of each task, report:
- What changed
- Why it changed
- What was validated
- Any known risks or follow-ups
