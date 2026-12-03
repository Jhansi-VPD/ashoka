# Data-Flow Diagrams — Key Workflows

Sequence and flow diagrams aligned with `docs/TECHNICAL_SPECIFICATION.md` and PRD §3.

## 1. Subject-Wise Attendance → Hall-Ticket Eligibility

```mermaid
sequenceDiagram
    autonumber
    actor Fac as Faculty (Allocated Scope)
    actor Stu as Student
    actor Acc as Accounts / Gateway
    actor Exam as Examination Controller
    participant Sys as Eligibility Engine
    participant Set as Institution Settings

    Fac->>Sys: Mark & submit subject-wise attendance
    Sys->>Sys: Compute subject-wise % and overall % (weighted/rounded)
    Set-->>Sys: Active minimum threshold (e.g. 75%)
    Stu->>Sys: Open Exam Registration / Precheck
    Sys->>Acc: Verify outstanding dues === 0 (only verified payments)
    Sys-->>Stu: Subject-wise status (e.g. Math 90% OK, Physics 68% Blocked)
    Stu->>Sys: Register for eligible examination subjects
    Exam->>Sys: Run T-3 Final Verification & Bulk Hall Tickets
    Sys->>Sys: Re-check subject-wise attendance + Accounts clearance + condonation approval
    Note over Sys: Payment of condonation fee alone never grants eligibility;<br/>requires separate authorized approval + audit log.
    Sys-->>Stu: Issue verified Hall Ticket (subject-filtered vs full-hold policy TBD)
```

## 2. Elective Subject Change Request (`EXAM_ADMIN`)

```mermaid
sequenceDiagram
    autonumber
    actor Stu as Student
    actor EA as Examination Dept Admin
    participant Sys as Curriculum & Requests

    Stu->>Sys: Select alternative elective + reason → Submit
    Sys->>EA: Route to EXAM_ADMIN with profile, attendance %, exam status & history
    EA->>Sys: Review capacity, prerequisites & deadline
    EA->>Sys: Approve with remarks / Reject
    Sys->>Sys: Deactivate old enrolment + create new enrolment (effectiveDate) + History/Audit
    alt Pending Client Confirmation (Policy D2)
        Note over Sys: Option A: Record authorized AttendanceAdjustment credit<br/>Option B: Preserve original attendance; new subject counts from effectiveDate
    end
    Sys->>Sys: Sync open exam registration + trigger eligibility re-check
    Sys-->>Stu: Push elective decision notification
```

## 3. One-Click Examination Timetable, Shift & Non-Adjacent Seating Automation

```mermaid
flowchart TB
    A["Calendar Window + Enrolments + Configured Shifts<br/>+ Room Grids & Unavailable Seats"] --> B["Single-Click Draft Batch Generation"]
    B --> C1["Subject Timetable Draft"]
    B --> C2["Shift Allocations (no overlapping shifts)"]
    B --> C3["Non-Adjacent Same-Subject Room Seating"]
    C1 & C2 & C3 --> D{"Validation Gate:<br/>No student subject clashes;<br/>No side-by-side same-subject seats;<br/>Usable capacity >= eligible candidates"}
    D -- conflicts / deficit --> E["Draft Conflict & Capacity Report → Controller Adjust & Re-validate"] --> D
    D -- clean --> F["Approve Versioned Plan"]
    F --> G["Publish Timetable + Shift + Venue + Seat to Student & Faculty"]
```

## 4. Marks Entry → Controller Verification → Admin Result Publication

```mermaid
sequenceDiagram
    autonumber
    actor Fac as Faculty (Allocated Subjects)
    actor Exam as Examination Controller
    actor Adm as College Admin
    participant Sys as Results & Memo Engine
    actor Stu as Student

    Fac->>Sys: Enter & submit external marks for assigned subjects
    Sys->>Sys: Combine InternalAssessmentResult + External marks via exam weights
    Exam->>Sys: Verify zero missing marks & compute weighted SGPA
    Exam->>Adm: Submit ResultApproval batch for final authorization
    Adm->>Sys: Review SGPA summary → Approve & Officially Publish
    Sys->>Sys: Create immutable read-only MarksMemo PDF (credits, SGPA, backlogs)
    Sys-->>Stu: Notify & unlock read-only Results & Marks Memo
    Sys-->>Fac: Notify & unlock allocated subject result summary
```

## 5. Passed-Out Records & Supplementary Examination Reuse

```mermaid
flowchart LR
    H["Passed-Out / Active Student<br/>(Archive Preserved Read-Only)"] --> I["Supplementary Notification<br/>(Main Exam Engine Reuse)"]
    I --> J["Select Backlog Subjects & Validate Attempt Rules"]
    J --> K{"Accounts Verified Fee Payment<br/>+ Supplementary Eligibility?"}
    K -- No --> M["Hold Confirmation + Show Pending Fee / Rule Reason"]
    K -- Yes --> L["Shared Shift, Non-Adjacent Seating & Hall Ticket"]
    L --> N["Faculty/Controller Marks → Admin Publish → Retained in Student Archive"]
```
