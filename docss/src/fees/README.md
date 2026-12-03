# Module: fees

## Owns

- Fee categories: `SEMESTER_FEE`, `EXAMINATION_FEE`, `CONDONATION_FEE`, plus extensible institution-configured categories (PRD §2.5; Spec §12) configured by `ACCOUNTS`.
- Verification & clearance rules: only verified `SUCCESSFUL` payments clear student dues (`outstandingPaise === 0`). `PENDING` or `FAILED` payments and approved `FeeExtensionRequest` deadlines do not mark dues cleared. Paying `CONDONATION_FEE` alone never clears an attendance shortage without a separate authorized approval + audit record.
- Student fee dues, payment status and transaction history (PRD §2.1, §2.5).
- Online payment integration via the `PaymentGateway` interface: initiation (student, own dues, idempotent), signature-verified webhooks, immutable transaction records with `pending/success/failed` states and reconciliation data (PRD §2.5).
- Receipt generation and availability to students (PRD §2.5).
- Fee collection / outstanding-dues / transaction reports (PRD §5).

## Does NOT own

- Condonation approvals (`src/requests` — this module records condonation-fee payment status that approvals may check, PRD §3.1.7), supplementary registration (`src/examinations` consumes fee status, PRD §3.5).

## Money rules

- Integer paise only; no floats (ADR-0003).
- Transactions are immutable — corrections are new records.
- Gateway provider is **TBD** (PRD §8); everything sits behind the narrow `PaymentGateway` interface so the choice stays swappable.

## Public API (index.ts)

Category CRUD (accounts), dues queries (student own / staff), payment initiation, webhook processing, receipt reads, fee reports.

## PRD references

§2.1 (student fee view), §2.5, §3.1.7, §3.5, §5, §7 (Fees).

## Open questions

Gateway selection, supported methods, refund handling, reconciliation requirements — PRD §8.
