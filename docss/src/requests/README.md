# Module: requests

## Owns

- The request/approval engine (PRD §7 "Requests and approvals"): request state machine `submitted → under_review → approved | rejected`, with effective dates, decision reasons, and audit records on every transition (PRD §6).
- **Elective-change workflow** (PRD §3.2): student submission → admin verification (change window, subject availability, prerequisites) → approval updates the active elective enrolment with an effective date → historical attendance stays under the original subject; new-subject attendance counts from the effective date (default policy; configurable transition rule — PRD §8).
- **Condonation / authorized exception workflow** (PRD §3.1.7): submissions whose approval (and, where configured, fee status) feed the eligibility engine.

## Does NOT own

- Attendance records (`src/attendance` — preserved, never reassigned by this module), eligibility evaluation (`src/examinations`), condonation fee definition/collection (`src/fees`).

## Public API (index.ts)

Submit (student, typed), queue/query (staff, scoped), approve/reject (role-scoped per type), effective-date application hooks consumed by enrolment updates.

## PRD references

§3.1 (7), §3.2, §6 (audit), §7.

## Open questions

Exact elective change deadline and transition rule (PRD §8); which role approves condonation (Admin vs Examination per institutional policy).
