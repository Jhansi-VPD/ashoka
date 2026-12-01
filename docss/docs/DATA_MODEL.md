# Data Model — College Management System

Entities derive from PRD §7 (Core Data Areas) and the workflows in PRD §3. Field lists below are the domain minimum; operational fields (`createdAt`, `updatedAt`, etc.) are omitted for brevity. Anything marked **(configurable — PRD §8)** is stored as an institution setting, never a code constant.

## ER overview

```mermaid
erDiagram
    USER ||--o| STUDENT : "role identity"
    USER ||--o| FACULTY : "role identity"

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

    EXAM_NOTIFICATION ||--o{ EXAM_REGISTRATION : receives
    STUDENT ||--o{ EXAM_REGISTRATION : submits
    STUDENT ||--o{ ELIGIBILITY_CHECK : evaluated
    STUDENT ||--o{ HALL_TICKET : issued
    EXAM_NOTIFICATION ||--o{ TIMETABLE_SLOT : scheduled
    TIMETABLE_SLOT }o--|| ROOM : held-in
    SEAT_ALLOCATION }o--|| TIMETABLE_SLOT : "per session"
    STUDENT ||--o{ SEAT_ALLOCATION : assigned

    STUDENT ||--o{ RESULT : earns
    EXAM_NOTIFICATION ||--o{ RESULT : produces
    STUDENT ||--o{ FEE_DUE : owes
    FEE_DUE ||--o{ FEE_TRANSACTION : settled-by
    STUDENT ||--o{ REQUEST : submits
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

### Examinations

**ExamNotification** — exam type (regular/supplementary), academic year, semester, subjects, registration window, dates, applicable rules, publish state **(rules configurable — PRD §8)**.
**ExamRegistration** — student, notification, subjects chosen, fee-payment status (required for supplementary confirmation, PRD §3.5), state (submitted/confirmed/withdrawn).
**EligibilityCheck** — student, notification, subject, computed attendance %, threshold applied, outcome (eligible/flagged + reason incl. condonation state), evaluated-at, evaluation-context (registration-time vs hall-ticket-time — PRD §3.1 steps 4–5).
**HallTicket** — student, notification, number, released-at, state; generated only after a passing eligibility re-check (PRD §3.1).
**TimetableSlot** — notification, subject, date, shift, room; **Room** — venue, capacity.
**SeatAllocation** — student, timetable slot, room, seat number; **unique per session** (PRD §3.3); generation guarantees no student is double-booked across overlapping slots.

### Results

**Result** — notification, student, subject, marks, grade/status (per institution scheme **(configurable — PRD §8)**), state machine: `entered → validated → approved → published` (PRD §3.4). Writes restricted to EXAMINATION roles; student surface is read-only (PRD §2.4).
**MarksMemo** — published snapshot per student per exam (immutable once released); historical results retained (PRD §2.4, §3.5).

### Fees

**FeeCategory** — semester / examination / condonation (PRD §2.5), amount rules, applicability.
**FeeDue** — student, category, amount, due-date, status.
**FeeTransaction** — due(s), gateway reference, amount, status (`pending / success / failed`), reconciliation data where the gateway supports it; immutable (PRD §2.5).
**Receipt** — generated from successful transactions; available to students (PRD §2.5).
Gateway provider and refund/reconciliation requirements are **(configurable — PRD §8)**.

### Requests & approvals

**Request** — student, type (`ELECTIVE_CHANGE` / `CONDONATION` / authorized exception), payload, state machine: `submitted → under_review → approved | rejected` (with effective date on approval), handled-by, decision reason; every transition audited (PRD §3.2, §6).
Approval may gate on fee status where the institution defines it (e.g. condonation fee — PRD §3.1 step 7).

### Communications

**Circular** — title, body, published-by, audience targeting: role / course / branch / semester / batch / individual student (PRD §4).
**CircularTarget**, **CircularReadState** (per user read tracking).
**Notification** — per-user message (exam updates, results availability, fee reminders/payment confirmations, timetable/hall-ticket updates), channel (in-portal; push/SMS/email when configured **(PRD §8)**), delivery status where supported, read state.

### Governance (`src/admin`)

**InstitutionSetting** — key/value policy store: attendance thresholds & rounding, eligibility rule set, elective change window & transition rule, scheduling constraints, grading scheme, fee categories' applicability, notification channels **(all PRD §8)**.
**AuditLog** — actor, action, entity type/id, before/after snapshot, reason, timestamp; append-only (PRD §6).
**Role / Permission** — backing the RBAC matrix in `ARCHITECTURE.md` §RBAC.

## Integrity rules (must hold in schema and tests)

1. Seat allocations are unique per timetable slot; a student cannot hold seats in overlapping slots (PRD §3.3).
2. Attendance records attach to sessions tied to approved enrolments (PRD §3.1).
3. Elective change approval never mutates prior attendance records; it changes enrolment from an effective date (PRD §3.2).
4. Hall tickets exist only for students whose latest eligibility re-check passed (PRD §3.1, §2.4).
5. Results transition only through the state machine; publication produces immutable memos + circular + notifications (PRD §3.4).
6. Payment records are immutable; corrections are new transactions/receipts (PRD §2.5).
7. Audit log is append-only.
