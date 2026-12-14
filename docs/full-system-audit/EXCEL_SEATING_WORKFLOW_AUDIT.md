# Excel-Driven Seating Arrangement — Requirement Audit

Audit date: 2026-12-14
Mode: read-only. No code and no database record was changed.

Evidence sources: source inspection, 497-route API inventory, Prisma schema, read-only SQL counts, and the Room & Seating screen in the browser.

---

## 1. What exists today (short version)

The system has a working **room-grid seating engine**. A room is a rectangle of rows × columns of seats. The engine fills those seats from confirmed exam registrations, avoids same-subject neighbours, validates before publishing, and shows the result to the Examination Controller and to each student.

The system has **no Excel import**, **no bench model**, and **no block or floor entities**. Rooms carry a free-text `building` and `floor` string.

---

## 2. Requirement status table

| # | Requirement | Status | Evidence |
|---:|---|---|---|
| 1 | Excel upload UI for seating | NOT IMPLEMENTED | No file input in the seating tab (`frontend/src/app/examination/page.tsx` seating block, line ~2925). No xlsx library in either `package.json`. |
| 2 | `.xlsx` parsing | NOT IMPLEMENTED | No `xlsx`, `exceljs` or SheetJS dependency. Grep for `xlsx` finds only CSV/export strings. |
| 3 | Backend upload API | NOT IMPLEMENTED | Route inventory has no seating import route. Upload routes exist only for attendance and marks import. |
| 4 | Row-level Excel validation (sheet name + row) | NOT IMPLEMENTED | No validation service for seats. Attendance import has a row-error model (`AttendanceImportError`); seating has none. |
| 5 | Room infrastructure sheet (block, floor, room, benches, seats per bench) | NOT IMPLEMENTED | `ExamRoom` has `building`, `floor`, `rowsCount`, `columnsCount`, `capacity`. No bench count and no seats-per-bench field. |
| 6 | Room allocation sheet (planned max per room) | NOT IMPLEMENTED | `ExamRoom.capacity` is physical capacity only. No planned-allocation field per session. |
| 7 | Block and floor as separate data | PARTIAL | `ExamRoom.building` (string) and `ExamRoom.floor` (string). No `Block` or `Floor` model, no code table, no relationship check. `ExamCentre` is the only parent. |
| 8 | Bench entity and bench number | NOT IMPLEMENTED | No bench table, no bench number on `SeatingAllocation`. Seat code is a grid code such as `A101-R1C1`. Grep "bench" appears only in `results` as a label. |
| 9 | Seats per bench / multi-seat bench handling | NOT IMPLEMENTED as a model; rule still holds | The adjacency rule works on column neighbours, so any number of side-by-side seats per row is covered, but the bench is not a data concept. |
| 10 | Capacity calculation from infrastructure | COMPLETE | `allocateNonAdjacentSeating` uses `min(capacity, rows × cols)` minus blocked and unavailable seats (`common/domain.util.ts:861`). |
| 11 | Fetch students from the database | PARTIAL | Uses `ExamRegistration` with `status = CONFIRMED` (`examinations.module.ts:1319`, `:1661`). `EligibilityRecord` is not consulted during generation; eligibility is a separate precheck route. |
| 12 | Registered subject per student | COMPLETE | Candidate list built from `registration.subjectIds` matched to `ExamTimetableSlot.subjectId`. |
| 13 | Allocate to rooms and seats | COMPLETE | `allocateNonAdjacentSeating` + `SeatingAllocation.create` in a transaction (`:1423`). |
| 14 | Unique room, seat assignment | COMPLETE | Unique index on `slotId + studentId`; duplicate seat and cross-slot seat checks on manual reassign (`:1459`, `:1519`); migration `20261208093000_fix_seating_allocation_room_unique`. |
| 15 | Prevent duplicate student allocation | COMPLETE per paper | One seat per student per timetable slot. A student legitimately gets one seat per exam paper. |
| 16 | Prevent allocation beyond capacity | COMPLETE | Returns `CAPACITY_SHORTFALL` and throws `ConflictException` when seats are short (`:1372`). Manual reassign rejects seats outside the grid and blocked seats (`:1471-1485`). |
| 17 | Save generated arrangement as draft | COMPLETE | `SeatingPlan.status = 'GENERATED'`, `approved = false` on new allocations. |
| 18 | Display full allocation for review | COMPLETE | Room cards, visual grid, allocation table, summary counts (`page.tsx:2925-3183`). |
| 19 | Same-subject must not be side by side on one bench | COMPLETE | Avoidance in the allocator (`domain.util.ts:924+`), validator `validateHorizontalSeatAdjacency` (`:805`), reassign revalidation (`:1491`), publish block (`:1590`, `:1955`). |
| 20 | Validate all seats on benches with more than two seats | COMPLETE by rule shape | The validator compares every column with column + 1, so a 3 or 4 seat run is checked pairwise. Not proven with a 3-seat bench fixture because no bench model exists. |
| 21 | Revalidate during manual reassignment | COMPLETE | `reassignSeat` rebuilds the same-session list and runs the adjacency validator before saving. |
| 22 | Revalidate during regeneration | COMPLETE | Every generation runs the allocator, and every publish path revalidates. |
| 23 | Identify all conflicts before publishing | COMPLETE | `validateExamSeating` returns `adjacencyConflicts`, `valid`, and counts. |
| 24 | Prevent publishing with conflicts | COMPLETE | Both approve routes throw when invalid: `examinations.module.ts:1590` and `:1955`. |
| 25 | Configurable separation rules | PARTIAL | `InstitutionSetting` key `exams.seatingAdjacencyMode` with `HORIZONTAL` or `CHECKERBOARD_2D` (`settings.util.ts:120`, admin UI in `TechSpecV2Panels.tsx:486`). No per-exam override, no bench-level rule. |
| 26 | Preview uploaded infrastructure | NOT IMPLEMENTED | No upload exists. |
| 27 | Capacity summaries | COMPLETE | Per-room cards, batch-config totals, validate response `totalRoomCapacity`. |
| 28 | Block-wise / floor-wise allocation views | NOT IMPLEMENTED | The allocation table shows a building column only; no grouping by block or floor. |
| 29 | Room-wise and bench-wise views | PARTIAL | Room-wise visual grid exists. Bench-wise view does not exist. |
| 30 | Search by roll number or name | NOT IMPLEMENTED | No search input on the seating screen. |
| 31 | Filter by subject, room, floor, block | PARTIAL | Only slot and room selectors for the visual chart. No subject, floor or block filter. |
| 32 | Manual reassign with validation | COMPLETE | `PATCH /examinations/:id/seating/allocations/:allocationId`. |
| 33 | Regenerate draft | COMPLETE | `POST /examinations/:id/seating/generate` and `.../bulk-generate`. New plan version created, older GENERATED plans archived. |
| 34 | Protect published arrangement | COMPLETE | Generation throws "A published seating plan already exists" (`:1308-1313`); bulk path re-checks inside the transaction (`:2048`). No delete route for allocations exists. |
| 35 | Student sees own seating | COMPLETE | `GET /student/seating/me` filters by `studentId = user.studentId` and `approved = true` (`:2877`). |
| 36 | Student sees exam name, subject, date, session | COMPLETE | Panel shows date, shift, subject (`StudentExamLifecyclePanel.tsx:177-210`). |
| 37 | Student sees block, floor, room, bench, seat | PARTIAL | Room number, building and seat code are shown. No block code, no floor, no bench number. |
| 38 | Student cannot see other students | COMPLETE | Verified: own-record API with a `user.studentId` filter; cross-student seating route not exposed to STUDENT role. |
| 39 | Audit trail for approval | COMPLETE | `AuditLog` row on bulk approval; `SeatingGenerationLog` per generated session. |

Counts: COMPLETE 22, PARTIAL 6, NOT IMPLEMENTED 10, BLOCKED 0, NOT TESTED 0 (each item inspected in code; browser used for the seating screen).

---

## 3. How the current model differs from the required process

| Required | Current |
|---|---|
| Excel workbook with two sheets | Manual room form and API |
| Block → Floor → Room → Bench → Seat hierarchy | Centre → Room → row/column seat grid |
| Benches with N seats | A row is a run of seats; a "bench" has no identity |
| Planned max allocation per room per session | One physical `capacity` per room |
| Row-level import errors with sheet and row | No import |
| Login-free preview of uploaded data | Not available |

---

## 4. Runtime checks made

| Check | Result |
|---|---|
| `GET /examinations/:id/seating/validate` with the Examination token | `allocatedCount: 1`, `confirmedRegistrations: 1`, `adjacencyConflicts: []`, `totalRoomCapacity: 105` |
| Room & Seating screen, draft plan present | Shows the room cards, grid, allocation table, "Run Seating Engine", "Approve & Publish Seating" |
| Student seating API | Returns only the caller's approved rows |
| Published-plan protection | Code path verified; not exercised because no plan is published in this environment |

---

## 5. Gaps that block the required workflow

1. No Excel reader anywhere in the stack. This is the largest gap.
2. No bench and no seats-per-bench data.
3. No block or floor entities, so block-wise and floor-wise views cannot be built.
4. No per-session planned room allocation field.
5. No row-level import validation and no import error log for seating.
6. No search or filter on the seating review screen.
7. Eligibility records are not part of the seating candidate rule.
8. Student seat view lacks block, floor and bench.

---

## 6. What is already strong (do not rebuild)

- The allocator already prevents same-subject side-by-side seats at generation time.
- The validator is used in generation, reassignment and both publish paths.
- Publishing is blocked while conflicts exist.
- Published plans are protected from regeneration and from deletion.
- Versions are recorded with generation logs.
- Student access is limited to the caller's own approved seat.

A bench model can be added as a mapping over the existing row/column grid, so the working allocator does not need a rewrite.
