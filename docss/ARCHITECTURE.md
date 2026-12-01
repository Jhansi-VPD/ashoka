# Architecture — College Management System

Status: scaffold (documentation phase). Decisions referenced below are recorded in `docs/adr/0001`–`0005`.

## 1. System context

A modular monolith: one deployable web application (Next.js) serving the five dashboards and a REST API (`/api/v1`) consumed by the Student Mobile Application (React Native, planned workspace `apps/mobile`). One PostgreSQL database. External systems: payment gateway (provider not yet selected — PRD §8) and optional SMS/email/push channels (PRD §8).

![System context](docs/diagrams/system-context.md)

Actors (PRD §2, §6): STUDENT, FACULTY, COLLEGE_ADMIN, SUPER_ADMIN, EXAMINATION (Examination & Results personnel), ACCOUNTS (Accounts staff).

## 2. Component map (feature modules)

Each module under `src/<feature>/` owns its data and operations, exposes a public API via its `index.ts`, and may depend only on other modules' public APIs — never on their internals.

| Module | Owns | PRD reference |
|---|---|---|
| `src/auth` | Identity, login/logout, sessions, role/permission model (RBAC) | §2, §6 |
| `src/students` | Student records, profile, emergency contacts, elective enrolment view | §2.1, §7 |
| `src/academics` | Courses, branches, subjects, electives, academic years, semesters, classes, batches, class timetables | §7 (Academic structure) |
| `src/faculty` | Faculty profiles, faculty-to-subject allocations, class/batch allocations | §2.2, §7 |
| `src/attendance` | Attendance sessions, marking, subject-wise records/percentages, corrections with audit, threshold checks | §2.2, §2.3, §3.1 |
| `src/requests` | Request/approval workflows: elective change, condonation, authorized exceptions | §3.1 (7), §3.2, §7 |
| `src/examinations` | Exam notifications, registrations, eligibility engine, hall tickets, timetable/shift/seating engine, supplementary exams | §2.4, §3.1, §3.3, §3.5 |
| `src/results` | Marks entry/import/validation, result approval state machine, official publication, marks memos, history | §2.4, §3.4 |
| `src/fees` | Fee categories (semester/exam/condonation), dues, gateway payments, receipts, reconciliation, fee reports | §2.5, §7 |
| `src/notifications` | Circulars, targeted announcements, per-user notifications, delivery status | §4 |
| `src/reports` | Cross-module aggregate/export reports | §5 |
| `src/admin` | Governance plane: users, roles, permissions, institution settings, audit-log query, system health | §2.3, §6, §8 |

## 3. Request lifecycle

```
Route handler (/api/v1)
  → session authentication            (src/auth — httpOnly cookie; token for mobile)
  → authorization check               (RBAC matrix, server-side only — src/auth)
  → input validation                  (zod schema at every boundary)
  → service layer (pure business logic; engines are pure functions)
  → persistence                       (Prisma → PostgreSQL, single DB, ACID)
  → audit log write                   (for sensitive actions — PRD §6)
  → response                          (typed error envelope, no internal details)
```

- Authorization never lives in the client. Every route handler re-checks role + record ownership (e.g. a student can read only their own marks memo — PRD §2.4).
- Configurable institutional policies are read from the `InstitutionSetting` store (`src/admin`), never from code constants (PRD §8).
- Audit logging is a first-class cross-cutting concern: attendance corrections, elective approvals, hall-ticket overrides, marks updates and result publication must write `AuditLog` entries (PRD §6).

## 4. Core engines (pure, heavily tested)

| Engine | Input | Output | PRD |
|---|---|---|---|
| **Eligibility engine** | Subject-wise approved attendance, configured thresholds/rounding/condonation state | Eligible / flagged + reason, per subject | §3.1 |
| **Scheduling engine** | Registrations, subject enrolments, dates, room capacities, scheduling rules | Draft timetable + shifts + room/seat allocations, clash-free | §3.3 |
| **Result state machine** | Marks data (entered/imported) | validated → approved → published (with circular + notifications) | §3.4 |

All three must run deterministically offline in unit tests (`docs/TESTING.md`).

## 5. Key integrated workflows

Detailed sequence diagrams: `docs/diagrams/data-flow.md`.

1. **Attendance → hall ticket** (PRD §3.1): faculty marks subject-wise attendance → percentages update → eligibility checked at registration **and re-checked at hall-ticket generation** → ineligible students flagged with reason → condonation payment/approval can update eligibility where the institution permits.
2. **Elective change** (PRD §3.2): student request → admin review (window, availability, prerequisites) → approval updates enrolment with effective date + audit record → **historical attendance stays under the original subject**; new-subject attendance counts from the effective date (default policy, configurable).
3. **Timetable/shift/seating automation** (PRD §3.3): single-action draft generation → staff review/adjust → approval → publication to Student Dashboard. No overlapping exams or conflicting shifts per student; unique seat per session.
4. **Result publication** (PRD §3.4): marks entry/import → validation → review/approval → official release by Examination Department → student-facing marks memo (read-only) + circular + notifications.
5. **Supplementary exams** (PRD §3.5): notifications/registration/fees for eligible and passed-out candidates; validation of fee-payment status; hall tickets/schedules/seating; results retained in candidate history.

## 6. Data areas

The nine PRD §7 data areas map to entities as documented in `docs/DATA_MODEL.md` (with an ER diagram and state machines for requests and results).

## 7. Security posture

Per PRD §6 and ADR-0004: server-side RBAC per module and per record; secure session handling (httpOnly + Secure + SameSite cookies; mobile via secure token storage); Aadhaar and emergency contacts encrypted at rest (AES-256-GCM) and masked in all reads; audit logs for sensitive actions; approval gates for sensitive academic/exam operations; backups and recovery per `docs/DEPLOYMENT.md`. Operational rules: `SECURITY.md` and `.agent/rules/04-security.md`.

## 8. Technology

Decision records: `docs/adr/0002-tech-stack.md` (TypeScript, Next.js, React Native/Expo, Vitest/Playwright), `docs/adr/0003-database.md` (PostgreSQL 16 + Prisma), `docs/adr/0004-authentication.md` (server-side sessions + RBAC), `docs/adr/0005-hosting.md` (containerized; final hosting provider to be confirmed with the institution).
