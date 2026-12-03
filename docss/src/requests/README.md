# Module: requests

## Owns

- The request/approval engine (PRD §7 "Requests and approvals"): status lifecycle `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED | REJECTED | CANCELLED`, with effective dates, decision reasons, and immutable transition history (`ElectiveChangeRequestHistory`) + `AuditLog` (PRD §6; Spec §5).
- **Elective-change workflow** (PRD §3.2, updated): student submission → routed to **`Examination Department Admin` (`EXAM_ADMIN`)** showing student details, current/requested elective, reason, current subject-wise attendance %, exam registration status, and request history → approval updates active elective enrolment (preserving prior elective selection), syncs open exam registration, re-evaluates eligibility, and notifies student. **Attendance carry-forward (Option A via `attendance_adjustments` vs Option B Separate History) remains pending client confirmation.**
- **Condonation & Fee Extension workflows**: condonation approvals (separate from fee payment!) feed `EligibilityRecord`; `FeeExtensionRequest` Admin approval sets `extendedDeadline` without bypassing Accounts fee clearance.

## Does NOT own

- Attendance records (`src/attendance` — preserved, never reassigned by this module), eligibility evaluation (`src/examinations`), condonation fee definition/collection (`src/fees`).

## Public API (index.ts)

Submit (student, typed), queue/query (staff, scoped), approve/reject (role-scoped per type), effective-date application hooks consumed by enrolment updates.

## PRD references

§3.1 (7), §3.2, §6 (audit), §7.

## Open questions

Exact elective change deadline and attendance transition policy (Carry-Forward adjustment vs Separate History — Spec §18 D2).
