# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added / Updated (Specification v2.0 — 2026-12-03)

- `docs/TECHNICAL_SPECIFICATION.md`: Added complete 20-section Technical Specification reconciling baseline PRD, implemented system stages (1–6), and extended client requirements, separating **[Confirmed]**, **[Recommended / Implemented]**, and **[Pending Client Decision]** items.
- **7-Role RBAC & Result Governance** (`ARCHITECTURE.md`, `SECURITY.md`, `docs/adr/0004-authentication.md`, `docs/diagrams/system-context.md`, `.agent/rules/04-security.md`, `src/auth/README.md`, `src/results/README.md`): Added `EXAM_ADMIN` (Examination Department Admin for elective-change approvals), Faculty marks entry scoped to allocated subjects, Controller verification & Admin submission, and College Admin final result approval & publication authority.
- **Consolidated Database & API Contracts** (`docs/DATA_MODEL.md`, `docs/API.md`, `docs/diagrams/data-flow.md`): Evaluated and consolidated requested entities against existing Prisma models (reusing `ExamRegistration` for supplementary exams, extending `elective_change_requests` + `ElectiveChangeRequestHistory`, adding shift config/allocation, draft generation batches/conflicts, room `unavailableSeats`, `StudentArchiveRecord`, and conditional `AttendanceAdjustment`).
- **Module Specs & Testing** (`docs/TESTING.md`, `docs/BRIEF.md`, `README.md`, `src/{students,requests,examinations,fees}/README.md`): Documented subject-wise eligibility (Math/Physics/Chem partial checks), horizontal non-adjacent seating constraint, passed-out archival preservation, and pending client decisions (D1–D7).

### Added (Initial Documentation Baseline)

- Project scaffold: repository documentation set (README, ARCHITECTURE, CONTRIBUTING, SECURITY), `.env.example`, `.gitignore`, `.editorconfig`.
- `docs/`: BRIEF (PRD summary), DATA_MODEL (entities, relationships, state machines), API contract (`/api/v1`), TESTING strategy, DEPLOYMENT guide, RUNBOOK.
- `docs/adr/`: ADR-0001 modular monolith, ADR-0002 tech stack, ADR-0003 PostgreSQL + Prisma, ADR-0004 authentication & RBAC, ADR-0005 hosting (proposed).
- `docs/diagrams/`: system context, data-flow (attendance→hall ticket, elective change, result publication, scheduling), deployment topology (Mermaid).
- `.agent/rules/` (stack/structure, coding standards, testing, security) and `.agent/workflows/` (new feature slice, new endpoint, new migration, bug fix).
- `.github/`: CI pipeline, PR template, bug/feature issue templates.
- `src/` feature-module boundaries (12 modules) with ownership READMEs; `tests/{unit,integration,e2e}`; `scripts/README.md` (planned helpers); `infra/` (Dockerfile, docker-compose with PostgreSQL 16).
- AGENTS.md — always-on rules for AI agents working in this repository.

### Notes

- No application code yet; the first feature slice establishes `package.json`, the Prisma schema and the first route handlers (see `.agent/workflows/new-feature-slice.md`).
- All institutional policy values (attendance thresholds, elective windows, scheduling constraints, marks scheme, payment gateway, notification channels) remain open items per PRD §8 and are implemented as configurable settings — none are hardcoded.

### Added (P5-01 Question Paper Security and Moderation)

- Question paper capture/moderation in Examinations module: allocated-faculty setter upload with versioning and checksums, EXAMINATION moderation, SUPER_ADMIN final approval/rejection, private-storage signed-URL access with audit logging. See docs/API.md Question Papers section.

### Added (P5-04 Grace Marks Management)

- Grace mark requests in Examinations module: eligibility derived only from existing passingMarks/marks data (no invented regulation, limits, windows or fees), grace capped at the exact shortfall and at maxMarks, SUPER_ADMIN approval/rejection/reversal, staff application on pre-finalized marks only with grade recomputation, original marks preserved, duplicate/concurrent protection, full history/audit. See docs/API.md Grace Marks section and docs/DATA_MODEL.md Grace Marks (P5-04).

### Added (P5-05 Examiner Remuneration Management)

- Examiner remuneration claims in Examinations module linked to verified completed duties (invigilation with hall attendance, completed evaluation batches counted by evaluated scripts, completed practical sessions): amounts from institution-configured `examinerRemuneration.*Paise` settings (no invented defaults) or manually entered approved amounts, examination-staff verification, accounts/administrator approval, administrator reversal, duplicate/concurrent protection, per-examination summaries, full history/audit. No money transfer is performed by the portal. See docs/API.md Examiner Remuneration section and docs/DATA_MODEL.md Examiner Remuneration (P5-05).

