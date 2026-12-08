# Ashoka CMS — End-to-End Connected Workflow Audit Report

## 1. Title and Audit Metadata

| Field | Value |
|---|---|
| **Project Name** | Ashoka College Management System (`Ashoka CMS`) |
| **Audit Date** | 2026-12-08 |
| **Repository Root** | `c:\Users\win10\Desktop\Manu\Ashoka` |
| **Git Branch / HEAD Commit** | `main` @ `0197bbf` (`feat: Consolidate user roles and update backend APIs`) |
| **Pre-Audit Working Tree** | Clean (`git status --short` returned empty before report creation) |
| **Auditor Scope** | 5 active roles (`SUPER_ADMIN`, `EXAMINATION`, `ACCOUNTS`, `FACULTY`, `STUDENT`), 5 Next.js dashboards, 23 NestJS controller files (387 routes), 135 Prisma/PostgreSQL tables, File Storage, Notifications, Security, Automated Tests, and Workflows 1–10 end-to-end |
| **Audit-Only Confirmation** | **Strict read-only audit.** Zero application files, schemas, migrations, seeds, configs, packages, or tests were modified. Zero write operations, payment triggers, notifications, uploads, or migrations were executed against PostgreSQL/Supabase. Only `docs/ASHOKA_CONNECTED_WORKFLOW_AUDIT.md` was created. |

---

## 2. Executive Summary

- **Overall System Status:** **PARTIAL / INCOMPLETE (with Critical Integration & Workflow Break Points)**
- **Workflow Status Summary (10 Workflows):**
  - **PASS – VERIFIED:** `0 / 10`
  - **PARTIAL – INCOMPLETE:** `6 / 10` (Workflows 1, 2, 5, 8, 9, 10)
  - **BROKEN – IMPLEMENTED BUT NOT WORKING:** `4 / 10` (Workflows 3, 4, 6, 7)
  - **NOT IMPLEMENTED:** `0 / 10` at full-workflow level *(multiple required sub-features are `NOT IMPLEMENTED`)*
  - **BLOCKED – NOT VERIFIED:** `0 / 10` at static code level; **live runtime mutations** (live Razorpay checkout/webhook settlement, Supabase Storage signed URL HTTP fetch, email/SMS/push delivery, live multi-user concurrent transactions) are **BLOCKED – NOT VERIFIED** by strict read-only audit constraints.

- **Most Critical Broken Connections & Architectural Defects:**
  1. **Dual-Persistence Split-Brain (`CmsContext` / `portal_workspace_states` vs Normalized Tables):** While `admin`, `examination`, `accounts`, and `student` dashboards primarily call normalized REST APIs, **`frontend/src/app/faculty/page.tsx` still runs several core workflows on `CmsContext` (`state.students`, `state.facultyAllocations`, `state.classTimetableVersions`, `state.assignments`, `state.assignmentSubmissions`, `state.documentSubmissions`)** synced via `PUT/GET /api/v1/portal/state`. Normalized PostgreSQL mutations from Student and Admin dashboards (e.g., new students, assignment uploads, document submissions) never appear in Faculty queues, and `GET /portal/state` leaks unmasked student directory identifiers to Students and full workspace state to unscoped Faculty.
  2. **API-to-UI Contract Mismatches Breaking Live Student Views:**
     - **Attendance (`Workflow 3`):** `GET /api/v1/students/me/attendance` returns `{ thresholdPct, subjects: [{ subject, ... }] }`, whereas `frontend/src/app/student/page.tsx` and `StudentAttendanceSummaryApi` read `attendance?.minRequiredPct` and `attendance?.subjectBreakdown` (`undefined` at runtime).
     - **Exam Seating (`Workflow 6`):** `frontend/src/app/student/page.tsx:1361` reads `slot.seatingAllocations[0].seatLabel` instead of Prisma's `seatNumber`, rendering `Seat undefined`.
     - **Admin Document Submissions (`Workflow 9`):** `frontend/src/app/admin/page.tsx:1056` maps `ds.documentRequestId` (`undefined`) instead of `StudentDocumentSubmission.requestId`.
  3. **Disconnected Internal Assessment & Competing External Marks Pipelines (`Workflow 7`):** `AssessmentManagement.tsx` and `MarksEntryGradebook.tsx` save marks into `AssessmentsModule` (`assessments` / `assessment_marks`), whereas `ResultsController.upsertComputedMarkRecord` only reads `InternalAssessmentResult` (populated by `AssignmentsModule`). Simultaneously, two competing faculty external-marks endpoints (`POST /examinations/:id/faculty-marks` vs `PUT /examinations/:id/faculty-marks`) check different authorization tables (`FacultyAllocation` vs `ExamFacultyAuthorization`) and leave `internalMarks`, `externalMarks`, and `gradePoints` null in the `PUT` path. Malpractice grade `'MP'` is mistakenly counted as `PASSED` in fallback SGPA logic and `GET /results/faculty`.
  4. **Fee Payment / Reconciliation / Eligibility Desync (`Workflows 4 & 5`):** Live Razorpay Checkout JS is `NOT IMPLEMENTED` (`student/page.tsx:480-484` hard-fails when `mode !== 'dummy'`); `verifyRazorpayPayment` falls back to hardcoded `DUMMY_RZP_SECRET` if `RAZORPAY_KEY_SECRET` is unset; `POST /fees/reconciliation/:txId/resolve` permits Accounts to reconcile `FAILED`/`INITIATED` transactions with zero gateway proof; settling fees or condonation fees **never recalculates `EligibilityRecord`** (condonation settlement even relies on the stale `elig.feeCleared` snapshot); and `register()` scopes `EXAMINATION_FEE` by `semesterId` rather than `examId`, allowing Regular exam fee clearance to bypass Supplementary exam fees.
  5. **Local Private File Storage Dead-End (`Workflows 4, 5, 7, 8, 9`):** When Supabase credentials are missing or offline, `StorageService.getSignedUrl()` returns `local-private://...` or `private-ref://...` URIs, and `StorageService.getLocalObject()` is never wired to any HTTP controller route—making receipt, hall ticket, marks memo, assignment, and certificate downloads unfetchable in local mode.
  6. **Missing Password Persistence in Global Shell Reset (`Auth`):** `DashboardShell.tsx:516` calls `CmsContext.changePassword()` (which checks stripped snapshot passwords and never calls `POST /auth/change-password`), silently failing to update `User.passwordHash` in PostgreSQL.

- **Are the Five Dashboards Genuinely Integrated?**
  **Partially.** Core entities in PostgreSQL, role consolidation (`USER_ROLE` 5 roles), authentication/JWT/refresh rotation, versioned Academic Calendar + Exam Planning + Controller Approval + Result Publishing, and Razorpay webhook HMAC verification are genuinely normalized in NestJS + Prisma + PostgreSQL. However, true end-to-end integration is undermined because Faculty UI modules remain tied to legacy `CmsContext` snapshots, several cross-module state transitions (attendance -> eligibility, payment -> eligibility, correction -> memo PDF re-render, assessment -> IA result) are missing event/service hooks, and key Student/Admin views suffer DTO field mismatches.

---

## 3. Project Architecture Observed

### 3.1 Tech Stack & Directory Layout
- **Frontend:** Next.js `16.x` (React `19`, App Router `'use client'` pages) under `frontend/src/`:
  - Routes (`frontend/src/app/`): `/` (`page.tsx` Login), `/admin`, `/examination`, `/accounts`, `/faculty`, `/student`
  - Shared Layout & Context: `components/layout/DashboardShell.tsx`, `context/CmsContext.tsx` (2,486 lines), `lib/apiClient.ts` (3,197 lines), `lib/cmsUtils.ts`, `types/cms.ts`, `data/seed.ts` (1,331 lines)
  - Modular UI Panels: `components/admin/`, `components/calendar/`, `components/exam/`, `components/faculty/`, `components/ui/`
- **Backend:** NestJS (`TypeScript`) modular monolith under `backend/src/`:
  - Bootstrap (`backend/src/main.ts`): Global prefix `/api/v1`, `rawBody: true` (for Razorpay HMAC), JSON body limit `10mb`, `cookieParser()`, CORS (`CORS_ORIGIN` + localhost/127.0.0.1 regex), global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`, Swagger at `/api/docs`.
  - Global Guards & Filters (`backend/src/app.module.ts:62-66`): `JwtAuthGuard` (override via `@Public()`), `RolesGuard` (checks `@Roles()` & `@Permissions()`), `GlobalExceptionFilter`.
  - 23 Controller Modules (`387` registered HTTP route handlers across domain modules).
- **Database:** PostgreSQL hosted on Supabase (`aws-1-ap-northeast-1.pooler.supabase.com:5432`, verified reachable on `5432` and `6543`), accessed via **Prisma Client** (`backend/prisma/schema.prisma`, `135` models mapping 1:1 to `135` live tables in schema `public`). Note: `_prisma_migrations` table does not exist in `public`, indicating schema deployment was performed via `supabase_migration.sql` / `prisma db push` rather than `prisma migrate deploy`.

### 3.2 Authentication & Authorization Architecture
- **JWT & Refresh Token Cookies (`backend/src/auth/auth.controller.ts`, `auth.service.ts`, `jwt.strategy.ts`):**
  - `POST /api/v1/auth/login` verifies bcrypt hash against `User.passwordHash`, enforces active status and in-memory IP/email brute-force lock (`5` failed attempts / `15` min window), issues HTTP-only cookies `access_token` (`1d`) and rotated `refresh_token` (`7d`, SHA-256 hashed in `RefreshToken` table), and returns `{ accessToken, refreshToken, user }`.
  - `JwtStrategy.validate` loads fresh `User`, `student.id`, `faculty.{id, isDepartmentHead, departmentId}` on every request and rejects `active === false`.
  - **Fallback Risk:** `backend/src/auth/auth.constants.ts:1-9` uses hardcoded `DEV_JWT_SECRET` outside `NODE_ENV=production`. `backend/src/common/crypto.util.ts:3-6` falls back to `DEFAULT_HEX_KEY = '0123456789abcdef...'` silently in ALL environments when `FIELD_ENCRYPTION_KEY` is unset.

### 3.3 Persistence, Storage, Notifications & Legacy State
- **Hybrid Persistence:**
  - Normalized domain APIs write directly to PostgreSQL tables (`Student`, `Examination`, `MarksRecord`, `StudentFeeRecord`, `academic_calendars`, `examination_timetable_versions`, etc.).
  - Simultaneously, `CmsContext` (`frontend/src/context/CmsContext.tsx:281-507`) caches `INITIAL_CMS_STATE` in `localStorage` (`ashoka_cms_state_v1`), polls `GET /api/v1/portal/state` every 12 seconds and on window focus, and debounces `updateState()` writes to `PUT /api/v1/portal/state` (`portal_workspace_states`, currently at `version: 13`, `22,478` bytes in DB).
- **File Storage (`backend/src/common/storage.module.ts`):**
  - Uses `@supabase/supabase-js` private bucket (`SUPABASE_STORAGE_BUCKET`, default `ashoka-private-docs`) with 300s `createSignedUrl`.
  - Falls back to in-memory `Map<string, Buffer>` (`localObjects`) when Supabase URL/key are absent, returning `local-private://...` without any HTTP download proxy.
- **Notifications (`backend/src/notifications/notifications.module.ts`):**
  - Persists `Notification`, `NotificationDelivery`, and per-user `NotificationReadState`. `IN_APP` marks `Delivered`; `EMAIL`, `SMS`, and `PUSH` record `Skipped` because no external providers are integrated.

---

## 4. Dashboard and Module Inventory

### 4.1 Frontend Dashboards & Tabs Found

| Dashboard (`Role`) | Route & File | Tabs / Modules Observed (`navItems`) | Persistence Mode Observed |
|---|---|---|---|
| **Super Admin** (`SUPER_ADMIN`) | `/admin` (`frontend/src/app/admin/page.tsx`) | `overview`, `students`, `faculty`, `departments`, `academic`, `calendar`, `timetables`, `assignments`, `allocations`, `attendance`, `requests`, `fees`, `results`, `reports`, `users`, `settings` | Mostly normalized backend APIs (`admin`, `students`, `faculty`, `academic-calendars`, `timetables`, `curriculum`, `results`, `reports`); uses `CmsContext` partially for notifications/toast/user session and syncs bulk calendar/fee snapshots |
| **Examination** (`EXAMINATION`) | `/examination` (`frontend/src/app/examination/page.tsx`) | `overview`, `planning`, `timetable_versions`, `config`, `notifications`, `registrations`, `eligibility`, `halltickets`, `timetable`, `elective_changes`, `seating`, `examday`, `internal`, `marks`, `results`, `revaluation`, `supplementary`, `archives`, `facultyops`, `reports` | Mostly normalized backend APIs (`examinations`, `exam-planning`, `results`, `curriculum`, `invigilation`, `evaluation`); legacy `NotificationTimeline` & `Passed Out/Active` supplementary student lists still mix `CmsContext`/student list calls |
| **Accounts** (`ACCOUNTS`) | `/accounts` (`frontend/src/app/accounts/page.tsx`) | `overview`, `calendar`, `feeconfig`, `studentfees`, `collection`, `transactions`, `reconciliation`, `receipts`, `reports`, `audit` | Normalized backend APIs (`fees`, `admin/audit-logs`, `reports/fee-collections`, `academic-calendars/published`); zero direct `CmsContext` state dependency for ledger data |
| **Faculty** (`FACULTY`) | `/faculty` (`frontend/src/app/faculty/page.tsx`) + `components/faculty/*` | `overview`, `schedule`, `subjects`, `attendance`, `assessments`, `marks`, `duties`, `analytics`, `notifications`, `profile` | **Heavily Split-Brain:** `Assessments`, `Marks`, `Syllabus`, `Evaluation`, `Invigilation/Seating`, `Queries`, `Analytics`, `Reports`, `Settings` subcomponents call normalized APIs; **`schedule` (teaching timetable), `subjects` roster, `attendance` sessions/roster/corrections/spreadsheet import, `assignments`, and `document requests/submissions` still read/write `CmsContext` (`state.*`)** |
| **Student** (`STUDENT`) | `/student` (`frontend/src/app/student/page.tsx`) + `components/exam/*` | `overview`, `profile`, `academic`, `timetable`, `attendance`, `exams`, `results`, `fees`, `assignments`, `documents`, `certificates`, `circulars`, `history` | Normalized backend APIs (`students/me*`, `fees/me`, `razorpay/*`, `examinations`, `hall-tickets/me`, `results/me*`, `assignments`, `requests`, `certificates/me`); broken contract fields in Attendance UI & Seating slot UI |

### 4.2 Expected Modules / Capabilities Not Found
- **Live Payment Checkout Modal UI:** Razorpay JS checkout SDK (`window.Razorpay`) missing from `student/page.tsx`.
- **QR Code Generation & Verification Scanner UI:** `HallTicket` PDF and printable template omit QR verification codes; controller verify UI lacks camera/QR scan.
- **Exam Timetable Room/Invigilator Scheduler & Lab Practical Exam Splitting:** `ExaminationTimetableSession` lacks `roomId`, `facultyId`, `sessionType`, and `periodNumbers`.
- **Supplementary Backlog Auto-Discovery Engine & Attempt Cap Rules:** No query deriving backlog subjects from published failed `MarksRecord` rows; no configurable max-attempt policy.
- **Certificate Revocation / Replacement Lifecycle:** No backend status/revoke endpoint or UI on `Certificate`.
- **Faculty Hydration of Assignments & Document Submissions:** Missing API hydration into `faculty/page.tsx` assignment & document tabs.
- **Automated Frontend Tests:** Zero `.spec.*` / `.test.*` files exist in `frontend/`.

---

## 5. Role and Permission Audit

### 5.1 Five-Role Structure Verification
- **Prisma `UserRole` enum (`backend/prisma/schema.prisma:10-16`):** `STUDENT`, `FACULTY`, `EXAMINATION`, `ACCOUNTS`, `SUPER_ADMIN`.
- **Live PostgreSQL `UserRole` enum & `User` table (verified read-only):** Exactly 5 enum values exist; 18 active users exist (`SUPER_ADMIN`: 2, `EXAMINATION`: 1, `ACCOUNTS`: 1, `FACULTY`: 5, `STUDENT`: 9). Zero `COLLEGE_ADMIN` or `EXAM_ADMIN` rows exist in `User`, `Notification.targetRoles`, or `AuditLog` (`legacy_audit_roles = 0`).
- **Role Migration History (`backend/prisma/migrations/20261207163000_consolidate_five_roles/migration.sql`):** Legacy `COLLEGE_ADMIN` / `EXAM_ADMIN` strings exist only in historical SQL migrations (`20261203125000` and `20261207163000`), not in active application TS/TSX code.
- **Historical Data Risk:** While `AuditLog` currently has 0 legacy role strings (`role` column in schema is `String`), migrating `COLLEGE_ADMIN`/`EXAM_ADMIN` users in-place into `SUPER_ADMIN` means historical differentiation between former Exam Admins and College Admins in `User` records is merged (`createdAt` / IDs preserved).

### 5.2 Role-to-Module & Guard Consistency Matrix

| Capability | Expected Owner(s) | Backend `@Roles` / Check | Frontend Route / UI | Consistency & Gaps |
|---|---|---|---|---|
| Institutional User, Dept, Course, Roll Config, Settings | `SUPER_ADMIN` | `@Roles(SUPER_ADMIN)` (`admin.module.ts`, `academics.module.ts`, `students.module.ts`) | `/admin` | **CONSISTENT** (except `PortalSyncService.syncPortalState` only trusts `isAdmin` for ref/user creation) |
| Academic Calendar Draft / Publish / Revise | `SUPER_ADMIN` | `@Roles(SUPER_ADMIN)` (`academic-calendar.module.ts`) | `/admin` | **CONSISTENT** (Read-only `/published` open to all 5 roles) |
| Exam Creation & Timetable Version Draft / Submit | `EXAMINATION` (and `SUPER_ADMIN` oversight) | `@Roles(EXAMINATION, SUPER_ADMIN)` (`exam-planning.controller.ts`) | `/examination` (`ExamPlanningTimetablePanel`) | **CONSISTENT**; minor separation concern if `SUPER_ADMIN` also drafts |
| Exam Timetable Version Approval | `SUPER_ADMIN` only | `@Roles(SUPER_ADMIN)` + `submittedById !== user.id` (`exam-planning.service.ts`) | `/admin` (`AdminCalendarOversightPanel`) | **INCONSISTENT LEGACY PATH:** `POST /examinations/:id/timetable/approve` (`@Roles(EXAMINATION)`) & `/schedule/generate` bypass `SUPER_ADMIN` completely |
| Fee Structures, Assignment, Reconciliation, Refunds | `ACCOUNTS` (with `SUPER_ADMIN` adjustment/oversight) | `@Roles(ACCOUNTS, SUPER_ADMIN)` create/adjust (`fees.module.ts:104, 220`); `@Roles(ACCOUNTS)` reconcile/refund (`L567, 842`) | `/accounts` & `/admin` | **CONSISTENT** role checks; broken reconciliation validation (`L844`) |
| Payment Checkout / Verify / Webhook | `STUDENT` (checkout/verify); `@Public()` webhook | `@Roles(STUDENT)` + HMAC `@Public()` | `/student` | **CONSISTENT** roles; missing live checkout & non-prod secret fail-open |
| Attendance Record / Lock / Correction Review | `FACULTY` (mark/correct), `SUPER_ADMIN` (auto-lock/review) | `@Roles(FACULTY, SUPER_ADMIN)` (`attendance.module.ts`) | `/faculty`, `/admin` | **SCOPING GAP:** Faculty `GET /attendance/sessions`, `attendance/summary`, `students/:id/summary` lack allocation scoping |
| Internal Marks Entry & Assignment Eval | `FACULTY` | `@Roles(FACULTY)` / `@Roles(FACULTY, SUPER_ADMIN)` | `/faculty` | **SCOPING GAP:** `GET /assignments/:id`, `submissions/:studentId`, `extensions` lack `facultyId === user.facultyId` ownership check |
| External Exam Marks Entry | `FACULTY` (assigned) or `EXAMINATION` | `POST faculty-marks` checks `FacultyAllocation`; `PUT faculty-marks` checks `ExamFacultyAuthorization` | `/faculty` | **BROKEN CONSISTENCY:** Split authorization models & inconsistent routes |
| Results Submit (`verify-and-submit`) | `EXAMINATION` | `@Roles(EXAMINATION)` (`results.module.ts:480`) | `/examination` | **CONSISTENT** (except competing `AdminResultVerification` flow) |
| Results Approve & Publish | `SUPER_ADMIN` only | `@Roles(SUPER_ADMIN)` (`results.module.ts:566, 634, 675`) | `/admin` (`AdminExamStagesPanel`) | **BYPASS RISK:** `POST /examinations/:id/results/correct-published` allows `EXAMINATION` (`L851`) to alter published marks without `SUPER_ADMIN`; `POST /marks/correction-requests/:id/review` allows `EXAMINATION` (`assessments.module.ts:879`) |
| Document Requests & Submissions Review | `FACULTY`, `SUPER_ADMIN` | `GET /document-requests` has **NO `@Roles`** (`requests.module.ts:452`); `GET /student-documents` (`L531`) & `PATCH /review` (`L547`) unscoped for `FACULTY` | `/faculty`, `/admin` | **BROKEN RECORD SCOPING** |
| Certificate Issuance & Student View | `SUPER_ADMIN` issue; `STUDENT` view own | `@Roles(SUPER_ADMIN)` / `@Roles(STUDENT)` (`requests.module.ts:582-694`) | `/admin`, `/student` | **CONSISTENT** |
| Legacy Snapshot Sync (`GET/PUT /portal/state`) | All authenticated users | Any authenticated user (`PortalSyncController`, no `@Roles`, `portal-sync.module.ts:970-981`) | `CmsContext` auto-sync | **CRITICAL ISOLATION DEFECT:** `GET /portal/state` leaks all student names/rolls/emails to `STUDENT` and unscoped records to `FACULTY` |

### 5.3 Record-Level Access Defects Summary
1. `GET /api/v1/portal/state` (`backend/src/portal-sync/portal-sync.module.ts:149-171`): Returns every student's `id`, `rollNumber`, `registrationNumber`, `name`, `institutionalEmail`, `status`, and unmasked `faculty`, `examinations`, `attendanceSessions` to `STUDENT`; returns all data completely unmasked to `FACULTY`.
2. `POST /api/v1/examinations/:id/hall-tickets/:ticketId/verify` & `/revoke` (`backend/src/examinations/examinations.module.ts:2040-2064`): Update `HallTicket` solely by `{ id: ticketId }` without checking `examId`.
3. `GET /api/v1/assignments/:id`, `GET /api/v1/assignments/:id/submissions/:studentId`, `GET /api/v1/assignments/:id/extensions` (`backend/src/assignments/assignments.module.ts:490, 648, 704`): Permit any `FACULTY` user to read any other faculty member's assignment details, signed submission files, and extensions.
4. `GET /api/v1/student-documents`, `PATCH /api/v1/student-documents/:id/review` (`backend/src/requests/requests.module.ts:531, 547`): Allow any `FACULTY` user to view signed URLs for all students' document uploads and approve/reject submissions outside their batch/subject.
5. `GET /api/v1/document-requests` (`requests.module.ts:452`): Lacks `@Roles(...)` decorator and does not filter by student's `batchId`; `POST /document-requests/:id/submit` (`L458`) does not verify `batchId` or `deadline`.
6. `GET /api/v1/attendance/sessions`, `GET /api/v1/attendance/summary`, `GET /api/v1/attendance/students/:id/summary` (`attendance.module.ts:592, 618, 639`): Allow `FACULTY` to inspect attendance across unallocated subjects/batches/students.

---

## 6. Workflow-by-Workflow Audit

### Workflow 1: Student Registration to Academic Access
**Overall Status:** `PARTIAL – INCOMPLETE`

- **Step 1 – Super Admin: Student Registration (`PARTIAL – INCOMPLETE`)**
  - *Expected:* Validated single and `.xlsx`/`.csv` bulk registration creating linked `User(STUDENT)` + `Student` with duplicate handling and sensitive data protection.
  - *Actual:* Single creation (`admin/page.tsx` -> `createStudentAdminApi` -> `POST /api/v1/students` -> `StudentsController.create` -> `registerStudentTx`, `backend/src/students/students.module.ts:308-487`) validates fields, checks duplicate `User.email`, `Student.admissionNumber`, `Student.institutionalEmail`, `Student.rollNumber`, encrypts Aadhaar (`aes-256-gcm` via `crypto.util.ts`), and masks Aadhaar in responses (`GET /students/:id/emergency-contacts` gated by `@Roles(SUPER_ADMIN)` + `@Permissions('student.sensitive.read')`).
  - *Bulk Break Points:* `frontend/src/lib/cmsUtils.ts:446-547` parses `.xlsx`/`.csv` client-side (`sheet1.xml` only, ignoring `<c r="...">` cell addresses—blank cells shift columns left). `admin/page.tsx:1454-1565` strips client-failed rows before calling `POST /students/import/validate` (`students.module.ts:550`), so `StudentImportBatch.failedCount` in DB omits client failures. `validateImportBatch` (`:551-599`) fails to check duplicate `admissionNumber` or non-student `User.email`. `confirmImportBatch` (`:602-633`) runs `registerStudentTx` per row (partial batch succeeds) and never writes runtime confirmation errors to `StudentImportError`.
- **Step 2 – System: Roll Number Generation (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - *Expected:* Concurrency-safe authoritative roll number generation from configured format without duplicates or orphans.
  - *Actual:* `registerStudentTx` (`backend/src/students/students.module.ts:346-367`) reads `RollNumberConfig.nextSequence` via `findUnique` and calls `increment: 1` **without** `SELECT ... FOR UPDATE`, optimistic retry loop, or `SERIALIZABLE` isolation. Under concurrent `POST /students` requests in `READ COMMITTED`, two transactions read the same `nextSequence` and collide on `@unique rollNumber`. Fallback (`tx.student.count() + 1` when no config exists) also races.
- **Step 3 – Super Admin: Academic Enrolment (`PASS – VERIFIED` for atomic single-student / `PARTIAL – INCOMPLETE` for progression)**
  - *Expected:* Transaction-safe `User` + `Student` + `AcademicEnrolment` (max 1/student/year) + `StudentSemesterEnrolment` + `StudentSubjectEnrolment` preserving history.
  - *Actual:* Single registration wraps all inserts atomically in `$transaction` (`students.module.ts:308-487`). `AcademicEnrolment` enforces `@@unique([studentId, academicYearId])` (`schema.prisma:634`). `POST /students/:id/enrol` (`students.module.ts:735-794`) reuses `existingAnnual` on same-year semester promotion, updates `Student.semesterId`/`batchId`, creates `StudentSemesterEnrolment` + `StudentSubjectEnrolment` *(minor gap: `existingAnnual.semesterId`/`batchId` stays at initial semester value)*.
- **Step 4 – Student: Dashboard Access (`PARTIAL – INCOMPLETE` / `BROKEN` cross-student `/portal/state` leak)**
  - *Expected:* Student logs in with DB credentials, sees only own DB records, no silent demo fallback, errors surfaced cleanly.
  - *Actual:* `LoginPage` -> `loginWithBackend` (`CmsContext.tsx:564-626`) -> `POST /auth/login` authenticates against `User.passwordHash`, does **not** fall back to `CmsContext.login()` (`L509`, dead function), and student tabs use `/students/me*`.
  - *Break Points:* (1) `DashboardShell.tsx:516` calls local `changePassword()` instead of `POST /auth/change-password`. (2) `CmsContext` still polls `GET /portal/state`, where `scopeStateForViewer` (`portal-sync.module.ts:149-171`) leaves all students' `id`, `rollNumber`, `registrationNumber`, `name`, `institutionalEmail`, `status` visible to any `STUDENT`.
- **Step 5 – Faculty: Assigned Students (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - *Expected:* Faculty sees strictly assigned batch/subject students from normalized DB.
  - *Actual:* Backend endpoint `GET /faculty/subjects/:subjectId/students` (`backend/src/faculty/faculty.module.ts:103-122`) properly scopes via active `FacultyAllocation` and active `StudentSubjectEnrolment`. **HOWEVER**, `frontend/src/app/faculty/page.tsx` (`L291, 369-378, 459, 1574, 2234-2239`) **never calls `getFacultySubjectStudentsApi` or `getMyFacultyAllocationsApi`**, filtering stale `state.facultyAllocations` and `state.students` from `CmsContext` instead (and the Attendance Correction student dropdown renders *all* active students in `state.students`). Newly registered students in PostgreSQL do not appear until a snapshot sync occurs.

---

### Workflow 2: Academic Calendar to Examination Timetable
**Overall Status:** `PARTIAL – INCOMPLETE`

- **Step 1 – Super Admin: Create Academic Calendar (`PARTIAL – INCOMPLETE`)**
  - *Expected:* Scoped draft creation supporting academic year, course/branch/regulation/semester, start/end dates, Mid 1/Mid 2/Sem windows, holidays, overlap validation.
  - *Actual:* `AdminCalendarBuilderForm.tsx` -> `POST /academic-calendars` / `PUT /academic-calendars/:id/structured-draft` (`academic-calendar.module.ts:486-605, 911`) saves structured entries (`AcademicCalendar`, `AcademicCalendarApplicability`, `AcademicCalendarEvent`).
  - *Break Points:* (1) `validateChronologyAndHolidayCollisions` only runs when `strictPublish === true` (`publishCalendar`, `L1256`) and only checks `YEAR_EXAM_SCHEDULE` events (not `EXAM_WINDOW` / ad-hoc events or cross-calendar overlaps). (2) Holiday collision check at `L595` (`startsOnHoliday || endsOnHoliday || insideHoliday`) **misses an exam window spanning across a holiday** (`s.startDate < h.startDate && s.endDate > h.endDate`).
- **Step 2 – Super Admin: Publish Calendar (`PARTIAL – INCOMPLETE`)**
  - *Expected:* Only `SUPER_ADMIN` publishes; drafts hidden; snapshots & revision history preserved.
  - *Actual:* `POST /academic-calendars/:id/publish` (`@Roles(SUPER_ADMIN)`, `L1238`) stores `publishedSnapshot` and `AcademicCalendarHistory`; `reviseCalendar` (`L1362`) increments `revisionNumber`, sets `Examination.calendarRevisionFlagged = true`, and notifies `EXAMINATION`/`SUPER_ADMIN`.
  - *Break Point:* `saveStructuredDraft` (`L911`) can overwrite an already `PUBLISHED` calendar directly (`targetEventStatus = PUBLISHED`) without incrementing `revisionNumber`, running strict validation, or flagging linked examinations.
- **Step 3 – System: Notifications (`PARTIAL – INCOMPLETE`)**
  - *Expected:* Role/course/branch/semester-scoped persisted notifications with per-user read state.
  - *Actual:* `NotificationDispatchService` (`notifications.module.ts:43-260`) persists `Notification`, `NotificationDelivery`, and `NotificationReadState`. Notification targeting respects `AcademicCalendarApplicability`.
  - *Break Point:* `FacultyController.overviewSummary` (`faculty.module.ts:244-280`) ignores calendar/semester/branch scope when fetching faculty overview notices, and `DashboardShell` still merges `state.notifications`.
- **Step 4 – Examination: Review Examination Windows (`PARTIAL – INCOMPLETE`)**
  - *Expected:* Controller reads published calendars only; exams validate against approved calendar windows.
  - *Actual:* `GET /academic-calendars/published` filters `PUBLISHED`. `ExamPlanningService.createPlannedExam` (`exam-planning.service.ts:243-258`) checks `academicCalendar.status === PUBLISHED` and date bounds unless `outsideCalendarOverride && overrideJustification`.
  - *Break Points:* (1) `academicCalendarEventId` is `@IsOptional()`, and legacy `POST /examinations` (`examinations.module.ts`) does not enforce published calendar window linkage. (2) `exam-planning.service.ts:249` checks parent calendar status instead of `ev.status === PUBLISHED`.
- **Step 5 – Examination: Create Subject-Wise Timetable (`PARTIAL – INCOMPLETE`)**
  - *Expected:* Manual/auto timetable respecting holidays/windows, multi-period labs, and faculty/room/student/subject conflict detection.
  - *Actual:* `ExamPlanningTimetablePanel.tsx` -> `ExamPlanningService` (`DRAFT` `ExaminationTimetableVersion` + `ExaminationTimetableSession` storing `examinationDate`, `startTime`, `endTime`, `reportingTime`, `durationMinutes`). `validateExaminationTimetable` (`domain.util.ts:193-313`) checks subject membership, duplicate subjects, time ranges, window bounds, holidays, and same-exam student clashes.
  - *Missing / Break Points:* (1) **Practical/Lab multi-period exam sessions:** `NOT IMPLEMENTED` (`ExaminationTimetableSession` has no `sessionType` or `periodNumbers`). (2) **Conflict blind spots:** Zero faculty/invigilator conflict check, zero room conflict check (`ExaminationTimetableSession` has no `roomId`/`facultyId`), zero cross-examination student clash check. (3) `outsideCalendarOverride` skips window date validation (`domain.util.ts:251-266`).
- **Step 6 – Super Admin: Approve Timetable (`PARTIAL – INCOMPLETE`)**
  - *Expected:* `SUPER_ADMIN` approves/rejects with remarks; separation of duties; approval distinct from publishing.
  - *Actual:* Versioned flow `POST /exam-planning/timetable-versions/:versionId/review` (`@Roles(SUPER_ADMIN)`, `submittedById !== user.id`, stores `ExaminationTimetableApproval`, distinct from `PUBLISHED`) works (`AdminCalendarOversightPanel.tsx:279`).
  - *Bypass Defect:* Legacy endpoints `POST /examinations/:id/timetable/generate`, `POST /examinations/:id/timetable/approve` (`@Roles(EXAMINATION)`, `examinations.module.ts:1038`), and `POST /examinations/:id/schedule/generate` (`L1401`) still mark `ExamTimetableSlot` `approved: true, published: true` **without Super Admin approval**, and `examination/page.tsx:972-996, 2203` still invokes them!
- **Step 7 – Examination: Publish Approved Timetable (`PASS – VERIFIED` on versioned flow)**
  - `POST /exam-planning/timetable-versions/:versionId/publish` enforces `status === APPROVED`, validates timetable again, persists `PUBLISHED`, and archives prior published versions.
- **Step 8 – Student and Faculty: View Schedules (`PARTIAL – INCOMPLETE`)**
  - *Actual:* `PublishedScheduleAndCalendarPanel.tsx` (`GET /student/examination-schedule`, `GET /faculty/examination-schedule`) shows only `PUBLISHED` versions.
  - *Break Points:* `GET /students/me/timetable` & `/exam-schedule/me` read `ExamTimetableSlot` instead of `ExaminationTimetableVersion` (two disconnected timetable tables!). In `faculty/page.tsx:1286-1291`, `tab === 'schedule'` (Teaching Timetable) renders `CmsContext` `state.classTimetableVersions`/`state.classTimetableEntries` instead of calling `GET /faculty/me/timetable`.

---

### Workflow 3: Attendance to Examination Eligibility
**Overall Status:** `BROKEN – IMPLEMENTED BUT NOT WORKING`

- **Step 1 – Faculty: Record Attendance (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - *Expected:* Faculty selects allocated batch/subject enrolled students from DB, enters or imports CSV/XLSX before lock.
  - *Actual:* Backend `POST /attendance/sessions` (`attendance.module.ts:269`) verifies `FacultyAllocation`, and `PUT /records` / `PATCH /records/:recordId` check `session.facultyId === user.facultyId`.
  - *Break Points:* (1) `faculty/page.tsx:291, 369-378, 1935-1955` reads allocations & students from `CmsContext` instead of `/faculty/me/allocations` & `/faculty/subjects/:subjectId/students`, and `handleUploadSpreadsheetFile` (`:588-654`) parses spreadsheets locally in JS bypassing `POST /attendance/import/validate` & `/confirm`. (2) Backend `createSession` (`:362`) does not validate submitted `studentId`s against active subject/batch enrolment.
- **Step 2 – System: Save Subject-Wise Attendance (`PARTIAL – INCOMPLETE`)**
  - *Actual:* Persists `AttendanceSession` + `AttendanceRecord`, enforces `SessionStatus.LOCKED` and `correctionWindowHours` on `editRecordBeforeLock`, and populates `AttendanceRecordHistory` & `AttendanceAuditLog`.
  - *Break Points:* (1) `@@unique([subjectId, batchId, date, period])` only throws `ConflictException` in `createSession` if existing session is `LOCKED`—existing `DRAFT`/`SUBMITTED` duplicate sessions are silently overwritten without window checks (`attendance.module.ts:281-345`). (2) `updateSession` (`L433-486`) fails to write `AttendanceSessionHistory`.
- **Step 3 – Student: View Attendance (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - *Expected:* Student views accurate DB subject-wise attendance and weighted overall percentage (`sum(attended) / sum(conducted) * 100`).
  - *Actual:* Backend `buildStudentSummary` (`attendance.module.ts:163-211`) correctly computes weighted overall percentage (`WEIGHTED` default via `computeWeightedOverallAttendance`), returning `{ studentId, thresholdPct, overallCalculationMethod, practicalCountingMode, overall, overallShortage, subjects: [{ subject, conducted, attended, absent, percentage, shortage }] }`.
  - *CRITICAL BREAK POINT:* `StudentAttendanceSummaryApi` (`frontend/src/lib/apiClient.ts:1436-1466`) and `frontend/src/app/student/page.tsx:322, 784-809, 1378-1409` read **`attendance?.minRequiredPct`** and **`attendance?.subjectBreakdown`** (`sub.subjectId`, `sub.subjectCode`, `sub.subjectName`, `sub.meetsRequirement`). **All of these properties are `undefined` at runtime**, leaving the Student attendance breakdown table empty ("No attendance records yet") even when backend records exist!
- **Step 4 – Examination: Check Attendance Threshold (`PARTIAL – INCOMPLETE`)**
  - *Actual:* `AdminController.updateSetting` (`admin.module.ts:143-164`) syncs `attendance.minAttendancePct` -> active `AttendanceRule.minimumAttendancePercentage` (default `75%`); exact `75.0 >= 75` is `ELIGIBLE`.
  - *Break Points:* (1) `examinations.module.ts:455, 601, 820` queries `attendanceRule.findFirst({ where: { isActive: true } })` without `orderBy: { updatedAt: 'desc' }`; `PUT /attendance/rules/:id` (`attendance.module.ts:235`) does not sync back to `InstitutionSetting`. (2) **Zero-session = Eligible bug:** `computeAttendancePct(0, 0)` returns `100` (`domain.util.ts:8`), so subjects with `0` conducted classes pass eligibility as `100% >= 75%` across `precheck`, `register()`, and `evaluateExamInternal`. (3) Inconsistent scope: `precheck` checks overall % as well as subject %, while `register()` and `evaluateExamInternal` check per-subject only.
- **Step 5 – System: Identify Eligibility and Shortage (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - *Break Point:* Attendance submissions, `PUT` edits, and approved `POST /attendance/corrections/:id/review` **NEVER trigger recalculation of `EligibilityRecord`** (`examinations.module.ts`). `EligibilityRecord` remains stale until Examination Controller manually runs `POST /examinations/:id/eligibility/check` or hall ticket generation (contradicting `admin/page.tsx:1739` toast `"Student & Eligibility views updated"`).
- **Step 6 – Examination: Review Final Eligibility (`PASS – VERIFIED`)**
  - Controller reviews `EligibilityRecord` and approves/rejects condonation (`CondonationService`, `examinations.module.ts`); students cannot modify eligibility directly (`@Roles(EXAMINATION, SUPER_ADMIN)`).

---

### Workflow 4: Fee Payment to Examination Eligibility
**Overall Status:** `BROKEN – IMPLEMENTED BUT NOT WORKING`

- **Step 1 – Accounts: Assign Examination Fees (`PARTIAL – INCOMPLETE`)**
  - `accounts/page.tsx` -> `POST /fees/structures` (`@Roles(ACCOUNTS, SUPER_ADMIN)`, `fees.module.ts:104`) and `POST /fees/structures/:id/assign` (`L187`) persist `FeeStructure` and `StudentFeeRecord` (`student-fees/:id/adjust` handles concessions).
  - *Break Point:* `createStructure` with `autoAssign: true` (`L132-151`) uses `createMany` with no duplicate check, and `StudentFeeRecord` lacks `@@unique([studentId, feeStructureId])`.
- **Step 2 – Student: View and Pay Applicable Fees (`PARTIAL – INCOMPLETE`)**
  - `GET /fees/me` (`@Roles(STUDENT)`) returns student-owned dues (`StudentFeeRecord`). `POST /fees/razorpay/order` (`fees.module.ts:345`) validates `fee.studentId === user.studentId` and `outstandingPaise > 0`.
  - *Break Point:* `createRazorpayOrder` skips `idempotencyKey` lookup before inserting `PaymentTransaction` (duplicate `idempotencyKey` triggers DB unique P2002 error).
- **Step 3 – Payment Gateway: Process Payment (`BROKEN – IMPLEMENTED BUT NOT WORKING` in Live Mode / `PASS` in Non-Prod Sandbox QR)**
  - Sandbox dummy QR scan (`POST /fees/razorpay/scan`, blocked in `NODE_ENV=production`) works end-to-end when Razorpay keys are absent.
  - **CRITICAL BREAK POINT:** Live Razorpay Checkout JS is **`NOT IMPLEMENTED`** in `frontend/src/app/student/page.tsx:480-484` — when `rzpOrder.mode !== 'dummy'`, it immediately sets `rzpStage('failed')` with an error message.
- **Step 4 – Backend: Verify Payment (`PARTIAL – INCOMPLETE` — Fail-Open Non-Prod Secret & Refund Gaps)**
  - `POST /fees/razorpay/webhook` (`@Public()`, `fees.module.ts:651`) uses `rawBody` (`main.ts:24`), fails closed on missing `RAZORPAY_WEBHOOK_SECRET` (`ServiceUnavailableException`), uses `timingSafeEqual`, checks ownership and amount mismatches (`RECONCILIATION_REQUIRED`), and is replay-idempotent.
  - *Break Points:* (1) `verifyRazorpayPayment` (`fees.module.ts:320-336, 478`) uses `this.razorpaySecret()` which **falls back to hardcoded `DUMMY_RZP_SECRET`** when `RAZORPAY_KEY_SECRET` is unset (does not fail closed!). (2) `refund.processed` webhook (`L731-750`) sets `PaymentOrder.status = 'Refunded'` without reversing `StudentFeeRecord` balances. (3) Manual refund (`L567-641`) reverses `StudentFeeRecord` cleanly but does not revert `ExamRegistration.feePaid`, `EligibilityRecord.feeCleared`, or `RevaluationRequest.feePaid`, and sets `Refunded` even on partial refunds.
- **Step 5 – Accounts: Update Verified Financial Record & Receipt (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - `settleSuccessfulPayment` (`fees.module.ts:907-988`) updates `StudentFeeRecord` to `PAID` and creates `Receipt` (`buildPdfDocument` -> `StorageService.putObject`).
  - *Break Points:* (1) **Unsafe Reconciliation (`L842-890`):** `POST /fees/reconciliation/:txId/resolve` does **not** check `txRecord.status`; Accounts can mark `FAILED` or `INITIATED` transactions as `RECONCILED` with no gateway verification and immediately settle fee balances, leaves `PaymentOrder.status` stale, and permits flipping a `SUCCESSFUL` tx to `FAILED` without reversing `StudentFeeRecord`. (2) **Unfetchable Local Receipts:** Without active Supabase storage config, `getSignedUrl` returns `local-private://...` with no HTTP download route.
- **Steps 6–7 – Examination: Receive Financial Clearance & Recheck Eligibility (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - *Break Points:* (1) **Stale `EligibilityRecord` on Fee Settlement (`fees.module.ts:927-951`):** Settling `EXAMINATION_FEE` updates `ExamRegistration` to `CONFIRMED` (`feePaid: true`) *(matching by `feeName` or `semesterId`)*, **but NEVER updates or recalculates `EligibilityRecord`** (`feeCleared`, `outstandingFeePaise`, `status`). (2) **Stale Snapshot on Condonation Payment (`fees.module.ts:954-971`):** Condonation payment reads stored `elig.feeCleared` instead of querying live `StudentFeeRecord` sums, leaving students who paid other fees afterwards stuck in `ATTENDANCE_AND_FEE_BLOCK`. (3) Approving `FeeExtensionRequest` (`requests.module.ts:779`) keeps `feePaid: false`, **but `examinations.module.ts:593` never verifies `extendedDeadline >= todayIst`**. *(Live webhook/checkout runtime test: `BLOCKED – NOT VERIFIED`)*

---

### Workflow 5: Examination Registration to Hall Ticket
**Overall Status:** `PARTIAL – INCOMPLETE`

- **Step 1 – Examination: Open Registration (`PASS – VERIFIED`)**
  - `Examination.status === REGISTRATION_OPEN` and `regStart..regEnd` validated against `Asia/Kolkata` IST date (`examinations.module.ts:538-546`); managed by `@Roles(EXAMINATION, SUPER_ADMIN)`.
- **Step 2 – Student: Register for Eligible Subjects (`PARTIAL – INCOMPLETE`)**
  - `student/page.tsx` -> `POST /examinations/:id/register` (`@Roles(STUDENT)`), `@@unique([examId, studentId])` prevents duplicates; ownership from JWT `user.studentId`.
  - *Break Points:* (1) Active `subjectEnrolments` check (`examinations.module.ts:577`) runs for `REGULAR` only—skipped for `INTERNAL`. (2) `student/page.tsx:1504` passes `defaultSubIds` instead of selected subjects on "Register & Pay Fee".
- **Steps 3–5 – System: Enrolment, Attendance & Fee Clearance (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - *Break Points:* (1) Attendance checks diverge across `precheck` (uses `practicalMode`, `roundingMethod`, overall %), `register()` (drops `practicalMode`/`roundingMethod`/overall/`AttendanceAdjustment`), and `evaluateExamInternal` (includes `AttendanceAdjustment`). (2) `0` conducted attendance sessions marks student `100%` `ELIGIBLE`. (3) `register()` checks `StudentFeeRecord` by `{ category: EXAMINATION_FEE, semesterId }` instead of `examId`, causing cross-exam fee collision.
- **Step 6 – Examination: Finalize Eligibility (`PARTIAL – INCOMPLETE`)**
  - `POST /examinations/:id/eligibility/check` and `close-and-verify` finalize `EligibilityRecord` with audit trail (`@Roles(EXAMINATION, SUPER_ADMIN)`). Condonation overrides require Controller approval + paid condonation fee.
- **Step 7 – Examination: Generate and Publish Hall Tickets (`PARTIAL – INCOMPLETE`)**
  - `POST /examinations/:id/hall-tickets/generate` (`examinations.module.ts:1719-1990`) re-evaluates eligibility, honors `BLOCK_ALL` vs `PARTIAL_ELIGIBLE_SUBJECTS`, renders PDF via `buildPdfDocument`, stores in `StorageService`, and creates `HallTicket` + `HallTicketBatch`. `publishHallTickets` (`L1992`) flips status to `Published`.
  - *Break Points:* (1) **QR Code `NOT IMPLEMENTED`** in `HallTicket` schema & PDF output (`PrintableDocs.tsx` `HallTicketView` unused). (2) `generateHallTickets` with `registerIfMissing` bypasses reg window/attendance and forces `feePaid: true`. (3) Existing non-revoked tickets are skipped (`L1841`), leaving stale PDFs if slots/seating change. (4) `verifyHallTicket` (`L2040`) and `revokeHallTicket` (`L2059`) query `where: { id: ticketId }` without `examId` (cross-exam IDOR). (5) `publishHallTickets` does not verify seating approval or `hallTicketReleaseDate`.
- **Step 8 – Student: Download Hall Ticket (`PARTIAL – INCOMPLETE`)**
  - `GET /hall-tickets/me` (`examinations.module.ts:2090-2103`) returns real DB exam IDs & tickets strictly where `studentId === user.studentId && status === 'Published'`. Breaks when `StorageService` returns `local-private://` instead of HTTP stream or Supabase signed URL.

---

### Workflow 6: Seating Arrangement
**Overall Status:** `BROKEN – IMPLEMENTED BUT NOT WORKING`

- **Steps 1–2 – Select Eligible Students & Configure Shifts/Rooms (`PARTIAL – INCOMPLETE`)**
  - `admin/page.tsx:3197-3325` manages `ExamRoom` (`capacity > 0`, `rowsCount`, `columnsCount`, `unavailableSeats`); `TechSpecV2Panels.tsx:157` configures `ExaminationShiftConfiguration`; eligible registrations drive selection.
  - *Break Point:* `validateExamSeating` (`examinations.module.ts:1368-1371`) does not cap capacity at `rowsCount * columnsCount` or adjust for `ALTERNATE` 2x spacing; `generateDraftSchedule` (`L1443`) ignores `unavailableSeats`.
- **Steps 3–4 – Generate & Validate Capacity / Adjacency Rules (`PARTIAL – INCOMPLETE`)**
  - `POST /examinations/:id/seating/generate` (`L1139`) -> `allocateNonAdjacentSeating` (`domain.util.ts:828`) creates versioned `SeatingPlan` + `SeatingAllocation` + `SeatingGenerationLog`.
  - *Adjacency Clarified:* Only `HORIZONTAL` (same room/row, `col ± 1`) and `CHECKERBOARD_2D` (same room horizontal `col ± 1` + vertical `row ± 1`) are implemented (`validateHorizontalSeatAdjacency`, `domain.util.ts:772`). **Diagonal adjacency (`row ± 1 && col ± 1`) is `NOT IMPLEMENTED`.** `INTERLEAVED` policy ignores `branchId` (interleaves only by subject). Previous `PUBLISHED` `SeatingPlan` versions are not marked `ARCHIVED`.
- **Step 5 – Review, Manual Reassignment & Re-Generation (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - *Break Points:* (1) **`generateSeating` (`L1231`), `generateDraftSchedule` (`L1460`), and `generateTimetable` (`L992`) unconditionally execute `seatingAllocation.deleteMany({ where: { examId } })`, silently destroying approved/manual seat assignments!** (2) `reassignSeat` (`L1258-1321`) checks seat conflict **only within `existing.slotId`** (`L1271`), allowing cross-subject double-booking of the exact same physical seat in the same `(date, shift, room)`; skips `rowsCount`/`columnsCount` grid bounds check; and leaves `approved: true` intact despite UI warning. (3) Single-slot `generateSeating(slotId)` omits other slots in the same shift.
- **Step 6 – Publish Seating Plans (`PASS – VERIFIED` basic / `PARTIAL` gating)**
  - `POST /examinations/:id/seating/approve` (`@Roles(EXAMINATION)`, `L1383`) sets `SeatingPlan` `PUBLISHED` and `SeatingAllocation.approved = true` after validation. *(Does not require `SUPER_ADMIN` approval separately on `SeatingPlan`.)*
- **Step 7 – Student: View Assigned Room & Seat (`BROKEN – IMPLEMENTED BUT NOT WORKING` in `student/page.tsx`)**
  - Backend `GET /student/seating/me` (`L2015`) & `GET /exam-schedule/me` (`L2107`) properly filter `approved: true`. `StudentExamLifecyclePanel.tsx:200` (`getMyExamSeatingApi`) renders `s.seatNumber`.
  - **CRITICAL BREAK POINT:** `frontend/src/lib/apiClient.ts:1713` types `seatLabel: string` instead of `seatNumber`, and `frontend/src/app/student/page.tsx:1361` displays `Seat ${slot.seatingAllocations[0].seatLabel}` -> **`Seat undefined`**!

---

### Workflow 7: Internal Marks to Published Results
**Overall Status:** `BROKEN – IMPLEMENTED BUT NOT WORKING`

- **Steps 1–2 – Faculty: Internal Assessments & Finalization (`PARTIAL – INCOMPLETE`)**
  - `AssignmentsModule` (`InternalAssessmentComponent`, `InternalAssessmentEntry`, `InternalAssessmentResult`, `InternalAssessmentHistory`) syncs finalized & published assignment evaluations.
  - **Simultaneous Silo:** `AssessmentsModule` (`AssessmentManagement.tsx` & `MarksEntryGradebook.tsx` -> `Assessment` / `AssessmentMark`) manages Unit Tests/Mid Exams/Labs/Projects with draft->submit/lock and `MarksCorrectionRequest`, persisted in `assessments` & `assessment_marks`.
- **Step 3 – System: Transfer Finalized Internal Marks to Examination (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - **CRITICAL BREAK POINT:** **`AssessmentsModule` NEVER transfers or syncs marks to `InternalAssessmentEntry` / `InternalAssessmentResult`.** Yet `ResultsController.upsertComputedMarkRecord` (`backend/src/results/results.module.ts:200-203`) reads **only** `prisma.internalAssessmentResult.findFirst({ where: { studentId, subjectId }, orderBy: { calculatedAt: 'desc' } })` (and does not filter by `semesterId: exam.semesterId`!). Additionally, `importAssignmentMarks` allows duplicate `sourceAssignmentId: null` entries in Postgres.
- **Step 4 – Examination: Verify Internal & External Marks (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - **CRITICAL BREAK POINT (Competing External Marks Paths):**
    1. `POST /examinations/:id/faculty-marks` (`results.module.ts:322`, `FacultyExternalMarksPanel.tsx`) checks **`FacultyAllocation`** and runs `upsertComputedMarkRecord` (IA + External weighting).
    2. `PUT /examinations/:id/faculty-marks` (`saveFacultyExamMarks`, `results.module.ts:1488-1565`, `MarksEntryGradebook.tsx` / `ExamFacultyBridge.tsx`) checks **`ExamFacultyAuthorization`**, validates against full `sub.maxMarks` (`100`) instead of `externalMaxMarks`, **skips IA+External combination completely**, and leaves `internalMarks`, `externalMarks`, and `gradePoints` `null`!
    3. `POST /examinations/:id/marks/import` (`results.module.ts:399`, `examination/page.tsx`) imports total `marksObtained` directly without external/IA merge or `AB`/`MP`/`WH` cases.
- **Step 5 – Calculate Total, Grades & SGPA (`BROKEN – IMPLEMENTED BUT NOT WORKING` for Malpractice `'MP'`)**
  - `computeCombinedSubjectMarks` (`domain.util.ts:995`) & `computeWeightedSgpa` (`L1011`) compute weighted combined marks (integer rounded) and credit-weighted SGPA.
  - **BUG:** `computeWeightedSgpa` fallback (`domain.util.ts:1027`) and `getFacultyPublishedResults` (`results.module.ts:1085`) check `grade !== 'F' && grade !== 'AB' && grade !== 'WH'`, omitting `'MP'`—counting Malpractice (`MP`, `passed: false`) as **PASSED**!
- **Step 6 – Examination: Submit Results for Approval (`PARTIAL – INCOMPLETE`)**
  - `POST /examinations/:id/results/verify-and-submit` (`@Roles(EXAMINATION)`, `results.module.ts:481`) checks all `CONFIRMED` registrations have marks and creates `ResultApproval(PENDING)`.
  - *Break Point:* Competing `AdminResultVerification.tsx` + `POST /results/verifications/decide` (`results.module.ts:2006`) bypasses `verify-and-submit` completeness checks and `ResultApproval`.
- **Step 7 – Super Admin: Approve and Publish Results (`BROKEN – IMPLEMENTED BUT NOT WORKING` post-pub controls)**
  - `approveBatch`, `rejectBatch`, `publishResults` (`results.module.ts:568-850`) enforce `@Roles(SUPER_ADMIN)`, persist `ResultApproval` decisions, generate `MarksMemo`, and store PDFs (`renderMemoArtifact`).
  - *Break Points:* (1) `POST /examinations/:id/results/correct-published` (`L852`) permits `@Roles(EXAMINATION, SUPER_ADMIN)` to modify published marks & memos without Super Admin approval (and ignores `externalMarks`/`StudentArchiveRecord`). (2) `POST /marks/correction-requests/:id/review` (`assessments.module.ts:879-969`) lets `EXAMINATION` alter published marks/memos **without re-rendering `MarksMemo` PDF**. (3) `revaluationComplete` (`results.module.ts:1289`) skips checking `status === PUBLISHED` and skips updating `StudentArchiveRecord`.
- **Step 8 – Student: View Published Results (`PARTIAL – INCOMPLETE`)**
  - `GET /results/me` & `GET /results/me/history` strictly filter `PUBLISHED` `MarksRecord` & `MarksMemo`. Memo PDF downloads hit `local-private://` when Supabase is absent (`PrintableDocs.tsx` `MarksMemoView` unused).

---

### Workflow 8: Assignment Creation to Evaluation
**Overall Status:** `PARTIAL – INCOMPLETE`

- **Step 1 – Faculty: Create and Publish Assignment (`PARTIAL – INCOMPLETE`)**
  - `POST /assignments` (`assignments.module.ts:375`, `@Roles(FACULTY, SUPER_ADMIN)`) checks active `FacultyAllocation` (`subjectId`, `batchId`), validates `internalAssessmentComponentId`, uploads optional attachment via `storage.uploadValidatedBase64`, creates `AssignmentRecipient` rows. `POST /assignments/:id/publish` (`L565`) transitions `DRAFT -> PUBLISHED` and notifies recipients.
  - *Break Points:* (1) Creating with `status = 'PUBLISHED'` directly skips notification dispatch (only `/publish` dispatches). (2) `faculty/page.tsx:2387-2388` hardcodes `allowResubmission: true`, `allowLateSubmission: true` with no UI toggles or edit/close UI.
- **Step 2 – System: Notify Assigned Students (`PARTIAL – INCOMPLETE`)**
  - `publishAssignment` creates `Notification` (`ASSIGNMENT`, `targetRoles: [STUDENT]`) scoped by `batchId` and dispatches `NotificationDispatchService`. Skipped on direct-published creation (`createAssignment`).
- **Steps 3–4 – Student: View Instructions, Upload Assignment & Store Versioned Submission (`PARTIAL – INCOMPLETE`)**
  - `student/page.tsx:1812-1916` calls `/students/me/assignments` and `POST /students/me/assignments/:id/submissions` (`assignments.module.ts:978`). Enforces recipient ownership, `PUBLISHED` status, `allowResubmission`, extension deadline, file extension/size/MIME/`%PDF-`, real byte upload, and version increment (`isLatestVersion`).
  - *Break Points:* (1) **`Assignment.allowLateSubmission` is NEVER checked** in `submitMyAssignment` (`L993`) or `evaluateSubmissionWindow` (`domain.util.ts:600`), blocking all late submissions unless an explicit `AssignmentExtension` exists. (2) Without Supabase keys, `getSignedUrl` returns unfetchable `local-private://`.
- **Steps 5–6 – Faculty: Review, Feedback & Marks (`BROKEN – IMPLEMENTED BUT NOT WORKING` in UI & Auth)**
  - Backend `/evaluate`, `/finalize`, `/publish` (`assignments.module.ts:714-890`) enforce `DRAFT -> FINALIZED -> PUBLISHED` and idempotent sync to `InternalAssessmentEntry`/`InternalAssessmentResult`.
  - **CRITICAL BREAK POINTS:** (1) **`faculty/page.tsx:2327-2344` reads `state.assignments` / `state.assignmentSubmissions` from `CmsContext`, NEVER calling `/faculty/assignments` or `/assignments/:id/submissions`!** Student submissions sent via `submitMyAssignmentApi` never appear in Faculty UI, and Faculty UI has no submission file `<a href={signedUrl}>` download link. (2) Backend `GET /assignments/:id`, `GET /assignments/:id/submissions/:studentId`, `GET /assignments/:id/extensions` fail to verify `assignment.facultyId === user.facultyId`.
- **Step 7 – Student: View Evaluation (`PASS – VERIFIED`)**
  - `GET /students/me/assignments` (`L933`) & `/result` (`L1083`) strictly expose `evaluationStatus === PUBLISHED` feedback and marks to the student owner.

---

### Workflow 9: Document Request to Certificate Availability
**Overall Status:** `PARTIAL – INCOMPLETE`

- **Steps 1–2 – Faculty/Super Admin: Create Request & Notify (`PARTIAL – INCOMPLETE`)**
  - `POST /document-requests` (`requests.module.ts:435`, `@Roles(FACULTY, SUPER_ADMIN)`) persists `DocumentRequest` with `targetBatchId`, `allowedFormats`, `maxSizeMb`, `deadline`, and dispatches scoped `Notification`.
  - *Break Point:* `GET /document-requests` (`L452`) has **NO `@Roles(...)` decorator** and does not scope students by `targetBatchId`.
- **Step 3 – Student: Upload Required Documents (`PARTIAL – INCOMPLETE`)**
  - `student/page.tsx:1918-1968` -> `POST /document-requests/:id/submit` (`requests.module.ts:458`, `@Roles(STUDENT)`) validates allowed formats, size, MIME, `%PDF-`, and uploads real bytes via `uploadValidatedBase64`, enforcing `allowResubmit`.
  - *Break Points:* `submitDoc` fails to enforce `docReq.deadline` or `student.batchId === docReq.targetBatchId`; local storage `getSignedUrl` returns `local-private://`.
- **Step 4 – Responsible Authority: Review & Approve/Reject (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - Backend `GET /student-documents` (`L531`) & `PATCH /student-documents/:id/review` (`L547`) update `StudentDocumentSubmission` (`reviewHistory`, `allowResubmit`, notify student).
  - **CRITICAL BREAK POINTS:** (1) `faculty/page.tsx:2951-2996` renders `state.documentSubmissions` from `CmsContext` instead of `GET /student-documents`, hiding real student submissions from Faculty. (2) `admin/page.tsx:1056` reads `ds.documentRequestId` (`undefined`) instead of `ds.requestId`. (3) Neither Faculty nor Admin UI displays the submission `signedUrl` so reviewers cannot inspect the uploaded file before approving/rejecting. (4) `FACULTY` access on `/student-documents` and `/review` is completely unscoped (cross-batch IDOR).
- **Step 5 – Super Admin: Upload / Generate Certificate (`PARTIAL – INCOMPLETE`)**
  - `POST /certificates` (`@Roles(SUPER_ADMIN)`, `requests.module.ts:598-660`) genuinely stores real bytes for **both** Admin-uploaded (`uploadValidatedBase64`) and system-generated PDF (`buildPdfDocument` + `putObject`), sets `source`, `certificateNo`, `storageUri`, and notifies student.
  - *Break Points:* (1) If `dto.source === 'Uploaded'` with empty `contentBase64`, `L608` silently generates a Template PDF instead of rejecting. (2) Duplicate issuance prevention (per student+type) and certificate **revocation/replacement are `NOT IMPLEMENTED`**.
- **Step 6 – Student: View and Download Certificate (`PARTIAL – INCOMPLETE`)**
  - `GET /certificates/me` (`L683`, `@Roles(STUDENT)`) returns student-owned certificates with `signedUrl`. Fails to download HTTP bytes if `StorageService` is in `local-private://` fallback mode.

---

### Workflow 10: Supplementary Examination
**Overall Status:** `PARTIAL – INCOMPLETE`

- **Step 1 – Examination: Identify Backlog Students (`NOT IMPLEMENTED` auto-discovery / `PARTIAL` manual exam setup)**
  - `ExamType.SUPPLEMENTARY` examinations can be created (`createPlannedExam`, `examinations.module.ts`), and `GET /examinations/supplementary` / `GET /reports/supplementary` query existing supplementary exams.
  - *Missing:* Neither backend nor UI automatically identifies backlog students or failed subjects from published `MarksRecord(passed: false)`. `examination/page.tsx:2991-3051` merely lists active & passed-out students generically.
- **Step 2 – Student: Select Eligible Supplementary Subjects (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - `student/page.tsx:1458-1505` calls `GET /students/me/supplementary` (`examinations.module.ts:2139`), which filters only `type: SUPPLEMENTARY, status != DRAFT, courseId, branchId`.
  - *Break Points:* (1) Passed subjects are NOT excluded—students can see and select any subject in the supplementary exam, even ones they already passed. (2) Clicking `"Register & Pay Fee"` at `student/page.tsx:1504` passes `defaultSubIds` instead of `currentSelection` (`selectedExamSubjects[exam.id]`), ignoring the student's checkbox selection!
- **Step 3 – Examination: Validate Attempts & Registration (`PARTIAL – INCOMPLETE` / `NOT IMPLEMENTED` attempt limits)**
  - `register()` (`examinations.module.ts:555-589`) permits `ACTIVE` & `PASSED_OUT` statuses, waives attendance shortage & current-semester match, and prevents duplicate `(examId, studentId)` registration.
  - *Missing / Break Points:* (1) Zero verification that selected `subjectIds` have a prior failed `MarksRecord`. (2) `ExamRegistration.attemptNumber` (`schema.prisma:1205`) & `originExamId` are **never populated or checked**; max supplementary attempt rules are `NOT IMPLEMENTED`.
- **Step 4 – Accounts: Assign and Verify Supplementary Fees (`BROKEN – IMPLEMENTED BUT NOT WORKING`)**
  - `register()` (`examinations.module.ts:632-635`) checks existing fees using `{ studentId, category: FeeCategory.EXAMINATION_FEE, semesterId: exam.semesterId }` without `examId` or supplementary fee scoping. Paying the Regular exam fee in `semesterId` causes Supplementary `register()` to read that `PAID` record and auto-confirm without charging the Supplementary fee! *(Payment webhook flow otherwise matches Workflow 4.)*
- **Step 5 – Examination: Timetable, Hall Tickets & Seating (`PARTIAL – INCOMPLETE`)**
  - Shared planning, versioned timetable, seating (`CONSECUTIVE`/`INTERLEAVED`/`CHECKERBOARD_2D`), and hall ticket generation/publication work for `ExamType.SUPPLEMENTARY` (`HallTicket` issued on `ExamRegistration`, works for `PASSED_OUT`). Note: `GET /students/me/timetable` omits non-active supplementary subjects (`studentSubjectEnrolments` filter), whereas `/exam-schedule/me` & `/student/examination-schedule` show them. Inherits Workflow 5/6 gaps (`local-private://`, missing QR, `seatLabel` mismatch).
- **Steps 6–8 – Process Marks, Approve/Publish & Student View (`PARTIAL – INCOMPLETE`)**
  - `MarksRecord` `(examId, studentId, subjectId)` and `MarksMemo` `(examId, studentId)` isolate supplementary attempts cleanly without overwriting Regular exam history.
  - `verifyAndSubmit` -> `SUPER_ADMIN` `approve`/`publish` enforces governance, updates `StudentArchiveRecord` when `status === PASSED_OUT` (`results.module.ts:769`), and exposes results to Student via `/results/me*`.
  - *Break Point:* For `ACTIVE` students, clearing a supplementary backlog never updates or reconciles prior failed `MarksMemo.backlogCount` records (`StudentsController.updateLifecycleStatus` `L842` naively sums `memos.reduce((s, m) => s + m.backlogCount, 0)`, overcounting cleared backlogs).

---

## 7. Cross-Dashboard Integration Matrix

| Source Dashboard | Trigger / Action | API & Backend Operation | DB Record Updated | Destination Dashboard | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|---|---|
| **Super Admin** (`/admin`) | Create Student (`POST /students`) | `StudentsController.create` -> `registerStudentTx` | `User`, `Student`, `AcademicEnrolment`, `StudentSemesterEnrolment`, `StudentSubjectEnrolment` | Student `/student`, Faculty `/faculty`, Exam `/examination`, Accounts `/accounts` | Student logs in & appears in Student, Faculty class roster, Exam & Accounts | Student login & Exam/Accounts API queries work; **Faculty class roster (`CmsContext`) misses new student** | **PARTIAL** |
| **Super Admin** (`/admin`) | Publish Academic Calendar | `AcademicCalendarService.publishCalendar` | `academic_calendars`, `academic_calendar_events`, `Notification*` | Exam `/examination`, Accounts `/accounts`, Faculty `/faculty`, Student `/student` | Published windows visible across all portals; calendar alerts delivered | Published calendars visible & notifications delivered (unless revised silently via `saveStructuredDraft`) | **PARTIAL** |
| **Examination** (`/examination`) | Submit Timetable Version -> **Super Admin** Approve -> **Exam** Publish | `ExamPlanningController` `submitVersion` -> `reviewVersion` -> `publishVersion` | `examination_timetable_versions`, `examination_timetable_approvals`, `ExamTimetableSlot` | Faculty `/faculty`, Student `/student` | Approved timetable published to Faculty & Student schedules | Works via `PublishedScheduleAndCalendarPanel`, **but legacy `/timetable/approve` bypasses Admin** | **PARTIAL** |
| **Faculty** (`/faculty`) | Submit Attendance Session / Correction Approved | `AttendanceController.createSession` / `reviewCorrection` | `AttendanceSession`, `AttendanceRecord`, `AttendanceCorrection` | Student `/student`, Exam `/examination` | Student sees breakdown; Exam eligibility recalculates | **Student attendance breakdown is blank (`subjectBreakdown` vs `subjects`); Exam `EligibilityRecord` stays stale** | **BROKEN** |
| **Student** (`/student`) / **Accounts** (`/accounts`) | Pay Fee / Condonation / Reconcile Tx | `FeesController` `verifyRazorpayPayment` / `razorpayWebhook` / `resolveReconciliation` | `PaymentTransaction`, `PaymentOrder`, `StudentFeeRecord`, `Receipt`, `ExamRegistration` | Accounts `/accounts`, Exam `/examination`, Student `/student` | Receipt downloads; `ExamRegistration` confirmed; `EligibilityRecord` cleared | Live checkout UI missing; `resolveReconciliation` unguarded; `local-private://` fails download; **`EligibilityRecord` stays stale** | **BROKEN** |
| **Examination** (`/examination`) | Approve Seating -> Publish Hall Tickets | `approveExamSeating` -> `generateHallTickets` -> `publishHallTickets` | `SeatingPlan`, `SeatingAllocation`, `HallTicketBatch`, `HallTicket` | Student `/student`, Faculty `/faculty` | Student sees room/seat & downloads Hall Ticket PDF | **`student/page.tsx:1361` shows `Seat undefined`** (`seatLabel` vs `seatNumber`); `local-private://` breaks offline download | **BROKEN** |
| **Faculty** (`/faculty`) | Publish Assessment Marks / Save Exam Marks | `AssessmentManagement` -> `AssessmentsController`; `MarksEntryGradebook` -> `ResultsController` | `assessment_marks` vs `InternalAssessmentResult` vs `MarksRecord` | Exam `/examination` -> Admin `/admin` -> Student `/student` | Internal marks transfer to Exam; Admin approves/publishes; Student sees Marks Memo | **`AssessmentMark` never reaches `InternalAssessmentResult`; `PUT /faculty-marks` skips IA+Ext merge; `'MP'` counts as pass** | **BROKEN** |
| **Faculty** (`/faculty`) | Create & Publish Assignment -> **Student** Upload -> **Faculty** Evaluate | `AssignmentsController` + `StorageService` | `Assignment*`, `InternalAssessmentEntry/Result` | Student `/student`, Faculty `/faculty` | Student uploads file; Faculty downloads & evaluates; IA syncs | Student uploads to DB; **Faculty reads `CmsContext` so submissions never appear** | **PARTIAL / BROKEN UI** |
| **Faculty/Admin** -> **Student** -> **Admin** | Document Request -> Student Upload -> Review -> Certificate | `RequestsController` + `StorageService` + `pdf.util.ts` | `DocumentRequest`, `StudentDocumentSubmission`, `Certificate` | Student `/student`, Faculty `/faculty`, Admin `/admin` | Reviewer views uploaded doc, approves; Admin issues cert; Student downloads | Student uploads/downloads via DB; **Faculty (`CmsContext`) & Admin (`documentRequestId` bug) cannot view submissions cleanly** | **PARTIAL** |

---

## 8. API and Function Audit

### 8.1 Implemented and Working (Verified API <-> Backend <-> DB <-> Primary UI)
- Auth Core: `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` (`AuthController`, `AuthService`).
- Reference Masters & Admin Core: `GET /academic-years`, `/courses`, `/branches`, `/semesters`, `/subjects`, `/regulations`, `GET/POST/PATCH /admin/users`, `GET/PUT /admin/settings/:key`, `GET /admin/dashboard`, `GET /admin/audit-logs`, `GET /admin/system-health`.
- Calendar Read & Publish: `POST /academic-calendars`, `POST /academic-calendars/:id/publish`, `POST /academic-calendars/:id/revise`, `GET /academic-calendars/published` (`AcademicCalendarController`).
- Exam Planning Core & Timetable Versioning: `POST /exam-planning/examinations`, `POST /exam-planning/examinations/:examId/timetable-versions`, `POST /submit`, `POST /review` (`@Roles(SUPER_ADMIN)`), `POST /publish`, `GET /student/examination-schedule`, `GET /faculty/examination-schedule`.
- Ledger & Fee Structures: `GET/POST /fees/structures`, `GET /fees/me`, `POST /fees/razorpay/webhook` (`rawBody` HMAC fail-closed), `GET /reports/fee-collections`.
- Student Assignments & Certificates Read: `GET/POST /students/me/assignments*`, `GET /certificates/me` (`@Roles(STUDENT)`).
- Notifications: `GET /notifications/me`, `POST /notifications/:id/read`, `POST /notifications/:id/dispatch`.

### 8.2 Implemented but Broken (Defects Breaking Flow)
- `GET /api/v1/portal/state` & `PUT /api/v1/portal/state` (`PortalSyncController`, `portal-sync.module.ts`): `scopeStateForViewer` leaks student roster/emails/statuses across students and returns unmasked records to unscoped faculty; `persistRelationalRecords` swallows errors in a `try/catch` (`L958`) returning partial warnings.
- `POST /api/v1/students` (`registerStudentTx`, `students.module.ts:346-367`): Non-locked `RollNumberConfig` `nextSequence` read + increment races under concurrent creation.
- `POST /api/v1/attendance/sessions` (`attendance.module.ts:281-345`): Silently overwrites non-locked duplicate sessions instead of rejecting or checking edit window; `createSession` skips student-in-batch enrolment check; `updateSession` skips `AttendanceSessionHistory`.
- `POST /api/v1/fees/razorpay/order` (`fees.module.ts:345`): Ignores `idempotencyKey` lookup before insert -> P2002 collision on retry.
- `POST /api/v1/fees/razorpay/verify` (`fees.module.ts:470`): Non-prod fallback to hardcoded `DUMMY_RZP_SECRET` (`L331-336`).
- `POST /api/v1/fees/reconciliation/:txId/resolve` (`fees.module.ts:843`): Allows resolving `FAILED`/`INITIATED` tx as `RECONCILED` without gateway proof, leaves `PaymentOrder.status` stale.
- `POST /api/v1/examinations/:id/register` (`examinations.module.ts:530`): Scopes `EXAMINATION_FEE` by `semesterId` (Regular/Supplementary collision), diverges on attendance rules, marks `0` conducted classes as `100%` eligible, skips failed-subject check on `SUPPLEMENTARY`.
- `POST /api/v1/examinations/:id/seating/generate` & `PATCH .../seating/allocations/:allocationId` (`examinations.module.ts:1139, 1258`): `deleteMany` overwrites approved/manual seats; `reassignSeat` skips cross-slot shift collisions, grid bounds, and `approved: false` reset.
- `POST /api/v1/examinations/:id/hall-tickets/:ticketId/verify` & `/revoke` (`examinations.module.ts:2040, 2059`): Missing `examId` in Prisma `where` clause (cross-exam IDOR).
- `PUT /api/v1/examinations/:id/faculty-marks` (`saveFacultyExamMarks`, `results.module.ts:1488`): Checks `ExamFacultyAuthorization` instead of `FacultyAllocation`, skips IA+External weighted combination, leaves `internalMarks`/`externalMarks`/`gradePoints` null.
- `POST /api/v1/marks/correction-requests/:id/review` (`assessments.module.ts:879`): Updates published `MarksMemo` DB columns without re-rendering PDF (`renderMemoArtifact`).
- `POST /api/v1/examinations/:id/results/correct-published` (`results.module.ts:852`): Permits `EXAMINATION` role to alter published results without `SUPER_ADMIN` approval.
- `GET /api/v1/students/me/assignments/:id/submissions` (`submitMyAssignment`, `assignments.module.ts:993`): Never checks `Assignment.allowLateSubmission`.

### 8.3 Partially Implemented
- `POST /api/v1/students/import/validate` & `/confirm` (`students.module.ts:550, 602`): JSON-only (no backend `.xlsx` multipart parser); validate omits `admissionNumber`/`User.email` checks; confirm omits `StudentImportError` writes for runtime errors.
- `PUT /api/v1/academic-calendars/:id/structured-draft` (`academic-calendar.module.ts:911`): Can mutate `PUBLISHED` calendars without revision bump or exam flagging; holiday check misses spanning windows (`s.start < h.start && s.end > h.end`).
- `POST /api/v1/fees/razorpay/refund` (`fees.module.ts:567`) & `refund.processed` webhook (`L731`): Webhook omits `StudentFeeRecord` balance reversal; manual refund doesn't revert exam/condonation/reval flags.
- `POST /api/v1/examinations/:id/timetable/approve` (`examinations.module.ts:1038`) & `/schedule/generate` (`L1401`): Legacy slot system still active alongside versioned `ExamPlanningModule` and bypasses `SUPER_ADMIN` approval.
- `StorageService.getSignedUrl` (`storage.module.ts:36-47`): Returns non-HTTP `local-private://` / `private-ref://` offline or on error.

### 8.4 Missing Functions / Endpoints
- HTTP authenticated file streaming endpoint backed by `StorageService.getLocalObject()` for local/non-Supabase mode.
- Automatic `EligibilityRecord` recalculation hook inside `AttendanceController` (save/edit/correction) and `FeesController.settleSuccessfulPayment`.
- Bridge/sync from `AssessmentsModule` (`AssessmentMark`) into `InternalAssessmentResult`.
- Backlog auto-identification query (`MarksRecord(passed: false)` -> Supplementary candidate list) + `attemptNumber` policy validator.
- Certificate revocation/replacement endpoint (`PATCH/POST /certificates/:id/revoke|replace`).
- Hall Ticket QR code payload & image rendering in `pdf.util.ts`.

### 8.5 Unused / Dead Functions & Components
- `frontend/src/context/CmsContext.tsx:509`: `login()` (dead legacy password matcher superseded by `loginWithBackend()`).
- `frontend/src/lib/apiClient.ts:245`: `authChangePasswordApi()` (defined, never called anywhere in `frontend/src/`).
- `frontend/src/components/ui/PrintableDocs.tsx`: `HallTicketView` & `MarksMemoView` (never imported/used by any dashboard or panel).
- `backend/src/common/storage.module.ts:128`: `StorageService.getLocalObject()` (defined, zero callers across `backend/src`).
- `backend/src/students/students.module.ts:116`: `PATCH /students/:id/electives` vs `CurriculumController` overlap; `ExamRegistration.attemptNumber` & `originExamId` columns (written default `1`/`null`, never read/incremented).

### 8.6 Frontend / Backend Contract Mismatches (Direct Evidence)

| Area | Frontend Consumer (`file:line`) | Frontend Expected Field(s) | Backend Producer (`file:line`) | Backend Returned Field(s) | Runtime Effect |
|---|---|---|---|---|---|
| **Student Attendance Summary** | `frontend/src/lib/apiClient.ts:1436-1466`, `frontend/src/app/student/page.tsx:322, 784, 1378-1404` | `minRequiredPct`, `subjectBreakdown[].{ subjectId, subjectCode, subjectName, meetsRequirement }` | `GET /students/me/attendance` (`attendance.module.ts:182-210`) | `thresholdPct`, `subjects[].{ subject: { id, code, name }, shortage }` | Subject attendance breakdown always empty; threshold falls back to default `75` |
| **Student Exam Seating** | `frontend/src/lib/apiClient.ts:1713`, `frontend/src/app/student/page.tsx:1361` | `slot.seatingAllocations[0].seatLabel` | `GET /exam-schedule/me` (`examinations.module.ts:2106`, `schema.prisma:1319`) | `SeatingAllocation.seatNumber` | UI renders `Seat undefined` |
| **Admin Document Review** | `frontend/src/app/admin/page.tsx:1056`, `apiClient.ts:3140` | `ds.documentRequestId` | `GET /student-documents` (`requests.module.ts:531`, `schema.prisma:951`) | `requestId` (and nested `request`) | Mapped `requestId` becomes `undefined`; breaks matching to `DocumentRequest` |
| **Global Shell Password Reset** | `frontend/src/components/layout/DashboardShell.tsx:516` | Updates backend login password via `changePassword()` | `POST /auth/change-password` (`auth.controller.ts:78`) vs `CmsContext.tsx:643` | Expects `{ currentPassword, newPassword }` JSON; `CmsContext` checks stripped local `state.users` | Fails (`Current password is incorrect`) or mutates local state only without changing DB `passwordHash` |
| **Supplementary Paid Register** | `frontend/src/app/student/page.tsx:1504` | `currentSelection` (`selectedExamSubjects[exam.id]`) | `POST /examinations/:id/register` (`examinations.module.ts:530`) | `{ subjectIds }` from DTO | Paid register button submits hardcoded `defaultSubIds` instead of user checkboxes |

---

## 9. Database and Schema Audit

### 9.1 Prisma vs Migration vs Connected PostgreSQL Verification
- **Prisma Schema:** `backend/prisma/schema.prisma` defines **135 models** and **27 enums**.
- **Live Connected PostgreSQL (read-only verified via `pg_tables` & `pg_enum`):** Contains **135 tables** matching 100% of Prisma models 1-to-1, and matching enum values (`UserRole` strictly 5 values: `STUDENT`, `FACULTY`, `EXAMINATION`, `ACCOUNTS`, `SUPER_ADMIN`).
- **Migration Drift / Deployment Observation:** **`_prisma_migrations` table does not exist in `public`**, showing schema changes (7 SQL migrations under `backend/prisma/migrations/` plus `supabase_migration.sql`) were pushed directly via SQL / `prisma db push` rather than managed `prisma migrate deploy`.
- **Aggregate Integrity Check (Read-Only Live PostgreSQL, No PII):**
  - `User` active roles: `ACCOUNTS`: 1, `EXAMINATION`: 1, `FACULTY`: 5, `STUDENT`: 9, `SUPER_ADMIN`: 2 (Total: `18`, active `18`, legacy roles `0`).
  - `Student` without `User`: `0`; `Faculty` without `User`: `0`.
  - Duplicate `(studentId, academicYearId)` in `AcademicEnrolment`: `0`.
  - Duplicate `(examId, studentId)` in `ExamRegistration`: `0`.
  - Orphan `StudentSubjectEnrolment` (`academicEnrolmentId`): `0`; Orphan `StudentFeeRecord` (`studentId`): `0`; `AuditLog` with non-5-role string: `0`.
  - Key Live Table Counts: `Department: 8`, `AcademicYear: 2`, `Course: 2`, `Branch: 6`, `Semester: 8`, `Batch: 5`, `Subject: 21`, `Student: 8`, `Faculty: 3` *(note: 5 Faculty Users vs 3 Faculty profile rows — 2 faculty `User` accounts have no linked `Faculty` profile row)*, `FacultyAllocation: 5`, `AcademicEnrolment: 6`, `StudentSemesterEnrolment: 2`, `StudentSubjectEnrolment: 20`, `AttendanceSession: 4`, `AttendanceRecord: 16`, `academic_calendars: 1`, `academic_calendar_events: 19`, `Examination: 1` (`TIMETABLE_SEATING_APPROVED`), `ExaminationSubject: 4`, `ExamTimetableSlot: 4`, `ExamRoom: 3`, `SeatingPlan: 11`, `SeatingAllocation: 0`, `ExamRegistration: 0`, `EligibilityRecord: 0`, `HallTicketBatch: 6`, `HallTicket: 0`, `FeeStructure: 1`, `StudentFeeRecord: 1`, `PaymentOrder: 0`, `PaymentTransaction: 0`, `Receipt: 0`, `MarksRecord: 4`, `MarksMemo: 4` (`documentUri` populated: 4), `RevaluationRequest: 1`, `Certificate: 24` (`21 Template`, `3 Uploaded`, `24 with storageUri`), `DocumentRequest: 0`, `StudentDocumentSubmission: 0`, `Assignment: 0`, `Notification: 46`, `NotificationDelivery: 288`, `NotificationReadState: 13`, `AuditLog: 222`, `portal_workspace_states: 1` (`version: 13`).

### 9.2 Workflow-to-Database Mapping Table

| Workflow | Business Entity | Prisma Model | Postgres Table | PK & Key FKs | Status / Date / Value Fields | Constraints / Indexes | Exists in DB? | API R/W & UI Display |
|---|---|---|---|---|---|---|---|---|
| **W1** | User / Student / Roll Config / Enrolment / Batch | `User`, `Student`, `RollNumberConfig`, `StudentImportBatch`, `StudentImportError`, `AcademicEnrolment`, `StudentSemesterEnrolment`, `StudentSubjectEnrolment`, `FacultyAllocation` | `"User"`, `"Student"`, `"RollNumberConfig"`, `"StudentImportBatch"`, `"StudentImportError"`, `"AcademicEnrolment"`, `"StudentSemesterEnrolment"`, `"StudentSubjectEnrolment"`, `"FacultyAllocation"` | `id` UUID; `userId`, `departmentId`, `courseId`, `branchId`, `batchId`, `academicYearId`, `semesterId`, `facultyId`, `subjectId` | `role`, `status`, `nextSequence`, `aadhaarEncrypted`, `aadhaarMasked`, `enrollmentType` | `User.email`, `Student.rollNumber`, `Student.institutionalEmail`, `RollNumberConfig(academicYearId,courseId,branchId)`, `AcademicEnrolment(studentId,academicYearId)` | **YES** (all 9 tables verified) | API R/W works; **Faculty UI reads `CmsContext` instead** |
| **W2** | Calendar / Events / Exam / Timetable Versions | `AcademicCalendar`, `AcademicCalendarApplicability`, `AcademicCalendarEvent`, `AcademicCalendarHistory`, `Examination`, `ExaminationSubject`, `ExaminationTimetableVersion`, `ExaminationTimetableSession`, `ExaminationTimetableApproval`, `ExamTimetableSlot` | `academic_calendars`, `academic_calendar_applicability`, `academic_calendar_events`, `academic_calendar_history`, `"Examination"`, `"ExaminationSubject"`, `examination_timetable_versions`, `examination_timetable_sessions`, `examination_timetable_approvals`, `"ExamTimetableSlot"` | `id` UUID; `academicCalendarId`, `academicCalendarEventId`, `examinationId`, `timetableVersionId`, `subjectId` | `AcademicCalendar.status`, `revisionNumber`, `Examination.status`, `ExamTimetableVersion.status`, `startDate`, `endDate`, `examinationDate`, `outsideCalendarOverride` | `academic_calendar_applicability(academicCalendarId,courseId,regulationName,academicYearLevel)`, `examination_timetable_versions(examinationId,versionNumber)`, `ExamTimetableSlot(examId,subjectId)` | **YES** (`academic_calendars: 1`, `events: 19`, `versions: 0`) | Planning + Versioning R/W (`Versions` 0 rows vs `ExamTimetableSlot` 4 rows -> legacy path still used) |
| **W3** | Attendance / Rules / Corrections / Eligibility | `AttendanceSession`, `AttendanceRecord`, `AttendanceRecordHistory`, `AttendanceSessionHistory`, `AttendanceCorrection`, `AttendanceRule`, `EligibilityRecord`, `CondonationRequest` | `"AttendanceSession"`, `"AttendanceRecord"`, `"AttendanceRecordHistory"`, `"AttendanceSessionHistory"`, `"AttendanceCorrection"`, `"AttendanceRule"`, `"EligibilityRecord"`, `condonation_requests` | `id` UUID; `sessionId`, `studentId`, `subjectId`, `batchId`, `examId` | `SessionStatus`, `AttendanceStatus`, `minimumAttendancePercentage`, `overallCalculationMethod`, `EligibilityStatus`, `CondonationStatus` | `AttendanceSession(subjectId,batchId,date,period)`, `AttendanceRecord(sessionId,studentId)`, `EligibilityRecord(examId,studentId,subjectId)` | **YES** (`Sessions: 4`, `Records: 16`, `Rule: 0`, `Eligibility: 0`) | API R/W works; **Student UI & Faculty UI broken/legacy** |
| **W4** | Fees / Orders / Tx / Receipts / Extensions | `FeeStructure`, `StudentFeeRecord`, `PaymentOrder`, `PaymentTransaction`, `Receipt`, `FeeExtensionRequest` | `"FeeStructure"`, `"StudentFeeRecord"`, `"PaymentOrder"`, `"PaymentTransaction"`, `"Receipt"`, `"FeeExtensionRequest"` | `id` UUID; `feeStructureId`, `studentId`, `studentFeeRecordId`, `transactionId`, `examId` | `FeeDueStatus`, `TransactionStatus`, `amountPaise`, `assignedPaise`, `paidPaise`, `outstandingPaise`, `documentUri`, `extendedDeadline` | `PaymentOrder.orderId`, `PaymentOrder.paymentId`, `PaymentTransaction.gatewayTxId/gatewayEventId/idempotencyKey`, `Receipt.receiptNumber/transactionId` *(No unique on `StudentFeeRecord(studentId,feeStructureId)`)* | **YES** (`FeeStructure: 1`, `StudentFeeRecord: 1`, `Tx/Order/Receipt: 0`) | API R/W works; Accounts & Student ledger UI work (no live RZP) |
| **W5** | Registration & Hall Tickets | `ExamRegistration`, `HallTicketBatch`, `HallTicket` | `"ExamRegistration"`, `"HallTicketBatch"`, `"HallTicket"` | `id` UUID; `examId`, `studentId`, `batchRecordId` | `ExamRegistrationStatus`, `feePaid`, `attemptNumber`, `ticketNumber`, `documentUri`, `HallTicket.status` | `ExamRegistration(examId,studentId)`, `HallTicket(examId,studentId)`, `HallTicket.ticketNumber` | **YES** (`HallTicketBatch: 6`, `Reg/Ticket: 0`) | API R/W works (cross-exam IDOR & missing QR) |
| **W6** | Shifts / Rooms / Seating | `ExaminationShiftConfiguration`, `ExamRoom`, `SeatingPlan`, `SeatingAllocation`, `SeatingGenerationLog` | `examination_shift_configurations`, `"ExamRoom"`, `"SeatingPlan"`, `"SeatingAllocation"`, `seating_generation_logs` | `id` UUID; `examId`, `planId`, `slotId`, `roomId`, `studentId` | `rowsCount`, `columnsCount`, `capacity`, `unavailableSeats`, `allocationMethod`, `seatNumber`, `approved` | `ExamRoom.roomNumber`, `SeatingAllocation(slotId,seatNumber)`, `SeatingAllocation(slotId,studentId)` *(lacks cross-slot shift room+seat uniqueness)* | **YES** (`ExamRoom: 3`, `SeatingPlan: 11`, `Alloc: 0`) | API R/W works; **`student/page.tsx` reads `seatLabel`** |
| **W7** | Assessments / IA / Marks / Memos / Approvals | `InternalAssessmentComponent`, `InternalAssessmentEntry`, `InternalAssessmentResult`, `Assessment`, `AssessmentMark`, `ExamFacultyAuthorization`, `MarksRecord`, `MarksMemo`, `ResultApproval`, `MarksCorrectionRequest`, `RevaluationRequest` | `"InternalAssessmentComponent"`, `"InternalAssessmentEntry"`, `"InternalAssessmentResult"`, `assessments`, `assessment_marks`, `exam_faculty_authorizations`, `"MarksRecord"`, `"MarksMemo"`, `"ResultApproval"`, `marks_correction_requests`, `"RevaluationRequest"` | `id` UUID; `examId`, `studentId`, `subjectId`, `componentId`, `assessmentId`, `facultyId` | `MarksWorkflowStatus`, `internalMarks`, `externalMarks`, `marksObtained`, `grade`, `gradePoints`, `sgpa`, `backlogCount`, `documentUri` | `InternalAssessmentResult(studentId,subjectId,semesterId)`, `AssessmentMark(assessmentId,studentId)`, `MarksRecord(examId,studentId,subjectId)`, `MarksMemo(examId,studentId)` | **YES** (`assessments: 4`, `assessment_marks: 8`, `IA*: 0`, `MarksRecord: 4`, `MarksMemo: 4`) | **Split:** `Assessments` (`8` rows) disconnected from `IA*` (`0` rows) -> `MarksRecord` (`4` rows) |
| **W8** | Assignments & Submissions | `Assignment`, `AssignmentRecipient`, `AssignmentAttachment`, `AssignmentSubmission`, `AssignmentSubmissionFile`, `AssignmentEvaluation`, `AssignmentExtension` | `"Assignment"`, `"AssignmentRecipient"`, `"AssignmentAttachment"`, `"AssignmentSubmission"`, `"AssignmentSubmissionFile"`, `"AssignmentEvaluation"`, `"AssignmentExtension"` | `id` UUID; `assignmentId`, `studentId`, `facultyId`, `subjectId`, `batchId` | `AssignmentStatus`, `AssignmentSubmissionStatus`, `AssignmentEvaluationStatus`, `allowLateSubmission`, `allowResubmission`, `storageKey` | `AssignmentRecipient(assignmentId,studentId)`, `AssignmentSubmission(assignmentId,studentId,versionNumber)`, `AssignmentEvaluation(assignmentId,studentId)` | **YES** (all `0` rows in DB) | Backend & Student UI R/W; **Faculty UI reads `CmsContext`** |
| **W9** | Document Requests & Certificates | `DocumentRequest`, `StudentDocumentSubmission`, `Certificate` | `"DocumentRequest"`, `"StudentDocumentSubmission"`, `"Certificate"` | `id` UUID; `requestId`, `studentId`, `targetBatchId` | `DocumentSubmissionStatus`, `version`, `allowResubmit`, `storageUri`, `source`, `certificateNo` | `StudentDocumentSubmission(requestId,studentId)`, `Certificate.certificateNo` *(no dup cert or revoke fields)* | **YES** (`DocReq/Sub: 0`, `Certificate: 24` w/ `storageUri`) | Student & Cert issuance work; **Faculty UI reads `CmsContext`; Admin `documentRequestId` bug** |
| **W10** | Supplementary & Archive | `Examination` (`type=SUPPLEMENTARY`), `ExamRegistration`, `StudentArchiveRecord`, `MarksRecord`, `MarksMemo` | `"Examination"`, `"ExamRegistration"`, `student_archive_records`, `"MarksRecord"`, `"MarksMemo"` | `id` UUID; `studentId`, `examId`, `originExamId` | `attemptNumber`, `finalCgpa`, `backlogsPending`, `passed` | `StudentArchiveRecord.studentId` unique | **YES** (`student_archive_records: 0`) | Manual exam + memo + archive work; **no auto-backlog / fee examId / attempt cap** |

### 9.3 Notable Schema / Integrity Findings
- **Faculty User-to-Profile Mismatch:** Live DB has `5` active `FACULTY` users in `"User"` but only `3` rows in `"Faculty"` (`2` faculty login accounts have `facultyId: null`, which fails endpoints throwing `NotFoundException('Faculty profile not linked')`).
- **Missing Unique / Scope Columns:**
  - `StudentFeeRecord` lacks `examId` and `@@unique([studentId, feeStructureId])`.
  - `Certificate` has no `status` / `revokedAt` / duplicate issuance constraint.
  - `ExaminationTimetableSession` lacks `roomId`, `facultyId`, `sessionType`, and `periodNumbers`.
  - `AssignmentEvaluation` (`W8`) vs `AssessmentMark` (`W7`) vs `InternalAssessmentEntry` duplicate student assessment tracking.
- **High Unused/Zero-Row Tables in Current DB Snapshot:** `Assignment*` (all 10 tables = 0 rows), `curriculum_*` / `elective_*` / `major_projects` / `internship_*` (0 rows), `examination_timetable_versions` & `sessions` (0 rows while legacy `ExamTimetableSlot` has 4 rows), `AttendanceRule` (0 rows, falling back to `InstitutionSetting`/defaults).

---

## 10. Notifications and File Storage Audit

### 10.1 Notifications (`backend/src/notifications/notifications.module.ts`, `DashboardShell.tsx`)
- **Dispatch & Channel Behavior:** `NotificationDispatchService.dispatch()` (`L46-112`) is replay-idempotent (`existing > 0` check at `L51`) and inserts `NotificationDelivery` rows for `IN_APP`, `EMAIL`, `SMS`, `PUSH`. In live PostgreSQL: `46` `Notification` rows, `288` `NotificationDelivery` rows, `13` `NotificationReadState` rows. `IN_APP` marks `Delivered`; `EMAIL`/`SMS`/`PUSH` log `Skipped` (external providers not integrated, `settings.util.ts:43-57`).
- **Targeting & Read Persistence:** `NotificationDispatchService.resolveRecipients` (`L184-260`) and `NotificationsController.myNotifications` (`L326-436`) scope students/faculty by `targetRoles`, `targetStudentId`, `targetFacultyIds`, `targetCourseId`, `targetBranchId`, `targetSemesterId`, `targetBatchId`, and `AcademicCalendarApplicability`. Per-user read state persists in `NotificationReadState` (`POST /notifications/:id/read`).
- **Gaps Found:**
  1. `FacultyController.overviewSummary` (`faculty.module.ts:244-280`) omits calendar/semester/branch filtering on faculty overview circulars.
  2. `AssignmentsController.createAssignment` (`assignments.module.ts:375`) does not trigger notifications if created with `status = PUBLISHED` directly (only `POST /assignments/:id/publish` notifies).
  3. Several in-page `NotificationTimeline` views (e.g., `examination/page.tsx:1613`) still render `CmsContext` `state.notifications` rather than normalized `/notifications/me`.
  4. `DashboardShell.tsx:159` hardcodes `type: 'Exam'` on all `backendNotifs` mapped for the notification bell, and `calendarTargetTabByRole` only deep-links `targetCalendarId` (exam/assignment/document/fee notification IDs do not deep-link directly to specific items).

### 10.2 File Storage (`backend/src/common/storage.module.ts`, `common/pdf.util.ts`)
- **Bucket & Validation:**
  - Private bucket (`SUPABASE_STORAGE_BUCKET` = `ashoka-private-docs`, created with `{ public: false }` at `L30`).
  - `uploadValidatedBase64()` (`L78-126`) validates non-empty base64, allowed extensions, max MB (`validateAssignmentFileUpload`), `DISALLOWED_MIME_FRAGMENTS` (blocks html/svg/js/exe/sh), and `%PDF-` magic header (`L111`) for `.pdf` files.
  - Real PDF byte generation (`buildPdfDocument`, `pdf.util.ts`) is actively used for `Receipt`, `HallTicket`, `MarksMemo`, and Template `Certificate` (`storage.putObject()`). In live DB: all `24/24` Certificates and `4/4` MarksMemos have populated `storageUri`/`documentUri` paths.
- **Break Points & Risks:**
  1. **Unfetchable `local-private://` & `private-ref://` URIs (`storage.module.ts:36-47`):** When `SUPABASE_URL`/key are unset, `putObject` saves buffers in volatile in-memory `this.localObjects` `Map`, and `getSignedUrl()` returns `local-private://ashoka-private-docs/...` (or `private-ref://...` if Supabase signing errors). **Zero controllers call `getLocalObject()`, and no `/files` or `/download` HTTP streaming endpoint exists.**
  2. Non-PDF uploads (PNG/JPG/DOCX/XLSX/ZIP) validate extension + MIME header only, not file magic bytes.
  3. In `RequestsController.issueCertificate` (`L608`), missing `contentBase64` with `source='Uploaded'` silently generates a Template PDF instead of returning 400 BadRequest.

---

## 11. Security and Data Integrity Findings

| ID | Area | Severity | Verified Finding | File & Symbol / Line |
|---|---|---|---|---|
| **SEC-01** | Cross-User Data Exposure (`/portal/state`) | **Critical** | `GET /api/v1/portal/state` returns the unmasked `students` directory (`id`, `rollNumber`, `registrationNumber`, `name`, `institutionalEmail`, dept/course/branch/sem/batch/status) and workspace objects to `STUDENT`, and returns ALL data unscoped to `FACULTY`. | `backend/src/portal-sync/portal-sync.module.ts:149-171` (`scopeStateForViewer`) |
| **SEC-02** | Payment Reconciliation Spoofing | **Critical** | `POST /fees/reconciliation/:txId/resolve` never verifies `txRecord.status`; `ACCOUNTS` can resolve `FAILED` or `INITIATED` transactions as `RECONCILED` without gateway evidence and immediately credit fee dues & confirm exam registrations. | `backend/src/fees/fees.module.ts:842-890` (`resolveReconciliation`) |
| **SEC-03** | Crypto & Auth Default Secret Fallbacks | **High** | `FIELD_ENCRYPTION_KEY` silently falls back to hardcoded `DEFAULT_HEX_KEY` even in production (`crypto.util.ts:3-6`); `verifyRazorpayPayment` falls back to hardcoded `DUMMY_RZP_SECRET` if `RAZORPAY_KEY_SECRET` is missing (`fees.module.ts:320-336`); `DEV_JWT_SECRET` fallback exists (`auth.constants.ts:1-9`, gated by `NODE_ENV=production`). | `crypto.util.ts:3-8`, `fees.module.ts:320-336`, `auth.constants.ts:1-9` |
| **SEC-04** | Cross-Exam & Cross-Faculty IDORs | **High** | Missing ownership/scope filters: `verifyHallTicket`/`revokeHallTicket` lack `examId`; `GET /assignments/:id`, `submissions/:studentId`, `extensions` skip `facultyId`; `GET /document-requests` has no `@Roles`; `GET /student-documents` & `PATCH .../review` allow any `FACULTY`; `GET /attendance/sessions` & `/summary` allow any `FACULTY`. | `examinations.module.ts:2040,2059`; `assignments.module.ts:490,648,704`; `requests.module.ts:452,531,547`; `attendance.module.ts:592,639` |
| **SEC-05** | Results Approval Bypass | **High** | `POST /examinations/:id/results/correct-published` (`results.module.ts:851`) and `POST /marks/correction-requests/:id/review` (`assessments.module.ts:879`) permit `EXAMINATION` to modify published `MarksRecord`/`MarksMemo` without `SUPER_ADMIN` approval; legacy `POST /examinations/:id/timetable/approve` (`examinations.module.ts:1038`) publishes timetable without `SUPER_ADMIN`. | `results.module.ts:851`; `assessments.module.ts:879`; `examinations.module.ts:1038` |
| **SEC-06** | Plaintext Default Passwords in Frontend Bundle | **Medium** | `frontend/src/app/page.tsx:17-23` and `frontend/src/data/seed.ts:38-127` ship role demo credentials/passwords in client JS bundles; non-prod deployments or seeded accounts remain exposed if credentials aren't rotated. | `frontend/src/app/page.tsx:17-23`, `frontend/src/data/seed.ts:38-127` |
| **SEC-07** | Historical Integrity & Profile Mismatch | **Medium** | 2 of 5 `FACULTY` users in live PostgreSQL have no `Faculty` row (`facultyId = null`). Published `MarksMemo` PDFs become stale after `MarksCorrectionRequest` edits; `AuditLog` stores `role` as `String`, and role consolidation merged `COLLEGE_ADMIN`/`EXAM_ADMIN` into `SUPER_ADMIN`. | Live PostgreSQL `"User"` vs `"Faculty"`; `assessments.module.ts:879` |

---

## 12. Test and Verification Results

### 12.1 Safe Static, Unit & Read-Only Checks Executed

| Check / Command | Scope | Safe / Read-Only? | Result | What It Proves | What It Does Not Prove |
|---|---|---|---|---|---|
| `cd backend; npx tsc --noEmit` | Full NestJS TypeScript codebase (`src/` + `*.spec.ts`) | Yes (no DB/network/disk output) | **PASS** (`BACKEND_TSC_OK`, exit 0) | Backend types and imports compile cleanly | Does not prove runtime correctness, SQL queries, or frontend contracts |
| `cd backend; npm test` (`jest`) | All 7 backend suites (`41` tests): `domain.spec.ts`, `academic-calendar.spec.ts`, `calendar-exam-workflow.spec.ts`, `stages-2-to-6-workflow.spec.ts`, `tech-spec-v2-workflow.spec.ts`, `portal-sync.spec.ts`, `security-storage-workflow.spec.ts` | **Verified SAFE** (all use in-memory Prisma/Storage stubs, zero external DB/network/email writes) | **PASS** (`7/7 suites passed, 41/41 tests passed`, 41.65s) | Unit math (`domain.util`, crypto, PDF) & mocked controller/guard logic pass for tested scenarios | Does not test live Supabase PostgreSQL, live HTTP validation pipes, live Razorpay, frontend UI wiring, Supplementary backlog logic, or `AssessmentsModule` <-> `ResultsModule` bridge |
| `cd frontend; npx tsc --noEmit` | Full Next.js TypeScript codebase (`src/`) | Yes (no emit) | **PASS** (`FRONTEND_TSC_OK`, exit 0) | Frontend TS compiles against declared `apiClient.ts` types *(note: types in `apiClient.ts` themselves contain mismatched field names like `seatLabel` & `subjectBreakdown`!)* | Does not catch runtime DTO mismatches against actual backend responses |
| `cd frontend; npm run lint` (`eslint`) | Frontend `eslint` rules | Yes (read-only lint) | **FAIL** (`24` problems: **18 errors**, **6 warnings**) | Identifies `18` `react-hooks/set-state-in-effect` errors and `6` `@typescript-eslint/no-unused-vars` warnings across `frontend/src/components/faculty/*` (`AcademicAnalytics`, `AssessmentManagement`, `ExaminationEvaluation`, `FacultySettings`, `InvigilationDuties`, `MarksEntryGradebook`, `ReportsDownloads`, `RevaluationRequests`, `RoomSeatingDetails`, `StudentQueries`, `SubjectSyllabusTab`) | — |
| Read-Only PostgreSQL SQL Inspection (via `PrismaClient` `$queryRawUnsafe` on port `6543`) | Live Supabase schema (`pg_tables`, `pg_enum`), table counts (135 tables), role counts, FK orphan & duplicate aggregates | **Yes (100% read-only `SELECT`s, 0 PII printed)** | **PASS** (exit 0) | Confirms 135/135 tables exist, 5 active `UserRole` values, 0 legacy roles in `User`/`AuditLog`, 0 orphan FKs on core links, 2 `FACULTY` users missing `Faculty` profiles, and `_prisma_migrations` absent | Does not execute live API write requests |

### 12.2 Blocked Verifications (`BLOCKED – NOT VERIFIED` due to Read-Only Constraint)
- **Live Razorpay Checkout & Webhook Execution:** Cannot invoke live order payment, webhook replay, or refund against connected PostgreSQL/Razorpay (`Workflow 4`). *Required isolated test:* Run NestJS e2e with test Razorpay webhook secrets against an isolated disposable PostgreSQL test DB.
- **Live Supabase Storage Upload & HTTP Signed URL Fetch:** Cannot upload real files or test bucket ACLs in connected Supabase Storage (`Workflows 4, 5, 7, 8, 9`). *Required isolated test:* Authenticated upload + HTTP GET on returned `signedUrl` in staging bucket.
- **Live Concurrent `POST /students` Roll Number Race & Bulk `.xlsx` Roundtrip:** Cannot insert test students (`Workflow 1`). *Required isolated test:* `Promise.all` parallel `POST /students` against isolated PostgreSQL `READ COMMITTED`.
- **Live Playwright / Browser Multi-Portal Session Handoff:** Cannot mutate live UI state across the 5 browser portals (`Workflows 1–10`). *Required isolated test:* Automated Playwright suite against local isolated backend + test DB.

---

## 13. Issue Register

| Issue ID | Severity | Workflow | Dashboard / Module | Exact Break Point | File & Symbol / Line | API Route | DB Table / Model | User / Business Impact | Evidence | Recommended Next Action |
|---|---|---|---|---|---|---|---|---|---|---|
| **ISS-01** | **Critical** | W3 | Student / Attendance | UI reads `minRequiredPct` & `subjectBreakdown`/`meetsRequirement`; backend returns `thresholdPct` & `subjects`/`shortage` | `frontend/src/lib/apiClient.ts:1436`, `student/page.tsx:322,1378-1409` vs `attendance.module.ts:163-211` (`buildStudentSummary`) | `GET /api/v1/students/me/attendance` | `AttendanceSession`, `AttendanceRecord` | Student subject attendance table always shows `"No attendance records yet"` | Verified mismatch in both files | Align frontend `StudentAttendanceSummaryApi` and `student/page.tsx` to `thresholdPct` / `subjects` (or expose aliases in backend) |
| **ISS-02** | **Critical** | W1, W3, W8, W9 | Faculty / Multiple | `faculty/page.tsx` reads/writes `CmsContext` (`state.*`) instead of normalized REST APIs for students, timetable, attendance, assignments & docs | `frontend/src/app/faculty/page.tsx:291,369,1286,1935,2327,2951` | `/faculty/subjects/:id/students`, `/faculty/me/timetable`, `/faculty/assignments`, `/student-documents` | `Student`, `Assignment*`, `StudentDocumentSubmission` | Student assignment/doc uploads & new Admin students are invisible to Faculty; local spreadsheet import skips DB | Verified direct imports/handlers in `faculty/page.tsx` | Replace remaining `CmsContext` reads/writes in `faculty/page.tsx` with normalized `apiClient.ts` calls |
| **ISS-03** | **Critical** | W1, Auth | System / Portal Sync | `GET /portal/state` exposes full student roster (`rollNumber`, `name`, `email`) to `STUDENT` and unmasked workspace to any `FACULTY` | `backend/src/portal-sync/portal-sync.module.ts:149-171` (`scopeStateForViewer`) | `GET /api/v1/portal/state` | `portal_workspace_states` | Cross-student & cross-department directory exposure | Verified `scopeStateForViewer` lines 149-171 | Retire `/portal/state` dependency from dashboards and strip directory data for non-admins |
| **ISS-04** | **Critical** | W7 | Faculty / Exam / Results | Two disconnected IA pipelines: `AssessmentsModule` (`AssessmentMark`) never feeds `ResultsController` (`InternalAssessmentResult`) | `assessments.module.ts` vs `results.module.ts:200-203` (`upsertComputedMarkRecord`) | `POST/PUT /assessments/*` vs `POST /examinations/:id/faculty-marks` | `assessment_marks` vs `InternalAssessmentResult` | Marks entered in Assessment & Gradebook UI never carry over into final Exam results | Live DB: `assessment_marks: 8`, `InternalAssessment*: 0`; code verified | Consolidate or automatically sync finalized weighted `AssessmentMark` totals into `InternalAssessmentResult` (scoped by `semesterId`) |
| **ISS-05** | **Critical** | W7 | Faculty / Exam / Results | Competing external marks endpoints check different auth tables and `PUT /faculty-marks` skips IA+Ext merge leaving nulls | `results.module.ts:322` (`POST`) vs `L1488-1565` (`PUT saveFacultyExamMarks`) | `POST` & `PUT /api/v1/examinations/:id/faculty-marks` | `MarksRecord`, `FacultyAllocation`, `ExamFacultyAuthorization` | Marks saved via `PUT` lose IA weightage, external separation & `gradePoints` | Direct read `results.module.ts:1488-1565` | Unify both endpoints under one authorization rule and shared combined-marks computation |
| **ISS-06** | **Critical** | W4 | Accounts / Finance | `resolveReconciliation` allows marking `FAILED`/`INITIATED` transactions as `RECONCILED` with no gateway proof and leaves `PaymentOrder.status` stale | `backend/src/fees/fees.module.ts:842-890` (`resolveReconciliation`) | `POST /api/v1/fees/reconciliation/:txId/resolve` | `PaymentTransaction`, `StudentFeeRecord`, `PaymentOrder` | Fake manual payment settlement possible without gateway clearance | Direct read `fees.module.ts:842-890` | Restrict reconciliation transitions to `PENDING`/`RECONCILIATION_REQUIRED` with required reference & update `PaymentOrder` |
| **ISS-07** | **Critical** | W4 | Student / Fees | Live Razorpay checkout modal JS is `NOT IMPLEMENTED`; non-dummy orders fail immediately in browser | `frontend/src/app/student/page.tsx:480-484` (`startRzpScan`) | `POST /api/v1/fees/razorpay/order` | `PaymentOrder` | Live online payments unusable in production | Direct read `student/page.tsx:480-484` | Integrate Razorpay Checkout JS SDK (`window.Razorpay`) when `mode !== 'dummy'` |
| **ISS-08** | **High** | W3, W4, W5 | Exam / Attendance / Fees | Attendance changes/corrections and Fee/Condonation payments NEVER recalculate `EligibilityRecord`; condonation uses stale `elig.feeCleared` | `attendance.module.ts` & `fees.module.ts:927-981` vs `examinations.module.ts:810` | `POST /attendance/corrections/:id/review`, `POST /fees/razorpay/*` | `EligibilityRecord` | Students remain blocked/stale in eligibility until manual batch re-run | Direct read `fees.module.ts:927-981` | Trigger `evaluateExamInternal` for active exam(s) upon attendance correction or fee settlement & query live dues on condonation |
| **ISS-09** | **High** | W4, W5, W10 | Student / Exam / Fees | `register()` scopes `EXAMINATION_FEE` by `semesterId` instead of `examId` (Regular/Supplementary collision) & ignores `extendedDeadline` expiry | `backend/src/examinations/examinations.module.ts:593,632-635` | `POST /api/v1/examinations/:id/register` | `StudentFeeRecord`, `FeeExtensionRequest`, `ExamRegistration` | Regular fee payment falsely clears Supplementary fee in same semester | Direct read `examinations.module.ts:593,632` | Link `StudentFeeRecord` / `FeeStructure` to `examId` and validate `extendedDeadline >= todayIst` |
| **ISS-10** | **High** | W3, W5 | Exam / Attendance | `computeAttendancePct(0,0)` returns `100`, treating unrecorded/0-session subjects as `100%` eligible; `register()`, `precheck`, and `evaluateExamInternal` diverge | `domain.util.ts:8`; `examinations.module.ts:466,622,850` | `/eligibility-precheck`, `/register`, `/eligibility/check` | `EligibilityRecord` | Students without any recorded attendance classes become eligible for exams/hall tickets | Verified `attendance.module.ts` + `examinations.module.ts:622` | Unify eligibility calculator and handle `conducted === 0` via explicit policy (`REVIEW_REQUIRED` / pending) |
| **ISS-11** | **High** | W6 | Student / Seating | Student exam schedule renders `Seat undefined` due to `seatLabel` vs `seatNumber` contract mismatch | `frontend/src/lib/apiClient.ts:1713`, `student/page.tsx:1361` | `GET /api/v1/exam-schedule/me` | `SeatingAllocation` | Students cannot see seat numbers on Exam Schedule card | Direct read `student/page.tsx:1361` | Change `seatLabel` to `seatNumber` in `apiClient.ts` & `student/page.tsx` |
| **ISS-12** | **High** | W6 | Exam / Seating | `generateSeating` unconditionally `deleteMany` overwrites approved/manual seats; `reassignSeat` skips cross-slot same-shift seat conflict & bounds | `backend/src/examinations/examinations.module.ts:1231,1258-1321` | `POST /seating/generate`, `PATCH /seating/allocations/:allocationId` | `SeatingPlan`, `SeatingAllocation` | Approved manual seat changes silently lost; two subjects in same shift can share a physical seat | Direct read `examinations.module.ts:1258-1321` | Guard `deleteMany` against `PUBLISHED`/manual edits; check conflict by `(date, shift, roomId, seatNumber)` + room bounds + reset `approved: false` |
| **ISS-13** | **High** | W7 | Faculty / Exam / Results | Malpractice `'MP'` counted as `PASSED` in fallback SGPA & `GET /results/faculty`; `EXAMINATION` can edit published results & `MarksCorrectionRequest` fails to re-render Memo PDF | `domain.util.ts:1027`; `results.module.ts:852,1085`; `assessments.module.ts:879-969` | `POST /results/correct-published`, `POST /marks/correction-requests/:id/review` | `MarksRecord`, `MarksMemo` | Malpractice candidates marked Pass; published memos show stale PDF marks & bypass Super Admin | Direct read `results.module.ts:852` | Add `'MP'` to failure exclusion list, enforce `SUPER_ADMIN` approval for post-pub changes, and re-run `renderMemoArtifact` |
| **ISS-14** | **High** | W4, W5, W7, W8, W9 | Shared / File Storage | `StorageService.getSignedUrl` returns unfetchable `local-private://` / `private-ref://` without any HTTP download route | `backend/src/common/storage.module.ts:36-47,128` | N/A (missing proxy download route) | `Receipt`, `HallTicket`, `MarksMemo`, `Certificate`, `AssignmentSubmissionFile`, `StudentDocumentSubmission` | File downloads fail outside configured Supabase Storage | Direct read `storage.module.ts:36-47,128` | Add authenticated controller stream endpoint serving local/storage objects and check ownership |
| **ISS-15** | **High** | W1 | Super Admin / Students | `RollNumberConfig.nextSequence` updated without row lock (`FOR UPDATE`), racing on concurrent student registration | `backend/src/students/students.module.ts:346-367` (`registerStudentTx`) | `POST /api/v1/students` | `RollNumberConfig`, `Student` | Concurrent student creation throws duplicate key / `ConflictException` | Verified in `students.module.ts:346-367` | Use atomic `UPDATE ... RETURNING` or pessimistic row lock on `RollNumberConfig` |
| **ISS-16** | **High** | W2 | Exam / Admin / Timetable | Legacy `POST /examinations/:id/timetable/approve` (`@Roles(EXAMINATION)`) & `/schedule/generate` bypass `SUPER_ADMIN` approval and populate `ExamTimetableSlot` instead of `ExaminationTimetableVersion` | `examinations.module.ts:1038,1401`; `examination/page.tsx:972,2203` | `POST /examinations/:id/timetable/approve` | `ExamTimetableSlot` vs `ExaminationTimetableVersion` | Bypasses Super Admin governance; splits student/faculty schedule sources | Verified across W2 audit | Deprecate legacy slot publish endpoints and unify around `ExamPlanningService` versioned flow |
| **ISS-17** | **High** | W5, W8, W9 | Security / IDORs | Cross-exam ticket verify/revoke IDOR; unscoped Faculty read on `assignments/:id` & `student-documents`; `@Roles` missing on `GET /document-requests`; deadline/batch unenforced | `examinations.module.ts:2040,2059`; `assignments.module.ts:490`; `requests.module.ts:452,458,531,547` | Multiple | `HallTicket`, `Assignment`, `DocumentRequest`, `StudentDocumentSubmission` | Cross-exam modification & unauthorized access to student files / assignments | Direct reads verified | Enforce `examId`, `facultyId`, `batchId`, `deadline`, and `@Roles` on every affected handler |
| **ISS-18** | **High** | W4, Crypto | Security / Env Defaults | `FIELD_ENCRYPTION_KEY` uses hardcoded `DEFAULT_HEX_KEY`; `verifyRazorpayPayment` falls back to `DUMMY_RZP_SECRET` | `crypto.util.ts:3-8`; `fees.module.ts:320-336` | `POST /fees/razorpay/verify`, `GET /students/:id/emergency-contacts` | `Student.aadhaarEncrypted`, `PaymentOrder` | Weak predictable encryption/signature verification if env vars omitted | Direct reads verified | Fail closed in production/non-dev when `FIELD_ENCRYPTION_KEY` or `RAZORPAY_KEY_SECRET` is absent |
| **ISS-19** | **Medium** | W9 | Super Admin / Documents | `admin/page.tsx:1056` reads `ds.documentRequestId` (`undefined`) instead of `ds.requestId`; Admin & Faculty UIs show no `signedUrl` link to view uploaded doc | `frontend/src/app/admin/page.tsx:1056,4190`; `faculty/page.tsx:2960` | `GET /api/v1/student-documents` | `StudentDocumentSubmission` | Admin & Faculty review documents blind without inspecting uploaded bytes | Direct trace in W9 | Fix field mapping to `requestId` and render authenticated download button using `signedUrl` |
| **ISS-20** | **Medium** | W8 | Student / Faculty / Assignments | `Assignment.allowLateSubmission` is never checked in `submitMyAssignment` (`evaluateSubmissionWindow`), blocking late turn-ins regardless of setting | `assignments.module.ts:418,993`; `domain.util.ts:600-616` | `POST /api/v1/students/me/assignments/:id/submissions` | `Assignment`, `AssignmentSubmission` | `allowLateSubmission: true` flag has zero effect without manual extension | Direct read `assignments.module.ts:993` | Respect `assignment.allowLateSubmission` with `isLate: true` when past deadline |
| **ISS-21** | **Medium** | W10 | Student / Supplementary | `student/page.tsx:1504` submits hardcoded `defaultSubIds` ignoring student checkboxes on paid supplementary registration; passed subjects not blocked | `frontend/src/app/student/page.tsx:1504`; `examinations.module.ts:555-589,2139` | `POST /examinations/:id/register`, `GET /students/me/supplementary` | `ExamRegistration`, `MarksRecord` | Student's selected supplementary subjects discarded when registering with fee | Verified trace in W10 | Pass `currentSelection` on click; validate failed `MarksRecord` subjects server-side |
| **ISS-22** | **Medium** | Auth | Cross-Portal / Shell | `DashboardShell.tsx:516` calls local `changePassword()` (`CmsContext.tsx:643`) which never calls `POST /auth/change-password` | `DashboardShell.tsx:516`; `CmsContext.tsx:643` | `POST /api/v1/auth/change-password` | `User` | Global shell password reset does not update `User.passwordHash` in PostgreSQL | Direct read `DashboardShell.tsx:516` | Wire `DashboardShell` reset form directly to `authChangePasswordApi` |
| **ISS-23** | **Medium** | W2 | Super Admin / Calendar | `saveStructuredDraft` allows mutating already `PUBLISHED` calendar without revision/flagging; holiday check misses spanning windows | `academic-calendar.module.ts:595,911` | `PUT /api/v1/academic-calendars/:id/structured-draft` | `AcademicCalendar`, `AcademicCalendarEvent` | Published calendars can be silently edited without incrementing revision or alerting Exam Controller | Verified in W2 | Block `saveStructuredDraft` on `PUBLISHED` status (require `revise`) & fix overlap interval math |
| **ISS-24** | **Medium** | Frontend | Faculty Components | `npm run lint` fails with **18 `react-hooks/set-state-in-effect` errors** & 6 unused-var warnings | `frontend/src/components/faculty/*.tsx` | N/A | N/A | Strict React 19 ESLint checks fail CI builds | Observed `task-5562` ESLint output | Refactor `useEffect` async data loaders inside faculty components |
| **ISS-25** | **Low** | W1, DB | Accounts / Faculty / Auth | `2` active `FACULTY` users in PostgreSQL lack `Faculty` profile rows; `StudentImportError` skips runtime confirm failures; `StudentFeeRecord` lacks unique composite | Live Postgres `"User"`/`"Faculty"`; `students.module.ts:617` | `POST /students/import/:batchId/confirm` | `Faculty`, `StudentImportError`, `StudentFeeRecord` | 2 faculty logins will get 404 `'Faculty profile not linked'` on `/faculty/*` routes | Live Postgres query (`5` Faculty users vs `3` Faculty rows) | Seed/link missing `Faculty` profile rows & record runtime import row errors |

---

## 14. Missing Implementation Register

| Required Feature / Subworkflow | Expected Dashboard | Missing UI / API / Backend / DB / Test Component | Evidence It Is Absent | Impact |
|---|---|---|---|---|
| **Live Razorpay Checkout JS Flow** | Student (`/student`) | Frontend `window.Razorpay` Checkout SDK script/handler when `mode !== 'dummy'` | `student/page.tsx:480-484` hardcodes failure message when `mode !== 'dummy'` | Real online payments cannot be completed by students |
| **Automatic Attendance / Fee -> Eligibility Sync** | Exam / System | Event/service call from `AttendanceController` and `FeesController.settleSuccessfulPayment` to `evaluateExamInternal` | Zero calls to `EligibilityRecord` recomputation on attendance review (`attendance.module.ts`) or `EXAMINATION_FEE` payment (`fees.module.ts:927-951`) | Eligibility records stay outdated, falsely blocking or allowing students |
| **Backlog Discovery, Failed-Subject Filter & Attempt Limits** | Exam / Student (`/examination`, `/student`) | Query deriving failed subjects from `MarksRecord(passed: false)`, attempt counter/limit validator (`attemptNumber` unused) | `listSupplementary` & `mySupplementary` (`examinations.module.ts:2139`) query only `Examination.type = SUPPLEMENTARY`; `attemptNumber` never incremented | Passed subjects can be selected; attempt caps unenforced; manual backlog hunting |
| **Dedicated Supplementary Exam Fee Scope** | Accounts / Exam | `examId` FK / separate structure matching on `StudentFeeRecord` instead of `semesterId + EXAMINATION_FEE` | `examinations.module.ts:632-635` checks only `{ category: EXAMINATION_FEE, semesterId }` | Regular fee clearance waives supplementary fee in the same semester |
| **Certificate Revocation & Duplicate Issuance Guard** | Super Admin (`/admin`) | Schema `status`/`revokedAt` columns, revoke/replace endpoints, duplicate check on `(studentId, type)` | `schema.prisma:968-979` & `requests.module.ts:582-694` contain only `GET` and `POST /certificates` | Issued certificates cannot be withdrawn or superseded cleanly |
| **Hall Ticket QR Code Generation & Scanning** | Exam / Student (`/examination`, `/student`) | QR payload/bitmap rendering in `pdf.util.ts` & `HallTicket` verification scanner | `pdf.util.ts` is text/lines only; `HallTicketView` in `PrintableDocs.tsx` unused | Physical hall ticket QR authenticity verification unavailable |
| **Exam Timetable Room/Faculty Conflict & Practical Lab Slots** | Exam (`/examination`) | `roomId`, `facultyId`, `sessionType`, `periodNumbers` columns on `ExaminationTimetableSession` + cross-exam conflict checker | `schema.prisma:2434-2457` & `domain.util.ts:193-313` check single-exam student clashes & holidays only | Overlapping rooms, invigilators, or cross-exam student schedules undetected |
| **Diagonal Seating Adjacency Rule** | Exam (`/examination`) | `DIAGONAL` (`row ± 1 && col ± 1`) mode in `validateHorizontalSeatAdjacency` / `allocateNonAdjacentSeating` | `domain.util.ts:772-924` implements only `HORIZONTAL` & `CHECKERBOARD_2D` | Diagonal same-subject adjacency cannot be enforced if required by policy |
| **Local HTTP Binary Stream Endpoint for Stored Files** | System (`common/storage`) | Controller endpoint calling `StorageService.getLocalObject()` when Supabase Storage is inactive | `storage.module.ts:128` (`getLocalObject`) has 0 callers across `backend/src` | Private PDFs/uploads unusable without external Supabase bucket |
| **Frontend Component & E2E Tests** | All 5 Dashboards | Jest/Vitest/Playwright suites in `frontend/` | 0 `.spec.*` or `.test.*` files in `frontend/`; no `test` script in `frontend/package.json` | UI contract mismatches (`subjectBreakdown`, `seatLabel`, `documentRequestId`) ship undetected |

---

## 15. Workflow Completion Scorecard

| # | Workflow | Step-by-Step Breakdown | Overall Workflow Status | Primary Reason for Status | Blocking Dependencies |
|---|---|---|---|---|---|
| **1** | **Student Registration -> Academic Access** | S1: `PARTIAL`, S2: `BROKEN`, S3: `PARTIAL`, S4: `PARTIAL` (`/portal/state` `BROKEN`), S5: `BROKEN` (Faculty UI) | **PARTIAL – INCOMPLETE** | Atomic single student backend creation works, but roll-number locking races, bulk `.xlsx` omits error persistence, `/portal/state` leaks roster, Faculty UI reads `CmsContext` | Retire `/portal/state` in Faculty UI, add DB lock on `RollNumberConfig` |
| **2** | **Academic Calendar -> Exam Timetable** | S1: `PARTIAL`, S2: `PARTIAL`, S3: `PARTIAL`, S4: `PARTIAL`, S5: `PARTIAL` (Labs `NOT IMPL`), S6: `PARTIAL`, S7: `PASS`, S8: `PARTIAL` | **PARTIAL – INCOMPLETE** | Versioned `AcademicCalendar` -> `ExamPlanning` -> `SUPER_ADMIN` review -> publish works, but legacy `/timetable/approve` bypasses Admin, `saveStructuredDraft` mutates published calendars, conflict checks omit rooms/faculty/cross-exams, Faculty timetable uses `CmsContext` | Deprecate legacy `ExamTimetableSlot` approval path, unify Faculty teaching timetable |
| **3** | **Attendance -> Exam Eligibility** | S1: `BROKEN` (UI), S2: `PARTIAL`, S3: `BROKEN` (DTO mismatch), S4: `PARTIAL` (`0`=100%), S5: `BROKEN` (no recalc), S6: `PASS` | **BROKEN – IMPLEMENTED BUT NOT WORKING** | Student attendance breakdown renders blank (`subjectBreakdown` vs `subjects`); Faculty attendance roster/CSV bypass normalized APIs; zero-session = eligible; attendance edits do not recalculate `EligibilityRecord` | Fix Student DTO mismatch, wire Faculty attendance UI to backend APIs, add eligibility recalculation hook |
| **4** | **Fee Payment -> Exam Eligibility** | S1: `PARTIAL`, S2: `PARTIAL`, S3: `BROKEN` (Live JS `NOT IMPL`), S4: `PARTIAL`, S5: `BROKEN` (Reconciliation & Local URI), S6-7: `BROKEN` | **BROKEN – IMPLEMENTED BUT NOT WORKING** | Live Razorpay checkout missing, `resolveReconciliation` allows unverified `FAILED` settlement, payment/condonation fails to recalculate `EligibilityRecord` and reads stale `feeCleared`, receipt URIs fail offline | Add live Razorpay checkout, lock reconciliation state transitions, trigger live eligibility recalculation |
| **5** | **Exam Registration -> Hall Ticket** | S1: `PASS`, S2: `PARTIAL`, S3-5: `BROKEN`, S6: `PARTIAL`, S7: `PARTIAL` (QR `NOT IMPL`), S8: `PARTIAL` | **PARTIAL – INCOMPLETE** | Core window, registration, PDF generation & student published gating work, but fee check collides by `semesterId`, attendance rules diverge across gates, cross-exam IDOR on verify/revoke, QR unimplemented | Scope exam fees by `examId`, unify attendance gate, fix ticket `examId` query |
| **6** | **Seating Arrangement** | S1-2: `PARTIAL`, S3-4: `PARTIAL` (Diag `NOT IMPL`), S5: `BROKEN` (overwrite & cross-slot collision), S6: `PASS`, S7: `BROKEN` (`seatLabel`) | **BROKEN – IMPLEMENTED BUT NOT WORKING** | Student UI renders `Seat undefined`; re-generation `deleteMany` destroys approved manual seats; manual `reassignSeat` permits cross-subject physical seat collisions in same shift | Fix `seatNumber` in `apiClient.ts`/`student/page.tsx`, protect manual/approved plans, fix cross-slot shift validation |
| **7** | **Internal Marks -> Published Results** | S1-2: `PARTIAL`, S3: `BROKEN` (split IA), S4: `BROKEN` (dual external endpoints), S5: `BROKEN` (`MP`=pass), S6: `PARTIAL`, S7: `BROKEN`, S8: `PARTIAL` | **BROKEN – IMPLEMENTED BUT NOT WORKING** | `AssessmentMark` never syncs to `InternalAssessmentResult`; `PUT /faculty-marks` skips IA merge; `'MP'` counts as Pass; `EXAMINATION` can modify published marks without Super Admin; corrected memos keep stale PDF | Unify IA & External pipelines into single authoritative path, fix `'MP'` failure logic, enforce Super Admin approval + PDF regeneration |
| **8** | **Assignment Creation -> Evaluation** | S1: `PARTIAL`, S2: `PARTIAL`, S3-4: `PARTIAL` (late flag ignored), S5-6: `BROKEN` (Faculty UI `CmsContext` & auth IDOR), S7: `PASS` | **PARTIAL – INCOMPLETE** | Backend + Student portal upload/evaluation-gating work, but Faculty UI reads `CmsContext` so student submissions never show; `allowLateSubmission` unenforced; `GET /assignments/:id` lacks `facultyId` check | Wire Faculty Assignment tabs to `/faculty/assignments` & `/assignments/:id/submissions`, enforce `allowLateSubmission` |
| **9** | **Document Request -> Certificate Availability** | S1-2: `PARTIAL`, S3: `PARTIAL`, S4: `BROKEN` (Faculty UI & Admin `documentRequestId`), S5: `PARTIAL` (Revoke `NOT IMPL`), S6: `PARTIAL` | **PARTIAL – INCOMPLETE** | Real byte storage & both certificate issuance modes + Student download work, but Faculty review UI reads `CmsContext`, Admin maps `documentRequestId` (`undefined`), reviewers lack file view link, `/document-requests` lacks `@Roles` | Fix `requestId` mapping, wire Faculty docs tab to `/student-documents`, add `signedUrl` link & `@Roles` |
| **10** | **Supplementary Examination** | S1: `NOT IMPL` (auto backlog), S2: `BROKEN` (UI selection), S3: `PARTIAL` (attempt cap `NOT IMPL`), S4: `BROKEN` (fee collision), S5: `PARTIAL`, S6-8: `PARTIAL` | **PARTIAL – INCOMPLETE** | Allows Active & Passed-Out candidates to register, run timetable/seating/hall tickets, & publish isolated memos/archive updates; lacks backlog auto-discovery, passed-subject block, exam-scoped fee, attempt caps, & active backlog reconciliation | Add `MarksRecord` backlog validation & `examId` fee linkage, fix `student/page.tsx:1504` checkbox submission |

---

## 16. Recommended Implementation Order

*(Advisory sequence only — no changes made during this audit)*

1. **Phase 1 — Security, Data Isolation & Integrity Fixes (Immediate):**
   - Strip global directory/unscoped data from `GET /api/v1/portal/state` and plan deprecation of `CmsContext` `/portal/state` snapshot writes.
   - Add missing ownership/`examId`/`facultyId`/`@Roles` guards on `HallTicket` verify/revoke, `AssignmentsController` reads, `RequestsController` document requests/submissions, and `AttendanceController` queries.
   - Guard `resolveReconciliation` against unverified `FAILED`/`INITIATED` settlement, remove silent `DEFAULT_HEX_KEY` / `DUMMY_RZP_SECRET` fallbacks outside local test environments, and restrict published result modifications strictly to `SUPER_ADMIN`.
   - Fix `DashboardShell` password reset to call `POST /auth/change-password`, and link the 2 unlinked `FACULTY` `User` accounts to `Faculty` records.
2. **Phase 2 — Foundational Identity, Enrolment & Storage Download Proxy:**
   - Replace `RollNumberConfig` `nextSequence` read+increment with atomic row locking (`FOR UPDATE`).
   - Add an authenticated HTTP file download endpoint backed by `StorageService` (handling both Supabase signed URLs and `localObjects` cleanly).
3. **Phase 3 — Calendar, Attendance, Fees & Eligibility Synchronization:**
   - Fix the Student Attendance DTO mismatch (`thresholdPct`/`subjects`) and wire `faculty/page.tsx` attendance, timetable, and roster views exclusively to normalized backend APIs.
   - Fix `EligibilityRecord` recomputation triggers inside attendance session/correction review and `FeesService.settleSuccessfulPayment`; stop treating `0` conducted classes as `100%` eligible.
   - Implement live Razorpay Checkout JS modal on `student/page.tsx`, idempotency lookup in `createRazorpayOrder`, and lock `saveStructuredDraft` against mutating `PUBLISHED` calendars.
4. **Phase 4 — Examination Registration, Timetable Versioning, Seating & Hall Tickets:**
   - Retire legacy `/examinations/:id/timetable/approve` & `/schedule/generate` bypasses; add room/faculty/cross-exam conflict checks to `ExamPlanningService`.
   - Fix `student/page.tsx` `seatLabel` -> `seatNumber`; protect `PUBLISHED`/manual seating from `generateSeating` `deleteMany` wipes; fix cross-slot shift seat conflicts in `reassignSeat`.
   - Add `examId` scoping to `EXAMINATION_FEE` dues; implement QR payload generation in `pdf.util.ts` and hall ticket PDFs.
5. **Phase 5 — Internal Assessment, Marks & Result Publication Unification:**
   - Connect `AssessmentsModule` (`AssessmentMark`) outputs directly into `InternalAssessmentResult` (scoped by `semesterId`).
   - Collapse `POST` & `PUT /examinations/:id/faculty-marks` into one combined-marks handler; exclude `'MP'` from pass logic in all paths; re-render `MarksMemo` PDF upon post-publication corrections or revaluation completion.
6. **Phase 6 — Assignments, Documents, Certificates, Supplementary & CI Health:**
   - Wire Faculty Assignments and Document Review tabs to backend endpoints; fix `admin/page.tsx` `requestId` mapping & add reviewer document preview links; enforce `Assignment.allowLateSubmission` & `DocumentRequest.deadline`/`batchId`.
   - Implement automatic supplementary backlog discovery, failed-subject validation, attempt tracking, `student/page.tsx:1504` subject selection fix, active backlog memo reconciliation, certificate revoke/replace support, and resolve the 18 ESLint hook errors + add frontend automated tests.

---

## 17. Final Conclusion

- **Per-Dashboard Compliance Verdict:**
  - **Super Admin Dashboard:** **Largely Aligned (Backend-First)** — normalized APIs exist across governance, users, calendar oversight, student/faculty setup, and result approval; gaps center on bulk student validation persistence, roll-number concurrency locking, `documentRequestId` mapping bug, and certificate revocation.
  - **Examination Dashboard:** **Functionally Rich but Split Across Legacy/V2 Paths** — versioned planning, seating, hall tickets, results, revaluation, and archive queries exist, but legacy timetable/slot endpoints bypass Super Admin approval, `reassignSeat`/re-generation has destructive/collision defects, `correct-published` exceeds governance boundary, and automatic supplementary backlog tracking is missing.
  - **Accounts Dashboard:** **Mostly Aligned** — reads/writes normalized fee structures, orders, transactions, webhook/HMAC verification, and receipts; critically undermined by missing live Razorpay frontend checkout, overly permissive `resolveReconciliation`, missing `examId` scoping on exam fees, and missing eligibility recalculation on payment.
  - **Faculty Dashboard:** **Split-Brain Architecture** — newer subcomponents (`Assessments`, `MarksEntryGradebook`, `Syllabus`, `Evaluation`, `Invigilation`, `Queries`, `Analytics`, `Reports`) use normalized APIs *(with ESLint hook errors and `Assessment`->`IA` disconnect)*, while core teaching timetable, student rosters, attendance sheets, assignments, and document reviews in `faculty/page.tsx` remain stuck on `CmsContext` snapshots.
  - **Student Dashboard:** **Backend-Backed with Critical DTO Mismatches** — properly uses `/students/me*`, `/fees/me`, `/results/me*`, `/assignments`, and `/certificates/me`, but fails on attendance display (`subjectBreakdown` vs `subjects`), seating display (`seatLabel` vs `seatNumber`), live Razorpay checkout, and supplementary paid checkbox submission.

- **End-to-End 10-Workflow Verdict:**
  - **0 workflows** are currently **PASS – VERIFIED** end-to-end across all 5 portals without break points.
  - **Workflows 1, 2, 5, 8, 9, 10** are **PARTIAL – INCOMPLETE** (core normalized backend spines work, blocked by targeted UI-API disconnects, legacy paths, or missing policy checks).
  - **Workflows 3, 4, 6, 7** are **BROKEN – IMPLEMENTED BUT NOT WORKING** end-to-end due to critical runtime UI/DTO mismatches, unimplemented live payment checkout, destructive/colliding seating mutations, disconnected Internal Assessment / External Marks silos, and missing automated recalculation hooks.

- **Prerequisites Before Feature Implementation / Fixes Begin:**
  1. Complete formal database migration tracking (`prisma migrate` baseline reconciling `_prisma_migrations` with current 135 Supabase tables).
  2. Link the 2 unlinked active `FACULTY` user accounts to `Faculty` rows in DB.
  3. Set explicit policy decisions for: `0`-session attendance eligibility handling, max supplementary exam attempts, diagonal vs 2D checkerboard seating adjacency, and full removal of `/portal/state` legacy sync.

---

## 18. Appendix: Evidence Index

### 18.1 Backend Modules, Controllers & Verified Route Counts (387 Total Routes)
- `backend/src/academic-calendar/academic-calendar.module.ts` (`@Controller('academic-calendars')`, 15 routes)
- `backend/src/academics/academics.module.ts` (`@Controller()`, 19 routes)
- `backend/src/admin/admin.module.ts` (`@Controller('admin')`, 8 routes)
- `backend/src/assessments/assessments.module.ts` (`@Controller()`, 14 routes)
- `backend/src/assignments/assignments.module.ts` (`@Controller('internal-assessment')`, `@Controller()`, 25 routes)
- `backend/src/attendance/attendance.module.ts` (`@Controller()`, 31 routes)
- `backend/src/auth/auth.controller.ts` (`@Controller('auth')`, 7 routes)
- `backend/src/curriculum/curriculum.module.ts` (`@Controller()`, 28 routes)
- `backend/src/evaluation/evaluation.module.ts` (`@Controller('evaluation')`, 5 routes)
- `backend/src/examinations/exam-planning.controller.ts` (`@Controller()`, 21 routes)
- `backend/src/examinations/examinations.module.ts` (`@Controller()`, 45 routes)
- `backend/src/faculty/faculty.module.ts` (`@Controller()`, 16 routes)
- `backend/src/fees/fees.module.ts` (`@Controller()`, 21 routes)
- `backend/src/health/health.controller.ts` (`@Controller('health')`, 1 route)
- `backend/src/invigilation/invigilation.module.ts` (`@Controller('invigilation')`, 9 routes)
- `backend/src/notifications/notifications.module.ts` (`@Controller()`, 6 routes)
- `backend/src/portal-sync/portal-sync.module.ts` (`@Controller('portal')`, 2 routes)
- `backend/src/queries/queries.module.ts` (`@Controller('queries')`, 8 routes)
- `backend/src/reports/reports.module.ts` (`@Controller('reports')`, 17 routes)
- `backend/src/requests/requests.module.ts` (`@Controller()`, 18 routes)
- `backend/src/results/results.module.ts` (`@Controller()`, 33 routes)
- `backend/src/students/students.module.ts` (`@Controller('students')`, 18 routes)
- `backend/src/timetables/timetables.module.ts` (`@Controller()`, 20 routes)

### 18.2 Shared Backend Utilities & Guards
- `backend/src/main.ts`, `backend/src/app.module.ts`
- `backend/src/auth/auth.constants.ts`, `auth.service.ts`, `decorators.ts`, `jwt-auth.guard.ts`, `jwt.strategy.ts`, `roles.guard.ts`
- `backend/src/common/audit.module.ts`, `crypto.util.ts`, `domain.util.ts`, `http-exception.filter.ts`, `pdf.util.ts`, `settings.util.ts`, `storage.module.ts`

### 18.3 Frontend Pages & Core Modules
- `frontend/src/app/page.tsx`, `layout.tsx`, `admin/page.tsx`, `examination/page.tsx`, `accounts/page.tsx`, `faculty/page.tsx`, `student/page.tsx`
- `frontend/src/context/CmsContext.tsx`, `lib/apiClient.ts`, `lib/cmsUtils.ts`, `types/cms.ts`, `data/seed.ts`
- `frontend/src/components/layout/DashboardShell.tsx`, `ui/SharedUI.tsx`, `ui/PrintableDocs.tsx`
- `frontend/src/components/admin/{AdminResultVerification,ExamFacultyBridge}.tsx`
- `frontend/src/components/calendar/{AdminCalendarBuilderForm,AdminCalendarOversightPanel,ExamPlanningTimetablePanel,PublishedCalendarDetailView,PublishedScheduleAndCalendarPanel}.tsx`
- `frontend/src/components/exam/{AdminExamStagesPanel,ControllerStagesPanel,FacultyExternalMarksPanel,StudentExamLifecyclePanel,TechSpecV2Panels}.tsx`
- `frontend/src/components/faculty/{AcademicAnalytics,AssessmentManagement,ExaminationEvaluation,FacultySettings,InvigilationDuties,MarksEntryGradebook,ReportsDownloads,RevaluationRequests,RoomSeatingDetails,StudentQueries,SubjectSyllabusTab}.tsx`

### 18.4 Prisma Migrations, Automated Tests & Env Config Keys
- **Migrations (`backend/prisma/migrations/`):** `20261203_faculty_exam_eval_modules`, `20261203092500_academic_calendar_exam_timetable`, `20261203101500_exam_stages_2_to_6`, `20261203125000_tech_spec_v2_extensions`, `20261203170000_portal_sync_snapshot`, `20261204100000_academic_calendar_foundation`, `20261207163000_consolidate_five_roles` (+ `backend/prisma/supabase_migration.sql`, `schema.prisma`, `seed.ts`).
- **Backend Automated Test Suites (7 suites, 41 tests):** `src/common/domain.spec.ts`, `src/academic-calendar/academic-calendar.spec.ts`, `src/examinations/calendar-exam-workflow.spec.ts`, `src/examinations/stages-2-to-6-workflow.spec.ts`, `src/examinations/tech-spec-v2-workflow.spec.ts`, `src/portal-sync/portal-sync.spec.ts`, `src/security-storage-workflow.spec.ts`.
- **Environment Configuration Keys Observed (`backend/.env`, values redacted):** `NODE_ENV`, `PORT`, `CORS_ORIGIN`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `FIELD_ENCRYPTION_KEY`, `PAYMENT_GATEWAY_WEBHOOK_SECRET`. *(Note: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are unset in `backend/.env`, explaining why live Razorpay checkout is inactive and `verifyRazorpayPayment` hits dummy secret fallback in non-production.)*
