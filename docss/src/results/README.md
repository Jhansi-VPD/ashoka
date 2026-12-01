# Module: results

## Owns

- Marks entry/import/validation (PRD §2.4, §3.4.1).
- The result state machine: `entered → validated → approved → published` (PRD §3.4) — transitions role-restricted and audited (PRD §6).
- Official publication: student-specific marks memos (immutable once released), historical results incl. supplementary (PRD §2.4, §3.5).
- The circular/notification trigger accompanying a release (PRD §3.4.5–6).

## Does NOT own

- Eligibility/hall tickets (`src/examinations`), grading-scheme configuration (institution settings via `src/admin` — marks format, grades, approval roles, revaluation/recounting are PRD §8 items).

## Governance (PRD §2.4 — hard constraint)

- Write paths (entry/import/validate/approve/publish) are restricted to designated EXAMINATION roles. Faculty and general admin have **no** result-editing permissions unless the institution explicitly authorizes them.
- The student-facing surface is **read-only**: students view their own released memos only. No student-modifiable result endpoints exist — by design, not by policy setting.

## Public API (index.ts)

Marks import/validation, state-machine transitions, memo reads (student: own released only), history reads.

## PRD references

§2.1 (released results view), §2.4, §3.4, §6, §7 (Results).

## Open questions

Marks entry format, grading scheme, result approval roles, revaluation/recounting process, memo layout — PRD §8; configurable, defaults unset.
