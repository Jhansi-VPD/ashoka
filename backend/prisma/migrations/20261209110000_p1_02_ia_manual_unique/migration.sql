-- P1-02: Enforce uniqueness for manual InternalAssessmentEntry records where sourceAssignmentId IS NULL
CREATE UNIQUE INDEX IF NOT EXISTS "InternalAssessmentEntry_componentId_studentId_manual_key"
  ON "InternalAssessmentEntry"("componentId", "studentId")
  WHERE "sourceAssignmentId" IS NULL;
