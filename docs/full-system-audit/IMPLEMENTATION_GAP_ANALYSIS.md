# Implementation Gap Analysis

This file lists what is missing or half-built, separate from the defect register (which lists things that exist but fail).

## 1. Missing features

| # | Feature | Evidence | Impact |
|---:|---|---|---|
| 1 | Email notifications | no provider code | No out-of-app alerts |
| 2 | SMS notifications | no provider code | No SMS alerts |
| 3 | Hall ticket issuance in the demo | `HallTicketBatch` 0 | Exam day cannot run |
| 4 | Student document submissions | `StudentDocumentSubmission` 0 | Certificate chain cannot start |
| 5 | Supplementary examination flow with real data | no supplementary examination row | Backlog path untested |
| 6 | Live payment verification | keys absent | Money path unproven |
| 7 | Rate limiting and security headers | 0 matches | Brute-force risk |
| 8 | Frontend E2E tests | none | Regressions reach production |
| 9 | Route-level error boundary | none | White screen on a render error |
| 10 | Server-side route guard (middleware) | none | Page shell served before redirect |

## 2. Partially implemented features

| # | Feature | What works | What is missing |
|---:|---|---|---|
| 1 | Document and certificate lifecycle | 8 certificate rows, template component | request, review, generation, revocation, download history |
| 2 | Examiner remuneration | eligibility, claim create, history models | claim approval and payout evidence |
| 3 | Practicals and labs | models, 16 routes, panels | populated data and verified end-to-end run |
| 4 | Malpractice / UFM | models, evidence, history, specs | populated demo data |
| 5 | Question papers | versions, history, 7 routes | frontend verification |
| 6 | Revaluation | 1 request row | approval, recount, memo |
| 7 | Supplementary | type and routes | data and student visibility |
| 8 | Assignment submissions | models and routes | browser-verified submission and evaluation |
| 9 | Reports | 17 routes, history model | no report history consumer in the UI |
| 10 | Portal sync | works | should be removed in favour of normalized APIs |

## 3. Disconnected modules

| Module | Status |
|---|---|
| `ExaminerAvailability` | DATABASE ONLY |
| `FacultySubjectExpertise` | DATABASE ONLY |
| `ReportHistory` | BACKEND ONLY |
| `ExamFacultyAuthorization` routes | BACKEND ONLY |
| `ExaminationShiftConfiguration` | PARTIAL — routes exist, frontend path unclear |
| `/portal/state` | LEGACY, used by Admin and Examination only |

## 4. Missing APIs

| Frontend call | Backend route | Result |
|---|---|---|
| `GET /master-refs` | absent | 404 in browser (DEF-06) |

No other missing route was found by comparing the 353 frontend API functions with the 497-route inventory; the mismatch above is the confirmed one.

## 5. Missing database relationships and data rules

| Rule | State |
|---|---|
| Seating must follow registration | Not enforced (DEF-04) |
| Result must be approved before student visibility | Enforced by design, but no empty-state message |
| Certificate must follow an approved request | Not enforced; 8 certificates exist with 0 requests |
| Hall ticket requires a hall ticket batch | Enforced by data model, batch never created |

## 6. Incorrect business logic

1. Default exam selection prefers a DRAFT exam (DEF-01).
2. Seating generation uses the batch, not the registration list (DEF-04).
3. Student result panel hides all rows silently when approval is absent (DEF-03).

## 7. Incomplete workflows

See `INTER_DASHBOARD_WORKFLOW_AUDIT.md`: 3 working, 3 partial, 3 broken, 1 missing.

## 8. Legacy implementations

| Item | Note |
|---|---|
| `frontend/src/context/CmsContext.tsx` | 2,548 lines, snapshot state, still read by Admin and Examination |
| `frontend/src/data/seed.ts` | 1,331 lines of demo data used as a fallback |
| `/portal/state` (2 routes) | second write path |
| `docss/` folder and `STUDENT_DASHBOARD_AUDIT_REPORT.md` in the repo root | stray audit artefacts, not application code |

## 9. Duplicate functionality

| Area | Duplication |
|---|---|
| Payments | `fees/razorpay/webhook` and `fees/payments/webhook` |
| Seating UIs | `components/faculty/RoomSeatingDetails.tsx`, `BulkSeatingArrangement.tsx`, plus the Examination seating tab |
| Examiner panels | `ExaminationEvaluation.tsx`, `MarksEntryGradebook.tsx`, `ExaminerWorkspacePanel.tsx` overlap |
| Results | `BulkResultsProcessing.tsx` in faculty and the Examination results tab use different endpoints |
| Remuneration | `FacultyRemuneration.tsx` and `RemunerationPanel.tsx` |
