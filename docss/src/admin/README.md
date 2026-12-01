# Module: admin

## Owns

- The governance plane (PRD §2.3, §6):
  - System users and their role assignments; roles and permissions (higher-level controls restricted to SUPER_ADMIN).
  - **Institution settings** — the single store for all configurable policy values (PRD §8): attendance thresholds/rounding/leave rules, elective change window & transition rule, scheduling constraints, marks/grading scheme, fee applicability, notification channels, gateway selection. Zod-validated on read/write; changes audited.
  - Audit-log query (Super Admin) over the append-only trail written by all modules.
  - System-health/system-wide monitoring endpoints (Super Admin).

## Does NOT own

- Domain operations (attendance marking, approvals, results, payments) — admin configures and oversees; it does not execute domain workflows.

## Public API (index.ts)

User/role/permission management, settings read/write (validated), audit-log query, health endpoints.

## PRD references

§2.3 (Admin + Super Admin), §6 (audit), §8 (all configurable items), §9.1.

## Open questions

Which settings are College Admin-visible vs Super Admin-only (PRD gives Super Admin "additional system-wide configuration" — the split of specific keys is an institutional decision).
