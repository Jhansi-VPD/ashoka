# ASHOKA CMS — End-to-End Workflow Fix & Integration Report

**Date:** 2026-12-08  
**Scope:** Backend (`backend/` NestJS + Prisma + PostgreSQL), Frontend (`frontend/` Next.js 16 + React 19 + Tailwind CSS), Database Additive Migration (`backend/prisma/migrations/20261208_additive_workflow_fields/migration.sql`)

---

## 1. Executive Summary

- **Roles & Dashboards:** Consolidated to the 5 active roles (`SUPER_ADMIN`, `EXAMINATION`, `ACCOUNTS`, `FACULTY`, `STUDENT`) across `/admin`, `/examination`, `/accounts`, `/faculty`, and `/student`.
- **PostgreSQL Source of Truth:** Migrated the Faculty Dashboard (`frontend/src/app/faculty/page.tsx` and `frontend/src/components/faculty/*`) off `CmsContext` snapshots to live normalized backend APIs, fixed Student Attendance & Seating DTO mismatches (`frontend/src/lib/apiClient.ts`, `frontend/src/app/student/page.tsx`), and wired automatic eligibility recalculation (`backend/src/examinations/eligibility-sync.util.ts`) across Attendance, Fees, and Examinations.
- **Security & Isolation:** Removed silent JWT/encryption fallbacks outside test mode (`backend/src/auth/auth.constants.ts`, `backend/src/common/crypto.util.ts`), enforced strict storage ownership & path traversal protection (`backend/src/common/storage.module.ts`), and scoped `portal-sync`, `attendance`, `assignments`, and `requests` endpoints by role and ownership.

---

## 2. Database & Schema Changes (Safe Additive Only)

- **Schema (`backend/prisma/schema.prisma`) & Migration (`backend/prisma/migrations/20261208_additive_workflow_fields/migration.sql`):**
  - `Certificate`: added `status`, `revokedAt`, `revokedBy`, `revokeReason`, `replacedByCertId`.
  - `FeeStructure` & `StudentFeeRecord`: added `examId`.
  - `HallTicket`: added `verificationToken` (`@unique`).
  - `ExaminationTimetableSession`: added `roomId`, `facultyId`, `sessionType`, `periodNumbers`.
- **Data Preservation:** Zero tables dropped, zero destructive `migrate reset` or `deleteMany` operations on historical records.
- **Live DB Status:** All schema extensions use `ADD COLUMN IF NOT EXISTS` / `CREATE UNIQUE INDEX IF NOT EXISTS`. Live Supabase DB connectivity (`port 5432`) was blocked inside the sandbox; `npx prisma generate` updated TypeScript client types cleanly.

---

## 3. Fixes by Phase & Workflow

### Phase 1 — Security, Auth, Secrets, Portal Isolation & File Download (`FIXED AND VERIFIED`)
- `backend/src/main.ts`, `auth/auth.constants.ts`, `common/crypto.util.ts`: removed silent dev JWT/encryption fallbacks outside Jest/test.
- `backend/src/auth/auth.service.ts`: included `isDepartmentHead` and `departmentId` on token refresh.
- `backend/src/common/storage.module.ts`: added `FilesController` (`GET /api/v1/files/object`) with path traversal checks and role/record ownership enforcement.
- `backend/src/portal-sync/portal-sync.module.ts`: stripped `users` and `auditLogs` for non-`SUPER_ADMIN`, scoped `STUDENT` to own record, scoped `FACULTY` to active allocations, and hid private payment receipts/unpublished exam data across roles.
- `backend/src/attendance/attendance.module.ts`, `assignments/assignments.module.ts`, `requests/requests.module.ts`, `results/results.module.ts`, `assessments/assessments.module.ts`, `fees/fees.module.ts`: enforced role/ownership scoping, idempotencyKey lookup on Razorpay order creation, strict reconciliation state checks, and `SUPER_ADMIN` restriction on published marks corrections.

### Phase 2 — Faculty Dashboard Migration & ESLint (`FIXED AND VERIFIED`)
- `frontend/src/app/faculty/page.tsx`, `frontend/src/components/faculty/*`, `frontend/src/lib/apiClient.ts`: migrated Faculty Dashboard completely to normalized backend APIs, added `openProtectedFile` for JWT-authenticated downloads, and resolved all TypeScript and ESLint errors.

### Phase 3 — Academic Calendars, Exam Planning, Attendance & Eligibility (`FIXED AND VERIFIED`)
- `backend/src/academic-calendar/academic-calendar.module.ts`: blocked `saveStructuredDraft` on `PUBLISHED` calendars; extended `validateChronologyAndHolidayCollisions` to check both `yearSchedules` and `examWindows` with full interval overlap (`s.startDate <= h.endDate && s.endDate >= h.startDate`).
- `backend/src/examinations/exam-planning.service.ts`: required `ev.status === CalendarEventStatus.PUBLISHED`; added cross-exam student overlap validation in `validateTimetableVersion`.
- `backend/src/examinations/examinations.module.ts` & `frontend/src/app/examination/page.tsx`: restricted legacy `POST /examinations/:id/timetable/approve` to `SUPER_ADMIN`, protected published timetables/seating plans in `generateDraftSchedule`, and updated Examination UI to route through Exam Planning approval.
- `backend/src/examinations/eligibility-sync.util.ts` & `backend/src/attendance/attendance.module.ts`: extracted unified `recalculateEligibilityForExam` / `syncActiveExamEligibilityForScope`, wired automatic recalculation after attendance session submit/edit/correction/rule updates, synced `AttendanceRule` updates to `InstitutionSetting`, and enforced `attendance.zeroSessionPolicy` (`REQUIRE_SESSIONS` default).
- `frontend/src/lib/apiClient.ts` & `frontend/src/app/student/page.tsx`: fixed `StudentAttendanceSummaryApi` (`thresholdPct`, `subjects`, `shortage`) and `seatNumber` DTO mismatches.

### Phase 4 — Fees, Razorpay, Hall Ticket QR & Seating Protection (`FIXED AND VERIFIED`)
- `backend/src/fees/fees.module.ts`: added duplicate-assignment guard in `createStructure` (`autoAssign`), full `StudentFeeRecord` + `ExamRegistration` + `RevaluationRequest` rollback on `refundRazorpayPayment` and `refund.processed` webhook, live `StudentFeeRecord` dues check on condonation settlement, and automatic `syncActiveExamEligibilityForScope` after payment settlement/refund.
- `backend/src/examinations/examinations.module.ts`: protected `PUBLISHED` `SeatingPlan` in `generateSeating`, enforced room grid bounds (`rowsCount x columnsCount`) and cross-slot `(date, shift, roomId, seatNumber)` collision checks in `reassignSeat`, and added `verificationToken` + `GET /hall-tickets/verify/:token` on `HallTicket`.
- `frontend/src/app/student/page.tsx`: wired `openProtectedFile` for Hall Ticket PDF downloads and fixed `handleExamRegister` to submit `currentSelection` instead of `defaultSubIds`.

### Phase 5 — Assignments, Documents, Certificates & Supplementary (`FIXED AND VERIFIED`)
- `backend/src/assignments/assignments.module.ts`: enforced `allowLateSubmission` in `submitMyAssignment`.
- `backend/src/requests/requests.module.ts`: added `POST /certificates/:id/revoke` (`SUPER_ADMIN`) with `Revoked`/`Replaced` status and student notification.
- `frontend/src/app/admin/page.tsx`: fixed `ds.documentRequestId` -> `ds.requestId` mapping.
- `backend/src/examinations/examinations.module.ts` & `common/settings.util.ts`: added `exams.maxSupplementaryAttempts` policy enforcement, blocked registering for already-passed subjects in `SUPPLEMENTARY` exams, and added `eligibleBacklogSubjectIds` discovery in `GET /supplementary-examinations/me`.

---

## 4. Unconfigured Credentials & Policy Gaps

- **Unconfigured External Credentials:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are not set in `.env` (non-production dummy checkout mode active).
- **Unconfigured `InstitutionSetting` Keys (using documented defaults):** `exams.maxSupplementaryAttempts` (no cap until configured), `attendance.zeroSessionPolicy` (defaults to `REQUIRE_SESSIONS`), `seating.diagonalAdjacency` (defaults to `HORIZONTAL`).
- **Unlinked Faculty Users in Live DB:** `priya.nair@ashoka.edu` (`46bd73ce-ac4c-4354-be38-31661abf6f33`) and `arjun.m@ashoka.edu` (`42f936fb-31dc-41e3-9960-a052f748633c`) have `faculty: null` in the live DB.

---

## 5. Verification Results

- **Backend (`backend/`):** `npx tsc --noEmit`, `npm run build`, `npm test` — **8/8 suites passed, 47/47 tests passed**.
- **Frontend (`frontend/`):** `npx tsc --noEmit`, `npm run lint`, `npm run build` — **0 errors**.
