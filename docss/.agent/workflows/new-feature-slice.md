# Workflow: new feature slice

Delivers one PRD-backed capability end-to-end (schema → API → UI → tests → docs).

## 0. Scope check

- Identify the PRD section (§) or approved issue driving the slice. If none, stop and ask.
- Confirm which dashboard(s) and roles are affected (Student, Faculty, Admin, Examination & Results, Accounts — PRD §9).

## 1. Design

- Note data changes against `docs/DATA_MODEL.md`. Any new entity/relationship/state → update the doc first, PR reviewer compares.
- Check whether the feature touches institutional policy values (PRD §8) — if yes, they must be implemented as configurable settings, and unconfirmed values stay unset with an open question.
- Significant/integrity-affecting decisions → write an ADR from `docs/adr/0000-template.md`.

## 2. Migration (if schema changes)

Follow `.agent/workflows/new-migration.md`.

## 3. API contract

- Add endpoints to `docs/API.md` first (method, path, roles, purpose, key errors). Implementation follows the contract, not vice versa.

## 4. Implement

- Service layer in the owning module (see `.agent/rules/01-stack-and-structure.md`); engines stay pure functions.
- Route handler: session auth → RBAC + ownership check → zod validation → service → response. Thin handlers only.
- If the operation is in the PRD §6 audit list (attendance changes, elective approvals, hall-ticket overrides, marks updates, result publication, role/permission changes, settings changes), write the audit record in the same transaction.
- UI: pages under the relevant `src/app/(dashboard-<role>)/` group, reusing the zod schemas for forms.

## 5. Tests

Per `.agent/rules/03-testing.md`: unit (table-driven for engines), integration (RBAC matrix incl. 401/403/ownership), e2e if it completes a golden path from `docs/TESTING.md` §5.

## 6. Docs & changelog

- Update `docs/API.md` / `docs/DATA_MODEL.md` (already done in 3) and add a `CHANGELOG.md` entry under **Unreleased → Added**.

## 7. Definition of done

- [ ] PRD § cited in the PR
- [ ] Lint, typecheck, tests green
- [ ] RBAC + ownership tests included
- [ ] Audit logging wired for sensitive operations
- [ ] No hardcoded policy values
- [ ] Docs + CHANGELOG updated
- [ ] Verified in the running app where UI is involved (say so explicitly if you couldn't)
