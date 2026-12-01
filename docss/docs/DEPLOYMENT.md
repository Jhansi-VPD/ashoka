# Deployment

Environments, release process, rollback and backups. Hosting decision: `docs/adr/0005-hosting.md` (containerized; final provider to be confirmed with the institution).

## Environments

| Environment | Purpose | Data | Deploy source |
|---|---|---|---|
| **dev** | Local development | `docker compose` (Postgres 16 + app), synthetic seed | developer machine |
| **staging** | Pre-production verification of each release | Synthetic/obfuscated data only — never real personal data | `main` via CI |
| **production** | Live institution system | Real data; access restricted | Release tags (`vX.Y.Z`) |

Configuration is environment-only: every variable is documented in `.env.example`; secrets are managed in the platform's secret store, never in the repo.

## Release process

1. CI green on `main` (lint, typecheck, unit+integration, build — `.github/workflows/ci.yml`).
2. Tag `vX.Y.Z` → CI builds the Docker image (`infra/Dockerfile`) and pushes to the registry with the tag.
3. Staging deploy: run image; execute `prisma migrate deploy` **before** the new app version accepts traffic; run smoke test `GET /api/v1/health` plus a golden-path checklist (`docs/TESTING.md` §4).
4. Production deploy: same steps during a maintenance window agreed with the institution; migrations are backward-compatible where possible so the previous image keeps working during the switch.
5. Post-deploy verification: health endpoint, login as each role in staging, check audit log is receiving entries.

## Rollback

- **App**: redeploy the previous image tag. Migrations are forward-only — the running schema must remain compatible with the old image (additive migrations preferred; see `.agent/workflows/new-migration.md`).
- **Database**: no in-place downgrade. If a migration corrupts state: stop writes, restore from backup per `docs/RUNBOOK.md`, re-apply corrective migration, then redeploy. Requires explicit approval — this is a destructive operation.
- Results already published are never rolled back silently; a wrong publication is corrected by a new official release + corrective circular (PRD §3.4 governance).

## Backups & recovery (PRD §6)

- PostgreSQL: daily full backup + WAL archiving for point-in-time recovery; encrypted at rest; access restricted to the ops role.
- Generated documents (receipts, hall tickets, marks memos): included in backup scope.
- Retention: minimum 30 days of point-in-time capability; monthly **restore drill** per RUNBOOK (a backup is only real once restored).
- Institutions' RPO/RTO targets to be confirmed with the institution before production launch.
