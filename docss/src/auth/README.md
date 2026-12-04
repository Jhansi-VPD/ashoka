# Module: auth

## Owns

- Authentication: login/logout, session lifecycle (httpOnly cookies for web; access/refresh token exchange for the student mobile app), Argon2id password hashing (PRD §6, ADR-0004).
- The RBAC model: **7 roles** (`STUDENT`, `FACULTY`, `EXAMINATION` Controller, `EXAM_ADMIN` Examination Dept Admin, `ACCOUNTS`, `COLLEGE_ADMIN`, `SUPER_ADMIN`), explicit permission sets (no unrestricted admin wildcards), and server-side route/ownership guards (`RolesGuard` + service ownership checks).
- Login auditing and rate limiting of authentication endpoints.

## Does NOT own

- User provisioning/role administration — that is `src/admin` (PRD §2.3).
- Any domain data; auth holds identity, not student/faculty records (linked via ids).

## Public API (index.ts)

`requireSession`, `requireRole`, `effectivePermissions`, session/token services.

## PRD references

§2 (role-based portals), §6 (secure authentication & session handling, RBAC, audit).

## Open questions

None directly; if the institution mandates SSO/LDAP later, extend here (ADR-0004 consequences).
