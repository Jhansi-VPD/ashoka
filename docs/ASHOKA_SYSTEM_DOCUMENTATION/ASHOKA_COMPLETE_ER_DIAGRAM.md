# Ashoka CMS - Complete ER Diagram (Mermaid Source)

## Academic Configuration Domain
```mermaid
erDiagram
  AcademicYear ||--o{ Batch : has
  Course ||--o{ Branch : has
  Branch ||--o{ Batch : has
  Semester ||--o{ Batch : has
  Department ||--o{ Faculty : has
  Branch ||--o{ Subject : offers
  Subject }o--o{ Faculty : "FacultySubjectExpertise"
```

## Timetable Domain
```mermaid
erDiagram
  TimetablePeriod ||--o{ ClassTimetableEntry : used_by
  ClassTimetableVersion ||--o{ ClassTimetableEntry : contains
  ClassTimetableVersion }o--|| Batch : for
  ClassTimetableVersion }o--|| AcademicYear : for
  ClassTimetableEntry }o--|| Subject : schedules
  ClassTimetableEntry }o--|| Faculty : taught_by
  TimetableChangeRequest }o--|| ClassTimetableEntry : targets
```

## Examination Domain
```mermaid
erDiagram
  Examination ||--o{ ExaminationSubject : has
  Examination }o--|| AcademicCalendar : planned_for
  ExaminationTimetableVersion ||--o{ ExaminationTimetableSession : contains
  ExaminationTimetableSession }o--|| Subject : for
  ExamRegistration }o--|| Student : registers
  ExamRegistration }o--|| Examination : for
  SeatingPlan ||--o{ SeatingAllocation : has
  SeatingAllocation }o--|| Student : seats
  HallTicket }o--|| Student : issued_to
  HallTicket }o--|| Examination : for
```

## Attendance Domain
```mermaid
erDiagram
  AttendanceSession ||--o{ AttendanceRecord : has
  AttendanceRecord }o--|| Student : for
  AttendanceRecord }o--|| AttendanceStatusType : status
  AttendanceCorrection }o--|| AttendanceRecord : corrects
  AttendanceApprovalHistory }o--|| AttendanceSession : tracks
  AttendanceSession }o--|| Subject : for
  AttendanceSession }o--|| Faculty : conducted_by
```

## Fees and Payments Domain
```mermaid
erDiagram
  FeeStructure ||--o{ StudentFeeRecord : generates
  StudentFeeRecord }o--|| Student : for
  PaymentOrder ||--o{ PaymentTransaction : has
  PaymentTransaction }o--|| StudentFeeRecord : pays
  Receipt }o--|| PaymentTransaction : for
  FeeExtensionRequest }o--|| StudentFeeRecord : requests
```

## Assignments and Assessments Domain
```mermaid
erDiagram
  Assignment ||--o{ AssignmentRecipient : targets
  Assignment ||--o{ AssignmentSubmission : receives
  AssignmentSubmission ||--o{ AssignmentSubmissionFile : has
  AssignmentSubmission ||--o{ AssignmentEvaluation : evaluated_by
  InternalAssessmentComponent ||--o{ InternalAssessmentEntry : has
  InternalAssessmentEntry }o--|| Student : for
  InternalAssessmentResult }o--|| Student : result_for
```

Note: The full schema has 160 models. See backend/prisma/schema.prisma for complete definitions.
```