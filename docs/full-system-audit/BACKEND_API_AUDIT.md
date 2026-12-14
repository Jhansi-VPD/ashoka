# Backend and API Audit

Framework: NestJS 11. Global prefix `/api/v1`. Global `JwtAuthGuard` and `RolesGuard` are registered in `app.module.ts`. Public routes are marked `@Public()`.

- **497 HTTP route handlers** (auto-extracted, see `API_INVENTORY.csv` in this folder)
- **35 controllers** in **34 files**
- **463 `@Roles(...)` annotations** across 47 files
- Method split: GET 221, POST 207, PATCH 37, DELETE 22, PUT 10

Full endpoint list with method, path, controller and file: `docs/full-system-audit/API_INVENTORY.csv`.

---

## 1. Endpoints per controller

| Controller | Routes | Base path | Module folder |
|---|---:|---|---|
| Examinations | 57 | `/examinations` | `src/examinations` |
| Results | 34 | `/examinations/:id/...`, `/results` | `src/results` |
| Academics | 33 | `/academics` | `src/academics` |
| Curriculum | 31 | `/curriculum` | `src/curriculum` |
| Attendance | 31 | `/attendance`, `/students/me/attendance` | `src/attendance` |
| Fees | 21 | `/fees`, `/student-fees`, `/receipts`, `/fee-structures` | `src/fees` |
| Faculty | 21 | `/faculty` | `src/faculty` |
| ExamPlanning | 21 | `/exam-planning` | `src/examinations` |
| Timetables | 20 | `/timetables` | `src/timetables` |
| Assignments | 20 | `/internal-assessment`, `/assignments` | `src/assignments` |
| Students | 19 | `/students` | `src/students` |
| Requests | 19 | `/requests` | `src/requests` |
| Reports | 17 | `/reports` | `src/reports` |
| Practicals | 16 | `/practicals` | `src/examinations` |
| AcademicCalendar | 15 | `/academic-calendars` | `src/academic-calendar` |
| Assessments | 14 | `/assessments` | `src/assessments` |
| Invigilation | 9 | `/invigilation` | `src/invigilation` |
| ExaminationSessions | 9 | `/examination-sessions` | `src/examinations` |
| Queries | 8 | `/queries` | `src/queries` |
| MalpracticeCases | 8 | `/malpractice-cases` | `src/examinations` |
| Admin | 8 | `/admin` | `src/admin` |
| QuestionPapers | 7 | `/question-papers` | `src/examinations` |
| Auth | 7 | `/auth` | `src/auth` |
| Remuneration | 6 | `/remuneration` | `src/examinations` |
| Photocopies | 6 | `/photocopies` | `src/examinations` |
| Notifications | 6 | `/notifications` | `src/notifications` |
| ExaminerWorkspace | 6 | `/examiner-workspace` | `src/examinations` |
| Evaluation | 6 | `/evaluation` | `src/evaluation` |
| InternalAssessment | 5 | `/internal-assessment` | `src/assignments` |
| GraceMarks | 5 | `/grace-marks` | `src/examinations` |
| ScriptPackets | 4 | `/script-packets` | `src/examinations` |
| PracticalMarks | 4 | `/practical-marks` | `src/examinations` |
| PortalSync | 2 | `/portal` | `src/portal-sync` |
| Health | 1 | `/health` | `src/health` |
| Files | 1 | `/files` | `src/common` |

---

## 2. Authentication and authorization

| Check | Result | Evidence |
|---|---|---|
| Global JWT guard | PASS | `APP_GUARD JwtAuthGuard` |
| Global role guard | PASS | `APP_GUARD RolesGuard` |
| Anonymous data access blocked | PASS | `GET /students` 401, `GET /admin/users` 401 |
| Student blocked from admin routes | PASS | student token `GET /students` 403, `GET /admin/users` 403 |
| Record-level ownership for attendance | PASS | student token on another student's summary 403; own `/students/me/attendance` 200 |
| Public routes | 4 groups | `auth/login`, `auth/refresh`, two `fees` webhook routes, `health` |
| Password hashing | PASS | bcrypt in 6 files |
| Login throttling | FAIL | 0 throttle or helmet matches in `backend/src` |
| DRAFT examinations exposed to student token | WEAK | student token `GET /examinations` returned all 3 exams, 2 of them DRAFT |

Representative role map (annotation counts):

| Annotation | Count |
|---|---:|
| `@Roles(SUPER_ADMIN)` | 107 |
| `@Roles(EXAMINATION, SUPER_ADMIN)` | 63 |
| `@Roles(FACULTY)` | 59 |
| `@Roles(STUDENT)` | 51 |
| `@Roles(EXAMINATION)` | 41 |
| `@Roles(FACULTY, EXAMINATION, SUPER_ADMIN)` | 29 |

---

## 3. API defects and risks

| ID | Finding | Evidence | Severity |
|---|---|---|---|
| API-01 | Student token can list DRAFT examinations | `GET /api/v1/examinations` → 200, 3 exams, 2 DRAFT | LOW |
| API-02 | Frontend calls `GET /master-refs` which is not a backend route (404 in browser) | Admin Overview shows "0 Subjects" | MEDIUM |
| API-03 | Two parallel write paths for portal data: normalized APIs and `/portal/state` snapshot | `portal-sync.module.ts` 2 routes writing `portal_workspace_states` | HIGH |
| API-04 | Two webhook routes for the same event family (`fees/razorpay/webhook`, `fees/payments/webhook`) | `fees.module.ts:714, 854` | MEDIUM |
| API-05 | No pagination convention across list routes; some return arrays, some `{items}` | `students?limit=` works, other routes return plain arrays | MEDIUM |
| API-06 | Error body shape `{error:{code,message}}` is consistent on guarded routes | curl 401/403 responses | PASS |
| API-07 | No rate limit on public payment webhooks | code inspection | MEDIUM |
| API-08 | Remuneration, examiner availability, report history have routes but no frontend consumer | `API_INVENTORY.csv` vs `frontend/src/lib/apiClient.ts` | LOW |

---

## 4. Response and validation conventions

- DTOs use `class-validator` decorators with a global `ValidationPipe`.
- Errors use `HttpException` subclasses, mapped by an `APP_FILTER` exception filter.
- List responses are inconsistent (`items` wrapper in some controllers, bare arrays in others) — this forces per-endpoint handling in `apiClient.ts`.
- File responses go through `/files/object?bucket=...&path=...`, a redirect to a signed URL or a local file stream.

---

## 5. Endpoints that exist but are not connected to any frontend module

- `GET /remuneration/...` claim history routes (only the eligibility and claim create routes are used).
- Examiner availability routes.
- `GET /reports/history` style routes backed by `ReportHistory`.
- `GET /admin/faculty-authorizations` family (`ExamFacultyAuthorization`).
- `/portal/state` GET and PUT — used only by `CmsContext` for Admin and Examination.

---

## 6. Runtime verification performed

Read-only requests only:

| Request | Result |
|---|---|
| `POST /auth/login` (all 5 roles) | 200, access token returned |
| `GET /students` with SUPER_ADMIN token | 200 |
| `GET /students` with STUDENT token | 403 |
| `GET /admin/users` with STUDENT token | 403 |
| `GET /attendance/students/:otherId/summary` with STUDENT token | 403 |
| `GET /students/me/attendance` with STUDENT token | 200 |
| `GET /examinations` with STUDENT token | 200 |
| `GET /students`, `/admin/users` with no token | 401 |
| `GET /health` | 200 |

No write request was sent.
