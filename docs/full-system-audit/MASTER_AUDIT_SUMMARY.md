# Ashoka CMS — Master Audit Summary

Audit date: 2026-12-14
Audit type: read-only, evidence-based, full system
Mode: AUDIT ONLY — no source code and no database record was changed

---

## 1. Project architecture (as discovered, not as assumed)

| Layer | Technology | Version | Evidence |
|---|---|---|---|
| Frontend | Next.js App Router, React, TypeScript | next 16.4.6, react 19.3.0, ts ^5 | `frontend/package.json` |
| Backend | NestJS, TypeScript | @nestjs/core ^11.0.0 | `backend/package.json` |
| ORM | Prisma Client | 6.19.3 installed (@prisma/client ^6.5.0) | `npx prisma --version` |
| Database | PostgreSQL (Supabase) | — | `DATABASE_URL`, `SUPABASE_*` env keys |
| Auth | Own JWT + refresh tokens (bcrypt hashing), not Supabase Auth | — | `backend/src/auth/*`, `RefreshToken` model |
| File storage | Supabase Storage bucket, local disk fallback | — | `backend/src/common/storage.module.ts` |
| Payments | Razorpay (live API call when keys exist, dummy mode otherwise) | — | `backend/src/fees/fees.module.ts` |
| Email / SMS | Not implemented | — | no nodemailer / sendgrid / twilio / MSG91 import found |

### Frontend structure

- 6 pages only, all under `frontend/src/app`: `page.tsx` (login), `admin`, `examination`, `accounts`, `faculty`, `student`.
- No `frontend/src/app/api` routes (0 `route.ts` files). All data comes from the NestJS backend.
- Each role dashboard is one large client component with a sidebar and an in-page tab state. Example sizes: `admin/page.tsx`, `examination/page.tsx` (28 tabs).
- Shared state: `frontend/src/context/CmsContext.tsx` (2,548 lines) plus a legacy snapshot API `/portal/state`.
- API layer: `frontend/src/lib/apiClient.ts` (4,344 lines, 353 exported `*Api` functions).
- Demo data: `frontend/src/data/seed.ts` (1,331 lines) still loaded as a fallback by `CmsContext`.
- Component folders: `components/admin` (3), `components/calendar` (5), `components/certificates` (1), `components/exam` (6), `components/faculty` (27), `components/layout` (1), `components/ui` (3).

### Backend structure

- 25 module folders under `backend/src`, 13 dedicated `*.controller.ts` files, 34 files that declare HTTP routes, **495 route handler decorators**.
- Global prefix `api/v1`, global `JwtAuthGuard` + `RolesGuard` (`app.module.ts:63-64`), 463 `@Roles(...)` annotations across 47 files.
- CORS enabled with `CORS_ORIGIN`.
- DTO validation with `class-validator` / `ValidationPipe`.
- No rate limiting, no `helmet`, no request throttling found (0 matches).
- Field encryption helper exists: `backend/src/common/crypto.util.ts` (`FIELD_ENCRYPTION_KEY`).

### Database structure

- **159 Prisma models**, **40 enums**, **21 migrations** (`prisma migrate status`: "Database schema is up to date!").
- **160 physical tables** in `public` = 159 models + `_prisma_migrations`. Model/table count matches one to one.
- **Mixed table naming**: 82 tables PascalCase (`Student`, `MarksRecord`), 76 tables snake_case (`exam_registrations`, `invigilation_duties`), 77 `@@map` directives. This is consistent with Prisma but inconsistent as a database convention.
- Current demo data volume (read-only counts): User 17 (SUPER_ADMIN 1, EXAMINATION 1, ACCOUNTS 1, FACULTY 5, STUDENT 9), Student 8, Faculty 7, Examination 3, ExamRegistration 1, MarksRecord 6, StudentFeeRecord 1, PaymentTransaction 1, AttendanceRecord 48, Notification 27, Certificate 8, StudentDocumentSubmission 0, InvigilationDuty 4, SeatingAllocation 12, HallTicketBatch 0, AuditLog 298.

### Roles actually present

`UserRole` enum has exactly 5 values: `SUPER_ADMIN`, `EXAMINATION`, `ACCOUNTS`, `FACULTY`, `STUDENT`. No legacy role enum values exist.

---

## 2. Totals

| Item | Count |
|---|---:|
| Dashboards | 5 (+ 1 login page) |
| Top-level dashboard modules (sidebar tabs) | 79 |
| Extra faculty/exam sub-panels (second level) | 21 |
| Frontend routes (pages) | 6 |
| Backend modules | 25 |
| Backend route handlers | 495 |
| Frontend API service functions | 353 |
| Prisma models | 159 |
| Database tables | 160 |
| Prisma enums | 40 |
| Migrations applied | 21 |
| Backend spec files (Jest) | 25 |
| Frontend automated test files | 1 (`frontend/tests/cms-selfcheck.mjs`) |

Per dashboard modules: Admin 15, Examination 28, Accounts 10, Faculty 10 (with 21 sub-panels), Student 16.

---

## 3. Overall implementation status

The application is **not fully implemented and not production ready**. It is a large, real, database-backed prototype.

- Real and verified: authentication, role guards, student read of own attendance, admin student/faculty/academic data, accounts overview with server-verified payments, faculty invigilation duties, marks entry tables, exam timetable slots and published timetable version.
- Broken cross-layer where data exists in the database but the screen shows zero: Examination portal registrations (0 shown, 1 row in database), Student portal "My Exam Applications" (0 shown, 1 confirmed registration in database).
- Missing at database level for the demo: `HallTicketBatch` 0, `StudentDocumentSubmission` 0 → hall tickets and document submissions have no data and no verified end-to-end flow.

---

## 4. Critical issues (summary)

1. **Exam portal shows the wrong active examination.** The banner reads "Regular Draft" for exam `CSE Semester 3 — Semester-End Examination Period` (status `DRAFT`), while the exam that holds the only registration, timetable and seats (`B.Tech CSE Semester 3 End-Sem Exam (Dec 2026)`, status `ELIGIBILITY_EVALUATED`) is not selected. Result: Registrations 0, Eligibility 0 percent on screen.
2. **Student portal hides its own confirmed registration.** `ExamRegistration APP-2026-6341` exists with status `CONFIRMED` for roll `24CSE001`, but Student → Examinations shows "Registered 0".
3. **Student results are invisible** although one `PUBLISHED` MarksRecord exists for the logged-in student; the Results tab renders only its heading.
4. **Seating has 12 allocations against 1 registration** (all batch students seated regardless of registration).
5. **Split-brain data path.** Admin (`261` `state.` references) and Examination (`126`) still read the legacy `CmsContext` snapshot with `/portal/state`, while Accounts (0), Faculty (0) and Student (0) use the normalized API. Two sources of truth in one app.
6. **Duplicate/inconsistent table naming** (PascalCase + snake_case) and legacy snapshot table `portal_workspace_states`.
7. **No rate limiting** on the public login endpoint; no helmet headers.

---

## 5. Security issues (summary)

| Finding | Severity | Evidence |
|---|---|---|
| No throttling on `POST /api/v1/auth/login` | MEDIUM | 0 throttle/helmet matches in `backend/src` |
| `GET /examinations` returns DRAFT examinations to a STUDENT token | LOW/MEDIUM | curl: student token → 200 with all 3 exams, including 2 DRAFT |
| Anonymous access is blocked on data routes | PASS | anon `/students` 401, `/admin/users` 401 |
| Role separation works at controller level | PASS | student token `/students` 403, `/admin/users` 403 |
| Record-level ownership works for attendance | PASS | student token `/attendance/students/<other id>/summary` 403; own `/students/me/attendance` 200 |
| Passwords hashed with bcrypt | PASS | 6 files use bcrypt |
| Razorpay webhook has a shared secret path | PARTIAL | `fees/razorpay/webhook`, `fees/payments/webhook` use `RAZORPAY_WEBHOOK_SECRET` / `PAYMENT_GATEWAY_WEBHOOK_SECRET`; live keys not configured in this environment, so not verified end to end |

No secret value is reproduced in this report.

---

## 6. Integration issues (summary)

- Razorpay: order creation, signature verification, scan simulation, refund, two webhook routes exist. In this environment keys are absent, so the code runs the documented dummy path. **Status: PARTIALLY INTEGRATED / SANDBOX ONLY. Not verified with real money.**
- Supabase Storage: bucket `ashoka-private-docs`, private bucket creation, signed URLs, local disk fallback. **Status: PARTIALLY INTEGRATED (fallback in use when keys are absent).**
- Email / SMS: no provider code at all. **Status: NOT IMPLEMENTED.** Notifications are in-app rows only (`Notification`, `NotificationDelivery`, `NotificationReadState`).
- Supabase Auth: not used; own JWT is used.

---

## 7. Missing features (top level)

- Certificate templates and generation UI exist (`components/certificates`, 8 Certificate rows) but the request → review → certificate workflow has no populated document request data (`StudentDocumentSubmission` 0).
- Hall ticket generation is not applied: `HallTicketBatch` 0, so no student can view a real hall ticket.
- Student document upload flow has no data and is unverified.
- Email and SMS delivery.
- Rate limiting, security headers, structured production logging.

---

## 8. Scorecard

| Area | Total items | Complete | Partial | Broken | Missing | Blocked / untested |
|---|---:|---:|---:|---:|---:|---:|
| Super Admin | 15 | 6 | 5 | 1 | 3 | 0 |
| Examination | 28 | 9 | 9 | 4 | 5 | 1 |
| Accounts | 10 | 4 | 3 | 1 | 2 | 0 |
| Faculty | 10 (+21 sub) | 4 | 2 | 1 | 3 | 0 |
| Student | 16 | 4 | 6 | 3 | 3 | 0 |
| Frontend | 6 pages, 46 components | 3 | 1 | 2 | 0 | 0 |
| Backend APIs | 495 handlers | — | — | — | — | — |
| Database | 159 models | 159 mapped | 1 mixed naming | 0 | 0 | 0 |
| Cross-dashboard workflows | 10 | 3 | 3 | 3 | 1 | 0 |
| Security | 12 checks | 7 | 3 | 0 | 2 | 0 |
| External integrations | 4 | 0 | 2 | 0 | 1 | 1 |
| Testing and quality | 4 checks | 1 | 2 | 1 | 1 | 0 |

Counts are from the inventories in the companion files. "Backend APIs" is marked only by coverage, not by row totals, because not every one of the 495 handlers can be executed safely in an audit.

Status legend is defined in section 15 of the audit request and repeated in `DASHBOARD_MODULE_INVENTORY.md`.

---

## 9. Answers to the required questions

| Question | Answer |
|---|---|
| Is the entire portal fully implemented? | No. Real modules exist, but several workflows break between database and screen. |
| Which dashboard is most complete? | Accounts (server-verified fee data, 0 legacy state reads). |
| Which dashboard has the most implementation gaps? | Examination (28 modules, 4 broken, 5 missing, wrong default exam). |
| Modules only frontend UI? | Certificate request review, bulk hall ticket generation, several student panels that read demo seed data. |
| Modules with APIs but no frontend link? | Examiner remuneration claim history, examiner availability, report history, exam faculty authorisation, shift configuration. |
| APIs broken or unused? | Not proven broken; unused/legacy: `/portal/state` snapshot path, `master-refs` (frontend logs show a 404 on `GET /master-refs`). |
| Are all database relationships correct? | Schema level yes (159 models map 1:1 to 159 tables, migrations in sync). Business level no: seats exist for students without registration. |
| Are all dashboards on the same authoritative data? | No. Admin and Examination still read the `CmsContext` snapshot. |
| Are the ten major workflows fully functional? | No. 3 work, 3 partial, 3 broken, 1 missing — detail in `INTER_DASHBOARD_WORKFLOW_AUDIT.md`. |
| Are there security vulnerabilities? | No critical exposure found. Medium: no login throttling. Low: students can list DRAFT exams. |
| What must be fixed before production? | Wrong default exam, student registration and result visibility, seating vs registration consistency, removing the snapshot path, login throttling, unpopulated hall ticket and document flows. |
| What should be fixed first? | Data correctness: default exam selection and the two student visibility defects. |

---

## 10. Added audit — Excel-driven seating (2026-12-14)

A separate requirement audit of the Excel-driven seating workflow is in `EXCEL_SEATING_WORKFLOW_AUDIT.md`.

Result: 22 requirements COMPLETE, 6 PARTIAL, 10 NOT IMPLEMENTED. The seating engine, adjacency rule, publish guard, versioning and student privacy all work. The Excel import, bench model and block/floor entities do not exist.

New defects DEF-26 to DEF-34 were added to `COMPLETE_DEFECT_REGISTER.md` and Stage 9b was added to `RECOMMENDED_FIX_ROADMAP.md`. Defect total is now 34 (10 HIGH, 13 MEDIUM, 11 LOW).

## 11. Limitations of this audit

- Only safe, non-destructive checks were run. No record was created, updated or deleted, and the seed was not run again.
- Browser verification covered: login for Admin, Examination, Accounts, Faculty, Student; Admin Overview/Student Management/User & Role Mgmt; Examination Overview/Planning/Timetable Management/Configuration/Registrations/Room & Seating; Accounts Overview; Faculty duties; Student Overview/Examinations/Fees/Results. The other tabs were inspected in code only.
- Payment gateway, email and SMS were inspected in code. Live credentials were not available, so no live payment, email or SMS was executed.
- Not every one of the 495 backend routes was executed. Authorization was probed with representative read-only requests.
- Test suites were not executed, because the Jest specs include database-writing paths. Only static checks were run (frontend `tsc`, frontend `eslint`).
