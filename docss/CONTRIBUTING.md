# Contributing to the College Management System

Thanks for contributing. This is a proprietary institutional project — do not publish, fork publicly, or redistribute code or documentation (see `LICENSE`).

## Setup

1. Follow `README.md` → Quickstart (Node 24, Docker, `.env` from `.env.example`).
2. AI agents (Claude/Qoder/etc.): read `AGENTS.md` first, then `.agent/rules/*`. They are always-on conventions.

## Branching

- `main` — protected; CI must pass; no direct pushes.
- Branch names: `feature/<module>-<slug>`, `fix/<module>-<slug>`, `docs/<slug>`, `chore/<slug>`.
  Examples: `feature/attendance-corrections`, `fix/eligibility-rounding`.

## Commits

Conventional Commits: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`. Scope optional but encouraged: `feat(attendance): correction workflow with audit trail`.

## Pull requests

Use `.github/PULL_REQUEST_TEMPLATE.md`. Every PR states which PRD section (§) or workflow it implements — this project has zero tolerance for scope that is not traceable to the PRD or an approved issue.

Review expectations:

- At least one approval; reviewer checks RBAC coverage, validation, and audit logging on sensitive paths.
- CI green: lint, typecheck, tests, build.
- Docs updated in the same PR when contracts change: `docs/API.md`, `docs/DATA_MODEL.md`, `CHANGELOG.md`.

## Testing requirements

See `docs/TESTING.md`. Summary:

- Bug fixes ship a failing-test-first regression test.
- Engines (eligibility, scheduling, result state machine) require table-driven tests including boundary cases.
- Every new endpoint gets an integration test covering its RBAC matrix (including 401/403 and cross-tenant ownership cases).
- No test may use real personal data. Seed/fixtures generate synthetic values only (no real Aadhaar numbers, ever).

## When to write an ADR

Copy `docs/adr/0000-template.md` when a decision is hard to reverse, affects multiple modules, or changes the data model's integrity rules. Increment the number. Link it from the PR.

## Policy values — never hardcode

Attendance thresholds, elective change windows, exam scheduling constraints, marks/grading schemes, fee categories, gateway and notification channels are **institutional settings** (PRD §8). Implement them as configurable settings read at runtime; open a question in the issue tracker when the institution has not yet confirmed a value.

## Getting help

Open a GitHub issue using the templates under `.github/ISSUE_TEMPLATE/`. For suspected security issues, follow `SECURITY.md` — do not open a public issue.
