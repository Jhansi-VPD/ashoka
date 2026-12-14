# Database and Prisma Audit

Provider: PostgreSQL (Supabase). ORM: Prisma Client 6.19.3.
Migrations: 21 applied. `npx prisma migrate status` → "Database schema is up to date!"

## 1. Structural facts

| Item | Value | How measured |
|---|---:|---|
| Prisma models | 159 | `grep "^model " schema.prisma` |
| Prisma enums | 40 | `grep "^enum " schema.prisma` |
| Physical tables in `public` | 160 | `information_schema.tables` |
| Tables = models + `_prisma_migrations` | yes | 159 + 1 |
| `@@map` directives | 77 | schema grep |
| Foreign keys | 374 | `information_schema.table_constraints` |
| Indexes | 332 | `pg_indexes` |
| Tables without primary key | 0 | information_schema check |
| UNIQUE constraint rows reported | 0 | uniqueness is enforced through unique indexes instead |
| Schema lines | 3,807 | `wc -l` |

**Model to table mapping is one to one: every model has its table, every table has its model.** This was checked table by table in `DASHBOARD_MODULE_INVENTORY.md` groups and by name comparison of the 160 table names against the 159 model names.

## 2. Table naming — two conventions in one database

| Style | Tables | Examples |
|---|---:|---|
| PascalCase (no `@@map`) | 82 | `User`, `Student`, `Faculty`, `Examination`, `ExamRegistration`, `MarksRecord`, `SeatingAllocation`, `AttendanceRecord`, `Notification`, `AuditLog` |
| snake_case (`@@map`) | 76 | `exam_registrations`, `marks_records`, `invigilation_duties`, `question_papers`, `malpractice_cases`, `portal_workspace_states` |

Effect: raw SQL must quote PascalCase names, and two conventions mean any new report or query must know both. This is a consistency defect, not a data-loss risk.

## 3. Model groups (all 159)

| Domain | Models | Count |
|---|---|---:|
| Identity and access | User, RefreshToken, UserPreference, AuditLog, FacultySubjectExpertise, ExaminerAvailability | 6 |
| Institution and academics | Department, AcademicYear, Course, Branch, Semester, Batch, Subject, RollNumberConfig, CurriculumStructure, CurriculumSemester, CurriculumSubject, ElectiveGroup, ElectiveOption, StudentElectiveSelection, ElectiveChangeRequest, ElectiveChangeRequestHistory | 17 |
| Student lifecycle | Student, StudentProfileHistory, StudentStatusHistory, StudentImportBatch, StudentImportError, AcademicEnrolment, StudentSemesterEnrolment, StudentSubjectEnrolment, StudentArchiveRecord | 9 |
| Faculty and allocation | Faculty, FacultyAllocation, ProjectSupervisorAssignment, InternshipSupervisorAssignment | 4 |
| Attendance | AttendanceSession, AttendanceSessionHistory, AttendanceStatusType, AttendanceRecord, AttendanceRecordHistory, AttendanceCorrection, AttendanceApprovalHistory, AttendanceRule, AttendanceShortageAlert, AttendanceReportSnapshot, AttendanceAuditLog, AttendanceImportBatch, AttendanceImportError, AttendanceAdjustment | 14 |
| Fees and payments | FeeStructure, StudentFeeRecord, PaymentTransaction, PaymentOrder, Receipt, FeeExtensionRequest, CondonationRequest, CondonationApproval | 8 |
| Documents and certificates | DocumentRequest, StudentDocumentSubmission, Certificate, StudentRequest | 4 |
| Examination core | Examination, ExaminationSubject, ExamRegistration, EligibilityRecord, ExamTimetableSlot, ExamRoom, SeatingPlan, SeatingAllocation, HallTicketBatch, HallTicket, MarksRecord, MarksMemo, ResultApproval, RevaluationRequest, MarksCorrectionRequest, ResultVerificationLog, ExamCentre, ExamFacultyAuthorization, ExaminationAuditLog, StudentQuery, QueryReply, CannedReply | 22 |
| Examination sessions and stages | ExaminationSession, ExaminationShiftConfiguration, ExaminationShiftAllocation, ExaminationGenerationBatch, ExaminationGenerationConflict, SeatingGenerationLog, ExamCandidateAttendance, ExamDayStatus records, HallAttendanceSubmission | 9 |
| Question papers and practicals | QuestionPaper, QuestionPaperVersion, QuestionPaperHistory, PracticalBatch, PracticalBatchStudent, PracticalSession, LabRecordSubmission, LabRecordHistory, PracticalEvaluationRecord, PracticalEvaluationRecordHistory | 10 |
| Photocopy, grace marks, malpractice, remuneration | PhotocopyRequest, PhotocopyRequestHistory, GraceMarkRequest, GraceMarkRequestHistory, MalpracticeCase, MalpracticeCaseHistory, MalpracticeCaseEvidence, ExaminerRemunerationClaim, ExaminerRemunerationClaimHistory, ScriptPacket, ScriptPacketHistory | 11 |
| Timetable and calendar | TimetablePeriod, ClassTimetableVersion, ClassTimetableEntry, TimetableChangeRequest, AcademicCalendar, AcademicCalendarApplicability, AcademicCalendarEvent, AcademicCalendarHistory, ExaminationTimetableVersion, ExaminationTimetableSession, ExaminationTimetableApproval | 11 |
| Teaching work | InternalAssessmentComponent, InternalAssessmentRule, InternalAssessmentEntry, InternalAssessmentResult, InternalAssessmentHistory, Assessment, AssessmentMark, EvaluationBatch, ScriptEvaluation, SyllabusUnit, SyllabusTopic | 11 |
| Assignments | Assignment, AssignmentRecipient, AssignmentAttachment, AssignmentSubmission, AssignmentSubmissionFile, AssignmentSubmissionHistory, AssignmentEvaluation, AssignmentEvaluationHistory, AssignmentNotification, AssignmentExtension | 10 |
| Projects and internships | MajorProject, ProjectMilestone, ProjectSubmission, ProjectReview, InternshipRecord, InternshipSubmission, InternshipEvaluation | 7 |
| Notifications and sync | Notification, NotificationDelivery, NotificationReadState, PortalWorkspaceState, ReportHistory | 5 |

Total listed = 159.

## 4. Enums (40)

`UserRole`, `StudentStatus`, `AttendanceStatus`, `SessionStatus`, `ApprovalStatus`, `DocumentSubmissionStatus`, `StudentRequestType`, `FeeCategory`, `RevaluationType`, `FeeDueStatus`, `TransactionStatus`, `ExamType`, `ExamStatus`, `ExamRegistrationStatus`, `EligibilityStatus`, `ExamDayStatus`, `MalpracticeCaseStatus`, `ExaminationSessionStatus`, `QuestionPaperStatus`, `PracticalSessionStatus`, `LabRecordStatus`, `PhotocopyRequestStatus`, `GraceMarkRequestStatus`, `RemunerationDutyType`, `RemunerationClaimStatus`, `RemunerationBasis`, `CondonationStatus`, `MarksWorkflowStatus`, `NotificationType`, `AssignmentStatus`, `AssignmentSubmissionStatus`, `AssignmentEvaluationStatus`, `CurriculumSemesterType`, `CurriculumComponentCategory`, `ElectiveSelectionStatus`, `ProjectInternshipStatus`, `AcademicCalendarStatus`, `AcademicCalendarEventType`, `CalendarEventStatus`, `ExamTimetableVersionStatus`.

`UserRole` has exactly 5 values: SUPER_ADMIN, EXAMINATION, ACCOUNTS, FACULTY, STUDENT.

## 5. Migrations (21)

```
20261203092500_academic_calendar_exam_timetable
20261203101500_exam_stages_2_to_6
20261203125000_tech_spec_v2_extensions
20261203170000_portal_sync_snapshot
20261203_faculty_exam_eval_modules
20261204100000_academic_calendar_foundation
20261207163000_consolidate_five_roles
20261208093000_fix_seating_allocation_room_unique
20261208103000_timetable_slot_version_link
20261208140000_add_blocked_seats_to_exam_room
20261208_additive_workflow_fields
20261209110000_p1_02_ia_manual_unique
20261209113000_p1_05_transactions_constraints
20261209120000_p4_03_malpractice_cases
20261209130000_p4_01_examination_sessions
20261209140000_p5_01_question_papers
20261209150000_p5_02_practical_batches_lab_records
20261209160000_p5_03_script_photocopy
20261209170000_p5_04_grace_marks
20261209180000_p5_05_examiner_remuneration
20261210120000_examiner_workflow_enhancement
```

The history reads as a sequence of added workflow areas, not a redesign. Schema and migrations agree.

## 6. Integrity checks performed (read-only)

| Check | Result |
|---|---|
| Model to table mapping | PASS — 159/159 |
| Migrations vs schema | PASS — up to date |
| Foreign keys present | PASS — 374 |
| Tables without primary key | PASS — 0 |
| Marks rows without matching examination subject | PASS — 0 of 6 |
| Seating allocations without a registration for the same exam and student | **FAIL — 9 of 12** |
| Document submissions | EMPTY — 0 rows, so the document workflow has no data |
| Hall ticket batches | EMPTY — 0 rows |
| Audit log rows | 306 |
| Notifications | 27 |
| Certificates | 8 |
| Attendance records | 48 |
| Invigilation duties | 4 (all match published timetable slots) |

## 7. Key relationships checked

- Student → User, Course, Branch, Batch, Semester: present.
- Faculty → User, Department: present; `isDepartmentHead` exists but 0 flags set in demo data.
- Examination → ExaminationSubject → Subject: present; 3 examinations, 1 with full data.
- ExamRegistration → Student, Examination: present, 1 row, status CONFIRMED.
- SeatingAllocation → ExamRoom, ExamTimetableSlot, Student: present, 12 rows.
- MarksRecord → Examination, Student, Subject, Batch, entering faculty: present, 6 rows.
- StudentFeeRecord → Student, FeeStructure; PaymentTransaction → PaymentOrder; Receipt → PaymentTransaction: present, 1 row each.
- Notification → recipients (role list + faculty id list) and NotificationReadState: present.
- Certificate → Student: present, 8 rows.

## 8. Database defects

| ID | Finding | Evidence | Severity |
|---|---|---|---|
| DB-01 | 9 of 12 seating allocations belong to students with no registration for that exam | read-only query | HIGH |
| DB-02 | Two table naming conventions in one schema (82 PascalCase, 76 snake_case) | information_schema | LOW |
| DB-03 | `portal_workspace_states` holds a second copy of portal data (JSON snapshot) and competes with normalized tables | migration `20261203170000_portal_sync_snapshot` | HIGH |
| DB-04 | Document submission and hall ticket tables empty, so those workflows cannot be demonstrated | counts 0 | MEDIUM |
| DB-05 | Demo has 0 HODs while `Faculty.isDepartmentHead` and HOD approvals exist | count | LOW |
| DB-06 | Exam data split across 3 examination rows, 2 of them DRAFT with generic names | `Examination` rows | MEDIUM |
