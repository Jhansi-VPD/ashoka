# ADR-0005: Hosting & infrastructure

| | |
|---|---|
| **Number** | 0005 |
| **Title** | Containerized app; hosting provider proposed — to be confirmed with the institution |
| **Status** | Proposed (final provider pending institutional decision) |
| **Date** | 2026-11-30 |
| **Deciders** | Development team |

## Context

The system will hold regulated personal data (Aadhaar — PRD §2.1/§6), integrate an Indian payment gateway (§2.5), and serve one institution with modest, predictable traffic (academic calendar peaks at registration/result release). PRD §6 requires backups and recovery. The institution has not yet chosen a hosting provider or stated data-residency requirements.

## Options considered

1. **Cloud VM in an Indian region (managed container + managed PostgreSQL) (recommended)** — full control of data residency and network policy for Aadhaar-bearing data; predictable cost; PITR managed by the provider; supports the container image we already build. Cons: ops responsibility (patching, monitoring) stays with us/the institution.
2. **Vercel/serverless for the app + managed Postgres** — zero-ops deploy; cons: data processed through a multi-region platform is harder to pin down for regulated PII; self-managed rate limiting/session store gets awkward; regional pinning of serverless execution is not guaranteed.
3. **On-premise college server** — maximum residency control; cons: institution must supply hardware, power, connectivity, and an ops function; disaster recovery (PRD §6 backups) is hardest here.

## Decision (proposed)

- Application: Docker image (`infra/Dockerfile`) deployed to a **cloud VM in an Indian region** behind HTTPS; staging uses the same image (docker-compose) for release verification (docs/DEPLOYMENT.md).
- Database: **managed PostgreSQL 16** with PITR (ADR-0003) in the same region.
- Generated documents (hall tickets, receipts, memos): served from the app or object storage in-region; encryption at rest.
- CI builds and pushes images; deployment runs `prisma migrate deploy` before rollout (docs/DEPLOYMENT.md).
- Final provider selection, RPO/RTO and data-processing agreement: **to be confirmed with the institution** before production launch — consistent with the PRD's pattern of institutional confirmation items (§8).

## Consequences

- Everything is reproducible from the repo: image, compose, migration, env contract (`.env.example`).
- Ops duties (patching, backup verification drills — RUNBOOK §7) need an owner; that assignment is part of the institutional confirmation.
- If the institution chooses on-prem later, the same containers run there — the decision is reversible at this layer.
