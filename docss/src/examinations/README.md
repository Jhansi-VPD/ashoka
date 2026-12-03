# Module: examinations

## Owns

- Exam notifications & configuration: type (regular/supplementary), academic year, semester, subjects, registration windows, dates, applicable rules (PRD §2.4) — rules are institution settings, not code (PRD §8).
- Registration management incl. supplementary registration with fee-payment-status validation (PRD §3.5).
- **Eligibility engine** (pure): **subject-wise** attendance check (default 75% threshold, never relying on overall attendance alone) + Accounts verified fee clearance (`outstandingPaise === 0`) + active enrolment; runs at registration, registration closing, and **re-runs before hall-ticket generation**; records snapshots, reason codes, rule versions, and timestamps (PRD §3.1; Spec §4).
- Hall tickets: bulk branch/semester batches (`HallTicketBatch`), generated only after passing re-check; partial vs full hall-ticket blocking remains a **pending client decision** (Spec §18 D1).
- **One-click scheduling, shift & seating engine** (pure): draft timetable + configurable `ExaminationShiftConfiguration` allocation + room allocation (`unavailableSeats` aware) + **same-subject horizontal non-adjacent seating constraint (`col ± 1`)** + conflict/capacity/unallocated reports; manual changes re-trigger validation and published seating changes are versioned and audited (Spec §6–8).
- Supplementary/supply examination lifecycle reusing core exam/eligibility/seating/results engines (`ExamType = SUPPLEMENTARY`) for active backlog and `PASSED_OUT` candidates (PRD §3.5; Spec §11).

## Does NOT own

- Marks/results (`src/results` — separation of duties: exam dept publishes, this module doesn't touch grades), attendance data (`src/attendance`), condonation fee collection (`src/fees`).

## Public API (index.ts)

Notification config/publish, registration services, eligibility evaluation, hall-ticket generation, scheduling engine + timetable state transitions, schedule reads (student, ownership-scoped).

## PRD references

§2.4, §3.1 (steps 4–7), §3.3, §3.5, §6, §7 (Examinations).

## Open questions

Partial vs full hall-ticket blocking (D1), vertical front/back seating separation scope (D3), supplementary attempt caps & per-paper fee rules (D4), shift counts/timings & practical batching (D5) — all PRD §8 items implemented as configuration until client sign-off.
