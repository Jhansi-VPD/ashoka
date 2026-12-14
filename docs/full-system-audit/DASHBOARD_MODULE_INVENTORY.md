# Dashboard and Module Inventory

Status values: COMPLETE, PARTIAL, FRONTEND ONLY, BACKEND ONLY, DATABASE ONLY, BROKEN, NOT IMPLEMENTED, BLOCKED, NOT TESTED, DEPRECATED.

"Browser" column: OPENED means I opened the tab and read the rendered content. CODE means inspected in source only.

---

## 1. Login page — `/`

| Item | Value |
|---|---|
| File | `frontend/src/app/page.tsx` |
| Status | COMPLETE |
| Browser | OPENED, logged in for all 5 roles |
| Note | First click on "Sign In to Dashboard" did not submit in two of five runs; a second click worked. Reproduced 2 times. Low severity UI bug. |

---

## 2. Super Admin — `/admin`

Source: `frontend/src/app/admin/page.tsx` (15 sidebar tabs). Data path: mixed — 261 `state.` reads from `CmsContext` plus 101 API calls.

| # | Module | Status | Browser | Note |
|---:|---|---|---|---|
| 1 | Overview | COMPLETE | OPENED | Shows 8 students, 7 faculty, 3 shortages, 0 approvals while loading finishes. "Subjects" shows 0 because `GET /master-refs` returns 404. |
| 2 | Student Management | COMPLETE | OPENED | 8 total, 7 active, 1 alumni, 8 certificates. Import path exists. |
| 3 | Faculty Management | PARTIAL | CODE | Faculty list from API; 0 HODs in demo data. |
| 4 | Academic Configuration | PARTIAL | CODE | Departments 11, subjects 0 in overview; subject list depends on the failing `master-refs` call. |
| 5 | Academic Calendar & Exams | PARTIAL | CODE | Calendar events exist; demo dates were repaired earlier. |
| 6 | Class Timetables | PARTIAL | CODE | Timetable versions and change requests exist. |
| 7 | Assignment Oversight | NOT TESTED | CODE | Reads `assignmentOverview`. |
| 8 | Faculty Allocation | NOT TESTED | CODE | |
| 9 | Attendance Monitoring | PARTIAL | CODE | 48 attendance records; correction review flow exists. |
| 10 | Student Requests | NOT TESTED | CODE | Pending approvals badge. |
| 11 | Fee Oversight | PARTIAL | CODE | Read-only view of fee data. |
| 12 | Result Verification | PARTIAL | CODE | Approval APIs exist in `results` module. |
| 13 | Reports | PARTIAL | CODE | Export helpers exist. |
| 14 | User & Role Mgmt | PARTIAL | OPENED | 2,495 chars rendered, "User & Role Management". Create-user form exists. Role change is API-backed. |
| 15 | System Settings | PARTIAL | OPENED (by index) | 11,059 chars rendered with policy rules and audit logs. |

Admin not-implemented items: nothing marked NOT IMPLEMENTED, but three modules were not opened.

---

## 3. Examination — `/examination`

Source: `frontend/src/app/examination/page.tsx` (28 tabs). Data path: mixed — 126 `state.` reads plus 67 API calls.

| # | Module | Status | Browser | Note |
|---:|---|---|---|---|
| 1 | Overview | BROKEN | OPENED | Registrations 0, applications 0, eligibility 0 percent while database holds 1 confirmed registration for another exam. Wrong active exam. |
| 2 | Examination Planning | PARTIAL | OPENED | 7,597 chars, planning form over approved academic calendars. |
| 3 | Timetable Management | PARTIAL | OPENED | Version list and subject-wise slots. |
| 4 | Configuration | PARTIAL | OPENED | Active exam shown as "Regular Draft". |
| 5 | Notifications | NOT TESTED | CODE | |
| 6 | Registrations | BROKEN | OPENED | 0 applications for the selected draft exam. |
| 7 | Eligibility Engine | PARTIAL | CODE | Blocked count rendered. |
| 8 | Hall Tickets | MISSING DATA | CODE | `HallTicketBatch` = 0. No ticket can be issued in the demo. |
| 9 | Timetable & Shifts | PARTIAL | CODE | Shift tables exist. |
| 10 | Elective Changes (Dept Admin) | NOT TESTED | CODE | `ElectiveChangeRequest` model exists. |
| 11 | Room & Seating | BROKEN | OPENED | Engine present, 12 seat allocations for 1 registrant. |
| 12 | Exam-Day Ops | NOT TESTED | CODE | |
| 13 | Internal Assessment | PARTIAL | CODE | Sync service to marks exists. |
| 14 | Marks Management | PARTIAL | CODE | 6 marks rows, workflow statuses in use. |
| 15 | Results & Approval | PARTIAL | CODE | Submit, review, verify, approve routes exist. |
| 16 | Sessions | NOT TESTED | CODE | 5 phase-4 specs cover it. |
| 17 | Malpractice / UFM | NOT TESTED | CODE | Models, evidence, history. |
| 18 | Question Papers | NOT TESTED | CODE | Versions and history. |
| 19 | Practicals & Labs | NOT TESTED | CODE | Batches, sessions, lab records. |
| 20 | Script Photocopies | NOT TESTED | CODE | |
| 21 | Grace Marks | NOT TESTED | CODE | |
| 22 | Examiner Remuneration | BACKEND ONLY | CODE | Layouts and claims exist; the tab is new. |
| 23 | Completion | NOT TESTED | CODE | |
| 24 | Revaluation & Recount | PARTIAL | CODE | Request exists for one student. |
| 25 | Supplementary | PARTIAL | CODE | Exam type exists; no supplementary exam record in demo. |
| 26 | Passed-Out Archives | PARTIAL | CODE | 1 passed-out student, archive model exists. |
| 27 | Evaluator & Invigilation | PARTIAL | CODE | 4 duties, 3 evaluation batches. |
| 28 | Exam Reports | NOT TESTED | CODE | |

---

## 4. Accounts — `/accounts`

Source: `frontend/src/app/accounts/page.tsx` (10 tabs). Data path: normalized API only (0 `state.` reads, 16 API calls). Best connected dashboard.

| # | Module | Status | Browser | Note |
|---:|---|---|---|---|
| 1 | Overview | COMPLETE | OPENED | ₹2,500 assigned, ₹2,500 collected, ₹0 outstanding, 0 gateway exceptions. Matches database (1 fee record, 1 receivable transaction). |
| 2 | Academic Calendar | PARTIAL | CODE | Read-only calendar view. |
| 3 | Fee Configuration | COMPLETE | CODE | Structures API. |
| 4 | Student Fee Records | COMPLETE | CODE | |
| 5 | Fee Collection | COMPLETE | CODE | Payment initiation and Razorpay order path. |
| 6 | Transactions | COMPLETE | CODE | |
| 7 | Reconciliation | PARTIAL | CODE | Resolve endpoint exists; earlier audit found a stale "Reconciliation Required" notification. |
| 8 | Receipts | COMPLETE | CODE | 1 receipt. |
| 9 | Financial Reports | PARTIAL | CODE | Collection and dues reports; export is client-side. |
| 10 | Financial Audit | PARTIAL | CODE | Reads audit log rows. |

---

## 5. Faculty — `/faculty`

Source: `frontend/src/app/faculty/page.tsx` (10 tabs) + 27 files in `components/faculty`. Data path: API only (0 `state.` reads, 39 API calls) except teaching timetable, attendance roster and subjects, which still read `CmsContext`.

| # | Module | Status | Browser | Note |
|---:|---|---|---|---|
| 1 | Overview | PARTIAL | CODE | 6 KPI cards, skeleton while loading. |
| 2 | My Teaching Timetable | PARTIAL | CODE | Legacy `CmsContext` read. |
| 3 | Subjects & Syllabus | PARTIAL | CODE | Syllabus units and topics models exist. |
| 4 | Attendance | PARTIAL | CODE | Sessions, records, corrections, imports via API; roster partly legacy. |
| 5 | Assessments | PARTIAL | CODE | `assessments` and `assessment_marks` tables. |
| 6 | Marks & Examiner Submission | PARTIAL | CODE | Sub-panels: workspace, entry, evaluation, revaluation, external. |
| 7 | Exam Duties & Seating | COMPLETE | OPENED | 3 duties shown with correct date and shift. Sub-panels: duties, seating, bulk seating, schedule, remuneration. |
| 8 | Analytics & Reports | PARTIAL | CODE | |
| 9 | Notifications | PARTIAL | CODE | In-app only. Duty notice date correct. |
| 10 | Profile & Settings | PARTIAL | CODE | |

Faculty sub-panels (21): Examiner Workspace, Marks Entry & Gradebook, Script Evaluation, Revaluation Requests, External Examiner Marks, Invigilation Duties, Room & Seating Details, Bulk Seating Arrangement, Exam Schedule & Calendar, Examiner Remuneration, Academic Analytics, Reports & Downloads, Alerts & Circulars, Student Queries, My Profile, Settings & Security, Correction Requests, Question Papers, Practicals, Photocopy, Grace Marks, Malpractice, Sessions, Completion, Bulk Hall Tickets, Bulk Results, Lab Records, Student Photocopy, Student Grace Marks.

Known faculty issue: the badge reads "Upcoming Duties 1" while 3 duties are listed.

---

## 6. Student — `/student`

Source: `frontend/src/app/student/page.tsx` (16 tabs). Data path: API only (0 `state.` reads, 50 API calls).

| # | Module | Status | Browser | Note |
|---:|---|---|---|---|
| 1 | Overview | COMPLETE | OPENED | Attendance 100 percent, ₹0 due, 0 pending documents. Matches database. |
| 2 | My Profile | PARTIAL | CODE | Read-only profile. |
| 3 | Academic Details | PARTIAL | CODE | Enrolment rows exist. |
| 4 | Timetable | PARTIAL | CODE | |
| 5 | Attendance | COMPLETE | OPENED (earlier run) | Own attendance only; other students blocked with 403. |
| 6 | Examinations | BROKEN | OPENED | "Registered 0" while a CONFIRMED registration exists. Hall tickets 0. |
| 7 | Results & Marks Memos | BROKEN | OPENED | Tab renders only the heading; one PUBLISHED marks record exists for this student. |
| 8 | Fees & Payments | COMPLETE | OPENED | ₹2,500 assigned, paid, 1 receipt, ₹0 due. |
| 9 | Assignments & Internal | PARTIAL | CODE | Assignments exist as models and seed rows. |
| 10 | Document Submissions | MISSING DATA | CODE | `StudentDocumentSubmission` = 0. |
| 11 | Lab Records | NOT TESTED | CODE | |
| 12 | Script Photocopy | NOT TESTED | CODE | |
| 13 | Grace Marks | NOT TESTED | CODE | |
| 14 | Certificates | PARTIAL | CODE | 8 certificate rows. |
| 15 | Circulars & Alerts | PARTIAL | CODE | 27 notifications. |
| 16 | Academic History | PARTIAL | CODE | |

---

## 7. Modules discovered outside the five dashboards

| Module | Location | Status |
|---|---|---|
| Portal snapshot sync | `backend/src/portal-sync` (`/portal/state`) | DEPRECATED / LEGACY — second source of truth |
| Health check | `backend/src/health` (`/health`) | COMPLETE (public) |
| File service | `backend/src/common/storage.module.ts` (`/files`) | PARTIAL |
| Reports history | `ReportHistory` model, `/reports` | BACKEND ONLY (no tab found) |
| Examiner availability | `ExaminerAvailability` model | DATABASE ONLY |
| Faculty subject expertise | `FacultySubjectExpertise` model | DATABASE ONLY |
| Exam faculty authorisation | `ExamFacultyAuthorization` model + routes | BACKEND ONLY |
| Canned replies | `CannedReply` + `/queries/canned-replies` | PARTIAL (used by Faculty Queries) |
| Academic calendar history | `AcademicCalendarHistory` | PARTIAL |

---

## 8. Totals from this inventory

| Group | Modules |
|---|---:|
| Admin | 15 |
| Examination | 28 |
| Accounts | 10 |
| Faculty | 10 + 21 sub-panels |
| Student | 16 |
| Extra discovered | 9 |
| **Total top-level modules** | **79** |
