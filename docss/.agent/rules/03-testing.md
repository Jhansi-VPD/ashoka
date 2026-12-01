# Testing rules

Strategy and scenarios: `docs/TESTING.md`. This file is what agents must do on every change.

## Always

- A bug fix starts with a failing regression test, then the minimal fix.
- New endpoint → integration test covering the RBAC matrix: unauthenticated (401), wrong role (403), and record-ownership violations (403/404). Example: a student requesting another student's marks memo must fail.
- New engine logic or policy evaluation (eligibility, scheduling, result state machine, fee calculations) → table-driven unit tests including boundaries (exactly-at-threshold, rounding, empty data, conflicting shifts).
- State machines → tests for every legal transition and at least one illegal transition per state.
- Audit logging → assert the audit record is written with actor, action, entity, and before/after where applicable.

## Test placement & naming

- Unit: colocated `*.test.ts` next to the code (Vitest).
- Integration: `tests/integration/` — real PostgreSQL via test containers/docker-compose service, real route handlers (Supertest); DB is reset between cases.
- E2E: `tests/e2e/` (Playwright) — golden user paths only (see `docs/TESTING.md` §5).

## Data

- Fixtures/factories generate synthetic data. Never real Aadhaar numbers, names, emails or phone numbers.
- No network calls in unit tests; gateways/notifications are injected fakes.
- E2E uses a dedicated seeded database, never production.

## Gates

- `npm run lint`, `npm run typecheck`, `npm test` must pass before you claim a task done.
- If you cannot run the verification (environment limitation), state that explicitly in your final answer instead of claiming success.
