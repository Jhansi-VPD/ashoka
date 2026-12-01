# Testing Strategy

Frameworks: **Vitest** (unit), **Supertest** (integration against real PostgreSQL via docker-compose), **Playwright** (e2e). Rules agents must follow daily: `.agent/rules/03-testing.md`.

## 1. Test pyramid

| Layer | Target | Scope |
|---|---|---|
| Unit (colocated `*.test.ts`) | bulk, fast, no network | Engines, services, pure policy logic, state machines |
| Integration (`tests/integration/`) | every endpoint | Route handler + auth + RBAC + DB, real Postgres, reset per case |
| E2E (`tests/e2e/`) | golden paths only | Full dashboards in a real browser against a seeded database |

## 2. Priority targets (highest domain risk)

1. **Eligibility engine** (PRD §3.1): subject-wise percentage computation; threshold comparison; rounding; approved-leave/condonation interactions; re-check at hall-ticket time; flagged reasons. Table-driven, boundary-heavy (exactly-at-threshold, zero sessions, changed electives). Because threshold values are configurable (PRD §8), tests cover the *rule*, with thresholds injected as parameters — never asserted against a magic number.
2. **Scheduling engine** (PRD §3.3): draft timetable generation; shift allocation; room capacity constraints; unique seat per session; no overlapping exams/conflicting shifts for any student; clash detection with electives; determinism for identical input.
3. **Result state machine** (PRD §3.4): `entered → validated → approved → published`; illegal transitions rejected; publication produces memo + circular + notification atomically; student read-only surface.
4. **Elective change flow** (PRD §3.2): approval updates enrolment with effective date; **historical attendance remains under the original subject**; new-subject attendance counted from the effective date; audited.
5. **Fee transactions** (PRD §2.5): integer-paise math; initiation idempotency; webhook signature verification; success/pending/failed paths; receipt generation; no double issuance on webhook replays.
6. **RBAC matrix**: every endpoint × authorized/unauthorized roles + record ownership (a student fetching another student's memo must get 403/404; faculty must have no result-write path — PRD §2.4).

## 3. Integration tests

- Real PostgreSQL (compose service), Prisma migrations applied fresh, DB truncated between cases.
- Route handlers exercised through the HTTP layer (Supertest) so auth middleware and validation run.
- Each test seeds only what it needs via factories; synthetic data exclusively (no real Aadhaar numbers, emails, phone numbers).
- Audit-log assertions: sensitive operations write an append-only record with actor + action + entity.

## 4. E2E golden paths (PRD workflows)

Run against a seeded, policy-configured database:

1. Faculty selects class+batch → marks attendance → student sees subject-wise record and percentage.
2. Exam notification published → ineligible student blocked with visible reason; eligible student registers → hall ticket generated after re-check.
3. Timetable generate → approve → publish → student sees dates, shift, venue, seat; no student is double-booked.
4. Marks import → validate → approve → publish → student sees marks memo + receives notification; circular visible.
5. Elective change request → admin approves → enrolment updated effective-date; old attendance preserved under old subject.
6. Supplementary registration with fee validation → hall ticket → result in history.
7. Fee payment (mock gateway) → webhook → receipt available, due cleared; failed transaction visible in reconciliation view.

## 5. Security tests

- IDOR/ownership suite: cross-student access on attendance, hall tickets, memos, fees.
- Role-matrix suite: generated from the RBAC table — every endpoint asserted for each role.
- PII: Aadhaar never appears in logs or API responses unmasked; emergency contacts masked by default.
- Webhook: unsigned/replayed/tampered payloads rejected.

## 6. Gates & coverage

- CI (`.github/workflows/ci.yml`): lint → typecheck → unit+integration → build.
- Coverage targets: ≥ 90% lines/branches on engines and fee math; ≥ 80% overall; 100% of route handlers covered by at least one integration test including an unauthorized-role case.
- Bug fixes: failing test first (`.agent/workflows/bug-fix.md`).
