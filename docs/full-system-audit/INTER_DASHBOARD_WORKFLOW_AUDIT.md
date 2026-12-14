# Inter-Dashboard Workflow Audit

Each workflow was traced from screen to API to table to the downstream screen. Read-only evidence only.

Summary: **3 working, 3 partial, 3 broken, 1 missing.**

---

## W1. Student registration to academic access — PARTIAL

| Stage | Evidence |
|---|---|
| Start | Admin → Student Management |
| API | `POST /api/v1/students` (Students controller), `POST /students/import/validate`, `/students/import/confirm` |
| Tables | `Student`, `StudentProfileHistory`, `AcademicEnrolment`, `StudentSemesterEnrolment`, `StudentSubjectEnrolment`, `StudentImportBatch`, `StudentImportError`, `RollNumberConfig` |
| Validation | duplicate roll number and duplicate email checks exist in service |
| Downstream | Student can log in (verified, 5 student users) and sees profile and academic details |
| Observed | 8 students exist, 9 student users exist (one more user than students) |
| Gap | One student user has no matching student row, or one student has two accounts — the demo has 9 users against 8 students. Not resolved in this audit. |
| Status | PARTIAL |

---

## W2. Academic calendar to examination timetable — PARTIAL

| Stage | Evidence |
|---|---|
| Start | Admin → Academic Calendar & Exams / Examination → Examination Planning |
| API | `POST /academic-calendars`, `GET /academic-calendars/published`, `POST /exam-planning/...` |
| Tables | `AcademicCalendar`, `AcademicCalendarEvent`, `AcademicCalendarApplicability`, `ExaminationTimetableVersion`, `ExaminationTimetableSession`, `ExamTimetableSlot` |
| Handoff | Published timetable version 1 has 4 sessions: CS301 2027-01-03, CS302 2027-01-05, CS304E 2027-01-07, CS303 2027-01-09 |
| Downstream | Faculty duties match these slots (verified in browser and database) |
| Gap | Examination portal opens a different, DRAFT examination than the one carrying the timetable data |
| Status | PARTIAL |

---

## W3. Attendance to examination eligibility — PARTIAL

| Stage | Evidence |
|---|---|
| Start | Faculty → Attendance (submit or lock session) |
| API | `POST /attendance/sessions`, `POST /attendance/sessions/:id/submit`, `POST /attendance/sessions/:id/lock` |
| Tables | `AttendanceSession`, `AttendanceRecord`, `AttendanceCorrection`, `AttendanceShortageAlert`, `AttendanceRule` |
| Handoff | `EligibilityRecord` per exam and student; student reads own summary through `/students/me/attendance` |
| Observed | 48 attendance records; 1 eligibility record set; Examination overview shows 0 eligible because the selected exam is the wrong one |
| Status | PARTIAL |

---

## W4. Fee payment to examination eligibility — COMPLETE (data path) / UNVERIFIED (payment)

| Stage | Evidence |
|---|---|
| Start | Student → Fees & Payments |
| API | `POST /fees/razorpay/order`, `POST /fees/razorpay/verify`, `POST /fees/payments/webhook`, `GET /fees/me` |
| Tables | `StudentFeeRecord`, `PaymentOrder`, `PaymentTransaction`, `Receipt`, `EligibilityRecord` |
| Observed | 1 fee record ₹2,500, 1 receivable transaction, 1 receipt, ₹0 due on Student and Accounts screens |
| Security note | Fee status changes only after signature verification in service code, not from frontend success |
| Gap | Live Razorpay keys absent, so the full money path is unverified |
| Status | COMPLETE for the data path, BLOCKED for live payment |

---

## W5. Examination registration to hall ticket — BROKEN

| Stage | Evidence |
|---|---|
| Start | Student → Examinations (registration) |
| API | `POST /examinations/:id/register` family, `GET /students/me/...`, hall ticket routes in `examinations` |
| Tables | `ExamRegistration` (1 row, CONFIRMED), `HallTicketBatch` (0), `HallTicket` (0) |
| Observed | Student screen shows "Registered 0". Admin and Examination screens also show 0 for the selected exam. |
| Root cause (verified) | The portal selects a DRAFT examination with no registrations instead of the seeded examination `264941d2…` that holds the CONFIRMED registration |
| Downstream | No hall ticket can be generated because no batch exists |
| Status | BROKEN |

---

## W6. Seating arrangement to student dashboard — BROKEN

| Stage | Evidence |
|---|---|
| Start | Examination → Room & Seating |
| API | seating routes under `examinations` and `invigilation`; `SeatingPlan`, `SeatingAllocation`, `SeatingGenerationLog` |
| Tables | 12 seating allocations, 1 registration |
| Observed | 9 allocations have no matching registration. A student can therefore be seated for an exam they never registered for. |
| Downstream | Student seat card reads `GET /students/me/...` seating; because the registration is not visible, the student seat card is not shown for the registered exam |
| Status | BROKEN |

---

## W7. Internal marks to results to student dashboard — BROKEN (last leg)

| Stage | Evidence |
|---|---|
| Start | Faculty → Marks & Examiner Submission |
| API | `POST /examinations/:id/marks`, `POST /examinations/:id/faculty-marks`, `POST /examinations/:id/results/submit|review|verify-and-submit|approve` |
| Tables | `Assessment`, `AssessmentMark`, `InternalAssessmentEntry`, `MarksRecord`, `ResultApproval`, `MarksMemo` |
| Observed | 6 marks rows, 1 PUBLISHED for the logged-in student (74/100), 5 REVIEWED. No `ResultApproval` and no `MarksMemo` row. |
| Downstream | Student → Results tab renders only its heading. No result is shown. |
| Status | BROKEN at publication and display |

---

## W8. Assignment to submission to evaluation — PARTIAL

| Stage | Evidence |
|---|---|
| Start | Faculty → Assessments (create and publish) |
| API | `POST /assignments`, `POST /assignments/:id/submit`, evaluation routes under `assignments`/`evaluation` |
| Tables | 10 assignment models, `AssignmentSubmission`, `AssignmentEvaluation`, histories |
| Observed | Seed rows exist; no browser submission was performed (write action). |
| Status | PARTIAL — code and tables complete, end-to-end not executed |

---

## W9. Document request to certificate — MISSING DATA

| Stage | Evidence |
|---|---|
| Start | Student → Document Submissions / Certificates |
| API | `/requests`, `/certificates`, `/files` |
| Tables | `DocumentRequest`, `StudentDocumentSubmission` (0), `Certificate` (8) |
| Observed | Certificates exist as rows, but no document submissions exist, so the request, review and generate chain cannot be demonstrated. |
| Status | MISSING DATA / NOT IMPLEMENTED end to end |

---

## W10. Supplementary exam to fees to results — PARTIAL

| Stage | Evidence |
|---|---|
| Start | Examination → Supplementary |
| API | exam type `SUPPLEMENTARY`, registration and fee routes, supplementary timetable slots |
| Tables | `Examination` (3 rows, none supplementary in demo), `ExamRegistration`, `StudentFeeRecord` |
| Observed | Code path exists, no supplementary exam record in the demo database |
| Status | PARTIAL / BLOCKED by demo data |

---

## Cross-cutting findings

1. **Wrong default examination.** Examination and Student screens select a `DRAFT` examination created by the planning flow, not the seeded examination that owns the timetable, seats and registration. This single defect explains W5, W6 and part of W3.
2. **Publication gates are strict.** Marks stay invisible until a `ResultApproval` exists. That is correct design, but the demo has no approval, so results appear missing.
3. **Two write paths.** Admin and Examination still write through `/portal/state`, which is a separate table from the normalized tables. Any data written there will not appear in Accounts, Faculty or Student screens.
4. **No notification is triggered on key transitions** such as registration confirmation, eligibility change or result publication, in the paths inspected.
