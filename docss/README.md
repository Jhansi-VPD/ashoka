# College Management System

An integrated digital platform for the institution's academic, administrative, examination and financial operations — student records, faculty attendance, examination lifecycle (notifications → registration → eligibility → hall tickets → scheduling → results), elective-change workflows, circulars and fee management — in one connected system.

Built from `College_Management_System_Functional_Scope_Revised.md` (the PRD). Five role-based dashboards:

| Dashboard | Scope |
|---|---|
| **Student** (web + mobile app) | Profile, timetable, attendance, exam registration, hall tickets, results (read-only marks memos), fees, circulars |
| **Faculty** | Assigned subjects/classes/batches, attendance marking, attendance records, corrections |
| **Admin** (College Admin + Super Admin via permission levels) | Students, faculty, academics, attendance monitoring, request approvals, users/roles, institution settings, system-wide oversight |
| **Examination & Results** | Exam notifications, registrations, eligibility, hall tickets, timetable/shift/seating automation, marks processing, result approval & publication, supplementary exams |
| **Accounts** | Fee categories, dues, online payments, receipts, transaction tracking, financial reports |

## Status

**Scaffold / documentation phase.** The repository currently contains the full documentation set (PRD brief, data model, API contract, ADRs, runbooks), agent conventions, CI definition and infra config. Application code lands with the first feature slice (see `CONTRIBUTING.md` and `.agent/workflows/new-feature-slice.md`).

## Repository map

```
├── docs/            PRD brief, data model, API contract, testing, deployment, runbook
│   ├── adr/         Architecture decision records
│   └── diagrams/    System, data-flow and deployment diagrams (Mermaid)
├── .agent/          AI-agent conventions (rules/) and step-by-step workflows (workflows/)
├── .github/         CI pipeline, PR and issue templates
├── src/             Feature-based modules (auth, students, academics, faculty, attendance,
│                    requests, examinations, results, fees, notifications, reports, admin)
├── tests/           unit/ integration/ e2e/
├── scripts/         Setup, seed and migration helpers
└── infra/           Dockerfile, docker-compose (Postgres + app)
```

## Quickstart

Prerequisites: Node.js 24 LTS, Docker Desktop, Git.

```bash
cp .env.example .env          # fill in local values — never commit .env
docker compose up -d db       # PostgreSQL 16 (see infra/)
npm install                   # once the application package lands (first feature slice)
npm run db:migrate            # apply schema migrations
npm run dev                   # start the web portal at http://localhost:3000
```

Commands beyond `docker compose` become runnable as soon as the application scaffolding (package.json, Prisma schema, first route handlers) is committed.

## Documentation index

| Doc | What it covers |
|---|---|
| `docs/TECHNICAL_SPECIFICATION.md` | **Master 20-section Technical Specification** (updated client requirements, 7-role RBAC, seating/shift/elective workflows, DB, APIs, open decisions, roadmap & acceptance tests) |
| `docs/BRIEF.md` | One-page PRD summary incl. open items requiring institutional confirmation |
| `docs/DATA_MODEL.md` | Entities, relationships, state machines |
| `docs/API.md` | REST API contract (`/api/v1`) per module |
| `docs/TESTING.md` | Test strategy and golden-path e2e scenarios |
| `docs/DEPLOYMENT.md` | Environments, release and rollback, backups |
| `docs/RUNBOOK.md` | Production failure playbook |
| `docs/adr/` | Architecture decision records (0001–0005) |
| `docs/diagrams/` | System context, key workflow data flows, deployment topology |
| `ARCHITECTURE.md` | System design and component map |
| `SECURITY.md` | Security rules and vulnerability reporting |
| `CONTRIBUTING.md` | How to work in this repo |

## Key constraint for contributors and agents

Institutional policy values (minimum attendance percentage, eligibility rules, elective change windows, scheduling constraints, marks/grading scheme, payment gateway, notification channels) are **configurable settings, never hardcoded** — the PRD explicitly lists them as items requiring institutional confirmation (PRD §8). See `docs/BRIEF.md` for the full list.

## License

Proprietary — © 2026, all rights reserved (see `LICENSE`). Licensing terms to be confirmed with the institution before any distribution.
