# Project Brief — College Management System

Source of truth: `College_Management_System_Functional_Scope_Revised.md` (the PRD). One page; details live in `ARCHITECTURE.md`, `docs/DATA_MODEL.md`, `docs/API.md`.

## Purpose (PRD §1)

A centralized platform digitizing and connecting the institution's academic, student, faculty, examination, results and fee activities. Each authorized user gets access to the information and operations relevant to their role, backed by one consistent, secure institutional data source. A dedicated student mobile application mirrors the Student Dashboard (academic info, notifications, attendance, examination updates, results, fee services).

## Users & dashboards (PRD §2, §9)

| Dashboard | Core responsibilities |
|---|---|
| **Student** (web + mobile) | Profile & academic info; timetable; subject-wise attendance + percentages + eligibility status; exam notifications, schedules (dates, shift, venue, seating); exam registration & elective-change requests; released marks memos (read-only); circulars; fee dues, history, receipts |
| **Faculty** | Assigned subjects/classes/batches; select class+batch → attendance register; mark & submit attendance (date, period, subject, batch); review records (permissioned); controlled corrections with reason + audit trail |
| **Admin** (College Admin + Super Admin via permission levels) | Student/faculty/academic configuration management; attendance monitoring + shortage lists; request processing (elective changes); attendance threshold configuration; users, roles, permissions; institution-wide settings; Super Admin adds system-wide monitoring and global configuration |
| **Examination & Results** | Exam notifications; registration windows; eligibility checks; hall tickets; timetable/shift/seating automation; marks entry/import/validation; result review → approval → official release; supplementary exams |
| **Accounts** | Fee categories (semester, examination, condonation); dues & payment status; gateway payments; receipts; transaction tracking incl. pending/failed + reconciliation; collection & dues reports |

Governance constraint (PRD §2.4): the student-facing results area is **read-only**; result-entry and publication permissions are restricted to designated examination roles; faculty/general admin get no result-editing rights unless explicitly authorized.

## Key integrated workflows (PRD §3)

1. **Attendance → hall-ticket eligibility** — subject-wise attendance → percentages → threshold comparison → eligibility check at registration and re-check at hall-ticket generation → flagged students with reasons → condonation/exception path where permitted. Recommended: eligibility checked **subject-wise**; all parameters configurable.
2. **Elective subject change** — student request → admin verification (window, availability, prerequisites) → approval updates enrolment with effective date + audit record → historical attendance **preserved under the original subject**; new-subject attendance counts from the effective date (default; configurable transition rule).
3. **Exam timetable, shift & seating automation** — single-action draft generation from registrations, enrolments, dates, room capacities and rules → staff review/adjust → approval → publication. No overlapping exams/conflicting shifts; unique seat per session.
4. **Result publication** — marks entry/import → validation → review & approval → official release → student marks memo + circular + in-portal notification.
5. **Supplementary/supply exams** — notifications, registration (incl. eligible former students), fee-validation before confirmation, hall tickets/schedules/seating, results retained in history.

## Supporting capabilities

- **Notifications & circulars** (§4): exam, timetable/hall-ticket, result, fee and academic announcements; targeted by role, course, branch, semester, batch or individual student.
- **Reports** (§5): attendance/shortages; student/faculty/course/branch/batch/semester; exam registration & eligibility; timetable/room/seating; results & supplementary; fee collection/dues/transactions.
- **Security** (§6): role-based access control; secure auth & sessions; Aadhaar + emergency-contact protection (restricted access, encryption/masking); audit logs (attendance changes, elective approvals, hall-ticket overrides, marks updates, result publication); approval workflows; backups/recovery.
- **Core data areas** (§7): student records; academic structure; faculty allocation; attendance; examinations; results; fees; requests & approvals; communications.

## Open items — require institutional confirmation (PRD §8)

Implementation treats all of the below as **configurable settings; none are hardcoded**:

- Minimum attendance % (may differ by course/semester/subject); subject-wise vs overall requirement; rounding.
- Condonation, medical/approved leave, relaxation, fees, authorized overrides.
- Elective change deadline + exact attendance treatment across the change.
- Scheduling constraints: shifts, room capacities, invigilators, accommodations, clash rules.
- Marks entry format, grading scheme, approval roles, revaluation/recounting, memo format.
- Supplementary eligibility, registration rules, fee categories, passed-out candidates.
- Payment gateway, methods, refunds, reconciliation.
- SMS/email/push channels beyond in-portal + mobile notifications.

## Expected outcome (PRD §10)

One connected system for student administration, faculty attendance, examination operations, result publication and fee collection; students get a single place for academic information and updates; staff work through role-based dashboards; automated validation and scheduling reduce repetitive manual work.
