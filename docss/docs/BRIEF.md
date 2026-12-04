# Project Brief — College Management System

Source of truth: `College_Management_System_Functional_Scope_Revised.md` (the PRD) and `docs/TECHNICAL_SPECIFICATION.md` (extended technical specification incorporating latest client requirements). One-page summary; canonical architecture, schema, API, and RBAC details live in `docs/TECHNICAL_SPECIFICATION.md`, `ARCHITECTURE.md`, `docs/DATA_MODEL.md`, and `docs/API.md`.

## Purpose (PRD §1)

A centralized platform digitizing and connecting the institution's academic, student, faculty, examination, results and fee activities. Each authorized user gets access to the information and operations relevant to their role, backed by one consistent, secure institutional data source. A dedicated student mobile application mirrors the Student Dashboard (academic info, notifications, attendance, examination updates, results, fee services).

## Portals & roles (PRD §2, §6, §9 — updated)

The system serves **five integrated web portals** (plus the Student mobile app) and **seven explicit RBAC roles**:

| Portal / Role | Core responsibilities |
|---|---|
| **Student** (web + mobile) (`STUDENT`) | Personal profile & Aadhaar/emergency contacts (masked), class timetable, subject-wise attendance + percentages + eligibility status, elective selection & elective-change requests (status tracking), exam timetable, registration, hall tickets, seating arrangement, fee dues/online payments/receipts, assignments, published results & marks memos (read-only), passed-out read-only history |
| **Faculty** (`FACULTY`) | Allocated subjects/classes/batches only; attendance register (subject-wise, batch-scoped) & audited corrections; assignment management & submission evaluation; authorized marks entry/submission for assigned subjects; view relevant published results |
| **Examination & Results** (`EXAMINATION` — Controller; `EXAM_ADMIN` — Examination Dept Admin) | **Examination Controller**: create exams, registration windows, draft/auto timetable, shift generation, room/non-adjacent seating, eligibility verification, hall tickets, verify marks & submit results for Admin approval, supplementary exams. **Examination Dept Admin**: receive & approve/reject authorized elective-change requests (with attendance/exam/request context) and assigned exam admin operations |
| **Admin** (`COLLEGE_ADMIN`, `SUPER_ADMIN`) | **College Admin**: student/faculty/academic structures, passed-out archival oversight, attendance review, institution approvals (incl. fee extensions/configured exceptions), **final approval & publication of examination results**. **Super Admin**: global configuration, role & permission matrix management, system-wide monitoring & audit trail access |
| **Fee Management / Accounts** (`ACCOUNTS`) | Configure fee categories (semester, exam, condonation, other institution fees), student dues, verify payments, manage pending/failed gateway transactions, generate receipts, gateway reconciliation, collection & outstanding reports |

Governance constraint (updated): the student-facing results area is **read-only**. Faculty submit authorized marks for allocated subjects; Examination Controller verifies completeness and submits results to Admin; **College Admin** approves and publishes official results. Passing a condonation fee payment alone never automatically clears attendance eligibility without separate authorized approval and audit logging.

## Key integrated workflows (PRD §3 — extended)

1. **Attendance → subject-wise hall-ticket eligibility** — faculty marks subject-wise attendance → percentages update → eligibility engine evaluates **each subject separately** against configurable threshold (currently 75%) + fee clearance from Accounts + academic/exam enrolment at registration AND re-checks at hall-ticket generation → snapshots with reasons, rule versions, and timestamps recorded. Whether a single subject shortage blocks the entire hall ticket or permits subject-filtered issuance remains a **pending institutional policy**.
2. **Elective subject change** — student submits change request → routed to **Examination Department Admin** with student profile, attendance, registration status, and history → approval updates active elective enrolment with effective date + audit log + exam registration/eligibility sync + notification. Attendance transition rule (**Carry-Forward via authorized adjustment vs Separate Attendance History**) is marked **Pending Client Confirmation**.
3. **One-click exam timetable, shift & seating automation** — coordinated draft engine consumes calendar windows, subject durations, shifts, enrolments, room capacity, and unavailable seats → generates draft timetable + shifts + rooms + seat allocations + conflict/capacity reports → enforces **"same-subject students must not sit side by side"** and no student shift overlaps → Controller reviews/adjusts and re-validates before publication. Vertical adjacency scope remains **Pending Client Decision**.
4. **Result processing & publication** — Faculty submits authorized marks → Examination Controller verifies completeness, calculates weighted SGPA, and submits to Admin → College Admin approves & officially publishes → immutable read-only `MarksMemo` + circular + in-portal notifications to students and faculty.
5. **Supplementary/supply & passed-out records** — reuses core exam/eligibility/seating/results engines (`ExamType = SUPPLEMENTARY`) for active backlog and passed-out students; validates attempt rules and Accounts fee clearance; retains complete historical student records (never deleting/overwriting on graduation).
6. **Fee & condonation integration** — semester, examination, condonation, and custom fee categories; online gateway payment + webhook verification + receipt; only verified successful payments count as cleared.

## Open items — require institutional confirmation (PRD §8 & client extensions)

Implementation treats all institutional policy values below as **configurable settings; none are hardcoded**:

- Subject-wise shortage impact on hall ticket: full hold vs partial hall ticket excluding ineligible subjects (**pending confirmation**).
- Elective change attendance rule: Carry-Forward via authorized `attendance_adjustments` vs Separate Attendance History (**pending confirmation**).
- Seating same-subject constraint axis: horizontal side-by-side (confirmed) vs vertical front/back adjacency (**pending decision**).
- Examination shift structure (counts, timings, breaks, branch sharing) and practical/viva scheduling rules.
- Supplementary attempt limits, maximum backlogs per sitting, and per-subject fee policy.
- Minimum attendance % by course/semester/subject (currently 75% default), rounding method, medical/OD leave weightage.
- Grading scheme, internal/external weighting, revaluation/recounting rules, and SMS/email/push channels.
