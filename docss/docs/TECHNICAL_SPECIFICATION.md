# Technical Specification — Ashoka College Management System (CMS)

**Document Version:** 2.0 (Extended Client Specification)  
**Last Updated:** 2026-12-03  
**Status Classification:** Preserves all confirmed Stage 1–6 & PRD baseline requirements unless explicitly superseded below; clearly tags each item as **[Confirmed]**, **[Recommended / Implemented]**, or **[Pending Client Decision]**.

---

## 1. Updated Client Requirements Overview

This specification extends the existing CMS baseline across the institution's **five integrated web portals** (`Student`, `Faculty`, `Admin`, `Examination & Results`, `Fee Management / Accounts`) plus planned Student Mobile App (`apps/mobile`), operating on one unified PostgreSQL database via the NestJS REST API (`/api/v1`) and Next.js frontend.

### Classification Matrix

| Requirement Area | Status | Notes |
|---|---|---|
| Individual Student profile with Aadhaar encryption/masking & emergency contacts | **[Confirmed]** | Implemented in `students` module (AES-256-GCM + `XXXX-XXXX-1234`) |
| Passed-out student record retention (read-only student access + staff archive search) | **[Confirmed]** | `PASSED_OUT` status; history never deleted/overwritten; enhanced archival summary recommended |
| Subject-wise attendance marking, batch-scoped Faculty access, audited corrections | **[Confirmed]** | Implemented in `attendance` module |
| Minimum 75% configurable attendance + **subject-wise** examination eligibility evaluation | **[Confirmed]** | Evaluates per subject (does not rely solely on overall %); configurable in settings |
| Subject-shortage hall-ticket scope (block entire ticket vs subject-filtered ticket) | **[Pending Client Decision]** | Must not hardcode single-subject shortage -> full block |
| Elective change workflow routed to **Examination Department Admin** with status tracking | **[Confirmed]** | New dedicated routing + rich review payload; extends existing `elective_change_requests` |
| Elective change attendance transfer rule (Carry-Forward vs Separate History) | **[Pending Client Decision]** | Do not transfer automatically; document `attendance_adjustments` if Option A selected |
| Single-click automated Timetable + Shift + Room + Seat generation with conflict report | **[Confirmed]** | Extends existing draft generation; adds structured shift entities & batch conflict logs |
| Seating rule: **same-subject students must not sit side by side** | **[Confirmed]** | Horizontal adjacency (`col ± 1`) enforced; vertical (`row ± 1`) **[Pending Client Decision]** |
| Reusing core exam/eligibility/seating/results engines for **Supplementary Examinations** | **[Confirmed]** | No duplicate parallel exam pipeline |
| Supplementary attempt cap, backlog limit per sitting & fee rule | **[Pending Client Decision]** | Stored as configurable policy settings |
| Fee categories (Semester, Exam, Condonation, Custom) + verified-only clearance | **[Confirmed]** | Pending gateway payment or condonation fee alone never clears eligibility |
| 7-role RBAC + separation of duties (Controller submits results; College Admin approves & publishes; Faculty submits allocated marks) | **[Confirmed]** | Updates legacy result-authority assumption cleanly |

---

## 2. Portal and Module Architecture

### 2.1 Integrated Portals & Cross-Module Reuse Rules
1. **Student Portal (Web + Mobile)**: Unified read/action workspace backed by `/students/me`, `/attendance`, `/curriculum`, `/examinations`, `/results`, `/fees`, `/requests`, `/notifications`.
2. **Faculty Portal**: Scoped exclusively via active `FacultyAllocation` records (`/faculty/me/allocations`, `/attendance/sessions`, `/assignments`, `/faculty/marks-workbench`, `/faculty/results`).
3. **Admin Portal (`COLLEGE_ADMIN` & `SUPER_ADMIN`)**: Institutional master setup, academic calendar, student/faculty lifecycle (incl. passed-out history), attendance shortage review, fee-extension approvals, **final result approval & publication**, RBAC management, settings, audit logs.
4. **Examination & Results Portal (`EXAMINATION` Controller & `EXAM_ADMIN` Examination Dept Admin)**:
   - *Controller*: exam setup, registration closing verification, timetable/shift/non-adjacent seating generation, final 3-day hall ticket batches, marks verification & SGPA computation, submission to Admin, supplementary exams.
   - *Examination Dept Admin*: elective change review queue (with full student/attendance/registration/history context) and assigned exam administration operations.
5. **Fee Management Portal (`ACCOUNTS`)**: Fee category & structure configuration, student fee assignment, online payment verification, failed/pending transaction tracking, gateway reconciliation, receipts, financial reporting.

### 2.2 Strict Non-Duplication Rule
Modules never duplicate `Student`, `AttendanceRecord`, `StudentFeeRecord`, `Examination`, or `Subject` tables. Cross-module orchestration reads via NestJS module services and Prisma relations.

---

## 3. Student Management Changes

### 3.1 Required Profile & Academic Fields **[Confirmed]**
- Identifiers: `rollNumber` (unique), `registrationNumber` / `admissionNumber`, `institutionalEmail` (unique).
- Identity & Contact: `name`, `mobile`, `personalEmail`, `address`.
- Protected Identity: `aadhaarEncrypted` (AES-256-GCM ciphertext), `aadhaarMasked` (`XXXX-XXXX-4821`), emergency contact (`emergencyContactName`, `emergencyContactRelation`, `emergencyContactNumber`).
- Academic Placement: `departmentId`, `courseId`, `branchId`, `academicYearId`, `semesterId`, `batchId`, `status` (`ACTIVE`, `PASSED_OUT`, `DISCONTINUED`, `TRANSFERRED`, `SUSPENDED`), admission metadata (`regular` / `lateral`).
- Historical Records: `StudentProfileHistory`, `StudentStatusHistory`, `AcademicEnrolment`, `StudentSemesterEnrolment`, `StudentSubjectEnrolment`, and Semester 8 `MajorProject` / `InternshipRecord`.

### 3.2 Student Portal Information Surface **[Confirmed]**
1. Personal profile (masked Aadhaar & emergency contacts) & academic history timeline.
2. Class timetable (`ClassTimetableEntry` for active batch/semester).
3. Subject-wise & overall attendance breakdown + configured threshold comparison.
4. Examination timetable (published version dates, shift timings, venue, instructions).
5. Examination registration + pre-registration live eligibility check.
6. Examination eligibility status (per subject + fee clearance + condonation status).
7. Released Hall Tickets (verifiable ticket number & PDF download).
8. Seating arrangement details (exam room, building, floor, row, seat number).
9. Semester fees, examination fees, condonation fees, and custom fees + due dates.
10. Online payment initiation, transaction history (`PENDING` / `SUCCESSFUL` / `FAILED`), downloadable PDF receipts, and Fee Extension requests.
11. Assignments (briefs, submission upload, deadline extensions, grades/feedback) & Internal Assessment totals.
12. Published results, subject-wise internal/external breakdown, weighted SGPA, and read-only Marks Memos.

### 3.3 Security & Audit Controls for Student Data **[Confirmed]**
- Aadhaar and emergency contacts are encrypted at rest (`FIELD_ENCRYPTION_KEY`, AES-256-GCM) and always masked on default list/profile reads.
- Unmasking (`GET /students/:id/emergency-contacts` or full PII reveal) requires explicit permission and writes an append-only `AuditLog` entry with actor, timestamp, and entity id.
- Aadhaar plaintext never enters application logs, CSV exports, or analytics reports.

---

## 4. Attendance and Eligibility Integration

### 4.1 Subject-Wise Attendance Workflow **[Confirmed]**
1. **Scoped Marking**: Faculty only see subjects, classes, and batches present in their active `FacultyAllocation` rows.
2. **Per-Subject Storage**: Every `AttendanceSession` binds `(facultyId, subjectId, batchId, semesterId, date, period)` so attendance records remain isolated per subject (`AttendanceRecord`).
3. **Dual Percentage Computation**:
   - **Subject-wise %**: computed from weighted `PRESENT` / `ON_DUTY` / `MEDICAL_LEAVE` / `LATE` rules vs conducted classes/periods for that `subjectId` using configurable rounding (`Round Nearest`, `Floor`, `Ceil`).
   - **Overall %**: weighted sum across all enrolled subjects for visibility in Student Portal and Admin oversight.
4. **Admin Monitoring & Audited Corrections**: `COLLEGE_ADMIN` / `SUPER_ADMIN` inspect institution-wide summaries and shortages; corrections require `AttendanceCorrection` approval with `previousStatus`, `newStatus`, `reason`, reviewer, and `AuditLog`.

### 4.2 Subject-Wise Eligibility Engine **[Confirmed]**
- Default threshold: **75% minimum attendance**, stored in `AttendanceRule.minimumAttendancePercentage` / `Examination.minAttendancePct` (configurable per course/semester/institution).
- **Mandatory Per-Subject Evaluation Rule**: The engine evaluates **each registered subject independently** — overall attendance alone **must not** qualify or disqualify a subject where individual attendance falls short.

| Candidate | Subject 1 (Math) | Subject 2 (Physics) | Subject 3 (Chemistry) | Per-Subject Result (75% rule) |
|---|---:|---:|---:|---|
| Student A | 85% | 80% | 90% | All 3 eligible (if Accounts fees cleared) |
| Student B | 90% | **68%** | 82% | Math & Chem eligible; **Physics flagged (`ATTENDANCE_SHORTAGE`)** |
| Student C | **72%** | 85% | 90% | Physics & Chem eligible; **Math flagged (`ATTENDANCE_SHORTAGE`)** |

### 4.3 Hall-Ticket Integration Sequence **[Confirmed]**
Before issuing any hall ticket (at registration closing and again 3 days prior to exam):
1. Retrieve student's confirmed `ExamRegistration.subjectIds`.
2. Fetch latest approved (`SUBMITTED` / `LOCKED`) subject-wise attendance records.
3. Apply active configurable `AttendanceRule` threshold, rounding mode, practical counting mode (`PERIOD_WISE` / `SESSION_WISE`), and approved condonations.
4. Query `StudentFeeRecord` in Accounts (`outstandingPaise === 0`; only verified successful payments clear).
5. Verify active academic enrolment (`StudentSubjectEnrolment.active = true` for Regular) and confirmed exam registration.
6. Persist/update `EligibilityRecord` snapshots per subject (`attendedClasses`, `conductedClasses`, `attendancePct`, `requiredPct`, `outstandingFeePaise`, `feeCleared`, `status`, `reasonCode`, `evaluatedAt`, `ruleVersion`).
7. Generate `HallTicket` only in compliance with institutional hall-ticket blocking policy.

> **Pending Client Decision (D1 — Partial vs Full Hall-Ticket Hold):** When Student B above has 90% Math, 68% Physics, and 82% Chemistry, does one subject shortage block the **entire Hall Ticket** (strict full-exam hold), or issue a **subject-filtered Hall Ticket** permitting Math & Chemistry while withholding Physics? **Policy remains configurable and unresolved pending client sign-off.**

---

## 5. Elective Subject Change Request Workflow

### 5.1 Step-by-Step Student Workflow **[Confirmed]**
1. Student navigates to **Elective Subject Details** in Student Portal (`Semesters 5–7`; Semester 8 uses Major Project + Internship instead of electives).
2. Portal displays currently confirmed elective(s), elective group bounds, and change-request deadline.
3. Student picks an eligible alternative elective from permitted options in the same group (capacity & prerequisite rules checked).
4. Student enters mandatory justification `reason` and saves `DRAFT` or submits (`SUBMITTED`).
5. Student tracks status lifecycle live: `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED | REJECTED | CANCELLED`.

### 5.2 Examination Department Admin Workflow **[Confirmed]**
Change requests route directly to the **`Examination Department Admin` (`EXAM_ADMIN`)** review queue. The review panel surfaces a consolidated context card:
- Student Name, Roll Number, Institutional Email.
- Course, Branch, Academic Year, Semester, Batch.
- Current Elective Subject vs Requested Alternative Subject (with current seat occupancy).
- Student's stated reason.
- **Current subject-wise attendance %** (showing sessions attended/conducted in the current elective).
- **Current Examination Registration status** (`NOT_REGISTERED` / `PENDING_PAYMENT` / `CONFIRMED`).
- Full request state-transition history (`elective_change_request_history`).

### 5.3 Execution on Approval **[Confirmed]**
1. Validate request is `SUBMITTED` / `UNDER_REVIEW`, within deadline, prerequisites met, and destination option has capacity.
2. Deactivate old `StudentSubjectEnrolment` (`active = false`, `effectiveTo = approvalDate`) **without deleting historical rows**.
3. Create/activate new `StudentSubjectEnrolment` (`enrollmentType = 'ELECTIVE'`, `effectiveFrom = approvalDate`, `active = true`) and update `StudentElectiveSelection`.
4. Append immutable `ElectiveChangeRequestHistory` and `AuditLog` entries preserving both old and new elective references.
5. Synchronize open `ExamRegistration.subjectIds` (where exam status permits pre-cutoff updates) and trigger Eligibility re-evaluation.
6. Dispatch notification to the Student (and optionally allocated Faculty).

### 5.4 Critical Policy Clarification: Attendance During Elective Change **[Pending Client Decision]**
The client noted that prior elective attendance should be considered during an elective change. **Automatic attendance transfer MUST NOT be implemented without an explicit confirmed policy.**

| Alternative | Mechanism | Pros / Audit Impact | Status |
|---|---|---|---|
| **Option A — Attendance Carry-Forward via Authorized Adjustment** | Keep original `AttendanceRecord` rows untouched under old subject; on approval (or per policy), write an explicit `attendance_adjustments` credit record (`creditSessions` / `creditPeriods`, `sourceSubjectId`, `targetSubjectId`, `approvedBy`, `ruleApplied`) included when computing eligibility for the new elective. | Gives 100% transparent auditability (never fabricates raw session presence in a class the student did not attend) while honoring carry-forward credit. | **[Recommended implementation IF carry-forward is chosen]** |
| **Option B — Separate Attendance History** | Keep original elective attendance on the prior subject only; new elective attendance starts fresh from `effectiveFrom` (`0` prior classes counted against the student). | Strict factual accuracy per classroom register; current default in `curriculum` + `requests`. | **[Pending Client Confirmation vs Option A]** |

> **Pending Client Decision (D2):** Institution must confirm **Option A (carry-forward via authorized `attendance_adjustments`, exact formula/cap)** vs **Option B (separate history)** plus exact elective change cutoff relative to exam registration.

---

## 6. Examination Timetable Automation

### 6.1 Inputs **[Confirmed]**
- Approved `AcademicCalendar` & `AcademicCalendarEvent` examination windows (`SEMESTER_END_EXAMINATION`, `PRACTICAL_EXAMINATION`, `SUPPLEMENTARY_EXAMINATION`, holidays).
- Academic Year, Course, Branch, Semester.
- Confirmed registered students & their active enrolments (`Core` in Sem 1–4; `Core + Electives` in Sem 5–7; `Major Project / Internship` assessments in Sem 8).
- Subject examination duration (`durationMinutes`), exam format (`THEORY`, `PRACTICAL`, `VIVA`), available shifts (`ExaminationShiftConfiguration`), and room capacities.

### 6.2 Scheduling Constraints & Controls **[Confirmed]**
1. **Zero Student Clashes**: Two subjects sharing **any** commonly registered student can never occupy the same `(examinationDate, shiftId)`.
2. **Calendar Window & Holiday Guard**: Session dates must stay inside published exam windows and avoid `HOLIDAY` events.
3. **Duration & Modality Rules**: Respect subject `durationMinutes` and separate Theory vs Practical/Lab rules.
4. **Multi-Semester & Multi-Branch Support**: Can schedule across semesters/branches sharing common shifts and halls without resource collision.
5. **Generation Modes & Controller Governance**: Supports both automated single-click draft generation and manual drag/edit overrides; every adjustment re-validates clashes and preserves versioned history (`ExaminationTimetableVersion`) before publication.

---

## 7. Examination Shift Management

### 7.1 Configurable Shift Architecture **[Confirmed]**
- Shifts are institutional records (`ExaminationShiftConfiguration`), **never hardcoded** (example labels such as Morning / Afternoon are illustrative only; exact count per day, start/end times, reporting buffers, and active days are configured per exam cycle).
- Each subject timetable session links cleanly to a `shiftConfigId` (`ExaminationShiftAllocation`), ensuring:
  - No student is allocated to two concurrent/overlapping shifts on the same day.
  - Shifts reconcile room turnaround buffer between sessions.
  - Published student schedules show resolved date, shift name, start/end time, reporting time, room, and seat.

---

## 8. Seating Arrangement Automation

### 8.1 Pre-Generation Readiness & Capacity Checks **[Confirmed]**
Before generating seating for any exam or `(date, shift)`:
1. Count eligible registered students per subject scheduled in that shift.
2. Query active `ExamRoom` rows (`status = 'Available'`).
3. Derive usable desks from `rowsCount × columnsCount` minus blocked/damaged/inaccessible `unavailableSeats` (`SeatBlock` / unusable seat list).
4. Compute total effective capacity **accounting for the same-subject non-adjacency constraint**.
5. Flag exact room/seat deficit in a structured **Capacity & Unallocated Student Report** and block publication if capacity is insufficient.

### 8.2 Confirmed Seating Constraint & Pending Vertical Rule
- **Confirmed Constraint**: **Students registered for the same subject MUST NOT sit horizontally side by side** (`(roomId, rowLabel, colNumber)` and `(roomId, rowLabel, colNumber ± 1)` never hold the same `subjectId`).
  - *Implementation Behavior*: When multiple distinct subjects are co-scheduled in the same `(date, shift)`, candidates are interleaved (e.g., `S1 - S2 - S1 - S2`). When only one subject remains in a room/row, alternating seats (`col 1, 3, 5...`) are left vacant.
- **Additional Mandatory Validations**:
  - Zero duplicate `(slotId/shift, seatNumber)` assignments.
  - Zero duplicate `(slotId/shift, studentId)` multi-seat assignments.
  - Strict room usable-capacity ceiling check.
  - 100% coverage of eligible registered candidates before plan approval.
  - Manual seat swap/reassignment (`PATCH /examinations/:id/seating/allocations/:id`) re-runs full horizontal adjacency & collision checks and rejects invalid moves (`409 Conflict`).
  - Post-publication seating edits create a new `SeatingPlan` version + `AuditLog`.

> **Pending Client Decision (D3 — Vertical Front/Back Adjacency):** Confirmed rule enforces horizontal side-by-side separation. Whether same-subject separation also applies **vertically** (`rowIndex ± 1`, same `colNumber`) remains **pending client confirmation** and will be controlled via `seatingAdjacencyMode = HORIZONTAL | CHECKERBOARD_2D`.

### 8.3 One-Click Generation Safety Flow **[Confirmed]**
Single-click generation (`POST /examinations/:id/schedule/generate-batch`) produces a **DRAFT batch** (`ExaminationGenerationBatch`) containing:
1. Subject-wise Timetable Preview
2. Shift Allocation Preview
3. Room Allocation Preview
4. Interactive Room Grid Seating Chart (`rows × cols` + blocked seats)
5. Conflict Report (`ExaminationGenerationConflict`: student overlaps, holiday collisions, adjacency breaches)
6. Unallocated Student Report
7. Capacity Shortfall Report

Critical unresolved conflicts hard-block publication (`409 Conflict`); Examination Controller can adjust manually, regenerate, and approve/submit cleanly.

---

## 9. Hall-Ticket Workflow

1. **Pre-Release Final Verification Gate (T–3 Days Recommended)**: Filter by Examination, Course/Branch, Semester, and Batch; view counts for Registered, Eligible, Attendance Shortage, Fee Pending, and Tickets Active.
2. **Subject-Wise Verification & Generation**: Re-runs subject-wise attendance + Accounts fee verification + active registration checks → creates `HallTicketBatch` summary and per-student `HallTicket` PDFs (`Generated → Verified → Published`, preventing duplicates on re-runs and tracking `version` / `revokeReason`).
3. **Publication & Access**: `publish` transitions verified tickets to `Published`, attaches venue/room/seat schedules, and dispatches student notifications.

---

## 10. Passed-Out Student Records

### 10.1 Preservation Guarantee **[Confirmed]**
- Graduating a student updates `Student.status` to `PASSED_OUT` and appends `StudentStatusHistory` + optional `StudentArchiveRecord` graduation metadata — **historical attendance, exam registrations, internal/external marks, marks memos, supplementary attempts, certificates, and document submissions MUST NEVER be deleted or overwritten**.
- Preserved records include: permanent profile (Aadhaar masked), academic enrolment history, semester-wise attendance percentages, exam registration history, subject marks & memos, supplementary attempt trail, issued certificates, and submitted documents.

### 10.2 Access Model **[Confirmed]**
- **Passed-Out Student**: Retains controlled **read-only** login to view permitted historical transcripts, marks memos, certificates, payment receipts, and to register for **Supplementary Examinations** if permitted by institutional backlog rules.
- **Authorized Admin (`COLLEGE_ADMIN`, `SUPER_ADMIN`, `EXAMINATION`)**: Can filter and search historical passed-out student archives (`status = PASSED_OUT`) for verification, transcript re-issuance, or supplementary checks.

---

## 11. Supplementary Examination Management

### 11.1 Unified Engine Reuse **[Confirmed]**
Supplementary exams reuse `Examination` (`type = SUPPLEMENTARY`), `ExamRegistration`, `EligibilityRecord`, `ExamTimetableVersion`, `SeatingPlan` / `SeatingAllocation`, `HallTicket`, `MarksRecord`, `MarksMemo`, and `StudentFeeRecord` — **zero parallel duplicate engines**.

### 11.2 14-Step End-to-End Lifecycle **[Confirmed]**
1. Examination Controller creates & publishes `SUPPLEMENTARY` exam notification targeting semester/branch/subjects.
2. System identifies eligible candidates with active backlogs (`grade IN ('F','AB')` or failed memo subjects) across `ACTIVE` and `PASSED_OUT` cohorts.
3. Student opens Supplementary Exam panel showing failed/backlog subjects.
4. Student selects applicable backlog subjects for registration.
5. Backend validates supplementary eligibility, configured attempt caps, and registration window.
6. Fee Management assigns configured Supplementary Exam Fee (`EXAMINATION_FEE` / subject-linked fee) in `StudentFeeRecord`.
7. Student completes online gateway payment.
8. Accounts / Webhook verifies payment (`SUCCESSFUL`, `outstandingPaise === 0`).
9. `ExamRegistration` transitions `PENDING_PAYMENT → CONFIRMED`.
10. Examination Controller generates supplementary timetable (reuse main scheduler).
11. System allocates non-overlapping shifts and non-adjacent room seats.
12. Eligibility re-verified (fee + enrolment; attendance threshold configurable—often 0% for repeaters) → Hall Tickets generated & published.
13. External/applicable marks entered → Controller verifies & submits → College Admin approves & publishes updated `MarksMemo` (credit & backlog count recalculated).
14. Attempt & improved grade preserved permanently in student academic history.

> **Pending Client Decision (D4):** Maximum attempt limit, maximum supplementary papers per sitting, fee per paper vs flat fee, and retention of internal marks during supply attempts remain configurable settings pending confirmation.

---

## 12. Fee and Condonation Integration

### 12.1 Supported Fee Categories & Workflows **[Confirmed]**
- Categories (`FeeCategory`): `SEMESTER_FEE`, `EXAMINATION_FEE`, `CONDONATION_FEE`, plus extensible institution-configured categories (`CUSTOM` / library / lab / convocation / supplementary).
- **Student Flow**: View dues breakdown & due dates → select category → initiate gateway order (`idempotencyKey`) → complete payment → signature-verified backend webhook marks `SUCCESSFUL` (never mutating history; ledger append-only) → generate PDF Receipt in Student Portal. Students facing financial delay may also submit a `FeeExtensionRequest` for College Admin deadline approval.
- **Accounts Admin Flow**: Configure fee structures & rules → assign cohort/student dues → verify payments → track/reconcile `FAILED` & `PENDING` transactions → manage refunds → generate collection & outstanding reports.

### 12.2 Non-Negotiable Clearance & Condonation Rules **[Confirmed]**
- Only **verified `SUCCESSFUL`** payments clear dues (`outstandingPaise === 0`). `PENDING` or `FAILED` payments and approved `FeeExtensionRequest`s **never** mark a student fee-cleared.
- **Condonation Separation Rule**: Paying `CONDONATION_FEE` alone **never** clears an attendance shortage. An authorized `CondonationApproval` record + `AuditLog` entry **plus** verified payment (if fee configured) is mandatory before `EligibilityRecord` updates to `APPROVED_OVERRIDE`.

---

## 13. Updated Role-Permission Matrix (7 Roles)

Enforcement rule: Checked server-side on every endpoint via RBAC guard + record-ownership/allocation scoping. No Admin role gets wildcard permission bypass.

| Capability / Resource | `STUDENT` | `FACULTY` | `EXAMINATION` (Controller) | `EXAM_ADMIN` (Exam Dept Admin) | `ACCOUNTS` (Accounts Admin) | `COLLEGE_ADMIN` | `SUPER_ADMIN` |
|---|---|---|---|---|---|---|---|
| View own profile, masked Aadhaar/emergency contact | R (Own; RO if Passed-Out) | — | R (Exam roster) | R (Change ctx) | R (Fee ctx) | R/W (Unmask audited) | R/W (Unmask audited) |
| Student / Faculty / Academic configuration | R (Timetable/Syllabus) | R (Assigned) | R (Exam subjects) | R (Elective caps) | — | C/R/U | C/R/U/D |
| Academic Calendar management | R (Published) | R (Published) | R (Planning) | R | — | C/R/U/Approve | C/R/U/Publish |
| Attendance mark & edit/correct | R (Own summary) | C/R/U (Own allocations + audited corr.) | R (Eligibility input) | R (Current elective ctx) | — | R / Approve corr. | R / Configure rules |
| Elective selection & Elective change request | C/R (Select & request) | — | R (Exam sync) | **Review/Approve/Reject** | — | R / Override | Configure policy |
| Fee categories, structures, verify, receipts, reconcile | R (Own dues, pay, receipt) | — | R (Clearance flag) | — | **C/R/U/Reconcile** | Approve Fee Extensions | Policy / Reports |
| Condonation requests & approvals | C/R (Own) | — | Review per policy | Review per policy | Verify fee paid | Review/Approve | Policy config |
| Exam notification, registration close, timetable, shifts, seating, hall tickets | Register / Download HT / View seat | View assigned schedule | **Create / Generate / Verify / Release HT** | Scoped Exam Admin ops | — | Timetable Approve | Policy / Monitor |
| Supplementary examination lifecycle | Register (incl. Passed-Out) / View | View | Full orchestration | Assigned Exam Admin ops | Verify supply fee | Final result publish | Policy config |
| Marks entry & verification | **Read-Only** (Published memos) | **C/U/Submit** (Allocated subjects only) | Verify completeness, compute SGPA, **Submit to Admin** | — | — | R (Review summary) | R (Audit) |
| Final result approval & publication | **None** | R (Own allocated summary post-publish) | **Cannot self-approve/publish** | — | — | **Approve / Reject / Publish** | Approve / Publish |
| Roles, Permissions, Global Settings, Audit Logs | — | — | R (Own audit) | — | R (Fee reports) | View reports | **Full RBAC & Audit** |

---

## 14. Updated Database Schema and Relationships

Consolidates existing implemented Prisma entities (`backend/prisma/schema.prisma`) with required updates **without duplicating Student, Attendance, Fee, or Exam pipelines**.

### 14.1 Entity Disposition & Consolidation Evaluation

| Requested Table / Entity | Decision | Implementation Design |
|---|---|---|
| `elective_change_requests` | **Extend Existing** | Extend `ElectiveChangeRequest` (`status` expanded to support `DRAFT/SUBMITTED/UNDER_REVIEW/APPROVED/REJECTED/CANCELLED`, `attendancePctSnapshot`, `examRegistrationStatus`, `effectiveDate`); retire duplicate `StudentRequestType.ELECTIVE_CHANGE` write path. |
| `elective_change_request_history` | **Add New** | `ElectiveChangeRequestHistory` — immutable state transitions (`fromStatus`, `toStatus`, `actorId`, `actorRole`, `remarks`, `createdAt`). |
| `elective_enrolment_history` | **Extend Existing** | Reuse `StudentSubjectEnrolment` (`active`, `effectiveFrom`, `effectiveTo`) + link `electiveChangeRequestId`; add `ElectiveEnrolmentHistory` log if multi-hop archival snapshot needed. |
| `attendance_adjustments` | **Add Conditional** | `AttendanceAdjustment` — created/used **only** if Option A (carry-forward policy) is approved; stores `creditPeriods`, `creditWeight`, `sourceSubjectId`, `targetSubjectId`, `ruleVersion`, never mutating `AttendanceRecord`. |
| `examination_shift_configurations` | **Add New** | Replaces free-text `Examination.shifts: String[]` with structured normalized shift definitions (`shiftCode`, `name`, `startTime`, `endTime`, `reportingTime`, `durationMinutes`, `isActive`). |
| `examination_shift_allocations` | **Add New** | Binds `ExamTimetableSlot` / `ExaminationTimetableSession` + `shiftConfigId` + student/batch concurrency validation. |
| `examination_generation_batches` | **Add New** | Stores one-click automation runs (`examId`, `generatedBy`, `mode`, `status`, `summaryJson`, `capacityOk`, `createdAt`). |
| `examination_generation_conflicts` | **Add New** | Stores conflict report items per batch (`type`: `STUDENT_CLASH`/`HOLIDAY`/`ADJACENCY`/`CAPACITY`/`UNALLOCATED`, `severity`, `description`, `resolved`). |
| `seating_generation_logs` & `seating_allocations` | **Extend Existing** | `SeatingPlan` + `SeatingAllocation` already exist; extend `ExamRoom` (`unavailableSeats: String[]` or `SeatBlock`) + add `SeatingGenerationLog` (`batchId`, `adjacencyMode`, `capacityUsed`, `capacityAvailable`, `notes`). |
| `student_archive_records` | **Extend Existing** | Reuse `Student` (`status = PASSED_OUT`) + `StudentStatusHistory`; add `StudentArchiveRecord` (`studentId` unique, `graduationAcademicYearId`, `finalCgpa`, `archivedAt`, `readOnlyEnabled`, `checksum`). |
| `supplementary_registrations` & `supplementary_subject_selections` | **Consolidate / Extend** | **Do NOT build parallel pipeline**: reuse `ExamRegistration` (`ExamType = SUPPLEMENTARY`, add `attemptNumber`, `originExamId`, `backlogSubjectIds`) + optional normalized child `SupplementarySubjectSelection` only when per-subject attempt counter/variable fee is configured. |
| `condonation_requests` & `condonation_approvals` | **Consolidate / Extend** | Consolidate `StudentRequest(CONDONATION)` & `EligibilityRecord.condonationStatus` into dedicated `CondonationRequest` + `CondonationApproval` (`eligibilityRecordId`, `feeRecordId`, `feeVerified`, `approvedBy`, `ruleApplied`) enforcing separation between payment and approval. |
| `hall_ticket_batches`, `fee_extension_requests`, `result_approvals` | **Already Implemented** | Documented from Stage 2–6 migration (`HallTicketBatch`, `FeeExtensionRequest`, `ResultApproval`). |

### 14.2 Detailed Specification of New & Modified Entities

1. **`ElectiveChangeRequest` (`elective_change_requests`) — Extended**
   - *Purpose*: Tracks student elective swap lifecycle routed to `EXAM_ADMIN`.
   - *Fields*: `id (UUID PK)`, `studentId (FK -> Student)`, `semesterId (FK -> Semester)`, `electiveGroupId (FK -> ElectiveGroup)`, `currentSubjectId (FK -> Subject)`, `requestedSubjectId (FK -> Subject)`, `examId (UUID nullable FK -> Examination)`, `reason`, `attendancePctSnapshot (Float)`, `examRegistrationStatus (String)`, `effectiveDate (Date nullable)`, `status (DRAFT|SUBMITTED|UNDER_REVIEW|APPROVED|REJECTED|CANCELLED)`, `reviewedBy`, `reviewedAt`, `remarks`, `createdAt`.
   - *Constraints & Indexes*: Partial/conditional uniqueness preventing multiple open (`SUBMITTED`/`UNDER_REVIEW`) requests for the same `(studentId, semesterId, currentSubjectId)`; index on `(status, semesterId)`, `(studentId, createdAt)`.
   - *Audit*: Every state transition appends to `ElectiveChangeRequestHistory` & `AuditLog`.
2. **`ElectiveChangeRequestHistory` (`elective_change_request_history`) — New**
   - *Fields*: `id (PK)`, `requestId (FK -> ElectiveChangeRequest)`, `fromStatus`, `toStatus`, `actorId`, `actorRole`, `remarks`, `createdAt`. Index `(requestId, createdAt)`. Append-only.
3. **`AttendanceAdjustment` (`attendance_adjustments`) — Conditional New (Option A Policy Only)**
   - *Fields*: `id (PK)`, `studentId (FK)`, `semesterId (FK)`, `sourceSubjectId (FK)`, `targetSubjectId (FK)`, `electiveChangeRequestId (FK)`, `creditedWeightedSessions (Float)`, `creditedConductedSessions (Int)`, `policyMode`, `approvedBy`, `approvedAt`.
   - *Constraints*: `UNIQUE(electiveChangeRequestId, targetSubjectId)`. Append-only; read by Eligibility Engine only if active institution policy = `CARRY_FORWARD`.
4. **`ExaminationShiftConfiguration` (`examination_shift_configurations`) — New**
   - *Fields*: `id (PK)`, `academicYearId (FK)`, `shiftCode (String)`, `label (String)`, `startTime (HH:mm)`, `endTime (HH:mm)`, `reportingTime (HH:mm)`, `durationMinutes (Int)`, `isActive (Boolean)`.
   - *Constraints*: `UNIQUE(academicYearId, shiftCode)`.
5. **`ExaminationShiftAllocation` (`examination_shift_allocations`) — New**
   - *Fields*: `id (PK)`, `generationBatchId (FK nullable)`, `examId (FK)`, `subjectId (FK)`, `shiftConfigId (FK)`, `examDate (ISO Date)`, `roomIds (UUID[])`.
   - *Constraints*: `UNIQUE(examId, subjectId)`. Index `(examDate, shiftConfigId)`.
6. **`ExaminationGenerationBatch` (`examination_generation_batches`) & `ExaminationGenerationConflict` (`examination_generation_conflicts`) — New**
   - *Fields (Batch)*: `id (PK)`, `examId (FK)`, `generatedBy`, `policyConfigJson`, `status (DRAFT|VALIDATED|SUPERSEDED|PUBLISHED)`, `totalStudents`, `unallocatedCount`, `conflictCount`, `createdAt`.
   - *Fields (Conflict)*: `id (PK)`, `batchId (FK)`, `conflictType`, `severity (CRITICAL|WARNING)`, `subjectIds (UUID[])`, `studentIds (UUID[])`, `roomId`, `description`, `resolved (Boolean)`.
   - *Audit*: Generation and force/resolution actions audited in `ExaminationAuditLog`.
7. **`SeatingGenerationLog` (`seating_generation_logs`) + `ExamRoom` Extensions — New/Extended**
   - *ExamRoom new field*: `unavailableSeats (String[])` (blocked seat codes like `R101-A4`).
   - *Log fields*: `id (PK)`, `seatingPlanId (FK -> SeatingPlan)`, `batchId (FK nullable)`, `slotDate`, `shiftConfigId`, `adjacencyMode (HORIZONTAL|CHECKERBOARD_2D)`, `usableCapacity`, `requiredCandidates`, `status (SUCCESS|CAPACITY_SHORTFALL|CONFLICT)`.
8. **`StudentArchiveRecord` (`student_archive_records`) — New**
   - *Fields*: `id (PK)`, `studentId (UNIQUE FK -> Student)`, `graduationAcademicYearId (FK)`, `graduatedAt`, `finalCgpa (Float nullable)`, `totalCreditsEarned (Int)`, `backlogsPending (Int)`, `archivedBy`, `readOnlyVerified (Boolean)`.
   - *Constraints*: Immutable historical linkage; triggers no deletion on `AttendanceRecord`, `MarksRecord`, `MarksMemo`, `Certificate`, or `Receipt`.
9. **`ExamRegistration` Supplementary Extensions (`attemptNumber`, `SupplementarySubjectSelection`) — Extended/Consolidated**
   - *Fields*: `examType` (`REGULAR`/`SUPPLEMENTARY`), `attemptNumber (Int default 1)`, optional `SupplementarySubjectSelection (id PK, examRegistrationId FK, subjectId FK, attemptNumber, feePaise, originExamId FK, UNIQUE(examRegistrationId, subjectId))`.
10. **`CondonationRequest` (`condonation_requests`) & `CondonationApproval` (`condonation_approvals`) — Consolidated**
    - *Fields (Request)*: `id (PK)`, `studentId (FK)`, `examId (FK)`, `subjectId (FK nullable)`, `eligibilityRecordId (FK)`, `attendancePctAtRequest (Float)`, `reason`, `supportingDocUri`, `status (PENDING|UNDER_REVIEW|APPROVED|REJECTED)`, `createdAt`.
    - *Fields (Approval)*: `id (PK)`, `condonationRequestId (UNIQUE FK)`, `approved (Boolean)`, `feeRecordId (FK nullable)`, `feeClearedSnapshot (Boolean)`, `approverId`, `approverRole`, `remarks`, `decidedAt`. Both audited in `AuditLog`.

---

## 15. API Endpoint Specifications (`/api/v1`)

All endpoints validate DTOs/schemas, enforce 7-role RBAC + ownership checks server-side, and write `AuditLog` entries for sensitive mutations.

| Workflow Area | Method & Endpoint | Authorized Roles | Key Request / Response Rules |
|---|---|---|---|
| Elective Change | `POST /requests/elective-change` (`POST /students/me/electives/change-requests`) | `STUDENT` | Validates window, capacity, prerequisites; creates `SUBMITTED` + history |
| Elective Queue & Review | `GET /requests/elective-change`, `POST /requests/elective-change/:id/review` | `EXAM_ADMIN` (scoped), `COLLEGE_ADMIN` | Returns student/attendance/exam/history context; updates enrolment & eligibility on approval |
| Eligibility Check | `GET /examinations/:id/eligibility-precheck`, `POST /examinations/:id/eligibility/check`, `GET /eligibility/me` | `STUDENT` (own), `EXAMINATION` | Subject-wise evaluation + snapshot + fee clearance + reason codes |
| Exam Registration | `POST /examinations/:id/register`, `POST /examinations/:id/close-and-verify` | `STUDENT`, `EXAMINATION` | Enforces subject-wise & fee gates; close-verify audits full class cohort |
| Shifts & One-Click Gen | `GET/POST /examination-shifts`, `POST /examinations/:id/schedule/generate` | `EXAMINATION`, `COLLEGE_ADMIN` (configs) | Generates draft timetable+shifts+seating batch & conflict/capacity report |
| Seating Automation | `POST /examinations/:id/seating/generate`, `PATCH /examinations/:id/seating/allocations/:id`, `GET /examinations/:id/seating/validate`, `GET /student/seating/me` | `EXAMINATION`, `STUDENT` (own) | Enforces same-subject non-adjacent placement + re-validates manual edits |
| Hall Tickets | `GET /examinations/:id/verification-summary`, `POST /examinations/:id/hall-tickets/generate`, `POST /examinations/:id/hall-tickets/publish`, `GET /hall-tickets/me` | `EXAMINATION`, `STUDENT` (own) | Re-checks eligibility; prevents duplicate active tickets; dispatches release notification |
| Supplementary | `GET /supplementary-examinations`, `POST /examinations/:id/register` (`type=SUPPLEMENTARY`) | `STUDENT` (Active & Passed-Out), `EXAMINATION` | Identifies backlogs, assigns fee, requires verified payment clearance |
| Condonation & Fee Ext. | `POST /requests/condonation`, `POST /requests/:id/approve`, `POST /fee-extension-requests`, `POST /fee-extension-requests/:id/review` | `STUDENT`, `EXAMINATION`/`COLLEGE_ADMIN` | Payment alone never approves condonation; extension deadline never bypasses fee clearance |
| Fees & Payments | `GET/POST /fee-structures`, `GET /fees/me`, `POST /fees/payments/initiate`, `POST /fees/payments/webhook`, `GET /fees/receipts/:id` | `ACCOUNTS`, `STUDENT` (own), Gateway | Integer paise, idempotent key, HMAC webhook verification, immutable ledger |
| Marks & Results | `POST /examinations/:id/faculty-marks`, `GET /faculty/marks-workbench`, `POST /examinations/:id/results/verify-and-submit`, `POST /examinations/:id/results/approve` \| `/reject` \| `/publish`, `GET /faculty/results`, `GET /results/me`, `GET /results/me/history` | `FACULTY` (alloc-scoped), `EXAMINATION` (verify), `COLLEGE_ADMIN`/`SUPER_ADMIN` (approve/publish), `STUDENT` (RO) | Separation of duties: Controller cannot publish; Student read-only; computes SGPA + memos |
| Passed-Out Archives | `GET /students?status=PASSED_OUT`, `GET /students/:id/archive` | `COLLEGE_ADMIN`, `SUPER_ADMIN`, `EXAMINATION`, `STUDENT` (own) | Search historical transcripts without mutating archived data |

---

## 16. Validation and Business Rules

1. **Subject-Wise Attendance Gate**: No student may rely strictly on overall attendance to pass eligibility if an enrolled subject falls below configured `minAttendancePct` without approved condonation.
2. **Fee Clearance Strictness**: `outstandingPaise === 0` backed by `SUCCESSFUL` payment transactions is required; `PENDING`, `FAILED`, or approved `FeeExtensionRequest` do not unlock hall tickets.
3. **Condonation Dual-Gate**: Requires BOTH authorized condonation approval + verified fee payment (where fee > 0).
4. **Horizontal Same-Subject Non-Adjacency**: No two candidates writing the same `subjectId` may occupy `col` and `col ± 1` in the same room row; manual edits re-run this check.
5. **No Student Exam Overlaps**: Scheduling rejects or flags any draft cell pairing two subjects shared by any confirmed registrant.
6. **Immutability**: `AttendanceRecord` (prior to elective change), `PaymentTransaction`, `Receipt`, published `MarksMemo`, and `AuditLog` entries are never overwritten destructively; corrections create versioned/appended records.
7. **Result Authority Chain**: Faculty enters allocated marks → Controller validates completeness (zero missing marks for confirmed registrants) & submits → College Admin approves & publishes.

---

## 17. Notifications and Audit Requirements

### 17.1 Event-Driven Notifications
- **Academic Calendar Published**: Notify `EXAMINATION` Controller.
- **Exam Notification / Schedule Published / Revised**: Notify targeted Students (branch/semester) & allocated Faculty.
- **Elective Change Submitted / Approved / Rejected**: Notify `EXAM_ADMIN` on submit; notify Student & synchronize exam notifications on decision.
- **Fee Extension Reviewed & Payment Verified**: Notify Student with deadline / receipt link.
- **Hall Tickets Released**: Notify eligible Students with ticket & seating notice.
- **Results Verified -> Results Published**: Notify `COLLEGE_ADMIN` on Controller submit; notify Students (Marks Memo + SGPA) & Faculty (subject summaries) on Admin publish.

### 17.2 Mandatory Append-Only Audit Events
`AttendanceCorrection`, `ElectiveChangeRequestHistory`, `AttendanceAdjustment` (if Policy A), `CondonationApproval`, `FeeExtensionRequest` review, `ExaminationAuditLog` (schedule generation, manual seat reassignment, post-publish seating revision, hall-ticket batch generation/override/revocation), `ResultApproval`, `CORRECT_PUBLISHED_RESULT`, `ROLE_PERMISSION_UPDATE`, `SETTING_UPDATED`, and `PII_UNMASK` (Aadhaar / emergency contacts).

---

## 18. Pending Client Decisions

All items below **MUST remain configurable settings** until formal institutional sign-off:

| ID | Decision Item | Candidate Options / Parameters | Impacted Components |
|---|---|---|---|
| **D1** | **Partial vs Full Hall-Ticket Hold** | (a) Block entire Hall Ticket if any registered subject < 75%; (b) Issue Hall Ticket only for eligible subjects, excluding short-attendance subjects. | Eligibility Engine, `HallTicket` PDF filter, Student Exam Panel |
| **D2** | **Elective-Change Attendance Policy** | Option A (Authorized Carry-Forward via `attendance_adjustments`, exact cap/formula) vs Option B (Separate Attendance History from `effectiveFrom`), plus cutoff vs exam registration. | `ElectiveChangeRequest` approval service, `AttendanceRule`, Eligibility Engine |
| **D3** | **Vertical Seating Separation Scope** | Horizontal side-by-side (`col ± 1`, confirmed) only vs Full 2D grid (`row ± 1` front/back also blocked for same subject). | `allocateNonAdjacentSeating`, `validateSeatAdjacency` |
| **D4** | **Supplementary Policy Rules** | Max attempts per paper, max backlogs per sitting, per-subject vs flat supplementary fee, whether internal marks carry over or require re-assessment, passed-out eligibility cutoff years. | `Supplementary` registration validator, `FeeStructure` |
| **D5** | **Shift & Practical Exam Parameters** | Number of shifts per day, exact default shift timings, gap days between core papers, practical/viva batching rules, invigilator allocation rules. | `ExaminationShiftConfiguration`, Timetable & Shift Automation |
| **D6** | **Attendance & Leave Threshold Exceptions** | Course/semester-specific thresholds (default 75%), medical/ON_DUTY caps & weightings, rounding (`Floor`/`Round Nearest`/`Ceil`). | `AttendanceRule`, `AttendanceStatusType` |
| **D7** | **External Payment & Messaging Gateways** | Production payment gateway (e.g., Razorpay/PayU/BillDesk), refund rules, and SMS/Email/Push provider credentials beyond in-portal alerts. | `PaymentGateway` adapter, `NotificationDelivery` |

---

## 19. Updated Implementation Roadmap

*(Preserving already-implemented Academic Calendar, Curriculum Sem 1–8, Assignments/IA, Razorpay Webhook, Stage 1–6 foundation without code modifications during this documentation cycle.)*

- **Phase A — Client Policy Sign-off (D1–D7) & RBAC Expansion**: Confirm D1–D7 institutional defaults; add discrete `EXAM_ADMIN` role + granular permission flags cleanly alongside existing `UserRole` enum.
- **Phase B — Schema Consolidation Migrations**: Add normalized `ExaminationShiftConfiguration`, `ExaminationShiftAllocation`, `ExaminationGenerationBatch`, `ExaminationGenerationConflict`, `ElectiveChangeRequestHistory`, `StudentArchiveRecord`, `UnavailableSeats` on `ExamRoom`, and consolidate `CondonationRequest` / `CondonationApproval` (+ conditional `AttendanceAdjustment` only if D2 = Option A).
- **Phase C — Enhanced One-Click Draft & Elective Admin Queue**: Wire `EXAM_ADMIN` enriched elective-change UI (showing attendance %, exam registration, and request trail), shift config UI, room unavailable-seat editor, and draft batch conflict/unallocated/capacity previews before publish.
- **Phase D — Archive & Supplementary Policy Hardening**: Wire dedicated `PASSED_OUT` admin search & transcript view plus configurable supplementary attempt/subject caps and per-paper fee splits.
- **Phase E — Production Integration & Security Certification**: Live gateway credentials, SMS/email transport, Supertest RBAC matrix suite across all 7 roles, and Playwright end-to-end validation.

---

## 20. Acceptance Criteria and Test Scenarios

1. **Subject-Wise Attendance & Pre-HT Gate**: Student B (Math 90%, Physics 68%, Chemistry 82%) triggers `ATTENDANCE_SHORTAGE` specifically on Physics at both registration precheck and hall-ticket re-check; Physics shortage reason, % snapshot, and rule version are logged.
2. **Elective Change Routing & Audit**: Student submits change request -> appears in `EXAM_ADMIN` queue with current attendance %, exam status, and history -> approval updates `StudentSubjectEnrolment` effective today, preserves old elective enrolment & attendance records untouched, syncs open exam registration, notifies student.
3. **One-Click Scheduling & Horizontal Seating Rule**: Auto-generating a draft schedule creates zero overlapping student exam shifts, flags any room deficit before publish, places no two same-subject students horizontally adjacent (`col ± 1`), and rejects (`409`) a manual seat edit that attempts to seat same-subject candidates side by side.
4. **Condonation & Fee Extension Integrity**: Paying `CONDONATION_FEE` without authorized approval does NOT mark student `ELIGIBLE`; approving `FeeExtensionRequest` without Accounts payment leaves `feeCleared = false`.
5. **7-Role RBAC & Result Publication Separation**: `FACULTY` attempting to enter marks for an unallocated subject gets `403`; `EXAMINATION` Controller attempting to call `approve` or `publish` gets `403`; `COLLEGE_ADMIN` publication generates SGPA `MarksMemo` (read-only for students) and notifies both Students and allocated Faculty.
6. **Passed-Out Preservation & Supplementary Reuse**: Transitioning student to `PASSED_OUT` retains full attendance, marks memos, and certificates readable by the student (`GET /results/me/history`) and searchable by Admin (`GET /students?status=PASSED_OUT`), and lets the student register & complete a `SUPPLEMENTARY` exam through the shared pipeline.
