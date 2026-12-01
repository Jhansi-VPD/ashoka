# API Contract — College Management System

REST under `/api/v1`, served by Next.js route handlers (ADR-0002). This document is the contract: endpoints are added here **before** implementation (`.agent/workflows/new-endpoint.md`).

## Conventions

- **Auth**: web clients use an httpOnly session cookie; the mobile app exchanges credentials for tokens at `/auth/login` and attaches them as a bearer token.
- **Roles** used below: `STUDENT`, `FACULTY`, `COLLEGE_ADMIN`, `SUPER_ADMIN`, `EXAMINATION`, `ACCOUNTS`. `ADMIN` = `COLLEGE_ADMIN` + `SUPER_ADMIN`. Every handler enforces role **and** record ownership server-side.
- **Success**: `200/201` with JSON body. **Errors**: `{ "error": { "code": string, "message": string, "details"?: unknown } }` with `401` unauthenticated, `403` unauthorized, `404` not-found (also used to avoid confirming other users' resources), `422` validation failure, `409` state conflict (e.g. publication in wrong state, registration window closed).
- **Pagination**: `?page=1&size=25` (max 100) with `{ data, page, size, total }`.
- **Auditing**: handlers for PRD §6 operations (attendance changes, elective approvals, hall-ticket overrides, marks updates, result publication, role/permission/settings changes) write audit records — clients can't opt out.
- **Idempotency**: payment initiation accepts an idempotency key; gateway webhook processing is idempotent by event id.

## Health

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET | `/api/v1/health` | public | Liveness for deploy smoke tests (RUNBOOK) |

## Auth (`src/auth`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST | `/auth/login` | public | Authenticate; sets session (web) or returns tokens (mobile) |
| POST | `/auth/logout` | authenticated | Invalidate session |
| GET | `/auth/me` | authenticated | Current identity, roles, effective permissions |

## Students (`src/students`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET | `/students/me` | STUDENT | Own profile & academic info (PRD §2.1) |
| GET | `/students/me/timetable` | STUDENT | Class timetable & schedules |
| GET | `/students/me/electives` | STUDENT | Elective selections & enrolment info |
| GET | `/students` | ADMIN | List/search students (filters: course, branch, semester, batch) |
| GET | `/students/{id}` | ADMIN | Student record |
| PATCH | `/students/{id}` | ADMIN | Update records |
| GET | `/students/{id}/emergency-contacts` | ADMIN (restricted) | Masked by default; unmask is permissioned + audited (PRD §6) |

## Academics (`src/academics`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET/POST/PATCH | `/academic-years`, `/courses`, `/branches`, `/subjects`, `/classes`, `/batches` | ADMIN (read: faculty too) | Academic structure management (PRD §2.3) |
| GET | `/subjects/{id}` | authenticated (scoped) | Subject details |
| GET | `/electives?branch=&semester=` | STUDENT, ADMIN | Elective catalog with availability (PRD §3.2) |
| PUT | `/classes/{id}/timetable` | ADMIN | Maintain class timetable |

## Faculty (`src/faculty`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET | `/faculty/me/allocations` | FACULTY | Assigned subjects, courses, semesters, classes, batches (PRD §2.2) |
| GET/POST/PATCH | `/faculty` | ADMIN | Faculty profiles (PRD §2.3) |
| POST/PATCH/DELETE | `/faculty-allocations` | ADMIN | Faculty ↔ subject ↔ class/batch assignments |

## Attendance (`src/attendance`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST | `/attendance/sessions` | FACULTY | Open register for subject+class+batch+date+period (PRD §3.1.1) |
| PUT | `/attendance/sessions/{id}/records` | FACULTY | Mark and submit records (PRD §2.2) |
| GET | `/attendance/sessions` | FACULTY | Own sessions (review; permissioned) |
| GET | `/students/me/attendance` | STUDENT | Subject-wise records, percentages, eligibility status (PRD §2.1) |
| GET | `/attendance/summary` | ADMIN | Across subjects/classes/batches/branches/semesters (PRD §2.3) |
| GET | `/attendance/shortages` | ADMIN | Students below configured threshold (PRD §2.3) |
| POST | `/attendance/corrections` | FACULTY, ADMIN | Correct a record with reason — audited (PRD §2.2, §6) |
| GET | `/attendance/corrections` | FACULTY (own), ADMIN | Correction history |

## Requests (`src/requests`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST | `/requests/elective-change` | STUDENT | Submit elective-change request (PRD §3.2) |
| POST | `/requests/condonation` | STUDENT | Condonation request (PRD §3.1.7) |
| GET | `/requests/me` | STUDENT | Own requests + status |
| GET | `/requests?type=&state=` | ADMIN, EXAMINATION | Review queue |
| POST | `/requests/{id}/approve` | ADMIN (elective), EXAMINATION (condonation per policy) | Verify window/availability/prerequisites; sets effective date — audited (PRD §3.2) |
| POST | `/requests/{id}/reject` | same | With reason — audited |

## Examinations (`src/examinations`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST/GET/PATCH | `/exam-notifications` | EXAMINATION | Configure type, year, semester, subjects, registration window, rules (PRD §2.4) |
| POST | `/exam-notifications/{id}/publish` | EXAMINATION | Publish notification to targeted student groups |
| POST | `/exam-registrations` | STUDENT | Register for an open notification (PRD §2.1) |
| GET | `/exam-registrations?notificationId=` | EXAMINATION | Manage registrations (PRD §2.4) |
| GET | `/eligibility/me?notificationId=` | STUDENT | Own eligibility status (PRD §2.1) |
| GET | `/eligibility?notificationId=` | EXAMINATION | All students; flagged ones include reasons (PRD §3.1.6) |
| POST | `/hall-tickets/generate` | EXAMINATION | Generate for eligible students after eligibility re-check — audited (PRD §3.1.5–6) |
| GET | `/hall-tickets/me` | STUDENT | Own hall ticket (PRD §2.1) |
| POST | `/exam-timetable/generate` | EXAMINATION | Single-action draft: timetable + shifts + seating (PRD §3.3) |
| POST | `/exam-timetable/{id}/adjust` | EXAMINATION | Staff review/adjustment before approval |
| POST | `/exam-timetable/{id}/approve` · `/publish` | EXAMINATION | Approve, then publish schedule/venue/seating to Student Dashboard — audited |
| GET | `/exam-schedule/me` | STUDENT | Dates, shift, venue, seating (PRD §2.1) |
| POST | `/supplementary-registrations` | STUDENT, former candidates | Supplementary registration with fee-status validation (PRD §3.5) |

Supplementary flow reuses the registration/eligibility/hall-ticket/schedule surfaces scoped by exam type `SUPPLEMENTARY`.

## Results (`src/results`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST | `/results/import` | EXAMINATION | Enter/import marks + validation (PRD §2.4) |
| GET | `/results?notificationId=` | EXAMINATION, SUPER_ADMIN | Review before approval |
| POST | `/results/{notificationId}/validate` · `/approve` · `/publish` | EXAMINATION | State machine per PRD §3.4; publish is audited |
| GET | `/results/me?notificationId=` | STUDENT | Released marks memo (subject-wise marks + result status) — read-only (PRD §2.1, §2.4) |
| GET | `/results/me/history` | STUDENT | Historical results incl. supplementary (PRD §2.4) |

Students can only read their **own released** memos; there are no student-modifiable result endpoints.

## Fees (`src/fees`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET/POST/PATCH | `/fee-categories` | ACCOUNTS | Semester/exam/condonation fee configuration (PRD §2.5) |
| GET | `/fees/me` | STUDENT | Own dues, payment status, transaction history (PRD §2.1) |
| POST | `/fees/payments/initiate` | STUDENT | Start gateway payment for own dues (PRD §2.5) |
| POST | `/fees/payments/webhook` | gateway (signature) | Payment callbacks; signature-verified, idempotent |
| GET | `/fees/receipts/{id}` | STUDENT (own), ACCOUNTS | Receipt (PRD §2.5) |
| GET | `/fees/transactions?status=` | ACCOUNTS | Track success/pending/failed + reconciliation (PRD §2.5) |
| GET | `/fees/reports/collection` · `/fees/reports/dues` | ACCOUNTS, ADMIN | Fee collection & outstanding-dues reports (PRD §5) |

## Notifications (`src/notifications`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST | `/circulars` | ADMIN, EXAMINATION, ACCOUNTS | Publish circular with role/course/branch/semester/batch/student targeting (PRD §4) |
| GET | `/circulars` | authenticated | Targeted circulars & announcements |
| GET | `/notifications/me` | authenticated | In-portal notifications (result availability, fee reminders, hall-ticket updates…) |
| POST | `/notifications/{id}/read` | authenticated | Mark read |

## Reports (`src/reports`) — PRD §5

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET | `/reports/attendance-subject-wise` · `/reports/attendance-shortage` | ADMIN | Attendance reports |
| GET | `/reports/students` · `/reports/faculty` · `/reports/academics` | ADMIN | Student/faculty/course/branch/batch/semester reports |
| GET | `/reports/exam-registrations` · `/reports/hall-ticket-eligibility` | EXAMINATION | Registration & eligibility reports |
| GET | `/reports/timetable` · `/reports/seating` | EXAMINATION | Timetable/room/seating allocations |
| GET | `/reports/results` · `/reports/supplementary` | EXAMINATION | Results & supplementary reports |
| GET | `/reports/fee-collections` · `/reports/outstanding-dues` · `/reports/transactions` | ACCOUNTS | Financial reports |

All report endpoints support `format=json|csv` export.

## Administration (`src/admin`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET/POST/PATCH | `/users` | SUPER_ADMIN | Manage system users (PRD §2.3) |
| GET/PUT | `/roles` · `/permissions` | SUPER_ADMIN | Role & permission configuration |
| GET/PUT | `/settings/{key}` | SUPER_ADMIN | Institution settings: thresholds, windows, schemes (PRD §2.3, §8) — changes audited |
| GET | `/audit-logs` | SUPER_ADMIN | Query audit trail (filterable) (PRD §6) |
| GET | `/system-health` | SUPER_ADMIN | System-wide monitoring (PRD §2.3) |
