# Summary

<!-- 1–3 sentences: what changed and why -->

## PRD traceability

<!-- Every change must trace to the PRD or an approved issue (see AGENTS.md rule 4) -->

- PRD section(s): §
- Workflow (if applicable): attendance→hall-ticket / elective change / scheduling / result publication / supplementary / other

## How this was tested

- [ ] Unit tests (table-driven for engines/policy logic)
- [ ] Integration tests incl. RBAC matrix (401 / 403 / ownership violation)
- [ ] E2E (golden path) — if user-facing flow
- [ ] Verified manually in the running app — *state explicitly if not possible*

## Checklist

- [ ] `docs/API.md` / `docs/DATA_MODEL.md` updated for contract changes
- [ ] `CHANGELOG.md` entry added (Unreleased)
- [ ] Migration follows `.agent/workflows/new-migration.md` (no edits to applied migrations)
- [ ] Audit logging wired for PRD §6 operations touched by this change
- [ ] No hardcoded institutional policy values (PRD §8 — configurable settings only)
- [ ] No real personal data in code, seeds, tests or logs (synthetic only)
- [ ] No new secrets committed; `.env.example` updated if a variable was added
- [ ] Results stay read-only for students (PRD §2.4) — no student-modifiable result paths
