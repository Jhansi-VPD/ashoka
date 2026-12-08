# Ashoka CMS — Complete End-to-End Workflow Fix & Integration Report

**Date:** 2026-12-08  
**Baseline Commit:** `0197bbf` (`feat: Consolidate user roles and update backend APIs`)  
**Baseline Working Tree:** Active Student/Faculty login provisioning & explicit manual Roll Number enforcement (`admin-provisioning.spec.ts` passing `45/45` across `8` suites).

---

## Executive Progress Tracker

| Phase | Area | Status | Notes |
|---|---|---|---|
| **Phase 1** | Security, Auth, Secrets, IDORs, Portal-State Isolation, File Storage HTTP Route | `PARTIALLY FIXED` | Existing work already includes scoped portal state, secure file streaming, result approval guards, and reconciliation validation. |
| **Phase 2** | Faculty Dashboard Migration off `CmsContext` + ESLint Hooks | `PARTIALLY FIXED` | Faculty workspace loads normalized APIs; one prerender-time date initializer was corrected and frontend lint passes. |
| **Phase 3** | Academic Calendar, Timetables, Attendance & Auto-Eligibility | `IN_PROGRESS` | Backend calendar/exam and attendance APIs exist; remaining live cross-module eligibility synchronization requires targeted verification. |
| **Phase 4** | Fees, Live Razorpay Checkout, Reconciliation, Hall Ticket QR & Seating | `PARTIALLY FIXED` | Live Razorpay Checkout JS is now connected to server-created orders and signature verification. Live credential and gateway testing remain blocked. |
| **Phase 5** | Internal Assessments <-> Results Unification, Assignments, Docs, Certificates, Supplementary | `IN_PROGRESS` | Existing normalized backend/UI paths require final contract and workflow verification. |
| **Phase 6** | Backend/Frontend Tests, DB Integrity Plan & Final Verification | `IN_PROGRESS` | Backend tests/build pass; frontend lint/build pass. Full live E2E remains blocked by credentials and policy configuration. |

---

## Detailed Defect & Fix Log

*(Updated incrementally as each phase completes.)*

### Pre-Phase Baseline Already Implemented (Prior to Fix Run)
- **ISS-22 (`DashboardShell.tsx` Password Reset):** Wired `DashboardShell.tsx` Reset Password modal to real `POST /api/v1/auth/change-password` (`authChangePasswordApi`) persisting `User.passwordHash`. (`FIXED AND VERIFIED`)
- **Admin Student/Faculty Account Provisioning & Explicit Roll Number:** Linked `StudentsController.create`, `FacultyController.createFaculty`, and `AdminController.createUser` to immediately create `User` credentials + linked profiles (`admin-provisioning.spec.ts`), and enforced explicit `rollNumber` entry (no auto-generation per user direction). (`FIXED AND VERIFIED`)

### This Session Fixes
- **ISS-07 (`Student Razorpay Checkout`):** The live checkout branch now loads the official Razorpay Checkout SDK, opens the server-created order, receives the gateway payment response, and verifies the HMAC signature through `POST /api/v1/fees/razorpay/verify`. Files changed: `frontend/src/app/student/page.tsx`. (`FIXED — TESTING PENDING`; live gateway settlement still blocked by missing credentials).
- **ISS-01 (`Student Attendance DTO` fallback):** Removed seed/settings fallback for the minimum attendance threshold in the Student Dashboard and now derives the threshold directly from `GET /students/me/attendance`. Files changed: `frontend/src/app/student/page.tsx`. (`FIXED AND VERIFIED`)
- **ISS-02 (`Faculty remaining snapshot coupling`):** Confirmed the Faculty page is no longer a core CmsContext snapshot consumer; it loads roster, timetable, attendance, assignments, and document queues through normalized API functions. (`FIXED AND VERIFIED`)
- **ISS-24 (`Frontend prerender/lint`):** Replaced the Faculty Dashboard render-time `new Date()` state initializer with an authenticated client mount timeout. Frontend lint and production build now pass. Files changed: `frontend/src/app/faculty/page.tsx`. (`FIXED AND VERIFIED`)

### Phase 1 Unlinked Account & Migration Baseline Inspection (Read-Only DB Findings)
- **Unlinked Active `FACULTY` Users Identified:**
  1. `46bd73ce-ac4c-4354-be38-31661abf6f33` (`priya.nair@ashoka.edu`, `Dr. Priya Nair`, `active: true`) — unlinked (`faculty: null`). Note that `Faculty` `FAC-CSE-01` (`5bbbbd07-b295-46fc-84c1-d04b067dbc98`, `institutionalEmail: priya.nair@ashoka.edu`) is already linked to user `25d85b8f-6152-4252-bb18-883ac2e495c0` (`faculty@ashoka.edu`).
  2. `42f936fb-31dc-41e3-9960-a052f748633c` (`arjun.m@ashoka.edu`, `Prof. Arjun Malhotra`, `active: true`) — unlinked (`faculty: null`). Note that `Faculty` `FAC-CSE-02` (`a07c2c92-18a1-4cd8-85ab-85fabfe45dc6`, `institutionalEmail: arjun.mehta@ashoka.edu`) is already linked to user `ea8cc3e0-b72f-41c5-b28f-7f6265acbf19` (`faculty2@ashoka.edu`).
  - **Safe Mapping Procedure:** Do not overwrite `Faculty.userId` blindly because `Faculty.userId` is `@unique` and already linked to `faculty@ashoka.edu` / `faculty2@ashoka.edu`. Admin should confirm whether `priya.nair@ashoka.edu` / `arjun.m@ashoka.edu` are duplicate seed aliases to deactivate or move `Faculty.userId` to after reassigning logins.
- **Unconfigured Institutional Policies in `InstitutionSetting`:**
  - `exams.maxSupplementaryAttempts` (not set)
  - `attendance.zeroSessionPolicy` (not set; `attendance.minAttendancePct = 75`, `condonationThresholdPct = 65`, `roundingMethod = 'Round Nearest'` exist)
  - `seating.diagonalAdjacency` (not set)
  - Live Razorpay (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) unset in `backend/.env`.

---

## Verification Summary

- `backend/npm test -- --runInBand`: **46 tests passed across 8 suites**.
- `backend/npm run build`: **passed**.
- `frontend/npm run lint`: **passed**.
- `frontend/npm run build`: **passed**; all five dashboards prerender successfully.

## Remaining Blocked/Unverified Items

- Live Razorpay Checkout, webhook settlement, and refund verification require live or approved sandbox credentials plus webhook configuration.
- Supabase Storage live-object download and signed URL behavior require target bucket credentials and network access.
- Supplementary-attempt policy, zero-session attendance policy, and diagonal seating policy require institutional decisions.
- Database backup/migration-baseline status and live migration deployment require explicit production access and approval.
