# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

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
