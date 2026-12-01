# Workflow: bug fix

## 1. Reproduce

- Turn the report into a failing test at the closest layer:
  - Pure logic (eligibility %, rounding, scheduling clash, fee math) → unit test
  - Endpoint behavior (wrong role allowed, wrong record returned, wrong status) → integration test
  - Full user flow → e2e scenario (rare)
- If you cannot reproduce, gather the exact inputs, role, and PRD § involved — ask, don't guess.

## 2. Root cause

- Find the actual cause (state machine transition, missing ownership check, timezone handling, rounding, transaction boundary), not just the surface symptom. Check for the same defect in sibling paths of the same engine/module.

## 3. Fix

- Minimal change in the owning module. A bug fix does not include refactors, drive-by cleanups, or new abstractions.
- If the "bug" is actually a policy question (e.g. how attendance counts after an elective change — PRD §3.2), it is not a code fix: check the institution setting, and if the value is unconfirmed, raise it as an open question (PRD §8).

## 4. Verify

- Regression test passes; full suite green (lint, typecheck, tests).
- Manually verify the affected dashboard flow when UI is involved — and say so explicitly if you couldn't.

## 5. Document

- `CHANGELOG.md` → **Unreleased → Fixed** with a user-visible description.
- PR: what was broken, root cause, how the test reproduces it, PRD § if behavior-affecting.
