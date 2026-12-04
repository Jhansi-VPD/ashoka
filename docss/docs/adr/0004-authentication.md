# ADR-0004: Authentication & authorization

| | |
|---|---|
| **Number** | 0004 |
| **Title** | Server-side sessions for web; token exchange for mobile; centralized RBAC; encrypted sensitive fields |
| **Status** | Accepted |
| **Date** | 2026-11-30 |
| **Deciders** | Development team |

## Context

PRD requirements (§2, §6, extended role matrix): seven distinct user roles (`STUDENT`, `FACULTY`, `EXAMINATION` Controller, `EXAM_ADMIN` Examination Dept Admin, `ACCOUNTS`, `COLLEGE_ADMIN`, `SUPER_ADMIN`); role-based access with explicit permission checks (no unrestricted admin bypasses); secure authentication and session handling; protection of Aadhaar and emergency contacts (restricted access, encryption/masking); audit logs for sensitive actions; student results strictly read-only (§2.4); passed-out archival read-only retention. Clients: web dashboards + student mobile app (§1).

## Options considered

1. **Server-side sessions (httpOnly cookie) for web + short-lived token pair for mobile (chosen)** — instant revocation (result-publication incidents, staff exits need immediate logout); no token-in-localStorage XSS exposure; mobile gets access+refresh with rotating refresh stored in device secure storage.
2. **Stateless JWT everywhere** — simple horizontal scaling; cons: revocation requires deny-lists (defeats statelessness), token theft persists until expiry — unacceptable for result/fee data.
3. **Third-party auth/IdP (e.g. managed identity)** — fast SSO; cons: institutional users are provisioned by Admin (PRD §2.3 user management is in scope), on-prem/self-host considerations (ADR-0005) and data-residency concerns around Aadhaar make an external IdP a governance question the institution hasn't answered.

## Decision

- **Passwords**: Argon2id; no home-grown crypto.
- **Web**: session id in `httpOnly; Secure; SameSite=Lax` cookie; server-side session store in PostgreSQL; absolute + idle expiry; revocable instantly.
- **Mobile**: `POST /auth/login?client=mobile` returns short-lived access token + rotating refresh token (device-bound, stored in Expo SecureStore).
- **Authorization**: single RBAC implementation in `src/auth` — roles (`STUDENT`, `FACULTY`, `COLLEGE_ADMIN`, `SUPER_ADMIN`, `EXAMINATION`, `EXAM_ADMIN`, `ACCOUNTS`) with explicit permission sets and record ownership enforced server-side on every route handler; the 7-role RBAC matrix in `docs/TECHNICAL_SPECIFICATION.md` §13 is the testable contract.
- **Sensitive fields**: Aadhaar and emergency contacts encrypted at rest (AES-256-GCM via `FIELD_ENCRYPTION_KEY`), masked (`****1234`) on every default read; unmasking is a separate permissioned, audited operation (PRD §6).
- **Auditing**: login attempts, permission changes, and all PRD §6 operations are recorded in the append-only `AuditLog`.
- **Rate limiting** on login and payment-initiation endpoints.

## Consequences

- Sessions require a DB lookup per request — acceptable at this scale; enables instant revocation.
- Admin-managed user lifecycle (PRD §2.3) is the source of accounts; no public self-registration.
- The mobile app cannot ship before the token endpoints exist; web takes priority.
- Key rotation for `FIELD_ENCRYPTION_KEY` needs a re-encryption migration — treated as an event, runbooked (`.agent/workflows/new-migration.md` §3).
- If the institution later mandates SSO/LDAP, sessions layer adapts; the RBAC layer is unaffected.
