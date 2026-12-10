-- P1-05: Unique seating plan version per exam, single pending ResultApproval per exam,
-- and composite query indexes on InvigilationDuty and MarksRecord
CREATE UNIQUE INDEX IF NOT EXISTS "SeatingPlan_examId_version_key"
  ON "SeatingPlan"("examId", "version");

CREATE UNIQUE INDEX IF NOT EXISTS "ResultApproval_examId_pending_key"
  ON "ResultApproval"("examId")
  WHERE "status" = 'PENDING';

CREATE INDEX IF NOT EXISTS "invigilation_duties_examId_facultyId_date_idx"
  ON "invigilation_duties"("examId", "facultyId", "date");

CREATE INDEX IF NOT EXISTS "idx_marksrecord_student_subject_status"
  ON "MarksRecord"("studentId", "subjectId", "status");
