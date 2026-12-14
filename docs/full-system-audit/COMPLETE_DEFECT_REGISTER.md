# Complete Defect Register

All defects below were confirmed by code inspection, by a read-only database check, or by browser observation.
No record was modified during this audit.

Severity scale: CRITICAL, HIGH, MEDIUM, LOW.

---

## DEF-01 — Examination portal selects the wrong examination

| Field | Value |
|---|---|
| Dashboard | Examination, Student |
| Module | Overview, Registrations, Eligibility |
| File | `frontend/src/app/examination/page.tsx` |
| API | `GET /api/v1/examinations` |
| Backend | `backend/src/examinations/examinations.module.ts` |
| DB | `Examination` |
| Description | The active examination is a DRAFT row (`CSE Semester 3 — Semester-End Examination Period`) instead of the seeded exam `B.Tech CSE Semester 3 End-Sem Exam (Dec 2026)` with status `ELIGIBILITY_EVALUATED`, which owns the timetable, seats and registration. |
| Repro | Log in as exam@ashoka.edu, open `/examination`. Read the "ACTIVE EXAMINATION" banner and the Overview cards. |
| Expected | The exam that contains the current registration and published timetable is selected. |
| Actual | Banner shows "Regular Draft"; Registrations 0, Applications 0, Eligibility 0. |
| Evidence | Browser text; database has 3 examinations, 2 in DRAFT, and 1 registration on the non-draft exam. |
| Root cause | Default/exam-selection logic prefers a draft/generated exam. |
| Severity | HIGH |
| Fix | Select by status priority (active, then most recent non-draft) and never default to DRAFT when a non-draft exam exists. Add a test. |

---

## DEF-02 — Student "My Exam Applications" shows 0 while a confirmed registration exists

| Field | Value |
|---|---|
| Dashboard | Student |
| Module | Examinations |
| File | `frontend/src/app/student/page.tsx` |
| API | student exam/registration read endpoints |
| DB | `ExamRegistration` |
| Description | Student 24CSE001 has `APP-2026-6341`, status CONFIRMED. The screen shows "Registered 0". |
| Repro | Log in as student@ashoka.edu → Examinations. |
| Expected | The confirmed application is listed. |
| Actual | 0 registered, 0 hall tickets. |
| Evidence | Browser text; `ExamRegistration` row read only. |
| Root cause | Same exam-selection defect as DEF-01, plus a possible registration-to-student join filter. |
| Severity | HIGH |
| Fix | Resolve DEF-01 first; then add a test that a CONFIRMED registration appears on the student screen. |

---

## DEF-03 — Student results panel is empty although a PUBLISHED marks record exists

| Field | Value |
|---|---|
| Dashboard | Student |
| Module | Results & Marks Memos |
| File | `frontend/src/app/student/page.tsx` |
| API | results read endpoints |
| DB | `MarksRecord`, `ResultApproval`, `MarksMemo` |
| Description | 1 row status `PUBLISHED` (74/100) for the logged-in student. The tab renders only its heading. |
| Repro | Log in as student → Results. |
| Expected | Published marks or an explicit "awaiting publication" message. |
| Actual | Empty panel, no message. |
| Evidence | Browser text length 109 characters; database rows read only. |
| Root cause | No `ResultApproval` or `MarksMemo` row, and the empty state is missing. |
| Severity | HIGH |
| Fix | Show an explicit empty state, and clarify the publication rule (approval vs marks status). |

---

## DEF-04 — Seating allocations exist for students with no registration

| Field | Value |
|---|---|
| Dashboard | Examination |
| Module | Room & Seating |
| API | seating routes |
| DB | `SeatingAllocation` |
| Description | 12 seat allocations, 1 registration. 9 allocations have no matching registration. |
| Repro | Open Examination → Room & Seating, compare seat list with Registrations. |
| Expected | Only registered candidates are seated. |
| Actual | Whole batch is seated. |
| Evidence | Read-only count: seatings 12, without registration 9. |
| Root cause | Seating generator iterates batch students instead of registered candidates. |
| Severity | HIGH |
| Fix | Drive seating from `ExamRegistration` rows. |

---

## DEF-05 — Two sources of truth (legacy snapshot plus normalized tables)

| Field | Value |
|---|---|
| Dashboard | Admin, Examination |
| Module | all tabs |
| File | `frontend/src/context/CmsContext.tsx` (2,548 lines) |
| API | `GET /portal/state`, `PUT /portal/state` |
| Backend | `backend/src/portal-sync/portal-sync.module.ts` |
| DB | `PortalWorkspaceState`, plus all normalized tables |
| Description | Admin (261 `state.` reads) and Examination (126) still read a JSON snapshot, while Accounts, Faculty and Student use normalized APIs. |
| Repro | Change data through an Admin tab, then open the same entity in the Student portal. |
| Expected | One authoritative store for all roles. |
| Actual | Snapshot writes do not reach the other dashboards. |
| Evidence | Per-page `state.` counts; two `/portal/state` routes. |
| Root cause | Incremental migration from `CmsContext` was never finished. |
| Severity | HIGH |
| Fix | Move the remaining Admin and Examination reads to the normalized APIs, then retire `/portal/state`. |

---

## DEF-06 — `GET /master-refs` returns 404

| Field | Value |
|---|---|
| Dashboard | Admin |
| Module | Overview, Academic Configuration |
| File | `frontend/src/app/admin/page.tsx`, `frontend/src/lib/apiClient.ts` |
| API | `GET /api/v1/master-refs` |
| Backend | no such route in `API_INVENTORY.csv` |
| Description | The Subjects KPI shows 0 while 11 departments and 26 subjects exist (previous audit count). |
| Evidence | Browser network log 404; route absent from the inventory of 497 routes. |
| Severity | MEDIUM |
| Fix | Add the route or replace the call with the existing academics/curriculum endpoints. |

---

## DEF-07 — Hall tickets cannot be issued

| Field | Value |
|---|---|
| Dashboard | Examination, Student |
| Module | Hall Tickets |
| DB | `HallTicketBatch` 0, `HallTicket` 0 |
| Description | Generation is available in the UI, but no hall ticket batch exists, so no student can see a ticket. |
| Evidence | Database counts. |
| Severity | HIGH |
| Fix | Generate a batch after registration closes and verify student visibility. |

---

## DEF-08 — Document request and submission workflow has no data path proven

| Field | Value |
|---|---|
| Dashboard | Student, Admin |
| Module | Document Submissions |
| DB | `StudentDocumentSubmission` 0, `DocumentRequest` rows exist |
| Description | The upload and review chain cannot be demonstrated. |
| Evidence | Database counts, no file rows. |
| Severity | MEDIUM |
| Fix | Exercise the flow with a test student and verify storage plus ownership checks. |

---

## DEF-09 — Two public webhook routes for the same payment event family

| Field | Value |
|---|---|
| Backend | `backend/src/fees/fees.module.ts:714` (`fees/razorpay/webhook`), `:854` (`fees/payments/webhook`) |
| Description | Two entry points accept payment events. Duplicate handling across both is not proven. |
| Severity | MEDIUM |
| Fix | Keep one route, or share one idempotent handler. |

---

## DEF-10 — No rate limiting on login or webhooks

| Field | Value |
|---|---|
| Backend | `backend/src/app.module.ts`, `backend/src/auth` |
| Evidence | 0 throttle/helmet matches in source. |
| Severity | MEDIUM |
| Fix | Add a throttler guard on `auth/login`, `auth/refresh` and webhooks. |

---

## DEF-11 — Student token can list DRAFT examinations

| Field | Value |
|---|---|
| API | `GET /api/v1/examinations` |
| Evidence | student token → 200 with 3 exams, 2 DRAFT. |
| Severity | LOW |
| Fix | Filter by status for the STUDENT role. |

---

## DEF-12 — No security headers and no server-side route guard in Next.js

| Field | Value |
|---|---|
| Frontend | no `middleware.ts` |
| Backend | helmet absent |
| Severity | LOW |
| Fix | Add helmet and a Next.js middleware role check. |

---

## DEF-13 — Login needs a second click

| Field | Value |
|---|---|
| Dashboard | Login |
| File | `frontend/src/app/page.tsx` |
| Repro | Type credentials, click "Sign In to Dashboard" once. |
| Expected | Login starts. |
| Actual | Nothing happens on 2 of 5 attempts; a second click works. |
| Severity | LOW |
| Fix | Trace the submit handler; disable the button only after the request starts. |

---

## DEF-14 — Faculty duties badge shows a wrong count

| Field | Value |
|---|---|
| Dashboard | Faculty |
| Module | Exam Duties & Seating |
| File | `frontend/src/app/faculty/page.tsx`, `components/faculty/InvigilationDuties.tsx` |
| Repro | Open `/faculty?tab=duties`. |
| Expected | Badge matches the listed duties (3). |
| Actual | "Upcoming Duties 1". |
| Severity | LOW |
| Fix | Count duties with future dates, or change the label to "Duties awaiting response 1". |

---

## DEF-15 — Two table naming conventions

| Field | Value |
|---|---|
| DB | 82 PascalCase tables, 76 snake_case tables |
| Severity | LOW |
| Fix | Pick one convention for new tables; do not rewrite live tables without a migration plan. |

---

## DEF-16 — File storage falls back to local disk

| Field | Value |
|---|---|
| Backend | `backend/src/common/storage.module.ts` |
| Description | Without Supabase keys, files go to `.local-storage`, which is not durable in a container deploy. |
| Severity | MEDIUM |
| Fix | Fail fast in production when Supabase storage is not configured. |

---

## DEF-17 — Email and SMS not implemented

| Field | Value |
|---|---|
| Integration | none |
| Severity | MEDIUM |
| Fix | Add a provider and a delivery worker with retry. |

---

## DEF-18 — Frontend lint fails

| Field | Value |
|---|---|
| Check | `npx eslint src` → 49 problems (25 errors, 24 warnings) |
| Severity | MEDIUM |
| Fix | Fix `react-hooks/set-state-in-effect` violations and delete unused variables. |

---

## DEF-19 — Backend compile fails on a fresh clone

| Field | Value |
|---|---|
| Evidence | 60+ `relationLoadStrategy` type errors until `npx prisma generate` was run |
| Severity | MEDIUM |
| Fix | Add `prisma generate` to `postinstall` or the build script. |

---

## DEF-20 — User count does not match student count

| Field | Value |
|---|---|
| DB | 17 users, 5 STUDENT-excluded roles 1/1/1/5 and 9 STUDENT users against 8 Student rows |
| Severity | LOW |
| Fix | Confirm whether one student account is orphaned. |

---

## DEF-21 — No department heads

| Field | Value |
|---|---|
| DB | `Faculty.isDepartmentHead` true for 0 rows |
| Severity | LOW |
| Fix | Set one HOD per department in demo data, or hide HOD-only actions. |

---

## DEF-22 — Tabs cannot be bookmarked or deep linked

| Field | Value |
|---|---|
| Frontend | no `useSearchParams` in app pages |
| Severity | LOW |
| Fix | Read the tab from the URL and write it back on change. |

---

## DEF-23 — No frontend error boundary

| Field | Value |
|---|---|
| Frontend | no `error.tsx` found under `src/app` |
| Severity | LOW |
| Fix | Add route-level `error.tsx`. |

---

## DEF-24 — Stale reconciliation notice in Accounts

| Field | Value |
|---|---|
| Dashboard | Accounts |
| Module | Reconciliation |
| Description | A "Reconciliation Required: GW-PAY-910455" notification stays after the transaction is resolved (found in the earlier audit, still visible). |
| Severity | LOW |
| Fix | Clear or update the notice when the reconciliation resolves. |

---

## DEF-25 — Fee collection form defaults to BBA / Semester 1

| Field | Value |
|---|---|
| Dashboard | Accounts |
| Module | Fee Collection / Fee Configuration |
| Description | Default course and semester in the form do not match the student context (earlier audit finding). |
| Severity | LOW |
| Fix | Default to the selected student's course and semester. |

---

## DEF-26 — No Excel import for examination infrastructure (blocking gap)

| Field | Value |
|---|---|
| Dashboard | Examination |
| Module | Room & Seating |
| File | `frontend/src/app/examination/page.tsx` (seating block, no upload input), `backend/src/examinations/examinations.module.ts` (no import route) |
| API | none |
| Backend | none |
| DB | `ExamRoom` only |
| Description | The required workflow starts with an `.xlsx` upload of room infrastructure and room allocation sheets. No upload UI, no parser, no upload API and no import validation exist. No `xlsx`/`exceljs` dependency in either package. |
| Repro | Open Examination → Room & Seating. Look for an upload control. |
| Expected | Upload control accepting `.xlsx` with two sheets and a row-level error report. |
| Actual | Rooms are created one by one through a manual form / `POST /exam-rooms`. |
| Evidence | Route inventory `API_INVENTORY.csv`, package files, screen inspection. |
| Root cause | Feature never built; rooms were modelled manually first. |
| Severity | HIGH |
| Fix | Add a two-step import: parse and validate into a staging structure, show row errors, then commit inside one transaction linked to the exam session. |

---

## DEF-27 — No bench model and no seats-per-bench data

| Field | Value |
|---|---|
| Module | Room & Seating, student seat view |
| DB | `ExamRoom` (rowsCount, columnsCount, capacity), `SeatingAllocation` (seatNumber, rowLabel, colNumber) |
| Description | Rooms are a row/column grid. There is no bench table, no bench number and no seats-per-bench field, so bench-wise views and bench-aware rules cannot be expressed as data. |
| Evidence | Schema inspection; only occurrence of "bench" is a label in `results`. |
| Severity | HIGH |
| Fix | Add `ExamBench` (roomId, benchNumber, seatCount, rowLabel) and a bench/seat reference on allocations, mapped onto the existing grid so the allocator stays valid. |

---

## DEF-28 — Block and floor are free text, not entities

| Field | Value |
|---|---|
| Module | Room & Seating |
| DB | `ExamRoom.building` (string), `ExamRoom.floor` (string) |
| Description | No `Block` or `Floor` table, no codes, no relationship validation, so block-wise and floor-wise allocation views and duplicate-room-within-floor checks cannot be enforced. |
| Evidence | Schema; `ExamCentre` is the only parent entity. |
| Severity | MEDIUM |
| Fix | Add Block and Floor tables under the centre and reference them from `ExamRoom`; keep the text fields for display only during migration. |

---

## DEF-29 — No per-session planned room allocation

| Field | Value |
|---|---|
| Module | Room & Seating |
| DB | `ExamRoom.capacity` only |
| Description | The required room allocation sheet carries a planned maximum per room per session. The system only stores physical capacity, so the "allocated capacity exceeds physical capacity" check has no field to compare against. |
| Evidence | Schema inspection. |
| Severity | MEDIUM |
| Fix | Add `plannedCapacity` to the room/session link table. |

---

## DEF-30 — Seating candidates ignore eligibility records

| Field | Value |
|---|---|
| Module | Room & Seating |
| Backend | `examinations.module.ts:1319`, `:1661` |
| Description | Generation uses confirmed registrations only. A student blocked in `EligibilityRecord` (attendance or fee) but holding a confirmed registration is still seated. |
| Evidence | Candidate query filters `status = CONFIRMED`; eligibility is a separate precheck. |
| Severity | MEDIUM |
| Fix | Join eligibility and exclude blocked students, or require the registration to be fee-verified. |

---

## DEF-31 — No search or filter on the seating review screen

| Field | Value |
|---|---|
| Module | Room & Seating |
| File | `frontend/src/app/examination/page.tsx` seating block |
| Description | Only slot and room selectors exist for the visual chart. No search by roll number or name, and no filter by subject, floor or block. |
| Evidence | Screen code and browser inspection. |
| Severity | MEDIUM |
| Fix | Add a client-side search box plus subject/room filters over the loaded allocation list. |

---

## DEF-32 — Student seat view lacks block, floor and bench

| Field | Value |
|---|---|
| Module | Student → Examinations |
| File | `frontend/src/components/exam/StudentExamLifecyclePanel.tsx:177-210` |
| API | `GET /student/seating/me` |
| Description | The panel shows date, shift, subject, room/building and seat code. The required block, floor and bench number are missing, and the data model cannot supply them. |
| Evidence | Component code; schema has no bench. |
| Severity | MEDIUM |
| Fix | Depends on DEF-27 and DEF-28; then extend the response and the table. |

---

## DEF-33 — No block-wise or floor-wise allocation view

| Field | Value |
|---|---|
| Module | Room & Seating |
| Description | The review screen is room-wise only. Block-wise and floor-wise summaries are required. |
| Evidence | Screen inspection. |
| Severity | LOW |
| Fix | Group the allocation list by block and floor once DEF-28 exists. |

---

## DEF-34 — Excel import validation rules have no implementation

| Field | Value |
|---|---|
| Module | Room & Seating |
| Description | Required checks (missing columns, duplicates, negative values, zero capacity, invalid block/floor pairs, capacity overflow, missing session) have no code path because there is no importer. |
| Evidence | DEF-26. |
| Severity | HIGH |
| Fix | Implement as part of DEF-26 with a row-error list carrying sheet name and row number. |

---

## Defect count

| Severity | Count |
|---|---:|
| CRITICAL | 0 |
| HIGH | 10 (DEF-01 to DEF-05, DEF-07, DEF-26, DEF-27, DEF-34) |
| MEDIUM | 13 (DEF-06, DEF-08 to DEF-10, DEF-16 to DEF-19, DEF-28 to DEF-32) |
| LOW | 11 (DEF-11 to DEF-15, DEF-20 to DEF-25, DEF-33) |
| **Total** | **34** |
