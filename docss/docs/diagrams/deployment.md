# Deployment Topology

Environments and runtime topology (ADR-0005, docs/DEPLOYMENT.md). Hosting provider is proposed, pending institutional confirmation; the topology below is provider-agnostic.

```mermaid
flowchart TB
    subgraph Dev["Developer machine"]
        DC["docker compose<br/>app (hot reload) + PostgreSQL 16"]
    end

    subgraph CI["GitHub Actions"]
        BUILD["lint → typecheck → tests → build image"]
    end

    subgraph Staging["Staging (release verification)"]
        SC["App container (staging tag)"]
        SDB[("PostgreSQL 16<br/>synthetic data only")]
    end

    subgraph Prod["Production (single region — proposed: Indian region)"]
        LB["HTTPS entrypoint"]
        APP["App container(s) — current image tag"]
        PG[("Managed PostgreSQL 16<br/>PITR + daily backups (PRD §6)")]
        STORE["Document storage:<br/>hall tickets / receipts / memos"]
    end

    GW["Payment Gateway (TBD — PRD §8)"]

    BUILD -- image push --> SC
    BUILD -- image push (release tag vX.Y.Z) --> APP
    DC -- merge to main --> BUILD
    SC --> SDB
    LB --> APP
    APP --> PG
    APP --> STORE
    GW -- signed webhooks --> APP
```

Operational notes:

- `prisma migrate deploy` runs **before** the new image accepts traffic (docs/DEPLOYMENT.md → Release process).
- Staging never holds real personal data.
- Backup drill (restore verification) is a monthly RUNBOOK task, not an emergency-time first attempt.
- The mobile app is a client of the same HTTPS entrypoint; no separate backend.
