# Workflow: new migration

All schema changes go through Prisma migrations. Never edit or delete an applied migration.

## 1. Prepare

- Update `docs/DATA_MODEL.md` with the intended entity/relationship/state change (reviewer compares doc ↔ schema).
- Confirm the change doesn't hardcode a policy value (PRD §8) — policy belongs in the institution-settings store.
- Note integrity rules the change must preserve (examples: seat allocations unique per exam session; attendance linked to the approved subject enrolment; hall tickets only after a passing eligibility check; append-only audit log).

## 2. Generate

```bash
npx prisma migrate dev --name <verb_noun>    # e.g. add_attendance_corrections
```

- One logical change per migration; `--name` is `snake_case`, verb-first.
- Review the generated SQL — check indexes on FK columns and uniqueness constraints you rely on.

## 3. Data migrations

- If existing rows need backfilling, do it in the same migration as explicit SQL with a `WHERE` guard (idempotent), or as a separate scripted backfill documented in the PR.
- Encrypting/rotating `FIELD_ENCRYPTION_KEY` (Aadhaar fields) requires a re-encryption migration — coordinate before merging; never rotate casually.

## 4. Test

- Apply to a fresh local DB (`docker compose up -d db && npx prisma migrate deploy`) — migrations must run cleanly from zero, not just on your machine.
- `npx prisma migrate diff` review if the SQL surprises you.
- Update/extend integration tests touching the changed tables.

## 5. Ship

- PR includes: migration files, `docs/DATA_MODEL.md` diff, note in `CHANGELOG.md` if the change is breaking.
- Deployment runs `prisma migrate deploy` before the new image starts (see `docs/DEPLOYMENT.md`).
- Migrations are forward-only in production. If a shipped migration is wrong, write a corrective migration — do not rewrite history. Destructive recovery paths (restore + re-migrate) go through `docs/RUNBOOK.md` and require explicit approval.
