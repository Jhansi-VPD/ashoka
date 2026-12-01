# Module: academics

## Owns

- Academic structure: courses, branches, subjects (core/elective), academic years, semesters, classes, batches (PRD §7).
- Elective catalog and availability checks used by the elective-change workflow (PRD §3.2).
- Class timetables and subject schedules students view (PRD §2.1).

## Does NOT own

- Student enrolments (created/updated via `src/requests` approvals, stored per students/academics join tables), faculty allocation (`src/faculty`), attendance (`src/attendance`).

## Public API (index.ts)

Structure CRUD (admin), subject/elective lookups, class/batch resolution for other modules, timetable reads.

## PRD references

§2.3 (academic configurations), §3.2 (subject availability & prerequisites), §7 (Academic structure), §9.

## Open questions

Whether class timetables are maintained manually by Admin or generated from faculty allocations — PRD only states students *view* timetables (§2.1); maintenance flow to be confirmed with the institution.
