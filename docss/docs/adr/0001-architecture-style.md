# ADR-0001: Architecture style — modular monolith

| | |
|---|---|
| **Number** | 0001 |
| **Title** | Modular monolith (single deployable) over microservices |
| **Status** | Accepted |
| **Date** | 2026-11-30 |
| **Deciders** | Development team |

## Context

PRD scope: five role-based dashboards plus a student mobile app, five tightly coupled workflows (attendance → eligibility → hall ticket; elective change; scheduling; result publication; supplementary), one institution, one small team, data integrity requirements across modules (audit trails, state machines, fee immutability — PRD §6, §2.5). No stated requirement for independent scaling or team ownership boundaries per service.

## Options considered

1. **Modular monolith (Next.js single deployable, feature modules with enforced boundaries)** — simplest operational story; ACID transactions across workflows (e.g. approval + enrolment update + audit in one transaction); one language/one deploy. Con: must discipline module boundaries; scale is coarse-grained.
2. **Microservices per data area** — independent scaling/deploys. Cons: distributed transactions across attendance/exams/results/fees; heavy ops burden for a single-institution system; no current need.
3. **Serverless functions** — fine for spiky public traffic; cons: long-running scheduling generation and stateful session handling get awkward; DB-heavy academic reporting suits a persistent app server better.

## Decision

Build a **modular monolith**: one deployable Next.js app, feature modules under `src/` with public-API-only cross-module imports, one PostgreSQL database. The student mobile app consumes the same REST API (ADR-0002).

## Consequences

- Cross-workflow integrity (approval → enrolment → audit; publish → memo → circular → notification) is a single DB transaction.
- Module boundaries must be enforced in review + lint rules; if a module's internals leak, the boundary decays silently.
- Scaling starts vertical + read replicas later; revisit only if a concrete bottleneck appears (documented here).
- Revisit trigger: a second institution with divergent rules, or a genuinely independent scaling need per module.
