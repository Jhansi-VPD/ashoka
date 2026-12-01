# Module: attendance

## Owns

- Attendance sessions (subject, class, batch, date, period, marked-by) and per-student records (PRD §3.1.1, §7).
- Subject-wise percentages and eligibility inputs — computed against **approved** enrolments.
- Corrections with reason and append-only correction history, surfaced to authorized staff (PRD §2.2, §6).
- Shortage identification against the configured threshold (read from institution settings — never hardcoded, PRD §2.3, §8).

## Does NOT own

- Eligibility decisions (`src/examinations` consumes attendance data; PRD §3.1 puts the check at registration/hall-ticket time in the exam domain), threshold configuration (`src/admin` settings), enrolment changes (`src/requests`).

## Public API (index.ts)

Session open/mark/submit (faculty, allocation-scoped), student-wise record reads (ownership-scoped), percentage computation, correction workflow, shortage queries.

## PRD references

§2.1 (student attendance view + % + eligibility status), §2.2 (marking, review, corrections), §2.3 (monitoring, shortages), §3.1, §6 (audit trail), §7.

## Open questions

Treatment of approved leave/medical absence in percentages — configurable per PRD §8; implemented as rule parameters, defaults unset until the institution confirms.
