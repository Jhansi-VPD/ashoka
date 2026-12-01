# Workflow: new endpoint

## 1. Contract first

Add to `docs/API.md` before writing code:

- Method + path (under `/api/v1`), owning module
- Permitted roles (+ any record-ownership rule)
- Request/response shape summary and error cases (401/403/404/422 per conventions)

If the endpoint changes an existing contract instead of adding one, mark it as a breaking change in `CHANGELOG.md`.

## 2. Implement

In the owning module:

1. **Zod schemas** for request body/query/params (reject unknown fields).
2. **Service function** — business logic, transactions across entities, returns typed results or `AppError`.
3. **Route handler** under `src/app/api/v1/...`, in this order:
   - `requireSession()` → 401 if absent
   - RBAC check against the roles declared in the contract → 403
   - Record-ownership/tenant check in the service (e.g. student id from session, never from the client for "my" resources) → 403/404
   - Validate input → 422 on failure
   - Call service; map `AppError` → error envelope
   - Audit write (same transaction) if the operation is on the PRD §6 audit list
4. UI wiring (if any) uses the same zod schema.

Special cases:

- **Results/marks endpoints**: EXAMINATION role only for writes; students get read-only released memos (PRD §2.4). Never add student-modifiable result paths.
- **Payment endpoints**: initiation is STUDENT on their own dues; webhook route is signature-verified + idempotent, and is the one unauthenticated-by-session route (authenticated by gateway signature).

## 3. Tests

- Integration test: happy path, 401, 403 (each unauthorized role), ownership violation, validation failure.
- Unit tests for any policy/decision logic inside the service.
- Audit assertion where applicable.

## 4. Done

- [ ] `docs/API.md` entry added/updated
- [ ] RBAC matrix tested
- [ ] CHANGELOG entry (if user-visible or breaking)
- [ ] Lint/typecheck/tests green
