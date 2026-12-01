# Stack & repository structure

## Stack (per docs/adr/0002-tech-stack.md)

| Layer | Choice |
|---|---|
| Language | TypeScript, strict mode, everywhere (web, API, tooling) |
| Web portal + API | Next.js (App Router). REST under `/api/v1` served by route handlers |
| Styling | Tailwind CSS |
| Database | PostgreSQL 16 via Prisma ORM (docs/adr/0003-database.md) |
| Auth | Server-side sessions (httpOnly cookies); token exchange for the student mobile app (docs/adr/0004-authentication.md) |
| Student mobile app | React Native (Expo) — separate workspace `apps/mobile`, consumes `/api/v1` |
| Tests | Vitest (unit), Supertest (integration), Playwright (e2e) |
| CI | GitHub Actions (`.github/workflows/ci.yml`) |

## Module structure

Feature-based modules under `src/` — boundaries are enforced, not advisory:

| Module | Owns |
|---|---|
| `src/auth` | Sessions, login, RBAC model |
| `src/students` | Student records, profiles, emergency contacts |
| `src/academics` | Courses, branches, subjects, electives, years, semesters, classes, batches, class timetables |
| `src/faculty` | Faculty profiles, allocations |
| `src/attendance` | Sessions, marking, percentages, corrections |
| `src/requests` | Elective-change, condonation and exception approval workflows |
| `src/examinations` | Notifications, registrations, eligibility engine, hall tickets, scheduling engine, supplementary |
| `src/results` | Marks, validation, approval state machine, publication, memos |
| `src/fees` | Fee categories, dues, payments, receipts, reconciliation |
| `src/notifications` | Circulars, targeted notifications |
| `src/reports` | Cross-module aggregate reports |
| `src/admin` | Users, roles, permissions, institution settings, audit-log query, system health |

Rules:

- Each module exposes its public surface from `index.ts`. Cross-module imports use that surface only — never reach into another module's internals.
- Route handlers live in `src/app/api/v1/<area>/...`; they are thin (auth → authorize → validate → call service → respond). Business logic lives in module services; engines (eligibility, scheduling, result state machine) are pure functions.
- Institutional policy values come from the institution-settings store (`src/admin`), never from constants (PRD §8).
- UI pages live in `src/app/(dashboard-<role>)/...` grouped by dashboard: `student`, `faculty`, `admin`, `examinations`, `accounts`.
