# ADR-0003: Database — PostgreSQL 16 with Prisma

| | |
|---|---|
| **Number** | 0003 |
| **Title** | PostgreSQL 16 + Prisma ORM as the sole datastore |
| **Status** | Accepted |
| **Date** | 2026-11-30 |
| **Deciders** | Development team |

## Context

The system's data is deeply relational (PRD §7): students ↔ classes/batches ↔ subjects ↔ enrolments ↔ attendance ↔ exams ↔ results ↔ fees, plus audit trails and state machines (§6). Integrity rules are explicit (docs/DATA_MODEL.md): unique seating per session, hall tickets gated by eligibility, immutable payments, append-only audit. Institutional policies (thresholds, windows, schemes) are configurable per §8. One institution, moderate volume (thousands of students), strong consistency requirements.

## Options considered

1. **PostgreSQL 16 (chosen)** — full ACID; constraints express the integrity rules directly (unique/partial indexes for seat uniqueness, FKs for enrolment-linked attendance); JSONB for configurable policy payloads with validation; mature backup/PITR story (PRD §6); row-level auditing is straightforward.
2. **MySQL 8** — capable, but weaker JSON validation and fewer constraint expressive powers for the seating/exclusion rules; no decisive advantage.
3. **MongoDB** — document model fights the multi-entity transactional workflows (result publication + memo + circular + notification atomically); not suitable.
4. **Prisma (chosen)** vs raw SQL/query builders — typed schema as code, migrations as first-class artifacts (`.agent/workflows/new-migration.md`), no string-built SQL (security rule 04). Trade-off: some advanced queries drop to `$queryRaw` — allowed read-only, reviewed.

## Decision

PostgreSQL 16 as the only datastore, accessed exclusively through Prisma. Migrations are forward-only artifacts; the schema in `prisma/schema.prisma` mirrors `docs/DATA_MODEL.md` and both update together.

Specifics:

- Money: integer paise, never floats.
- Timestamps: `timestamptz`, UTC storage, display conversion via institution timezone setting.
- Policy configuration: `InstitutionSetting` rows (key + JSONB value) validated by zod on read/write (PRD §8) — no policy values in code.
- Encrypted columns (Aadhaar): ciphertext stored in normal columns, encrypted/decrypted in the service layer with `FIELD_ENCRYPTION_KEY` (ADR-0004); never in logs.
- Seating uniqueness: unique index `(timetable_slot_id, seat_number)` + exclusion of double-booking via application-level clash check at generation (§3.3).

## Consequences

- Integrity lives in the schema where possible — bugs can't bypass it.
- Migrations are a reviewed artifact; the migration workflow is mandatory.
- JSONB settings keep §8 policy changes operational (config change, not code change) — with zod guarding shape.
- Revisit trigger: reporting workloads outgrowing OLTP (then: read replica first, warehouse later).
