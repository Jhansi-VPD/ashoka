# API Contract — College Management System

REST under `/api/v1`, served by Next.js route handlers (ADR-0002). This document is the contract: endpoints are added here **before** implementation (`.agent/workflows/new-endpoint.md`).

## Conventions

- **Auth**: web clients use an httpOnly session cookie; the mobile app exchanges credentials for tokens at `/auth/login` and attaches them as a bearer token.
- **Roles** used below (7-role RBAC): `STUDENT`, `FACULTY`, `EXAMINATION` (Controller), `EXAM_ADMIN` (Examination Department Admin — proposed scoped role), `ACCOUNTS` (Accounts Admin), `COLLEGE_ADMIN`, `SUPER_ADMIN`. `ADMIN` = `COLLEGE_ADMIN` + `SUPER_ADMIN`. Every handler enforces role, explicit permissions, **and** record ownership server-side.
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

## Requests (`src/requests` & Elective Change Queue)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST | `/requests/elective-change` · `/students/me/electives/change-requests` | `STUDENT` | Submit elective-change request with reason & requested elective |
| GET | `/requests/elective-change` | `EXAM_ADMIN`, `COLLEGE_ADMIN`, `SUPER_ADMIN` | Examination Dept Admin review queue with student, attendance %, exam status, and history |
| POST | `/requests/elective-change/:id/review` · `/electives/change-requests/:id/review` | `EXAM_ADMIN`, `COLLEGE_ADMIN` | Approve/reject with remarks; updates enrolment, preserves old elective, syncs exam eligibility, audits |
| POST | `/requests/condonation` | `STUDENT` | Submit condonation request for flagged shortage subject(s) (PRD §3.1.7) |
| POST | `/requests/:id/approve` · `/reject` | `EXAMINATION`, `COLLEGE_ADMIN` | Condonation review & approval (separate from payment) — audited |
| POST | `/fee-extension-requests` · `GET /fee-extension-requests/me` | `STUDENT` | Submit & track payment deadline extension requests |
| GET / POST | `/fee-extension-requests` · `/fee-extension-requests/:id/review` | `COLLEGE_ADMIN`, `SUPER_ADMIN` (read: `ACCOUNTS`, `EXAMINATION`) | Review extension deadline without bypassing Accounts clearance |

## Examinations & Automation (`src/examinations`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST/GET/PATCH | `/examinations` (`/:id`) | `EXAMINATION`, `SUPER_ADMIN` | Configure regular/supplementary exam, calendar link, subjects, shifts, rules |
| POST | `/examinations/:id/notifications` | `EXAMINATION` | Publish exam notification to branch/semester cohort & allocated faculty |
| GET | `/examinations/:id/eligibility-precheck` | `STUDENT` | Pre-registration subject-wise attendance & fee clearance gate check |
| POST | `/examinations/:id/register` | `STUDENT` (Active & Passed-Out for Supply) | Register for eligible regular or supplementary exam subjects (reuses core registration) |
| POST | `/examinations/:id/close-and-verify` | `EXAMINATION` | Close registration & generate consolidated verification/shortage/not-registered report |
| GET | `/examinations/:id/eligibility` · `/eligibility/me` | `EXAMINATION`, `STUDENT` (own) | Subject-wise eligibility snapshots with reasons, timestamps & rule versions |
| GET/POST | `/examination-shifts` | `EXAMINATION`, `COLLEGE_ADMIN` | Configure shift labels, start/end/reporting timings (not hardcoded) |
| POST | `/examinations/:id/schedule/generate` | `EXAMINATION` | One-click draft generation: timetable + shifts + seating + conflict/capacity report |
| POST / PATCH / GET | `/examinations/:id/seating/generate` · `/allocations/:id` · `/seating/validate` | `EXAMINATION` | Enforce same-subject horizontal non-adjacency, room capacity & manual edit re-validation |
| GET / POST | `/examinations/:id/verification-summary` · `/hall-tickets/generate` · `/publish` | `EXAMINATION` | 3-day final verification, bulk `HallTicketBatch` generation & student release |
| GET | `/hall-tickets/me` · `/student/seating/me` · `/exam-schedule/me` | `STUDENT` (own) | Download released hall ticket PDF and view approved room/seat & exam dates |
| GET | `/supplementary-examinations` | `STUDENT`, `EXAMINATION` | List supplementary exams & backlog eligibility (reusing exam & fee engines) |

## Results & Separation of Duties (`src/results`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET | `/faculty/marks-workbench` | `FACULTY` | View exams, allocated subjects, candidates & linked `InternalAssessmentResult` |
| POST | `/examinations/:id/faculty-marks` · `/marks` · `/marks/import` | `FACULTY` (allocated subjects only), `EXAMINATION` | Enter/import external marks; combines internal + external using configured weights |
| POST | `/examinations/:id/results/verify-and-submit` | `EXAMINATION` | Verify zero missing marks, compute weighted SGPA, create `ResultApproval` & notify Admin |
| POST | `/examinations/:id/results/approve` · `/reject` · `/publish` | **`COLLEGE_ADMIN`, `SUPER_ADMIN`** | Admin-only final approval, return-for-correction, or official publication + Student & Faculty notifications |
| GET | `/examinations/:id/result-approval-status` | `EXAMINATION`, `COLLEGE_ADMIN`, `SUPER_ADMIN` | Live approval state & student-wise SGPA/credit summary |
| GET | `/faculty/results` | `FACULTY` | Published subject pass rates & student marks strictly for allocated subjects |
| GET | `/results/me` · `/results/me/history` | `STUDENT` (own — active & passed-out) | Read-only subject breakdown, SGPA & immutable `MarksMemo` PDF archive |
| POST / GET | `/results/revaluation/request` · `/review` · `/complete` | `STUDENT`, `EXAMINATION`, `COLLEGE_ADMIN` | Fee-gated recount/revaluation & versioned memo revision |

## Fees & Archival Student Access (`src/fees` & `src/students`)

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET/POST/PATCH | `/fee-structures` (`category`: semester/exam/condonation/custom) | `ACCOUNTS` | Configure fee categories & cohort assignments |
| GET | `/fees/me` · `/student-fees` | `STUDENT` (own), `ACCOUNTS` | Dues, due dates, payment history & outstanding balances |
| POST | `/fees/payments/initiate` · `/fees/razorpay/order` · `/verify` | `STUDENT` | Online payment flow (integer paise, idempotency key) |
| POST | `/fees/payments/webhook` · `/fees/razorpay/webhook` | gateway (HMAC) | Signature-verified, idempotent confirmation -> clears due |
| GET | `/fees/receipts/:id` · `/fees/transactions` · `/fees/reconciliation/:txId/resolve` | `STUDENT` (own), `ACCOUNTS` | PDF receipts, failed/pending transaction tracking & gateway reconciliation |
| GET | `/students?status=PASSED_OUT` · `/students/:id/archive` | `COLLEGE_ADMIN`, `SUPER_ADMIN`, `EXAMINATION`, `STUDENT` (own) | Passed-out historical transcript, attendance & supplementary archive |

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

## Question Papers (src/examinations, P5-01)

Secure question-paper capture with moderation. Files live only in private storage; clients receive short-lived signed URLs (300s) after an authorization check. Storage URIs/credentials are never returned. Roles derived from existing precedents: setter = FACULTY with an active allocation for the subject (or EXAMINATION staff), moderator = EXAMINATION, final approval/rejection = SUPER_ADMIN. Students have no access.

| Method | Path | Roles | Purpose / key errors |
|---|---|---|---|
| POST | `/examinations/{examId}/question-papers` | FACULTY (allocated), EXAMINATION, SUPER_ADMIN | Create paper (DRAFT); 403 unallocated faculty, 409 duplicate subject paper |
| GET | `/examinations/{examId}/question-papers` | EXAMINATION, SUPER_ADMIN, setter FACULTY | List/filter by status, subject, search |
| GET | `/examinations/{examId}/question-papers/{paperId}` | same scoping | Detail incl. versions (no storageUri) + history; audited VIEW |
| POST | `/examinations/{examId}/question-papers/{paperId}/versions` | setter/staff | Upload new version (PDF/DOC/DOCX/TXT/RTF, max 10MB, SHA-256 recorded); 409 unless initial DRAFT or REVISION_REQUIRED |
| POST | `/examinations/{examId}/question-papers/{paperId}/transition` | per-target roles | DRAFT to SUBMITTED (setter), to UNDER_REVIEW (EXAMINATION), to APPROVED/REJECTED (SUPER_ADMIN) or REVISION_REQUIRED (EXAMINATION, remarks required); 409 invalid/concurrent |
| GET | `/examinations/{examId}/question-papers/{paperId}/versions/{versionId}/access-url` | same scoping | Signed URL (300s), disposition=view or download; 404 cross-paper version; audited |

## Grace Marks (src/examinations, P5-04)

No grace-mark regulation exists in the codebase or docs, so no eligibility/limit/window policy is invented. Eligibility derives only from existing data: a MarksRecord below the subject's existing passingMarks (ExaminationSubject.passingMarks, fallback Examination.defaultPassingMarks), resultCase PRESENT, and no malpractice/withheld flags. Grace is capped at the exact shortfall to passing and at maxMarks. Application only on pre-finalized marks (DRAFT/SENT_BACK); published marks use the existing correction workflow. Original marks are preserved (request snapshot + MarksRecord.originalMarks) and grade is recomputed with the existing computeGrade/getGradeBands.

| Method | Path | Roles | Purpose / key errors |
|---|---|---|---|
| GET | `/examinations/{examId}/grace-marks/eligibility?studentId=&subjectId=` | EXAMINATION, SUPER_ADMIN, STUDENT (own) | Derived eligibility/shortfall; 400 missing params, 404 unknown exam |
| POST | `/examinations/{examId}/grace-marks` | EXAMINATION, SUPER_ADMIN | Create REQUESTED request; 400 ineligible/exceeds shortfall/published, 409 duplicate active |
| GET | `/examinations/{examId}/grace-marks` | EXAMINATION, SUPER_ADMIN, STUDENT (own scope) | List/filter by status, subject, search; examination-isolated |
| GET | `/examinations/{examId}/grace-marks/{requestId}` | same scoping | Detail incl. history; audited VIEW; 404 cross-exam |
| POST | `/examinations/{examId}/grace-marks/{requestId}/transition` | EXAMINATION, SUPER_ADMIN (APPROVED/REJECTED/REVERSED: SUPER_ADMIN only) | REQUESTED->APPROVED/REJECTED (remarks required to reject), APPROVED->APPLIED, APPLIED->REVERSED (reason required); 409 invalid/concurrent/marks moved on |

## Examiner Remuneration (src/examinations, P5-05)

Claims are linked to a real completed duty: ACCEPTED invigilation duty with hall attendance submitted by that examiner for the slot/room, a COMPLETED evaluation batch (quantity = evaluated scripts), or a COMPLETED practical session naming the examiner. No remuneration rate/allowance exists in settings or docs, so none is hardcoded: the amount is either computed from an institution-configured `examinerRemuneration.*Paise` setting (admin-managed, no default) times the factual quantity, or a manually entered approved amount verified at approval. APPROVED means cleared for payment outside the portal; no money transfer is performed here.

| Method | Path | Roles | Purpose / key errors |
|---|---|---|---|
| GET | `/examinations/{examId}/remuneration/eligibility?dutyType=&dutyId=&facultyId=` | FACULTY (own), EXAMINATION, ACCOUNTS, SUPER_ADMIN | Completed-duty eligibility + quantity + configured rate/suggested amount; 400 missing/invalid dutyType |
| POST | `/examinations/{examId}/remuneration-claims` | FACULTY (own duty), EXAMINATION, SUPER_ADMIN | Create SUBMITTED claim (optional amountPaise manual; else configured rate required); 400 ineligible/no rate, 409 duplicate active |
| GET | `/examinations/{examId}/remuneration-claims` | FACULTY (own), EXAMINATION, ACCOUNTS, SUPER_ADMIN | List/filter by status, dutyType, faculty, search; examination-isolated |
| GET | `/examinations/{examId}/remuneration-summary` | same scoping | Totals by status/dutyType + approved total (paise); faculty sees own only |
| GET | `/examinations/{examId}/remuneration-claims/{claimId}` | same scoping | Detail incl. history; audited VIEW; 404 cross-exam |
| POST | `/examinations/{examId}/remuneration-claims/{claimId}/transition` | EXAMINATION/ACCOUNTS/SUPER_ADMIN (per-target) | SUBMITTED->UNDER_REVIEW (EXAMINATION/SUPER_ADMIN), UNDER_REVIEW->APPROVED/REJECTED (ACCOUNTS/SUPER_ADMIN, remarks required to reject), SUBMITTED->REJECTED, APPROVED->REVERSED (SUPER_ADMIN only, reason required); 409 invalid/concurrent |
