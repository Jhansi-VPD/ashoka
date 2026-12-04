# Student Dashboard Integration, Workflow & Database Audit Report

- **Date**: 2026-12-04
- **Workspace**: Ashoka College Management System (`frontend/` + `backend/`)
- **Verification Scope**: Complete static inspection of frontend and backend modules plus non-destructive read-only inspection of live Supabase PostgreSQL table row counts. Live end-to-end browser click-through execution and mutating HTTP API writes (`POST`/`PATCH`/`PUT`/`DELETE`) were **not** executed in this read-only audit.

---

## Executive Diagnosis: The Root Architectural Blocker ("Two-World Split-Brain")

The codebase currently runs two disconnected persistence architectures side by side:

1. **Normalized NestJS + Prisma Backend**: Dedicated modules exist for Students, Attendance, Assignments, Curriculum/Electives, Class Timetables, Examinations, Eligibility, Hall Tickets, Seating, Results/Memos, Fees/Razorpay, Requests, Certificates, and Notifications.
2. **Monolithic Client State + Snapshot Sync (`CmsContext` → `PUT /portal/state`)**: Nearly all core portal pages (`frontend/src/app/student/page.tsx`, plus core tabs of `faculty/page.tsx`, `accounts/page.tsx`, `admin/page.tsx`, and legacy tabs of `examination/page.tsx`) **never call those dedicated NestJS endpoints**. Instead, they mutate in-memory React state seeded from `frontend/src/data/seed.ts` via `updateState(...)` and push snapshots to `PUT /portal/state` (`frontend/src/context/CmsContext.tsx`).

### Live Supabase PostgreSQL Evidence

A read-only query against the live Supabase database recorded the following row counts:

| Table Group | Observed Live Row Counts |
|---|---|
| Core / Academic / Master | `User: 7`, `Student: 4`, `StudentSubjectEnrolment: 16`, `AcademicCalendar: 1`, `AcademicCalendarEvent: 5`, `ClassTimetableVersion: 1`, `ClassTimetableEntry: 1` |
| Attendance / Exams / Marks / Fees / Notifs | `AttendanceSession: 4`, `AttendanceRecord: 16`, `Examination: 1`, `SeatingAllocation: 8`, `MarksRecord: 4`, `FeeStructure: 1`, `StudentFeeRecord: 1`, `RevaluationRequest: 1`, `Notification: 10` |
| Snapshot & Unpopulated Workflow Tables (`0` rows) | `PortalWorkspaceState: 0`, `Assignment: 0`, `AssignmentSubmission: 0`, `InternalAssessmentResult: 0`, `ExamRegistration: 0`, `EligibilityRecord: 0`, `HallTicket: 0`, `MarksMemo: 0`, `PaymentOrder: 0`, `PaymentTransaction: 0`, `Receipt: 0`, `DocumentRequest: 0`, `StudentDocumentSubmission: 0`, `Certificate: 0`, `StudentRequest: 0`, `ElectiveChangeRequest: 0`, `FeeExtensionRequest: 0`, `AttendanceCorrection: 0` |

Because `PortalWorkspaceState` has `0` rows and non-Admin logins do not bootstrap it (`hydrateFromBackend(authRes.accessToken, role === 'admin', ...)` in `CmsContext.tsx`), Student and Faculty users hydrate `INITIAL_CMS_STATE` (`seed.ts`) instead of Supabase's relational records.

---

## A. Overall Module Status Table (All 15 Student Dashboard Modules)

| # | Student Module / Feature | UI Status | API Status | DB Persistence | Workflow | Overall |
|---|---|---|---|---|---|---|
| 1 | **Auth, Session & `studentId` Binding** | PARTIAL | PARTIAL (bypass on `401`/`403`/`429`) | PARTIAL | FAIL | **FAIL** |
| 2 | **My Profile (Edit Contacts + History)** | PARTIAL | FAIL (never calls `PATCH /students/me/profile`) | PARTIAL (`PortalSyncService` updates fields, skips history table) | FAIL | **FAIL** |
| 3 | **Academic Info & Electives** | PARTIAL | FAIL (never calls `/students/me/electives/*`) | FAIL (`ElectiveChangeRequest: 0` in DB) | FAIL | **FAIL** |
| 4 | **Class Timetable** | PARTIAL | FAIL (never calls `/students/me/class-timetable`) | FAIL (`ClassTimetableEntry: 1` unread by Student UI) | FAIL | **FAIL** |
| 5 | **Attendance** | PARTIAL | FAIL (never calls `/students/me/attendance`) | PARTIAL (reads local snapshot, not live `AttendanceRecord: 16`) | FAIL | **FAIL** |
| 6 | **Assignments & File Submissions** | PARTIAL | FAIL (never calls `/students/me/assignments*`) | FAIL (no bytes sent/stored; `Assignment: 0`, `AssignmentSubmission: 0`) | FAIL | **FAIL** |
| 7 | **Internal Assessment Marks** | PARTIAL | FAIL (not connected to `InternalAssessmentResult`) | FAIL (`InternalAssessmentResult: 0` in DB) | FAIL | **FAIL** |
| 8 | **Exam Schedule & Academic Calendar** | PASS | PARTIAL (`PublishedScheduleAndCalendarPanel` uses real APIs) | PASS (reads `/student/examination-schedule` & `/academic-calendars/published`) | PASS | **PARTIAL** |
| 9 | **Exam Registration & Condonation** | PARTIAL | FAIL (core UI skips `/examinations/:id/register` & `/requests/condonation`) | FAIL (`ExamRegistration: 0`, `EligibilityRecord: 0`; `StudentExamGateAndSeatingPanel` gets bad string ID) | FAIL | **FAIL** |
| 10 | **Hall Ticket & Seating Allocation** | PARTIAL | PARTIAL (`StudentExamGateAndSeatingPanel` calls `/seating/me` with wrong ID) | FAIL (`HallTicket: 0`; `/hall-tickets/me` unused by UI) | FAIL | **FAIL** |
| 11 | **Fee Payment (Razorpay) & Receipts** | PARTIAL | FAIL (client-side dummy secret instead of `/fees/razorpay/*`) | FAIL (`PaymentOrder: 0`, `PaymentTransaction: 0`, `Receipt: 0`) | FAIL | **FAIL** |
| 12 | **Fee Payment Extension Request** | PASS (`StudentExamLifecyclePanel`) | PASS (`POST /fee-extension-requests`, `GET /fee-extension-requests/me`) | PASS (writes/reads `FeeExtensionRequest` in DB) | PARTIAL (blocked if Student lacks backend exam ID) | **PARTIAL** |
| 13 | **Results, SGPA Memos & Revaluation** | PARTIAL | PARTIAL (`StudentSgpaMemosPanel` calls `/results/me` & `/marks-memos/me`; revaluation skips API) | FAIL (`MarksMemo: 0`; revaluation UI does not call `/results/revaluation/request`) | FAIL | **FAIL** |
| 14 | **Document Submission & Certificates** | FAIL | FAIL (UI skips `/document-requests/*` & `/certificates/me`; backend never calls `putObject`) | FAIL (`DocumentRequest: 0`, `Certificate: 0`, no Supabase Storage bytes) | FAIL | **FAIL** |
| 15 | **Notifications & Circulars** | PARTIAL | PARTIAL (`DashboardShell.tsx` calls `/notifications/me` & `/notifications/:id/read`) | PARTIAL (backend notifications persist; `PortalSyncService` hardcodes `readByUserIds: []`) | PARTIAL | **PARTIAL** |

*(Student Academic History: Backend `GET /students/:id/history` exists in `backend/src/students/students.module.ts` and `TechSpecV2Panels` renders passed-out archive in Exam/Admin, while the Student Dashboard `history` tab only renders in-memory `CmsContext` arrays.)*

---

## B. Database Persistence Audit (Module-by-Module)

| Module | Prisma Tables Involved | Dedicated Backend API | What Student UI Actually Calls | Actual Persistence / Reload Behavior |
|---|---|---|---|---|
| **Login & Hydrate** | `User`, `Student`, `PortalWorkspaceState` | `POST /auth/login`, `GET /portal/state` | `frontend/src/context/CmsContext.tsx` (`lines 478-535`) | `PortalWorkspaceState` has `0` rows. Non-admin `hydrateFromBackend(..., false, ...)` does not initialize workspace state, so Student falls back to `INITIAL_CMS_STATE` (`seed.ts`). Also maps `refId` to local `'stu-1'` instead of Supabase `Student.id` UUID `'3fa389b0-7c92-482b-830d-f2456fd71672'`. |
| **My Profile** | `Student`, `StudentProfileHistory` | `GET /students/me`, `PATCH /students/me/profile` | `handleSaveProfile` (`frontend/src/app/student/page.tsx:296`) → `updateState` → `PUT /portal/state` | `PortalSyncService.persistRelationalRecords` (`portal-sync.module.ts:752-770`) updates 6 contact columns on `Student`, but **skips `StudentProfileHistory`** and **skips field validation rules**. |
| **Academic & Electives** | `StudentSubjectEnrolment`, `ElectiveGroup`, `StudentElectiveSelection`, `ElectiveChangeRequest` | `GET /students/me/electives/available`, `POST /students/me/electives/select`, `POST /students/me/electives/change-requests` | `handleElectiveRequest` (`student/page.tsx:354`) → `updateState` | **Never persists to `ElectiveChangeRequest` or `StudentElectiveSelection`**. `PortalSyncService.persistRelationalRecords` (`lines 728-1002`) has no relational write logic for electives. |
| **Class Timetable** | `ClassTimetableVersion`, `ClassTimetableEntry` | `GET /students/me/class-timetable` | Static `state.classTimetableEntries` in `student/page.tsx` | **Not persisted by `PortalSyncService`**. Supabase has `1` `ClassTimetableVersion` & `1` `ClassTimetableEntry`, invisible to Student Dashboard. |
| **Attendance** | `AttendanceSession`, `AttendanceRecord`, `AttendanceCorrection` | `GET /students/me/attendance` | Reads `state.attendanceSessions` in `student/page.tsx` | Faculty UI marks attendance via `updateState` (not `POST /attendance/sessions`). Even if Faculty uses backend endpoints, Student never fetches `/students/me/attendance`. |
| **Assignments & IA** | `Assignment`, `AssignmentSubmission`, `AssignmentEvaluation`, `InternalAssessmentResult` | `GET /students/me/assignments`, `POST /students/me/assignments/:id/submissions` | `handleUploadAssignmentFile` (`student/page.tsx:2277`) → `updateState` | Only saves `{ fileName, fileType, fileSizeKb }` in snapshot/`localStorage`. **Zero file bytes uploaded** to Supabase Storage (`StorageService.putObject`), zero rows in `Assignment` / `AssignmentSubmission` / `InternalAssessmentResult`. |
| **Exam Reg & Condonation** | `Examination`, `ExamRegistration`, `EligibilityRecord`, `StudentRequest`, `CondonationRequest` | `POST /examinations/:id/register`, `GET /examinations/:id/eligibility/precheck`, `POST /requests/condonation` | `handleExamRegister` (`L394`), `handleCondonationRequest` (`L485`) via `updateState`; `StudentExamGateAndSeatingPanel` calls `precheckExamEligibilityApi(activeExamId)` | `PortalSyncService` never syncs `ExamRegistration`, `EligibilityRecord`, or `StudentRequest`. Additionally, `student/page.tsx:1686` passes `applicableExams[0]?.id` (local string ID from seed state) to `StudentExamGateAndSeatingPanel`, causing backend UUID check failure caught silently at `StudentExamLifecyclePanel.tsx:56-58`. |
| **Hall Tickets & Seating** | `HallTicket`, `SeatingAllocation` | `GET /hall-tickets/me`, `GET /examinations/:id/seating/me` | Legacy `HallTicketView` reads `state.hallTickets`; `StudentExamGateAndSeatingPanel` calls `getMyExamSeatingApi(activeExamId)` | `HallTicket: 0` rows in DB. `SeatingAllocation: 8` rows exist in DB, unreachable because `activeExamId` passed from `student/page.tsx:1686` is not the DB UUID. |
| **Fees & Receipts** | `FeeStructure`, `StudentFeeRecord`, `PaymentOrder`, `PaymentTransaction`, `Receipt` | `GET /fees/me`, `POST /fees/razorpay/order`, `/fees/razorpay/scan`, `/fees/razorpay/verify`, `GET /receipts/me` | `openRzpCheckout` (`L599`), `startRzpScan` (`L613`), `confirmRzpPay` (`L631`) via `CmsContext` dummy functions + `updateState` | `PaymentOrder: 0`, `PaymentTransaction: 0`, `Receipt: 0` in DB. `PortalSyncService` does **not** persist `Receipt` or `PaymentOrder`, and PDF receipts in Supabase Storage (`renderReceiptArtifact`) are never triggered. |
| **Results & Revaluation** | `MarksRecord`, `MarksMemo`, `RevaluationRequest` | `GET /results/me`, `GET /marks-memos/me`, `POST /results/revaluation/request` | Legacy tab uses `state.marksRecords` + `updateState`; `StudentSgpaMemosPanel` (`L2019`) calls `getMyMarksMemosApi()` & `getMyResultsApi()` | SGPA/Memos panel works only when `MarksMemo` rows exist (`0` rows in DB). Revaluation button writes to `CmsContext` only — never calls `/results/revaluation/request`, even though `RevaluationRequest` has `1` row in DB. |
| **Docs & Certificates** | `DocumentRequest`, `StudentDocumentSubmission`, `Certificate` | `POST /document-requests/:id/submit`, `GET /certificates/me` | `handleDocumentSubmit` (`student/page.tsx:536`) → `updateState` | **Broken both in frontend & backend**: UI accepts typed demo filenames (`"Or Enter File Name (Demo)"` `L2667`), never calls API; backend `requests.module.ts:385` and `issueCertificate` (`L448`) only call `storage.buildPrivateUri(...)` and **never call `storage.putObject(...)`** to upload actual file/PDF bytes. |

---

## C. Exact Flow Breakages & Blockers by Dashboard

### 1. Student Dashboard (`frontend/src/app/student/page.tsx`, `CmsContext.tsx`)

1. **Identity ID Mismatch on Login (`CmsContext.tsx:490-507`)**: When logging in with backend JWT (`authLoginApi`), `CmsContext` matches `hydratedBackendState.students` by email/name and sets `sessionUser.refId` to `linkedStu.id` (local `'stu-1'` from `seed.ts`) instead of `authRes.user.studentId` (`'3fa389b0-7c92-482b-830d-f2456fd71672'` in Supabase). All Student page filters against `state.students` use `'stu-1'`, while backend endpoints require the UUID.
2. **Offline / 401 Silent Demo Login (`CmsContext.tsx:520-535`)**: If `/auth/login` rejects (`401`/`403`/`429`) OR backend is unreachable, `loginWithBackend` falls back to local `login()`, clears `apiToken = null`, and signs the user in against `INITIAL_CMS_STATE` (`seed.ts`). Edits appear to save locally without ever touching Supabase.
3. **Document Submission Never Uploads Files (`student/page.tsx:536-588, 2650-2684`)**: Only stores filename string in `updateState`; never uploads binary data and never calls `POST /document-requests/:id/submit`.
4. **Razorpay Checkout Runs Client-Side Fake Mode (`student/page.tsx:599-647`, `CmsContext.tsx:910-1075`)**: Calls `createRazorpayOrder`, `simulateQrScan`, and `verifyRazorpayPayment` in React state instead of `POST /fees/razorpay/order`, `/scan`, and `/verify`. The checkout modal (`L2687-2873`) also exposes `<details>` manual buttons (`Verify Successful`, `Simulate Pending`, `Simulate Failure`).
5. **Exam Gate Panel Fed Wrong Exam ID (`student/page.tsx:1686`)**: `<StudentExamGateAndSeatingPanel activeExamId={applicableExams[0]?.id} />` passes a local `CmsState` exam ID rather than a backend `Examination.id` UUID from `/student/examination-schedule` or `/examinations`.
6. **Notification Read-State Partial Persistence**: `DashboardShell.tsx` (`L407`) properly calls `markBackendNotificationReadApi` for `be-` items, but `PortalSyncService.getPortalState` (`portal-sync.module.ts:254`) overlays backend notifications with `readByUserIds: []` hardcoded empty instead of querying `NotificationReadState`.

### 2. Admin Dashboard (`frontend/src/app/admin/page.tsx`, `AdminExamStagesPanel.tsx`, `AdminCalendarOversightPanel.tsx`)

1. **Split Admin Workflow**: Calendar (`AdminCalendarBuilderForm`, `AdminCalendarOversightPanel`), Passed-out Archive, Settings, Fee Extensions, and Result Approval (`AdminExamStagesPanel`, `TechSpecV2Panels`) use real APIs. **Core Admin tabs** (`admin/page.tsx`: Students, Faculty provisioning, Subject Allocations, Class Timetables, Elective Groups) **only call `updateState(...)`** (`PUT /portal/state`).
2. **Blocker for Student Login after Admin Adds Student/Faculty**: Adding users/students via `admin/page.tsx` updates `PortalWorkspaceState` snapshot and `PortalSyncService.persistRelationalRecords`, **without** creating `AcademicEnrolment`, `StudentSemesterEnrolment`, `StudentSubjectEnrolment`, or `ClassTimetableVersion`/`Entry` — so newly added students have empty enrolments/timetables in normalized endpoints (`GET /students/me`, `GET /students/me/class-timetable`, `GET /examinations/:id/eligibility/precheck`).
3. **Blocker for Attendance Corrections & Document Requests**: Core Admin approval tabs mutate `CmsState` instead of calling `POST /attendance/corrections/:id/approve` or `POST /certificates/issue`.

### 3. Faculty Dashboard (`frontend/src/app/faculty/page.tsx`, `FacultyExternalMarksPanel.tsx`)

1. **Only External Marks Uses Real Backend (`FacultyExternalMarksPanel.tsx:23, 82`)**: All other actions in `faculty/page.tsx` use `updateState(...)`.
2. **Broken Student ↔ Faculty Flows**:
   - **Attendance**: Faculty marks/locks attendance via `updateState` instead of `POST /attendance/sessions` → `/submit` → `/lock`. Student `GET /students/me/attendance` never receives Faculty submissions from `faculty/page.tsx`.
   - **Assignments**: Faculty creates assignments and grades submissions via `updateState` instead of `POST /assignments`, `POST /assignments/:id/publish`, and evaluation endpoints; Faculty attachment upload (`backend/src/assignments/assignments.module.ts:394`) also builds a `storageKey` without calling `storage.putObject(...)`.
   - **Document Review**: Faculty doc requests & reviews happen in `CmsContext` only; `GET /document-submissions` and `POST /document-submissions/:id/review` are unused.

### 4. Examination Controller Dashboard (`frontend/src/app/examination/page.tsx`, `ExamPlanningTimetablePanel.tsx`, `ControllerStagesPanel.tsx`)

1. **Split Controller Experience**: Modern tabs (`ExamPlanningTimetablePanel`, `ControllerStagesPanel`, `TechSpecV2Panels`) use real APIs (`closeAndVerifyExamRegistrationsApi`, `generateNonAdjacentSeatingApi`, `generateHallTicketsBatchApi`, `publishHallTicketsBatchApi`, `verifyAndSubmitResultsApi`). Legacy `examination/page.tsx` tabs use `updateState` (`PUT /portal/state`).
2. **Critical Registration Gate Bug in Backend (`backend/src/examinations/examinations.module.ts:531-533`)**:
   - `POST /examinations/:id/register` checks `exam.status !== ExamStatus.REGISTRATION_OPEN`, **but does NOT validate `regStart` / `regEnd` date bounds** against the current date.
   - Meanwhile, Student's `handleExamRegister` (`student/page.tsx:394`) operates on `state.examinations` in `CmsContext` and never calls `POST /examinations/:id/register`, leaving DB `ExamRegistration: 0` and blocking Stage 3 (`closeAndVerifyRegistrations` / `generateHallTickets`).

### 5. Accounts Dashboard (`frontend/src/app/accounts/page.tsx`)

1. **100% Legacy `CmsContext` (`updateState`)**: `accounts/page.tsx` makes **zero** calls to `FeesModule` (`POST /fees/structures`, `GET /fees/transactions`, `POST /fees/razorpay/refund`, `POST /fees/reconciliation/:txId/resolve`), even though lines `524` & `743` render Razorpay Orders and a Refund Modal UI from local `CmsState`.
2. **Breakage with Stage 2 Exam Eligibility**: Payments or refunds recorded in `accounts/page.tsx` do not invoke backend `reconcileStudentEligibility(...)` or `refundRazorpayPayment`, leaving `StudentFeeRecord` and `EligibilityRecord` in Supabase out of sync.

---

## D. Cross-Dashboard Integration Matrix

| Cross-Dashboard Workflow | Source → Target | Current Reality | Status |
|---|---|---|---|
| **Admin Calendar → Exam Planning → Student Schedule** | Admin → Exam → Student | Uses real backend APIs (`AdminCalendarOversightPanel` → `ExamPlanningTimetablePanel` → `PublishedScheduleAndCalendarPanel`) | **WORKING (Partial)** |
| **Admin Student Provisioning → Student Portal** | Admin → Student | Admin writes `PortalWorkspaceState`; misses enrolments & timetable relational tables | **BROKEN** |
| **Admin Timetable Publish → Student Class Timetable** | Admin → Student | DB has `ClassTimetableVersion/Entry`, Student UI reads local seed state | **BROKEN** |
| **Faculty Attendance → Student Attendance → Exam Eligibility** | Faculty → Student → Exam | Faculty uses `updateState`, `PortalSyncService` skips `EligibilityRecord`; Exam backend checks relational `AttendanceRecord` (`16` seed rows) | **BROKEN** |
| **Faculty Assignments → Student Upload → Faculty Grading → Internal Marks** | Faculty ↔ Student | Pure `CmsContext` local state; `0` DB rows, no Storage bytes | **BROKEN** |
| **Exam Setup → Student Registration → Fee Payment → Eligibility & Hall Ticket** | Exam → Student ↔ Accounts → Exam | Exam Planning writes Supabase `Examination`; Student UI registers in `CmsContext` & pays dummy client secret; `ControllerStagesPanel` sees `0` `ExamRegistration` rows | **BROKEN** |
| **Student Fee Extension Request → Admin Review → Accounts/Exam** | Student (`StudentExamLifecyclePanel`) → Admin (`AdminExamStagesPanel`) | Backend APIs wired end-to-end (`FeeExtensionRequest`), gated only by whether Student gets valid `examId` | **PARTIAL** |
| **Student Document Submit → Faculty/Admin Verify → Certificate Issue → Student Download** | Student → Faculty/Admin → Student | UI disconnected (`updateState`); backend `requests.module.ts` skips `storage.putObject()` so `getSignedUrl()` targets nonexistent objects | **BROKEN** |
| **Faculty External Marks → Exam Verify → Admin Publish → Student SGPA Memo** | Faculty (`FacultyExternalMarksPanel`) → Exam (`ControllerStagesPanel`) → Admin (`AdminExamStagesPanel`) → Student (`StudentSgpaMemosPanel`) | Backend pipeline & add-on panels are wired, **but** Student `results` tab still mixes legacy `CmsState` revaluation & marks views (`MarksMemo: 0` in DB) | **PARTIAL** |

---

## E. Security, Auth, RBAC & Data Integrity Findings

1. **[P0] Unauthenticated Payment Webhook Signature Bypass** (`backend/src/fees/fees.module.ts:613-624`):
   `@Public() @Post('fees/payments/webhook')` checks `if (secret && sig)`. If an attacker omits `x-webhook-signature` (`sig === undefined`), HMAC verification is **skipped completely**, allowing any `gatewayTxId` to be settled as `SUCCESSFUL`. *(Also note `L646-L666`: `gatewayWebhook` does not push the settled receipt into `receiptsToRender`, so `renderReceiptArtifact` and `dispatcher.dispatch` are skipped.)*
2. **[P0] Student Can Self-Mark Fees Paid via `PUT /portal/state`** (`backend/src/portal-sync/portal-sync.module.ts:907-937`):
   `persistRelationalRecords` runs `if (perms.isAccounts || perms.isStudent)` and directly upserts `paidPaise`, `outstandingPaise`, and `status` on `StudentFeeRecord` from the Student's client payload **without payment gateway verification** (and `mergeOwn` at `L342-L370` accepts Student-submitted `studentFeeRecords`, `examRegistrations`, `eligibilityRecords`, and `receipts`).
3. **[P0] Client-Side Hardcoded Razorpay Secret & Fake Verification** (`frontend/src/lib/cmsUtils.ts:528-547`, `frontend/src/context/CmsContext.tsx:910-1075`):
   `DUMMY_RZP_SECRET = 'dummy_scanner_secret_ashoka_cms'` lives in browser JS and signs/verifies payments locally without calling `/fees/razorpay/*`.
4. **[P0] Client Auth Bypass on `401` / `403` / `429`** (`frontend/src/context/CmsContext.tsx:520-535`):
   Failed backend authentication silently falls back to local plaintext demo login in the browser.
5. **[P1] Student Can Read Other Students' Exam Registration Data** (`backend/src/examinations/examinations.module.ts:1861-1867`):
   `@Get('supplementary-examinations')` has **no `@Roles(...)` decorator**, allowing any authenticated `STUDENT` to retrieve peer names, roll numbers, and exam registration statuses across supplementary exams.
6. **[P1] Snapshot `scopeStateForViewer` Leaves Peer Operational Arrays Exposed** (`backend/src/portal-sync/portal-sync.module.ts:160-199`):
   For `UserRole.STUDENT`, `scopeStateForViewer` masks `students` PII and filters `studentFeeRecords`/`transactions`/`receipts`/`paymentOrders`/`marksRecords`, **but leaves peer records in `examRegistrations`, `eligibilityRecords`, `hallTickets`, `attendanceSessions`, `studentRequests`, `revaluationRequests`, and `auditLogs` unmasked**.
7. **[P2] Registration Endpoint Skips Date Window Validation** (`backend/src/examinations/examinations.module.ts:531-533`):
   Checks `exam.status === REGISTRATION_OPEN` only, ignoring `regStart` / `regEnd`.
8. **[P2] Storage Broken for Document Submissions, Certificates & Faculty Assignment Attachments** (`backend/src/requests/requests.module.ts:385,448`, `backend/src/assignments/assignments.module.ts:394`):
   `buildPrivateUri` + `getSignedUrl` are called without calling `storage.putObject(...)` to upload file or generated PDF bytes.

---

## F. Priority Classification Summary

- **P0 (Critical Security & Data Integrity Blockers)**
  1. Remove `if (secret && sig)` bypass on `POST /fees/payments/webhook` (require valid HMAC signature whenever webhook secret is set, and fail closed if misconfigured).
  2. Stop `PUT /portal/state` (`PortalSyncService`) from allowing `STUDENT` role to overwrite `StudentFeeRecord`, `PaymentTransaction`, `Receipt`, `ExamRegistration`, or `EligibilityRecord`.
  3. Replace client-side `CmsContext` Razorpay + `DUMMY_RZP_SECRET` (`cmsUtils.ts`) with `/fees/razorpay/order`, `/fees/razorpay/scan`, `/fees/razorpay/verify`, `/fees/me`, and `/receipts/me`.
  4. Remove the `401`/`403`/`429` demo login fallback in `CmsContext.loginWithBackend`, and bind Student `refId` to backend UUID (`authRes.user.studentId`) rather than local `seed.ts` IDs.
- **P1 (Core End-to-End Functional Blockers)**
  5. Wire all Student tabs (`student/page.tsx`) to their dedicated NestJS endpoints (`/students/me`, `PATCH /students/me/profile`, `/students/me/class-timetable`, `/students/me/attendance`, `/students/me/assignments*`, `/examinations/:id/register`, `/hall-tickets/me`, `/results/revaluation/request`, `/requests/condonation`, `/students/me/electives/*`, `/document-requests/*`, `/certificates/me`).
  6. Wire Faculty, Accounts, and remaining Admin/Exam tabs off `updateState` onto their corresponding NestJS endpoints so cross-dashboard data lives in Supabase relational tables.
  7. Pass real Supabase `Examination.id` UUIDs (from `/student/examination-schedule` / `/examinations`) into `StudentExamGateAndSeatingPanel` instead of `applicableExams[0]?.id` from local state.
  8. Add `@Roles(...)` to `GET /supplementary-examinations` and filter remaining peer arrays in `scopeStateForViewer` if `GET /portal/state` remains during migration.
- **P2 (Workflow & Persistence Completeness)**
  9. Fix `requests.module.ts` (`submitDoc`, `issueCertificate`) and `assignments.module.ts` (teacher attachments) to accept/render actual file bytes and call `storage.putObject(...)`.
  10. Enforce `regStart` / `regEnd` bounds inside `POST /examinations/:id/register` and fix `gatewayWebhook` missing `receiptsToRender.push(...)`.
  11. Query `NotificationReadState` in `PortalSyncService.getPortalState` instead of hardcoding `readByUserIds: []`.

---

## G. Exact Prioritized Fix Plan

1. **Step 1 — Security & Auth Cleanup (Backend + `CmsContext`)**
   - `backend/src/fees/fees.module.ts`: Require valid `x-webhook-signature` on `gatewayWebhook` (`if (!secret) ...; if (!sig) throw UnauthorizedException`) and push returned receipt into `receiptsToRender`.
   - `backend/src/examinations/examinations.module.ts`: Add `@Roles(UserRole.EXAMINATION, UserRole.EXAM_ADMIN, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.FACULTY)` to `listSupplementary`, and enforce `regStart <= today <= regEnd` in `register`.
   - `backend/src/portal-sync/portal-sync.module.ts`: Remove `perms.isStudent` write access to `studentFeeRecord`/`paymentTransaction`/`examRegistrations`/`eligibilityRecords`/`receipts`; filter peer student arrays in `scopeStateForViewer` and hydrate `NotificationReadState` properly.
   - `frontend/src/context/CmsContext.tsx`: Remove local `login()` fallback inside `401`/`403`/`429` catch (`L520-L528`); bind `refId` directly to `authRes.user.studentId` / `facultyId`.
2. **Step 2 — Add Missing Typed API Functions & Wire `student/page.tsx`**
   - `frontend/src/lib/apiClient.ts`: Add typed wrappers for `StudentsController`, `TimetablesController`, `AttendanceController`, `AssignmentsController`, `CurriculumController` (`students/me/electives/*`), `ExaminationsController` (`register`, `hall-tickets/me`), `FeesController` (`fees/me`, `fees/razorpay/*`, `receipts/me`), `RequestsController` (`condonation`, `document-requests/*`, `certificates/me`), and `ResultsController` (`revaluation/request`).
   - `frontend/src/app/student/page.tsx`: Replace `updateState` handlers (`handleSaveProfile`, `handleElectiveRequest`, `handleExamRegister`, `handleCondonationRequest`, `handleDocumentSubmit`, `openRzpCheckout`/`startRzpScan`/`confirmRzpPay`, `handleUploadAssignmentFile`, revaluation request) with direct API calls + backend state re-fetch; pass real UUID `examId` into `StudentExamGateAndSeatingPanel`; remove `<details>` client payment simulators and `dummyRazorpaySignature`.
3. **Step 3 — Wire Connected Portals (`faculty`, `accounts`, `admin`, `examination`) & Real File Uploads**
   - Update `faculty/page.tsx`, `accounts/page.tsx`, and `admin/page.tsx` core flows so Admin timetables/enrolments, Faculty attendance/assignments/doc-review, and Accounts fee structures/reconciliation/refunds write directly to NestJS endpoints.
   - Update `backend/src/requests/requests.module.ts` (`submitDoc` + `issueCertificate`) and `backend/src/assignments/assignments.module.ts` to accept base64/multipart bytes, render certificate PDFs, and call `storage.putObject(...)` before issuing signed URLs.
4. **Step 4 — End-to-End Verification Against Live Supabase DB**
   - Execute full Student login → Profile edit → Timetable → Attendance → Assignment upload → Exam registration + Razorpay flow → Eligibility & Hall Ticket → Result/Memo/Revaluation → Document/Certificate flow across page reloads and re-logins, confirming row persistence in Supabase and cross-portal visibility.
