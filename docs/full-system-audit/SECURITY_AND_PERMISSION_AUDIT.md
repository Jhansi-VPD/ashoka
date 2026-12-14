# Security and Permission Audit

Scope: authentication, authorization, record-level access, data exposure, file access, secrets handling.
No destructive test was run. No secret value is written in this report.

## 1. Authentication

| Item | Implementation | Result |
|---|---|---|
| Login | `POST /api/v1/auth/login`, email + password | 200 for all 5 demo roles |
| Password storage | bcrypt hashes (`bcrypt` used in 6 files) | PASS |
| Tokens | JWT access token + `RefreshToken` rows | PASS |
| Refresh | `POST /auth/refresh` | Present |
| Logout | `POST /auth/logout`, refresh token invalidation | Present |
| Public routes | `auth/login`, `auth/refresh`, 2 fee webhooks, `health` | By design |
| Cookie / origin | CORS limited by `CORS_ORIGIN` | Present |
| Brute-force protection | none found | FAIL (MEDIUM) |
| Spirit of least privilege on login | no account lockout, no captcha | FAIL (LOW) |

## 2. Role permissions (backend)

- `JwtAuthGuard` and `RolesGuard` are global (`app.module.ts`).
- 463 `@Roles(...)` annotations across 47 files.
- Sparse use of `@Roles` was checked: any controller that omits it still falls back to "authenticated user only", because `RolesGuard` allows the request when no role metadata is present. That is a risk to review controller by controller. Sample: `academics`, `attendance`, `curriculum`, `timetables`, `examinations`, `fees`, `students` do declare roles on the routes that were inspected.

Verified behaviour (read-only requests):

| Request | Token | Result |
|---|---|---|
| `GET /api/v1/students` | none | 401 |
| `GET /api/v1/admin/users` | none | 401 |
| `GET /api/v1/students` | STUDENT | 403 |
| `GET /api/v1/admin/users` | STUDENT | 403 |
| `GET /api/v1/attendance/students/<other student>/summary` | STUDENT | 403 |
| `GET /api/v1/students/me/attendance` | STUDENT | 200 (own data) |
| `GET /api/v1/examinations` | STUDENT | 200 (all exams, 2 of them DRAFT) |

## 3. Record-level access control

| Resource | Rule found | Result |
|---|---|---|
| Attendance summary | `/students/me/...` for own data; `/attendance/students/:id/...` restricted to staff | PASS |
| Fees | `/fees/me` for own fees; staff routes separately guarded | PASS by code inspection |
| Marks and results | Student reads own rows only through student-scoped routes | PASS by code inspection |
| Documents | Owner check in `requests`/`files` service | Code inspection only, no data |
| Portal snapshot | `/portal/state` returns the caller's own workspace state | PASS by design |

## 4. Frontend protection

- Protection is client-side only: each dashboard checks the stored role and redirects.
- No `middleware.ts`, so a page renders before the redirect. Data is still safe because every API call is guarded, but the HTML shell is served to any visitor.
- Hiding a button is never the only protection found; the API checks the role independently.

## 5. Sensitive data exposure

| Item | Finding | Severity |
|---|---|---|
| DRAFT exams visible to students | `GET /examinations` returns all statuses | LOW |
| Student list endpoint | returns roll number, email, batch to staff only | PASS |
| Error messages | generic `{error:{code,message}}`; no stack trace returned | PASS |
| Secrets in repo | no key value found in tracked source; env-based only | PASS |
| Field encryption | helper `crypto.util.ts` with `FIELD_ENCRYPTION_KEY` | Present, usage scope not proven |
| Audit log | 306 rows in `AuditLog` | PASS (presence) |

## 6. File and storage access

- Files are served through `GET /api/v1/files/object?bucket=...&path=...`.
- Bucket is private (`createBucket(bucket, { public: false })`).
- Storage returns signed URLs (`createSignedUrl`) when Supabase is configured; otherwise a local disk fallback at `.local-storage/<bucket>`.
- Risk: the file route must re-check ownership. The route exists in `common/storage.module.ts`; record-level ownership for each document type was not proven end to end because there are no document rows.

## 7. Payment security

- Order creation: `POST /fees/razorpay/order`.
- Verification: `POST /fees/razorpay/verify` recomputes the HMAC SHA-256 signature from the order, payment and secret before marking a fee paid.
- Webhooks: `POST /fees/razorpay/webhook` and `POST /fees/payments/webhook`, both public with their own secret check.
- Duplicate webhook handling: payment records are looked up by order before update; idempotency was not exercised.
- Live keys absent in this environment → all payment tests were code inspection only.

## 8. Security findings

| ID | Finding | Severity | Recommended fix |
|---|---|---|---|
| SEC-01 | No rate limit on login and webhook routes | MEDIUM | Add a throttler guard and a per-IP limit |
| SEC-02 | `GET /examinations` exposes DRAFT exams to students | LOW | Filter by status for the STUDENT role |
| SEC-03 | No security headers (helmet absent) | LOW | Add helmet |
| SEC-04 | No Next.js middleware, page shell served before role redirect | LOW | Add middleware or server-side check |
| SEC-05 | Routes without `@Roles` rely on the guard default | MEDIUM | Audit each controller and add explicit roles |
| SEC-06 | Two public webhook routes for the same event family | MEDIUM | Keep one, verify signature on both if both are needed |

No CRITICAL security defect was confirmed in this audit.
