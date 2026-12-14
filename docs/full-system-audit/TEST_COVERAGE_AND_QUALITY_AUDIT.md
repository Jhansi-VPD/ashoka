# Test Coverage and Code Quality Audit

## 1. Existing automated tests

Backend: 25 Jest spec files in `backend/src`.

| Area | Spec files |
|---|---|
| Academic calendar | `academic-calendar.spec.ts`, `calendar-exam-workflow.spec.ts` |
| Admin provisioning | `admin-provisioning.spec.ts` |
| Common domain | `common/domain.spec.ts` |
| Examinations (core) | `stages-2-to-6-workflow.spec.ts`, `tech-spec-v2-workflow.spec.ts`, `phase2-batch1.spec.ts`, `p0-stabilization.spec.ts`, `p1-02-marks-ia-sync.spec.ts`, `p1-05-transactions-attendance.spec.ts` |
| Sessions | `p4-01-sessions.spec.ts`, `p4-02-completion-lifecycle.spec.ts` |
| Malpractice | `p4-03-malpractice-cases.spec.ts`, `p4-03-malpractice-db.spec.ts` |
| Question papers | `p5-01-question-papers.spec.ts`, `examiner-question-papers.spec.ts` |
| Practicals | `p5-02-practicals.spec.ts`, `practical-marks.spec.ts` |
| Photocopies | `p5-03-photocopies.spec.ts` |
| Grace marks | `p5-04-grace-marks.spec.ts` |
| Remuneration | `p5-05-remuneration.spec.ts` |
| Script packets | `script-packets.spec.ts` |
| Examiner workspace | `examiner-workspace.spec.ts` |
| Portal sync | `portal-sync.spec.ts` |
| Security and storage | `security-storage-workflow.spec.ts` |

Frontend: 1 file, `frontend/tests/cms-selfcheck.mjs` (a scripted self-check, not a runner-based test suite).

Missing test areas:

- No test for the five dashboards as a whole.
- No test for default examination selection (the defect found in W5/W6 would have been caught).
- No test for student-side visibility of registration or results.
- No end-to-end (Playwright/Cypress) tests.
- No test for payment webhook duplicate handling.
- No test for file ownership on download.

Test execution: **not run in this audit.** The Jest specs include database-writing paths (`p4-03-malpractice-db.spec.ts` is DB gated by `P4_03_DB_TEST`), so running them was out of scope for an audit-only task.

## 2. Static quality checks

| Check | Command | Result |
|---|---|---|
| Frontend type check | `npx tsc --noEmit -p tsconfig.json` | **PASS** (exit 0) |
| Frontend lint | `npx eslint src` | **FAIL** — 49 problems: 25 errors, 24 warnings |
| Backend compile | `npm run start:dev` (nest build) | PASS after `npx prisma generate`; before that, 60+ `relationLoadStrategy` type errors from a stale generated client |
| Backend build artifact | `backend/dist` | missing at start of audit; produced by the dev run |
| Prisma schema vs DB | `npx prisma migrate status` | PASS — up to date |

Lint error families: `react-hooks/set-state-in-effect` (dominant), `@typescript-eslint/no-unused-vars` warnings in `components/faculty/*` (`RoomSeatingDetails`, `FacultySettings`, `AcademicAnalytics`, `AssessmentManagement`, `ExaminationEvaluation`, `InvigilationDuties`, `MarksEntryGradebook`, `Re-run` files, `ReportsDownloads`, `RevaluationRequests`, `StudentQueries`, `SubjectSyllabusTab`).

## 3. Runtime errors observed in the browser

| Page | Observation |
|---|---|
| Admin Overview | `GET /master-refs` returns 404; the "Subjects" card therefore shows 0 |
| Admin login | First submit click does nothing in 2 of 5 attempts |
| Examination Overview | Shows 0 registrations while 1 exists |
| Student Examinations | Shows 0 applications while 1 exists |
| Student Results | Renders heading only |
| Faculty duties | Badge says "Upcoming Duties 1" while 3 duties list |

No JavaScript console exception was observed that broke a page render during the tests.

## 4. Performance observations

- Admin and Examination first load make many parallel requests because they hydrate the whole `CmsContext` snapshot. A `void hydrateFromBackend(...)` background load was added earlier; the dashboard shell now paints before data arrives.
- Earlier measurements in this project recorded 30–120 s first load before that change. After the change, the Admin shell painted in under 2 s in this audit and data filled in over the next few seconds. No formal timing benchmark was recorded.
- Statistic cards now show skeletons instead of zeros while loading (5 dashboards).
- No N+1 query audit was performed at SQL level for all 497 routes. One known risk: list routes that include deep relations (`relationLoadStrategy: 'join'`) can be heavy.

## 5. Quality issues

| ID | Issue | Severity |
|---|---|---|
| QA-01 | 25 lint errors block a clean `npm run lint` | MEDIUM |
| QA-02 | No frontend integration or E2E test | HIGH |
| QA-03 | No test for the exam selection defect | HIGH |
| QA-04 | Backend needs a manual `prisma generate` after clone before it compiles | MEDIUM |
| QA-05 | 2,548-line context file and 4,344-line API client are hard to maintain | LOW |
| QA-06 | Duplicate notification rows accumulate on repeated actions | LOW |
| QA-07 | No error boundary in the frontend | LOW |
