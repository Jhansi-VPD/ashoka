# Module: students

## Owns

- Student records: roll/registration number, name, institutional email, mobile, Aadhaar (AES-256-GCM encrypted at rest, masked on read), course/branch/academic year/semester/batch linkage, academic history, status (`ACTIVE`, `PASSED_OUT`, `DISCONTINUED`, `TRANSFERRED`, `SUSPENDED`) (PRD §2.1, §7; Spec §3, §10).
- **Passed-out archival retention**: transitioning a student to `PASSED_OUT` never deletes or overwrites attendance, registrations, marks, memos, supplementary attempts, or certificates; students keep controlled read-only history access and authorized Admins (`COLLEGE_ADMIN`, `SUPER_ADMIN`, `EXAMINATION`) can search archival records.
- Emergency contacts with restricted access and audit-logged unmasking (PRD §2.1, §6).
- Student-facing profile, timetable, attendance, exam/seating/hall-ticket, fees/receipts, assignments, and read-only results views; admin-facing record management.

## Does NOT own

- Academic structure definitions (`src/academics`), attendance data (`src/attendance`), elective-change workflow execution (`src/requests`) — students module reads enrolments, it does not approve changes.

## Public API (index.ts)

Student lookups (scoped by role), profile read/update, emergency-contact service (masked/unmask-with-audit), student directory queries for other modules.

## PRD references

§2.1 (student records & self-service views), §2.3 (admin management), §6 (Aadhaar protection), §7.

## Open questions

Data-entry flow for initial student onboarding (bulk import format) — institution to confirm.
