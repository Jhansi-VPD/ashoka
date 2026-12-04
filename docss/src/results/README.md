# Module: results

## Owns

- Marks entry/import/validation (PRD §2.4, §3.4.1; Spec §15): Faculty submit external marks for **allocated subjects only** (`FacultyAllocation`-scoped), combined automatically with `InternalAssessmentResult` using configurable subject weightings.
- The result state machine & SGPA calculation: `DRAFT → SUBMITTED → REVIEWED → APPROVED → PUBLISHED` (PRD §3.4) — Examination Controller verifies marks completeness & weighted SGPA and submits to Admin (`ResultApproval`); **College Admin (`COLLEGE_ADMIN` / `SUPER_ADMIN`) approves and officially publishes**.
- Official publication: immutable student `MarksMemo` (credit/SGPA summary + PDF), historical retention (incl. `PASSED_OUT` & supplementary), plus notifications to both Students and allocated Faculty.
- Controlled post-publication correction and fee-gated revaluation/recount workflows.

## Does NOT own

- Eligibility/hall tickets (`src/examinations`), grading-scheme configuration (institution settings via `src/admin` — marks format, grades, approval roles, revaluation/recounting are PRD §8 items).

## Governance (Spec §13 & Separation of Duties)

- **Faculty**: authorized to enter/submit marks strictly for actively allocated subjects.
- **Examination Controller (`EXAMINATION`)**: reviews, checks completeness, calculates weighted SGPA, and submits `ResultApproval`; **cannot unilaterally approve or publish final results**.
- **College Admin / Super Admin**: holds final result approval & publication authority (all transitions audited).
- **Student**: strictly **read-only** (`GET /results/me`, `GET /results/me/history`); no student-modifiable result endpoints exist.

## Public API (index.ts)

Marks import/validation, state-machine transitions, memo reads (student: own released only), history reads.

## PRD references

§2.1 (released results view), §2.4, §3.4, §6, §7 (Results).

## Open questions

Marks entry format, grading scheme, result approval roles, revaluation/recounting process, memo layout — PRD §8; configurable, defaults unset.
