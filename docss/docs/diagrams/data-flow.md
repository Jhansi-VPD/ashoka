# Data-Flow Diagrams — Key Workflows

Sequence and flow diagrams for the PRD §3 workflows.

## 1. Attendance → Hall-Ticket eligibility (PRD §3.1)

```mermaid
sequenceDiagram
    autonumber
    actor Fac as Faculty
    actor Stu as Student
    actor Exam as Examination staff
    participant Sys as System
    participant Set as Institution settings

    Fac->>Sys: Open register (subject, class, batch, date, period)
    Fac->>Sys: Mark + submit attendance
    Sys->>Sys: Update subject-wise % (vs approved enrolment)
    Sys->>Set: Compare vs configured threshold + rules
    Exam->>Sys: Open exam registration window
    Sys->>Sys: Eligibility check per subject (registration time)
    Stu->>Sys: Register (if eligible)
    Exam->>Sys: Generate hall tickets
    Sys->>Sys: RE-check eligibility with latest approved attendance
    Sys-->>Exam: Eligible → tickets issued; ineligible → flagged + reason
    Note over Sys: Condonation approval / payment (where permitted)<br/>updates eligibility before re-check (PRD §3.1.7)
```

## 2. Elective subject change (PRD §3.2)

```mermaid
sequenceDiagram
    autonumber
    actor Stu as Student
    actor Adm as Authorized staff (Admin)
    participant Sys as System

    Stu->>Sys: Submit elective-change request
    Sys->>Adm: Route to review queue
    Adm->>Sys: Verify change window, availability, prerequisites
    Adm->>Sys: Approve (with effective date) / Reject
    Sys->>Sys: Update elective enrolment + write audit record
    Note over Sys: Historical attendance stays under ORIGINAL subject;<br/>new-subject attendance counts from effective date<br/>(default policy — configurable transition rule)
    Sys->>Sys: Eligibility engine applies approved policy
```

## 3. Examination timetable, shift & seating automation (PRD §3.3)

```mermaid
flowchart TB
    A["Exam notification + registrations<br/>+ subject enrolments"] --> B["Single-action DRAFT generation"]
    B --> C1["Timetable: subjects → dates"]
    B --> C2["Shifts per subject/date"]
    B --> C3["Rooms & seats by capacity rules"]
    C1 & C2 & C3 --> D{"Clash validation:<br/>no overlapping exams / conflicting shifts per student;<br/>unique seat per session"}
    D -- conflicts --> E["Staff review & adjust"] --> D
    D -- clean --> F["Approve"]
    F --> G["Publish: timetable + shift + venue + seating<br/>to Student Dashboard"]
```

## 4. Result publication (PRD §3.4)

```mermaid
sequenceDiagram
    autonumber
    actor Exam as Examination personnel
    participant Sys as System
    actor Stu as Student

    Exam->>Sys: Enter / import marks
    Sys->>Sys: Validate (subject-wise marks, grades/status per scheme)
    Exam->>Sys: Review & approve
    Exam->>Sys: Officially release results
    Sys->>Sys: Publish marks memo (read-only, per student)
    Sys->>Sys: Publish circular + in-portal notifications
    Stu->>Sys: View released marks memo
    Note over Stu,Sys: Student surface is read-only (PRD §2.4);<br/>memo immutable once released
```

## 5. Supplementary / supply examinations (PRD §3.5)

```mermaid
flowchart LR
    H["Candidate history<br/>(incl. passed-out)"] --> I["Supplementary notification<br/>(subjects, window, fees)"]
    I --> J["Register"]
    J --> K{"Validate registration<br/>+ fee-payment status"}
    K -- ok --> L["Hall ticket + schedule + seating<br/>(scheduling engine)"]
    K -- fail --> M["Blocked with reason"]
    L --> N["Result published →<br/>retained in candidate history"]
```
