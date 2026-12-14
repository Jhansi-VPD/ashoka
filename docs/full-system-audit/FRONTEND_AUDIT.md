# Frontend Audit

Scope: `frontend/` — Next.js 16.4.6, React 19.3.0, TypeScript.

## 1. Routes and layouts

| Route | File | Role | Layout |
|---|---|---|---|
| `/` | `src/app/page.tsx` | public | login form |
| `/admin` | `src/app/admin/page.tsx` | SUPER_ADMIN | `DashboardShell` + sidebar (15 tabs) |
| `/examination` | `src/app/examination/page.tsx` | EXAMINATION | `DashboardShell` + sidebar (28 tabs) |
| `/accounts` | `src/app/accounts/page.tsx` | ACCOUNTS | `DashboardShell` + sidebar (10 tabs) |
| `/faculty` | `src/app/faculty/page.tsx` | FACULTY | `DashboardShell` + sidebar (10 tabs, 21 sub-panels) |
| `/student` | `src/app/student/page.tsx` | STUDENT | `DashboardShell` + sidebar (16 tabs) |

- No frontend API routes (`app/api/**/route.ts` = 0). All data crosses to `http://localhost:4000/api/v1`.
- No deep links for tabs: `useSearchParams` is not used in the app pages, so a tab cannot be bookmarked. Faculty did respond to `?tab=duties` in one navigation, but the page does not read the parameter in code, so this is not a supported feature.
- Route protection is client-side. `DashboardShell` / each page checks the session role and redirects. There is no Next.js middleware file.

## 2. Components

| Folder | Files | Notes |
|---|---:|---|
| `components/ui` | 3 | `SharedUI.tsx` holds `StatCard` (with `loading` skeleton), `DashboardSkeleton`, `TabPanelFallback`, tables, dialogs |
| `components/layout` | 1 | `DashboardShell.tsx` — sidebar, header, notification drawer |
| `components/faculty` | 27 | examiner workspace, marks, invigilation, remuneration, practicals, malpractice, queries, analytics |
| `components/exam` | 6 | hall tickets, results, seating helpers |
| `components/calendar` | 5 | academic calendar views |
| `components/admin` | 3 | admin-side panels |
| `components/certificates` | 1 | certificate template |

## 3. Forms and validation

- Forms are hand-built with React state; no form library.
- Field checks are inline (`required`, numeric range, date order) and repeat backend DTO rules.
- Verified in browser: login form validation (empty field), admin student filters, faculty duty action buttons present, accounts date filters.
- Not verified: every form in every tab was not submitted. Writes were avoided because this is an audit.

## 4. Buttons and actions

- Buttons are wired to API functions (353 `*Api` exports in `src/lib/apiClient.ts`).
- Real actions observed: login, tab navigation, notification drawer, filters.
- Actions deliberately not executed: create/update/delete/approve/publish, payment, upload. These would change records.

## 5. State management

| Source | Users | Note |
|---|---|---|
| `CmsContext` (`src/context/CmsContext.tsx`, 2,548 lines) | Admin (261 `state.` reads), Examination (126) | Legacy snapshot, hydrated from `/portal/state` and seeded by `src/data/seed.ts` |
| `apiClient` (`src/lib/apiClient.ts`, 4,344 lines, 353 functions) | Accounts, Faculty, Student, and parts of Admin/Examination | Normalized backend APIs |

This is the split-brain finding: two sources of truth in one UI.

Counts measured per page: `state.` reads — admin 261, examination 126, accounts 0, faculty 0, student 0. `updateState` — 0 in all five pages.

## 6. API connection

- Base URL from `NEXT_PUBLIC_API_URL`.
- Auth token kept in memory and used as `Authorization: Bearer`.
- Demo login can be forced with `NEXT_PUBLIC_ENABLE_DEMO_LOGIN`.

## 7. Loading, empty and error states

- `StatCard` now renders an `animate-pulse` skeleton when `loading` is true (`aria-busy="true"`).
- `DashboardSkeleton` renders a full-page skeleton for Faculty and Student first paint.
- Verified in browser: 4 skeleton cards on Admin and Examination, 1 full-page skeleton for Student and Faculty, then real values appear.
- Empty states exist as text lines ("No dues pending", "0 official receipt(s)").
- Error states are toast messages; no React error boundary file was found.

## 8. UI defects found

| ID | Defect | Evidence | Severity |
|---|---|---|---|
| FE-01 | First click on "Sign In to Dashboard" does not submit | 2 of 5 logins needed a second click | LOW |
| FE-02 | Examination tab content can lag the clicked tab label by one frame | Reading `main` right after "User & Role Mgmt" returned the System Settings panel | LOW |
| FE-03 | Admin Overview shows "0 Subjects" although 11 departments exist | `GET /master-refs` returns 404 in browser network log | MEDIUM |
| FE-04 | Faculty duty badge shows "Upcoming Duties 1" while 3 duties list | `/faculty?tab=duties` text | LOW |
| FE-05 | Tabs cannot be deep linked | no `useSearchParams` usage | LOW |
| FE-06 | Student Examinations and Results panels render empty while data exists | browser text + database rows | HIGH |
| FE-07 | Exam Overview and Registrations show 0 while 1 registration exists | browser text + database row | HIGH |

## 9. Responsive layout

- `DashboardShell` has a mobile menu button ("Open menu") and a collapsible sidebar.
- Not verified on small screens: viewport emulation was not run in this audit.
- Status: NOT TESTED for mobile.

## 10. Build and static quality

| Check | Result |
|---|---|
| `npx tsc --noEmit -p tsconfig.json` | PASS (exit 0) |
| `npx eslint src` | FAIL — 49 problems: 25 errors, 24 warnings (mostly `react-hooks/set-state-in-effect` and unused variables) |
| `npm run build` | Not run in this audit (dev server used) |
