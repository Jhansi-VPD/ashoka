# Security Policy

## Scope

This system processes regulated personal data (Aadhaar numbers, emergency contacts, student academic and financial records — PRD §2.1, §6). Treat any unauthorized access, disclosure or modification of that data as a security incident.

## Reporting a vulnerability

- Do **not** open a public GitHub issue for security problems.
- Email the project security contact: `[security contact — to be filled by the institution]` with steps to reproduce, affected component, and impact assessment.
- Expect an acknowledgment within 2 business days and a status update at least every 5 business days until resolution.
- Please do not test against production, and do not access, modify or exfiltrate real personal data while researching.

## Supported versions

| Version | Supported |
|---|---|
| 0.x (scaffold → first releases) | Yes — security fixes land on `main` and are deployed per `docs/DEPLOYMENT.md` |

## Security rules for all contributors (non-negotiable)

Derived from PRD §6; enforced in review and by `.agent/rules/04-security.md`:

1. **RBAC, server-side only (7-role model).** Separate explicit permissions for `STUDENT`, `FACULTY`, `EXAMINATION` (Controller), `EXAM_ADMIN` (Examination Department Admin — proposed discrete role), `ACCOUNTS` (Accounts Admin), `COLLEGE_ADMIN`, and `SUPER_ADMIN` (without unrestricted admin bypass). Client-side hiding of UI is never sufficient.
2. **Record-level ownership & separation of duties.** Students read only their own attendance, hall tickets, seating assignments, marks memos, requests, and fee data (with controlled read-only history for `PASSED_OUT`). Faculty submit marks strictly for assigned subjects/batches; Controller verifies completeness and submits results; **College Admin** approves and publishes final results.
3. **Sensitive fields.** Aadhaar and emergency-contact data: encrypted at rest (AES-256-GCM), masked on every read/display, access logged. Never logged, never included in unprivileged exports, never sent to analytics.
4. **Audit logs** are mandatory for: attendance changes & corrections, elective-change routing & approvals (preserving prior selection), authorized attendance adjustments (if carry-forward is approved), condonation approvals, hall-ticket overrides/revocations, seating plan edits post-publish, marks updates, result approval & publication, role/permission changes, and settings changes (PRD §6).
5. **Authentication.** Secure password hashing (Argon2id / bcrypt per module auth config); httpOnly + Secure + SameSite session cookies; secure token storage on mobile; rate-limited login and payment endpoints.
6. **Secrets.** Only in environment configuration (`.env.example` documents every variable). Real secrets never enter the repo, logs, tickets or chat.
7. **Payments.** Card/UPI data never touches this system — the gateway handles it. Webhooks are signature-verified and idempotent; payment records are immutable (corrections are new records). Only verified successful payments clear dues; condonation fee payment alone never clears attendance shortage without separate authorized approval.
8. **Validation.** Every external input (HTTP body/query/params, webhook payloads, file imports) is validated with a schema before use.
9. **Backups.** Database backups are encrypted and access-restricted; restore procedure is exercised per `docs/RUNBOOK.md`.
