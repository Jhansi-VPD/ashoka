# Recommended Fix Roadmap

Not implemented here. This is the order I recommend, with the dependency that makes each step possible.

---

## Stage 1 — Data security and unauthorized access

| Step | Defect | Why first |
|---|---|---|
| 1.1 | SEC-01 / DEF-10 add throttling on login and webhooks | Stops brute force before go-live |
| 1.2 | SEC-03 / SEC-04 add helmet and Next middleware | Cheap, no behaviour change |
| 1.3 | SEC-05 audit routes without `@Roles` and add explicit roles | Removes reliance on guard defaults |
| 1.4 | DEF-11 filter DRAFT exams for students | Stops data leak |

Dependency: none. All steps are additive.

## Stage 2 — Data integrity and database relationships

| Step | Defect | Why |
|---|---|---|
| 2.1 | DEF-04 seat only registered candidates | Wrong seats break exam day |
| 2.2 | DB-06 consolidate the 3 examination rows into one active demo exam | Removes the root cause of DEF-01 and DEF-02 |
| 2.3 | DEF-07 generate a hall ticket batch for the active exam | Unlocks the exam-day flow |
| 2.4 | DEF-08 create one student document submission and verify storage and ownership | Unlocks certificate chain |
| 2.5 | DEF-20 confirm the 9-user / 8-student mismatch | Prevents orphan accounts |

Dependency: 2.2 must come before 2.3 and before Stage 4 fixes.

## Stage 3 — Authentication and role permissions

| Step | Defect |
|---|---|
| 3.1 | DEF-09 keep one webhook route |
| 3.2 | DEF-19 add `prisma generate` to `postinstall` / build |
| 3.3 | DEF-15 pick one table naming convention for future tables |

Dependency: 3.3 has no code dependency; it is a policy decision.

## Stage 4 — Core student and academic management

| Step | Defect |
|---|---|
| 4.1 | DEF-01 correct default exam selection, add a unit test |
| 4.2 | DEF-02 verify the student registration appears |
| 4.3 | DEF-03 show published results or an explicit empty state |
| 4.4 | DEF-06 replace `master-refs` |

Dependency: 4.1 first; 4.2 and 4.3 follow it.

## Stage 5 — Faculty integration

| Step | Defect |
|---|---|
| 5.1 | DEF-14 fix the duties badge |
| 5.2 | Move teaching timetable, subjects and attendance roster off `CmsContext` |

## Stage 6 — Attendance and eligibility

| Step | Defect |
|---|---|
| 6.1 | Finish the attendance to eligibility handoff with a test |
| 6.2 | Verify correction approval updates the shortage alert |

## Stage 7 — Accounts and payment integration

| Step | Defect |
|---|---|
| 7.1 | Configure Razorpay test keys and run one sandbox payment |
| 7.2 | Prove duplicate webhook handling |
| 7.3 | DEF-24 clear stale reconciliation notices |
| 7.4 | DEF-25 correct fee form defaults |

Dependency: 7.1 needs merchant credentials (blocked today).

## Stage 8 — Examination and timetable

| Step | Defect |
|---|---|
| 8.1 | Verify timetable version publish and slot linking |
| 8.2 | Verify shift configuration UI |

## Stage 9 — Hall tickets and seating

| Step | Defect |
|---|---|
| 9.1 | Re-run seating from registrations (after 2.1) |
| 9.2 | Verify student seat card |
| 9.3 | Verify QR verification route |

Dependency: Stage 2 step 2.1.

### Stage 9b — Excel-driven infrastructure and bench seating (new requirement)

| Step | Defect | Note |
|---|---|---|
| 9b.1 | DEF-28 add Block and Floor entities under the exam centre | Needed before any grouping view |
| 9b.2 | DEF-27 add bench and seats-per-bench, mapped onto the existing row/column grid | Keeps the working allocator |
| 9b.3 | DEF-29 add planned capacity per room per session | Enables the overflow check |
| 9b.4 | DEF-26 / DEF-34 build the `.xlsx` import: upload, parse, validate with sheet and row errors, preview, then commit | Largest single piece |
| 9b.5 | DEF-30 exclude eligibility-blocked students from seating | Data correctness |
| 9b.6 | DEF-31 add search and filters to the review screen | Daily use |
| 9b.7 | DEF-33 add block-wise and floor-wise views | Review requirement |
| 9b.8 | DEF-32 show block, floor and bench on the student seat card | Last, because it needs 9b.1 and 9b.2 |

Dependency: 9b.4 needs 9b.1 to 9b.3. The existing adjacency rule, publish guard and versioning stay as they are and must not be rewritten.

## Stage 10 — Marks and results

| Step | Defect |
|---|---|
| 10.1 | Run marks submit, review, verify and approve in the demo, then check the student screen |
| 10.2 | Verify marks memo generation |

Dependency: 4.3.

## Stage 11 — Assignments and documents

| Step | Defect |
|---|---|
| 11.1 | Submit one assignment and evaluate it |
| 11.2 | Verify file upload ownership checks |

## Stage 12 — Certificates and supplementary

| Step | Defect |
|---|---|
| 12.1 | Run the certificate request to issue chain |
| 12.2 | Create a supplementary examination and verify the student path |

Dependency: Stage 2 step 2.4.

## Stage 13 — Notifications and external integrations

| Step | Defect |
|---|---|
| 13.1 | Add email provider and delivery retry (DEF-17) |
| 13.2 | Add SMS if the institution needs it |
| 13.3 | Add notifications for registration, eligibility and result events |

## Stage 14 — Performance, UI and code quality

| Step | Defect |
|---|---|
| 14.1 | Remove the `CmsContext` snapshot path (DEF-05) |
| 14.2 | Fix 25 lint errors (DEF-18) |
| 14.3 | Add `error.tsx` (DEF-23) |
| 14.4 | Enable tab deep links (DEF-22) |
| 14.5 | Fix the double-click login (DEF-13) |
| 14.6 | Add indexes where the query plan needs them |

Dependency: 14.1 depends on all remaining `state.` reads being migrated (Stage 5 step 5.2 and Stage 8).

## Stage 15 — Testing and production readiness

| Step | Defect |
|---|---|
| 15.1 | Add E2E tests for the ten workflows |
| 15.2 | Add a CI pipeline: typecheck, lint, jest, build, migration check |
| 15.3 | Make the storage fallback fail fast in production (DEF-16) |

---

## Shortest path to a usable demo

1. DEF-01 (right exam) → fixes DEF-02 and half of DEF-06.
2. DEF-04 (seat only registered students).
3. DEF-07 (one hall ticket batch).
4. DEF-03 (result empty state and publication rule).

Four fixes make the examination and student journey coherent.
