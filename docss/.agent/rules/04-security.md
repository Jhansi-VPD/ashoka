# Security rules (PRD §6 — non-negotiable)

## Authorization

- Server-side RBAC check on **every** route handler, before any data access. Role model (7 roles): `STUDENT`, `FACULTY`, `COLLEGE_ADMIN`, `SUPER_ADMIN`, `EXAMINATION` (Controller), `EXAM_ADMIN` (Examination Dept Admin, scoped), `ACCOUNTS`. No admin role holds unrestricted bypass privileges.
- Record-level ownership checks in the service layer (e.g. `attendance.studentId === session.userId` for student reads). IDOR is the #1 risk in this domain.
- Role/permission model lives only in `src/auth`; UI may hide controls but is never the authorization boundary.

## Sensitive personal data

- Aadhaar and emergency contacts: encrypted at rest (AES-256-GCM, `FIELD_ENCRYPTION_KEY`), masked on read (`****1234`), full reveal only via a permissioned, audit-logged operation.
- Never log PII — that includes error messages carrying user input and query logs with bind parameters.
- Never seed or test with real Aadhaar numbers, emails or phone numbers.

## Audit logging

Mandatory for (PRD §6): attendance changes (esp. corrections), elective approvals, hall-ticket overrides, marks updates, result publication, role/permission changes, settings changes. Audit records are append-only — no update/delete paths.

## Auth & sessions

- Argon2id password hashing; no home-grown crypto.
- Session cookies: `httpOnly`, `Secure`, `SameSite=Lax`; absolute + idle expiry.
- Rate-limit login, registration and payment-initiation endpoints.
- Mobile tokens: short-lived access + rotating refresh, stored in device secure storage (never plain storage).

## Payments

- Card/UPI data never enters this system — the gateway tokenizes. Webhooks: verify signature, then process idempotently by gateway event id; payment records are immutable (corrections are new records).
- Payment provider is not yet selected (PRD §8) — build against a narrow `PaymentGateway` interface so the choice stays swappable.

## General

- Validate all external input with zod before use; reject unknown fields on imports.
- Prisma only for DB access (no string-built SQL).
- Dependencies: no adding packages ad hoc for sensitive concerns (crypto, auth, payments) without an ADR note; lockfile is committed; CI runs audit.
- Secrets only via environment variables; `.env.example` is the registry of every variable.
