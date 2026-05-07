# Bugfix Workflow

## Purpose
Use this workflow when fixing a bug in the repository.

## Required inputs
- Bug description
- Expected behavior
- Actual behavior
- Reproduction steps if available

## Workflow
1. Reproduce the bug
2. Identify root cause
3. Propose the smallest safe fix
4. Implement the fix
5. Add or update tests
6. Run validation
7. Summarize:
   - root cause
   - changed files
   - validation results
   - remaining risks

## Rules
- Do not mix bugfix work with unrelated refactors
- Prefer minimal diffs
- If the bug cannot be reproduced, state that clearly before changing code

## Deliverable format
- Root cause
- Fix summary
- Tests added/updated
- Validation results
- Risks/follow-ups
