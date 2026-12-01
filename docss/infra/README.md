# infra/

Container definitions for the College Management System (ADR-0001, ADR-0005).

| File | Purpose |
|---|---|
| `Dockerfile` | Production image: multi-stage Node 24 build → Next.js standalone runtime, non-root user |
| `docker-compose.yml` | Local dev / staging topology: app + PostgreSQL 16 with healthcheck and persistent volume |

Usage:

```bash
docker compose up -d db      # database only, for local development
docker compose up --build    # full stack (app + db)
```

Production deploys use the image built by CI plus a managed PostgreSQL (docs/DEPLOYMENT.md, ADR-0005); this compose file is **not** the production definition.
