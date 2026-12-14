# Integration Audit

| Integration | Code location | Configured in this environment | Status |
|---|---|---|---|
| Supabase PostgreSQL | `DATABASE_URL`, `prisma/schema.prisma` | Yes (queries succeed) | COMPLETE |
| Supabase Storage | `backend/src/common/storage.module.ts` | Keys not set → local fallback in use | PARTIALLY INTEGRATED |
| Supabase Auth | not used | — | NOT IMPLEMENTED (own JWT is used) |
| Razorpay orders and verify | `backend/src/fees/fees.module.ts` | Keys not set → dummy mode | PARTIALLY INTEGRATED / SANDBOX ONLY |
| Razorpay webhooks | `fees/razorpay/webhook`, `fees/payments/webhook` | Secret name present in code, value unknown | PARTIALLY INTEGRATED |
| Email | none | — | NOT IMPLEMENTED |
| SMS | none | — | NOT IMPLEMENTED |
| In-app notifications | `backend/src/notifications`, `Notification`, `NotificationDelivery`, `NotificationReadState` | Yes, 27 rows | COMPLETE for in-app only |
| Frontend to backend | `NEXT_PUBLIC_API_URL` → `http://localhost:4000/api/v1` | Yes | COMPLETE |
| CORS | `CORS_ORIGIN` | Yes | COMPLETE |

---

## 1. Razorpay

Code paths found:

- `createRazorpayOrder` — uses `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`. When keys exist it calls `https://api.razorpay.com/v1/orders`; when absent it returns a dummy order with a placeholder key id.
- `POST /fees/razorpay/verify` — recomputes the signature with HMAC SHA-256 of `orderId|paymentId` and marks the fee record paid only when it matches.
- `POST /fees/razorpay/scan` — simulation helper, blocked when live keys are configured.
- `POST /fees/razorpay/refund` — refund path present.
- Two webhook routes, both `@Public()`, each with its own secret env name.

Assessment:

| Question | Answer |
|---|---|
| Is an order created in the backend? | Yes |
| Is the signature verified in the backend? | Yes, in code |
| Can the frontend mark a fee paid by itself? | No evidence of that; fee status changes in the service |
| Was a live payment executed? | No — keys unavailable |
| Duplicate webhook protection | Lookup by order before write; not proven with a repeated event |
| Status | PARTIALLY INTEGRATED, sandbox/demo only |

---

## 2. Supabase Storage

- Bucket name `ashoka-private-docs` (or `SUPABASE_STORAGE_BUCKET`).
- Bucket created private on first use: `createBucket(bucket, { public: false })`.
- Upload path uses `uploadValidatedBase64`, with content type and size checks in the service.
- Read path: signed URL when Supabase is configured, otherwise `/api/v1/files/object?...` streams from `.local-storage/<bucket>`.
- Observed data: `StudentDocumentSubmission` = 0, so no real file was uploaded during the audit.

| Question | Answer |
|---|---|
| Private bucket | Yes |
| Signed URL | Yes (when configured) |
| Local fallback | Yes |
| Owner check on download | Route exists; per-document ownership not proven (no rows) |
| Status | PARTIALLY INTEGRATED |

---

## 3. Email and SMS

No mail or SMS library, provider client or API key variable exists in `backend/src` or `frontend/src`.
`NotificationDelivery` is a database record with a channel field, not an actual delivery.

| Channel | Status |
|---|---|
| Email | NOT IMPLEMENTED |
| SMS | NOT IMPLEMENTED |
| In-app | COMPLETE |
| Push | NOT IMPLEMENTED |

---

## 4. Notifications behaviour

- Created in database rows, targeted by role and faculty id.
- Read state per user in `NotificationReadState`.
- Verified in browser: Faculty notification drawer shows the duty notice with the correct date (2027-01-03).
- Duplicate notices were observed: two identical "Pending Attendance Correction Review" entries. These come from repeated review actions, not from the seed.
- No notification was observed for: registration confirmation, eligibility change, result publication.

---

## 5. External service risks

| Risk | Severity |
|---|---|
| Live payment path unverified | HIGH for go-live |
| File storage falls back to local disk, which will not persist on a container redeploy | MEDIUM |
| No email/SMS means no out-of-app communication | MEDIUM |
| Two webhook endpoints for one event family | MEDIUM |
