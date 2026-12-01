# Module: examinations

## Owns

- Exam notifications & configuration: type (regular/supplementary), academic year, semester, subjects, registration windows, dates, applicable rules (PRD §2.4) — rules are institution settings, not code (PRD §8).
- Registration management incl. supplementary registration with fee-payment-status validation (PRD §3.5).
- **Eligibility engine** (pure): subject-wise attendance vs configured thresholds/rounding/condonation state; runs at registration and **re-runs at hall-ticket generation**; flags ineligible students with reasons (PRD §3.1).
- Hall tickets: generated only after passing eligibility re-check; authorized overrides are audited (PRD §3.1, §6).
- **Scheduling engine** (pure): single-action draft timetable + shift allocation + room/seat assignment; clash validation (no overlapping exams/conflicting shifts per student; unique seat per session); staff review/adjust → approve → publish (PRD §3.3).
- Supplementary/supply examination lifecycle for eligible and passed-out candidates (PRD §3.5).

## Does NOT own

- Marks/results (`src/results` — separation of duties: exam dept publishes, this module doesn't touch grades), attendance data (`src/attendance`), condonation fee collection (`src/fees`).

## Public API (index.ts)

Notification config/publish, registration services, eligibility evaluation, hall-ticket generation, scheduling engine + timetable state transitions, schedule reads (student, ownership-scoped).

## PRD references

§2.4, §3.1 (steps 4–7), §3.3, §3.5, §6, §7 (Examinations).

## Open questions

Shifts per day, room capacities, invigilator requirements, accommodations, clash rules, and supplementary eligibility rules — all PRD §8 items implemented as configuration.
