# Integration tests

Route-handler-level tests against a real PostgreSQL service (docker-compose / CI service container), via Supertest — see `docs/TESTING.md` §3.

## What belongs here

- Every endpoint from `docs/API.md`: happy path + 401 + 403 per unauthorized role + record-ownership violation + 422 validation.
- Workflow-spanning transactions: elective-change approval → enrolment update + audit (PRD §3.2); result publish → memo + circular + notification (PRD §3.4); payment webhook → dues/receipt (PRD §2.5).
- Audit-log assertions for PRD §6 operations.

## Rules

- Migrations applied fresh; DB truncated between cases.
- Factories only — synthetic data, never real personal values.
- Runs in CI (`.github/workflows/ci.yml`) with the Postgres service.
