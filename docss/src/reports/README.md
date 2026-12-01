# Module: reports

## Owns

- Cross-module aggregate/reporting endpoints (PRD §5), with JSON/CSV export:
  - Subject-wise attendance reports and shortage lists.
  - Student, faculty, course, branch, batch, semester reports.
  - Examination registration and hall-ticket eligibility reports.
  - Timetable, shift, room and seating allocation reports.
  - Results, marks memo and supplementary examination reports.
  - Fee collection, outstanding-dues and transaction reports.

## Does NOT own

- Any domain data — reports read through other modules' public APIs/repos only. No writes, ever.

## Public API (index.ts)

Report query services (role-scoped: admin, examination, accounts per matrix), export formatting.

## PRD references

§5 (Reports and Administrative Visibility), §2.3 (attendance visibility), §9.

## Open questions

Report formats beyond JSON/CSV (e.g. official printable layouts) — confirm with institution; do not invent formats.
