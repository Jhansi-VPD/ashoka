# Module: faculty

## Owns

- Faculty profiles (PRD §2.3, §7).
- Faculty-to-subject allocations and class/batch allocations per semester — the data that drives the Faculty Dashboard's "select a class and batch to open the attendance register" flow (PRD §2.2) and the Exam Department's invigilator context where configured (PRD §8).

## Does NOT own

- Attendance operations (`src/attendance` — faculty acts there via allocations), academic structure definitions (`src/academics`).

## Public API (index.ts)

Allocation queries (per faculty, per class, per subject), allocation CRUD (admin), faculty directory.

## PRD references

§2.2 (faculty allocation), §2.3 (faculty profile management), §7 (Faculty allocation).

## Open questions

Invigilator duty assignment for examinations (PRD §8 lists invigilator requirements as an open scheduling constraint) — not implemented until the institution confirms.
