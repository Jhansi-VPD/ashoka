# scripts/

Operational helpers. To be implemented with the first feature slice (they depend on the application package); contracts are fixed now so call sites stay stable.

| Script | Purpose | Contract |
|---|---|---|
| `setup.ts` | Bootstrap a dev environment: verify env vars against `.env.example`, wait for the DB, apply migrations | Idempotent; exits non-zero with a clear message on any missing/invalid variable |
| `seed.ts` | Seed **synthetic** demo data (students, academics, allocations, attendance, an exam cycle) | Never real personal data — no real Aadhaar numbers, emails or phone numbers (SECURITY rule); seeds policy settings with values left **unset** where the institution hasn't confirmed them (PRD §8) |
| `migrate.sh` | Thin wrapper: `prisma migrate deploy` against the configured `DATABASE_URL` | Used by deployment (docs/DEPLOYMENT.md); no interactive prompts |

Naming and style follow `.agent/rules/02-coding-standards.md`.
