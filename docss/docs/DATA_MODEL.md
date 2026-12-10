# Data Model — College Management System

Entities derive from PRD §7 (Core Data Areas), the workflows in PRD §3, and the extended requirements in `docs/TECHNICAL_SPECIFICATION.md` §14. Field lists below are the domain minimum; operational fields (`createdAt`, `updatedAt`, etc.) are omitted for brevity. Anything marked **(configurable — PRD §8)** is stored as an institution setting, never a code constant.

## ER overview

```mermaid
erDiagram
    USER ||--o| STUDENT : "role identity"
    USER ||--o| FACULTY : "role identity"
    STUDENT ||--o| STUDENT_ARCHIVE_RECORD : "passed-out snapshot"

    COURSE ||--o{ BRANCH : contains
    COURSE ||--o{ SUBJECT : offers
    BRANCH ||--o{ SUBJECT : offers
    ACADEMIC_YEAR ||--o{ SEMESTER : contains
    CLASS }o--|| COURSE : belongs-to
    CLASS }o--|| BRANCH : belongs-to
    CLASS ||--o{ BATCH : splits-into
    CLASS ||--o{ STUDENT : enrols
    STUDENT }o--|| BATCH : belongs-to
    SUBJECT ||--o{ ENROLMENT : "enrolled-in"
    STUDENT ||--o{ ENROLMENT : has
    SUBJECT ||--o{ FACULTY_ALLOCATION : taught-by
    FACULTY ||--o{ FACULTY_ALLOCATION : holds
    CLASS ||--o{ FACULTY_ALLOCATION : scoped-to

    ATTENDANCE_SESSION }o--|| FACULTY_ALLOCATION : "via subject+class+batch"
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_RECORD : contains
    STUDENT ||--o{ ATTENDANCE_RECORD : marked-for
    ATTENDANCE_RECORD ||--o{ ATTENDANCE_CORRECTION : "correction history"
    STUDENT ||--o{ ATTENDANCE_ADJUSTMENT : "conditional carry-forward"

    ELECTIVE_CHANGE_REQUEST ||--o{ ELECTIVE_CHANGE_HISTORY : transitions
    STUDENT ||--o{ ELECTIVE_CHANGE_REQUEST : submits

    EXAM_NOTIFICATION ||--o{ EXAM_REGISTRATION : receives
    STUDENT ||--o{ EXAM_REGISTRATION : submits
    STUDENT ||--o{ ELIGIBILITY_CHECK : evaluated
    CONDONATION_REQUEST ||--o| CONDONATION_APPROVAL : "separate approval"
    STUDENT ||--o{ HALL_TICKET : issued
    HALL_TICKET_BATCH ||--o{ HALL_TICKET : batches
    EXAM_NOTIFICATION ||--o{ GENERATION_BATCH : drafts
    GENERATION_BATCH ||--o{ GENERATION_CONFLICT : reports
    EXAM_NOTIFICATION ||--o{ TIMETABLE_SLOT : scheduled
    SHIFT_CONFIG ||--o{ TIMETABLE_SLOT : assigns
    TIMETABLE_SLOT }o--|| ROOM : held-in
    SEAT_ALLOCATION }o--|| TIMETABLE_SLOT : "per session"
    SEATING_PLAN ||--o{ SEAT_ALLOCATION : versions
    STUDENT ||--o{ SEAT_ALLOCATION : assigned

    STUDENT ||--o{ RESULT : earns
    EXAM_NOTIFICATION ||--o{ RESULT : produces
    EXAM_NOTIFICATION ||--o{ RESULT_APPROVAL : "Controller->Admin"
    STUDENT ||--o{ FEE_DUE : owes
    FEE_DUE ||--o{ FEE_TRANSACTION : settled-by
    STUDENT ||--o{ FEE_EXTENSION_REQUEST : submits
    STUDENT ||--o{ CIRCULAR_READ_STATE : reads
    CIRCULAR ||--o{ CIRCULAR_TARGET : targets
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ AUDIT_LOG : acts-in
```

## Entities by data area (PRD §7)

### Student records

**Student** — roll number (unique), registration number, name, institutional email (unique), mobile number, Aadhaar number (encrypted at rest, masked on read), course, branch, academic year, semester, batch, status (active/withdrawn/passed-out), profile view + academic info (PRD §2.1).
**EmergencyContact** — name, relationship, contact number; restricted access (PRD §6).
**User** — authentication identity, role(s), linked student/faculty record, status.

### Academic structure

**Course**, **Branch**, **Subject** (core or elective; elective groups per semester), **AcademicYear**, **Semester**, **Class** (a course+branch+year grouping), **Batch** (sub-group within a class, used for attendance register scope), **ClassTimetable** (per class/semester schedule students view).
**Enrolment** — student ↔ subject ↔ semester with `type` (core/elective) and `effectiveFrom`. Attendance and eligibility always evaluate against the *approved* enrolment (PRD §3.1); elective changes create a new/updated enrolment with an effective date + audit record (PRD §3.2).

### Faculty allocation

**Faculty** — profile (PRD §2.3).
**FacultyAllocation** — faculty ↔ subject ↔ class/batch ↔ semester; drives the Faculty Dashboard's "select class and batch → attendance register" flow (PRD §2.2).

### Attendance

**AttendanceSession** — subject, class, batch, date, period, marked-by (faculty), state (draft/submitted).
**AttendanceRecord** — student, session, status (present/absent); submitted records surface in the Student Dashboard (PRD §2.2).
**AttendanceCorrection** — record, previous value, new value, reason, corrected-by, corrected-at; append-only audit (PRD §2.2, §6).
Percentages and shortage lists are computed from records vs approved enrolments; the minimum threshold is read from settings **(configurable — PRD §8)**.

### Examinations & One-Click Scheduling / Seating

**ExamNotification (`Examination`)** — exam type (`REGULAR` / `SUPPLEMENTARY` / `INTERNAL`), academic year, course, branch, semester, calendar window reference, registration window, exam dates, applicable rules **(configurable — PRD §8)**.
**ExamRegistration** — student, examination, selected subjects, `attemptNumber` / supplementary metadata (reusing core registration rather than duplicating tables), fee-payment status, state (`PENDING_PAYMENT` / `CONFIRMED` / `WITHDRAWN`), `verificationStatus` (`SUBMITTED`/`VERIFIED`/`INELIGIBLE`/`PAYMENT_PENDING`).
**EligibilityCheck (`EligibilityRecord`)** — student, exam, subject, attended/conducted/pct, threshold applied, rule version, Accounts `outstandingFeePaise` & `feeCleared`, outcome + `reasonCode`, condonation state, `evaluatedAt`.
**CondonationRequest** & **CondonationApproval** — separates student request & Accounts fee status from authorized approval + audit decision (**payment alone never grants attendance override**).
**HallTicketBatch** & **HallTicket** — branch/semester/batch verification counts (`registeredCount`, `eligibleCount`, `ineligibleCount`, `skippedExistingCount`), unique ticket number, version, revoke reason, PDF artifact URI; issued only when latest re-check passes.
**ExaminationShiftConfiguration** & **ExaminationShiftAllocation** — institution-configured shifts (`shiftCode`, `label`, `startTime`, `endTime`, `reportingTime`) replacing free-text shift arrays.
**ExaminationGenerationBatch** & **ExaminationGenerationConflict** — draft one-click automation batch snapshot (`DRAFT` / `VALIDATED` / `PUBLISHED`) + critical conflict/capacity/unallocated candidate rows.
**TimetableSlot / ExaminationTimetableVersion / Room (`ExamRoom`)** — scheduled slots, versioned plans (`DRAFT → UNDER_REVIEW → APPROVED → PUBLISHED`), rooms with `rowsCount`, `columnsCount`, `capacity`, `unavailableSeats`.
**SeatingPlan**, **SeatingGenerationLog**, & **SeatAllocation** — versioned plans, capacity/adjacency validation logs, `(slotId, seatNumber)` & `(slotId, studentId)` uniqueness, horizontal same-subject non-adjacency (`col ± 1`), vertical adjacency mode configurable **(pending client decision)**.

### Results

**Result (`MarksRecord`)** — exam, student, subject, `internalMarks` (auto-linked from `InternalAssessmentResult`), `externalMarks`, `marksObtained`, grade/gradePoints/credits/passed per configurable scheme **(PRD §8)**; state machine: `DRAFT → SUBMITTED → REVIEWED → APPROVED → PUBLISHED`. **Faculty submit allocated subject marks; Examination Controller verifies & submits (`ResultApproval`); College Admin approves & officially publishes.** Student surface strictly read-only.
**ResultApproval** — Controller submission & College Admin approval/rejection decisions with comments and timestamps.
**MarksMemo** — published immutable snapshot per student per exam with weighted `sgpa`, `totalCredits`, `earnedCredits`, `backlogCount`, `version`; retained permanently in passed-out history.

### Fees

**FeeCategory** — semester / examination / condonation / custom institution categories (configured by `ACCOUNTS`).
**FeeDue (`StudentFeeRecord`)** — student, category, assigned/outstanding integer paise, due-date, status (`UNPAID`/`PARTIAL`/`PAID`).
**FeeTransaction (`PaymentTransaction`)** — due(s), gateway reference, amount, status (`INITIATED`/`PENDING`/`SUCCESSFUL`/`FAILED`/`RECONCILIATION_REQUIRED`/`RECONCILED`); immutable.
**FeeExtensionRequest** — student deadline-extension request reviewed by Admin (`PENDING`/`APPROVED`/`REJECTED`, `extendedDeadline`); extends deadline without clearing `feeCleared`.
**Receipt** — generated from verified `SUCCESSFUL` transactions; permanently readable by student.

### Requests, Elective Changes & Student History

**ElectiveChangeRequest (`elective_change_requests`)** & **ElectiveChangeRequestHistory** — routed to **`EXAM_ADMIN`**; status flow `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED | REJECTED | CANCELLED`; stores `attendancePctSnapshot`, `examRegistrationStatus`, `effectiveDate`; preserves prior `StudentSubjectEnrolment` cleanly.
**AttendanceAdjustment** *(conditional — created only if Carry-Forward policy Option A is confirmed)* — records authorized carry-forward credits without mutating original `AttendanceRecord` rows.
**StudentArchiveRecord** — permanent passed-out archival snapshot (`studentId`, `graduationAcademicYearId`, `finalCgpa`, `totalCreditsEarned`, `backlogsPending`) complementing `Student.status = PASSED_OUT` and `StudentStatusHistory`.

### Communications

**Circular** — title, body, published-by, audience targeting (`role` / `course` / `branch` / `semester` / `batch` / individual student — PRD §4).
**Notification** — domain event alerts (exam creation, schedule release, elective decision, fee extension, hall-ticket release, Controller-to-Admin submit, student & faculty result publication) + delivery & read states.

### Governance (`src/admin`)

**InstitutionSetting** — attendance thresholds (default 75%), rounding, leave weights, elective change rule & transition mode, seating adjacency mode, shift defaults, grading bands, supplementary attempt/fee limits **(all configurable — PRD §8)**.
**AuditLog** — immutable append-only log (`actor`, `role`, `action`, `module`, `entityId`, `details`, timestamp).
**Role / Permission** — 7-role RBAC matrix (`STUDENT`, `FACULTY`, `EXAMINATION`, `EXAM_ADMIN`, `ACCOUNTS`, `COLLEGE_ADMIN`, `SUPER_ADMIN`).

## Integrity rules (must hold in schema, code, and tests)

1. Seat allocations are unique per `(slotId, seatNumber)` and `(slotId, studentId)`; same-subject candidates cannot sit horizontally side by side (`col ± 1`), and overlapping student exams are blocked.
2. Attendance records attach only to `FacultyAllocation`-scoped sessions tied to active enrolments; passed-out transitions never delete or overwrite historical attendance, exam, or memo data.
3. Elective change approval never deletes or silently mutates prior `AttendanceRecord` rows; any future carry-forward requires explicit confirmed policy + `AttendanceAdjustment` audit record.
4. Hall tickets generate only after latest subject-wise attendance + Accounts `outstandingPaise === 0` re-check passes; duplicate active tickets are prevented (`@@unique([examId, studentId])`).
5. Result transitions separate duties: Faculty (allocated subjects) → Controller (completeness + SGPA verify/submit) → College Admin (final approve & publish immutable `MarksMemo`).
6. Payment transactions, receipts, condonation approvals, and audit logs are append-only; payment of condonation fee alone never approves attendance shortage.
7. Detailed entity schemas, keys, indexes, and constraints live in `docs/TECHNICAL_SPECIFICATION.md` §14.

### Question Papers (P5-01)

**QuestionPaper** - one per (examination, subject): exam/subject/slot FKs, setter faculty, mirrored status, unique (examId, subjectId). **QuestionPaperVersion** - immutable file snapshot per version (fileName, private storageUri server-only, contentType, byteLength, SHA-256 checksum, moderation status DRAFT/SUBMITTED/UNDER_REVIEW/APPROVED/REVISION_REQUIRED/REJECTED, submitted/reviewed/approved audit fields, remarks/rejectedReason), unique (paperId, versionNumber). **QuestionPaperHistory** - append-only transition/upload events. Approved versions are locked: revision flows upload a new version after REVISION_REQUIRED.

### Grace Marks (P5-04)

**GraceMarkRequest** (`grace_mark_requests`) - one active request per (examination, student, subject) enforced by SQL-only partial unique index `grace_mark_requests_open_unique_idx` WHERE status NOT IN ('REJECTED','REVERSED'); status flow REQUESTED -> APPROVED/REJECTED -> APPLIED -> REVERSED (SUPER_ADMIN approval/rejection/reversal, EXAMINATION/SUPER_ADMIN application); snapshots passingMarks and originalMarks, required/requested grace capped at the exact shortfall to the existing passingMarks and at maxMarks, optional staff-entered regulationReference/reason, reviewed/applied/reversed actor fields. **GraceMarkRequestHistory** (`grace_mark_request_history`) - append-only transition events. Applying grace updates the linked MarksRecord (marksObtained/grade/gradePoints/passed via existing computeGrade + configured bands) only while DRAFT/SENT_BACK, preserving MarksRecord.originalMarks; published marks remain governed by the existing correction workflow.

### Examiner Remuneration (P5-05)

**ExaminerRemunerationClaim** (`examiner_remuneration_claims`) - one active claim per duty enforced by SQL-only partial unique index `examiner_remuneration_claims_open_unique_idx` on (dutyType, dutyId) WHERE status NOT IN ('REJECTED','REVERSED'); polymorphic dutyId (INVIGILATION InvigilationDuty / EVALUATION EvaluationBatch / PRACTICAL_EXAMINER PracticalSession) validated in application code against the source table within the same examination, with examId/facultyId/subjectId snapshotted FKs for isolation; status flow SUBMITTED -> UNDER_REVIEW -> APPROVED/REJECTED, APPROVED -> REVERSED; quantity snapshot (1 duty/session or evaluated-script count), unitPaiseSnapshot when RATE_CONFIGURED, amountPaise from institution-configured `examinerRemuneration.*Paise` settings (no code default) or a MANUAL entered amount, optional rateReference, reviewed/reversed actor fields. **ExaminerRemunerationClaimHistory** (`examiner_remuneration_claim_history`) - append-only transition events. No payment/disbursement records: APPROVED claims are cleared for payment outside the portal (Accounts Dashboard unchanged).

