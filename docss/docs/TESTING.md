# Testing Strategy

Frameworks: **Vitest** (unit), **Supertest** (integration against real PostgreSQL via docker-compose), **Playwright** (e2e). Rules agents must follow daily: `.agent/rules/03-testing.md`.

## 1. Test pyramid

| Layer | Target | Scope |
|---|---|---|
| Unit (colocated `*.test.ts`) | bulk, fast, no network | Engines, services, pure policy logic, state machines |
| Integration (`tests/integration/`) | every endpoint | Route handler + auth + RBAC + DB, real Postgres, reset per case |
| E2E (`tests/e2e/`) | golden paths only | Full dashboards in a real browser against a seeded database |

## 2. Priority targets (highest domain risk)

1. **Subject-wise Eligibility engine** (PRD §3.1, Spec §4): **per-subject** percentage computation (never overall-only fallback — e.g. 90% Math, 68% Physics, 82% Chemistry flags Physics specifically); threshold comparison; rounding; Accounts `outstandingPaise === 0` clearance; condonation dual-gate (payment + separate authorized approval); re-check at hall-ticket time; snapshots & rule versions.
2. **One-click Scheduling, Shift & Non-Adjacent Seating engine** (PRD §3.3, Spec §6–8): draft timetable + shift allocation + room grids (`unavailableSeats` excluded); zero student clashes; capacity shortfall reporting; **same-subject candidates never seated horizontally side by side (`col ± 1`)**; manual reassignment re-validation; post-publish versioning & audit.
3. **Result state machine & SGPA separation of duties** (PRD §3.4, Spec §15): Faculty enters allocated-subject marks (unallocated -> `403`); Controller verifies completeness & submits (`ResultApproval`); Controller blocked (`403`) from final approve/publish; College Admin publishes weighted SGPA memo + student & faculty notifications; student read-only surface.
4. **Elective change flow (`EXAM_ADMIN`)** (PRD §3.2, Spec §5): queue routing with student, attendance %, exam registration & history context; approval updates enrolment effective date, preserves prior elective & original attendance untouched (or writes authorized `attendance_adjustments` if Option A policy enabled), syncs exam eligibility, audited.
5. **Fee transactions & extensions** (PRD §2.5, Spec §12): integer-paise math; initiation idempotency; HMAC webhook verification; pending/failed reconciliation; receipt generation; `FeeExtensionRequest` extends deadline without marking `feeCleared = true`.
6. **7-Role RBAC & Passed-Out Archival** (Spec §10, §13): server-side matrix across `STUDENT`, `FACULTY`, `EXAMINATION`, `EXAM_ADMIN`, `ACCOUNTS`, `COLLEGE_ADMIN`, `SUPER_ADMIN`; student graduation to `PASSED_OUT` preserves full attendance/marks/certificates read-only and supports `SUPPLEMENTARY` exam reuse without duplicating exam engines.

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
