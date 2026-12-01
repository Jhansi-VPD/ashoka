# Module: students

## Owns

- Student records: roll/registration number, name, institutional email, mobile, Aadhaar (encrypted at rest, masked on read), course/branch/year/semester/batch linkage, status (active/withdrawn/passed-out) (PRD §2.1, §7).
- Emergency contacts with restricted access (PRD §2.1, §6).
- Student-facing profile & academic information views; admin-facing record management.

## Does NOT own

- Academic structure definitions (`src/academics`), attendance data (`src/attendance`), elective-change workflow execution (`src/requests`) — students module reads enrolments, it does not approve changes.

## Public API (index.ts)

Student lookups (scoped by role), profile read/update, emergency-contact service (masked/unmask-with-audit), student directory queries for other modules.

## PRD references

§2.1 (student records & self-service views), §2.3 (admin management), §6 (Aadhaar protection), §7.

## Open questions

Data-entry flow for initial student onboarding (bulk import format) — institution to confirm.
