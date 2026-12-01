# Coding standards

## TypeScript

- `strict: true`. No `any` (use `unknown` + narrowing), no non-null assertions on data from external sources.
- Validate every external input (HTTP body/query/params, webhook payloads, imported files) with a zod schema at the boundary. Types are inferred from schemas — never hand-duplicated.
- Errors: typed `AppError` with a stable `code` and HTTP mapping. Route handlers convert `AppError` to the error envelope (see `docs/API.md` → Conventions). Never leak stack traces or SQL to clients.
- No default exports except Next.js pages/layouts/route handlers (framework requirement).

## Naming & files

- Files: `kebab-case.ts`. React components: `PascalCase`. Constants: `SCREAMING_SNAKE_CASE`. DB columns: `snake_case` (Prisma mapping).
- One concern per file; services are named after the operation (`mark-attendance.ts`, `generate-hall-tickets.ts`).

## Comments

- Only for non-obvious *why*: hidden constraints, PRD policy notes (cite the §), workarounds. Never narrate *what*. If removing a comment wouldn't confuse a reader, delete it.

## Module boundaries

- Import other modules only via their `index.ts` public API.
- Prefer accepting dependencies (repos/services) as function parameters — keeps engines pure and testable.

## Database access

- All access via Prisma — no raw SQL string building, no dynamic query concatenation.
- Writes that span entities (e.g. approval → enrolment update → audit record) run in a single transaction.
- Money is stored in integer paise; never floats.
- Dates/times: store UTC `timestamptz`; convert for display with the institution's timezone setting.

## State machines

- Request workflows (elective change, condonation) and results (entered → validated → approved → published) are explicit state machines. Transitions are the only permitted mutation path; each transition validates the current state and the actor's role, and writes an audit record where PRD §6 requires it.

## UI

- Tailwind utilities; no inline style objects for static styling.
- Every role's dashboard renders only what that role may use — but server-side authorization is the real gate (see `.agent/rules/04-security.md`).
- Forms validate with the same zod schemas used by the API.
