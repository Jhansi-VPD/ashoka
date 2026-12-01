# ADR-0002: Tech stack

| | |
|---|---|
| **Number** | 0002 |
| **Title** | TypeScript end-to-end: Next.js web/API, React Native (Expo) mobile, Vitest/Playwright tests |
| **Status** | Accepted |
| **Date** | 2026-11-30 |
| **Deciders** | Development team |

## Context

PRD requires: five web dashboards (§9), a dedicated student mobile application (§1, §9.3), payment gateway integration (§2.5), automated scheduling and eligibility engines (§3), role-based access control (§6). Team is small; the domain logic (engines, state machines) must be unit-testable and shared conceptually across web and mobile clients.

## Options considered

1. **TypeScript end-to-end (chosen)** — Next.js (App Router) for web + REST API; React Native (Expo) for the student mobile app; shared zod schemas/typings via packages. Pros: one language across all surfaces; strong typing for state machines and money; huge ecosystem; the engines are ordinary TS functions, trivially testable. Cons: Next.js couples web+API in one runtime (mitigated by ADR-0001); mobile adds build-chain complexity later.
2. **Django/FastAPI backend + separate React frontend** — mature admin tooling, batteries included. Cons: two languages, duplicated validation/models across API and web, mobile still needs a third toolchain; REST contract maintenance is manual.
3. **Flutter + Firebase-style BaaS** — fast start. Cons: RBAC/audit/relational integrity requirements (PRD §6, §7) outgrow BaaS quickly; vendor lock-in for regulated personal data (Aadhaar) is a governance risk.

## Decision

- **Web + API**: Next.js (App Router), TypeScript strict, Tailwind CSS; REST under `/api/v1`.
- **Mobile**: React Native (Expo) in a future `apps/mobile` workspace; consumes `/api/v1` with token auth (ADR-0004).
- **Validation/contracts**: zod schemas are the single source for API request/response types, reused by web forms and mobile.
- **Testing**: Vitest (unit), Supertest (integration), Playwright (e2e).
- **Tooling**: Node.js 24 LTS, npm, GitHub Actions CI.

## Consequences

- One skill set covers web, API and mobile; shared schemas eliminate a whole class of contract drift bugs.
- Engines (eligibility, scheduling, result state machine) are pure TS functions — directly unit-testable (docs/TESTING.md).
- Next.js route handlers enforce a thin-handler discipline; business logic lives in module services, not handlers.
- Expo adoption for mobile is deferred until the web platform stabilizes; the API contract is written now so the mobile app needs no backend rework.
