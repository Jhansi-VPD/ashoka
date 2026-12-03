# Architecture — College Management System

Status: Active implementation + updated technical specification (see `docs/TECHNICAL_SPECIFICATION.md`). Decisions referenced below are recorded in `docs/adr/0001`–`0005`.

## 1. System context

A modular monolith: Next.js web application serving the **five portals** (`Student`, `Faculty`, `Admin`, `Examination & Results`, `Fee Management / Accounts`) and a REST API (`/api/v1`) consumed by web and the Student Mobile Application (React Native, planned workspace `apps/mobile`). One PostgreSQL database. External systems: payment gateway (pluggable `PaymentGateway` interface, signed webhooks) and optional SMS/email/push channels (PRD §8).

![System context](docs/diagrams/system-context.md)

Actors (7-role RBAC — updated from 6): `STUDENT` (active + passed-out archival tier), `FACULTY`, `EXAMINATION` (Examination Controller), `EXAM_ADMIN` (Examination Department Admin — proposed scoped role for elective-change & exam admin approvals), `ACCOUNTS` (Accounts Admin), `COLLEGE_ADMIN`, `SUPER_ADMIN`.

## 2. Component map (feature modules)

Each module under `src/<feature>/` owns its data and operations, exposes a public API via its `index.ts`, and avoids duplicating core Student, Attendance, Accounts, or Academic Configuration entities:

| Module | Owns | PRD / Spec reference |
|---|---|---|
| `src/auth` | Identity, login/logout/refresh, sessions/tokens, 7-role + explicit permission RBAC | PRD §2, §6; Spec §13 |
| `src/students` | Student records (active + passed-out history), emergency contacts, Aadhaar encryption/masking, elective enrolment view | PRD §2.1, §7; Spec §3, §10 |
| `src/academics` & `src/curriculum` | Courses, branches, subjects, electives (Sem 5–7), Sem 8 project/internship, academic years, semesters, batches, class timetables | PRD §7; Spec §2 |
| `src/academic-calendar` | Approved academic calendar periods, holidays, examination windows | Spec §6 |
| `src/faculty` | Faculty profiles, faculty-to-subject allocations, class/batch allocations | PRD §2.2, §7 |
| `src/attendance` | Attendance sessions, marking, subject-wise & overall records/percentages, corrections with audit, threshold checks | PRD §2.2, §2.3, §3.1; Spec §4 |
| `src/assignments` | Assignments, submissions, evaluations, configurable Internal Assessment aggregation | Stages 4–5 |
| `src/requests` | Request/approval workflows: elective change (routed to `EXAM_ADMIN` / Exam Admin), condonation, fee extension (`Admin`), authorized exceptions | PRD §3.1 (7), §3.2, §7; Spec §5, §12 |
| `src/examinations` | Exam notifications, registrations, subject-wise eligibility snapshots, hall tickets, one-click timetable/shift/seating engine (same-subject horizontal non-adjacency), supplementary exams | PRD §2.4, §3.1, §3.3, §3.5; Spec §6–9, §11 |
| `src/results` | Faculty allocation-scoped marks entry/import, Controller verification & SGPA calc, **College Admin approval & publication**, marks memos, history | PRD §2.4, §3.4; Spec §2, §15 |
| `src/fees` | Fee categories (semester/exam/condonation/custom), dues, gateway payments, receipts, reconciliation, fee reports | PRD §2.5, §7; Spec §12 |
| `src/notifications` | Circulars, targeted announcements, per-user notifications, delivery status | PRD §4; Spec §17 |
| `src/reports` & `src/admin` | Cross-module aggregate/export reports, governance plane (users, roles, permissions, institution settings, audit-log query, system health) | PRD §2.3, §5, §6, §8 |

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

| Engine | Input | Output | Reference |
|---|---|---|---|
| **Eligibility engine** | Subject-wise approved attendance, configured thresholds (75% default)/rounding/condonation state, Accounts fee clearance | Eligible / flagged + reason per subject, snapshots & rule version | PRD §3.1; Spec §4 |
| **Scheduling, shift & seating engine** | Registrations, subject enrolments, calendar exam windows, shift configs, room capacities, unavailable seats, horizontal non-adjacency rule | Draft timetable + shifts + room/seat allocations, clash & capacity reports | PRD §3.3; Spec §6–8 |
| **Result state machine & SGPA** | Faculty marks (allocated subjects), `InternalAssessmentResult`, grading bands, credits | validated → Admin approved → published + weighted SGPA + memo + notifications | PRD §3.4; Spec §15 |

All three must run deterministically offline in unit tests (`docs/TESTING.md`).

## 5. Key integrated workflows

Detailed sequence diagrams: `docs/diagrams/data-flow.md` and `docs/TECHNICAL_SPECIFICATION.md`.

1. **Attendance → subject-wise hall ticket** (PRD §3.1): faculty marks subject-wise attendance → subject-wise & overall percentages update → subject-wise eligibility checked at registration **and re-checked at hall-ticket generation** → snapshots & block reasons preserved; partial vs full hall-ticket blocking remains a **pending client decision**.
2. **Elective change** (PRD §3.2): student request → **Examination Department Admin** review (student profile, attendance, exam registration, request history) → approval updates enrolment with effective date + audit record + exam registration/eligibility sync. Attendance treatment (**Carry-Forward adjustment vs Separate History**) remains **pending client confirmation**.
3. **One-click timetable/shift/seating automation** (PRD §3.3): single-action draft generation → enforces zero student overlaps, capacity checks, and no same-subject side-by-side seating → Controller review/adjust (re-validating every manual change) → approval → publication to Student Dashboard.
4. **Result publication** (PRD §3.4, updated): Faculty submits marks for allocated subjects → Examination Controller verifies completeness, computes SGPA, and submits to Admin → **College Admin approves & officially releases** → student-facing marks memo (read-only) + circular + student/faculty notifications.
5. **Passed-out preservation & supplementary exams** (PRD §3.5): graduation preserves complete historical data in read-only mode without deletion/overwriting; supplementary exams reuse core notification/registration/eligibility/seating/hall-ticket/results engines with fee validation.

## 6. Data areas

The PRD §7 and extended schema data areas map to entities in `docs/DATA_MODEL.md` and `docs/TECHNICAL_SPECIFICATION.md` §14 (ER diagram, constraints, indexes, and state machines).

## 7. Security posture

Per PRD §6 and ADR-0004: server-side 7-role RBAC per module and per record (no unrestricted admin bypasses); secure session/token handling; Aadhaar and emergency contacts encrypted at rest (AES-256-GCM) and masked in all reads; append-only audit logs for sensitive actions; separation of duties for payment clearance vs condonation approval and Controller submission vs College Admin result publication; backups and recovery per `docs/DEPLOYMENT.md`. Operational rules: `SECURITY.md` and `.agent/rules/04-security.md`.

## 8. Technology

Decision records: `docs/adr/0002-tech-stack.md` (TypeScript, Next.js, React Native/Expo, Vitest/Playwright), `docs/adr/0003-database.md` (PostgreSQL 16 + Prisma), `docs/adr/0004-authentication.md` (server-side sessions + RBAC), `docs/adr/0005-hosting.md` (containerized; final hosting provider to be confirmed with the institution).
