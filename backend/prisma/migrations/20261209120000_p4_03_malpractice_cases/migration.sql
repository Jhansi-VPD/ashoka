-- P4-03: Malpractice / UFM case management
-- Registration of a case never alters marks; decisions are recorded here and
-- applied to results only through the existing controlled marks workflows.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MalpracticeCaseStatus') THEN
    CREATE TYPE "MalpracticeCaseStatus" AS ENUM (
      'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'INVESTIGATION', 'DECISION_PENDING', 'CLOSED'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "malpractice_cases" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "caseReference" TEXT NOT NULL,
  "examId" UUID NOT NULL,
  "studentId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "slotId" UUID,
  "roomId" UUID,
  "registrationId" UUID,
  "candidateAttendanceId" UUID,
  "seatNumber" TEXT,
  "sessionLabel" TEXT,
  "caseCategory" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "incidentDate" TEXT,
  "status" "MalpracticeCaseStatus" NOT NULL DEFAULT 'DRAFT',
  "reportedById" TEXT,
  "reportedByName" TEXT NOT NULL,
  "reportedByRole" TEXT,
  "assignedToId" TEXT,
  "assignedToName" TEXT,
  "assignedAt" TIMESTAMPTZ(6),
  "reviewedById" TEXT,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMPTZ(6),
  "studentResponse" TEXT,
  "studentResponseAt" TIMESTAMPTZ(6),
  "recommendation" TEXT,
  "recommendationById" TEXT,
  "recommendationByName" TEXT,
  "recommendationAt" TIMESTAMPTZ(6),
  "findings" TEXT,
  "decision" TEXT,
  "penaltyOutcome" TEXT,
  "decisionRemarks" TEXT,
  "decisionById" TEXT,
  "decisionByName" TEXT,
  "decisionDate" TIMESTAMPTZ(6),
  "closedAt" TIMESTAMPTZ(6),
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "malpractice_cases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "malpractice_cases_caseReference_key"
  ON "malpractice_cases"("caseReference");
CREATE INDEX IF NOT EXISTS "malpractice_cases_examId_status_idx"
  ON "malpractice_cases"("examId", "status");
CREATE INDEX IF NOT EXISTS "malpractice_cases_studentId_status_idx"
  ON "malpractice_cases"("studentId", "status");
CREATE INDEX IF NOT EXISTS "malpractice_cases_examId_studentId_subjectId_idx"
  ON "malpractice_cases"("examId", "studentId", "subjectId");

-- At most one OPEN case per (examination, student, subject, slot). COALESCE makes
-- the nullable slotId behave as a concrete key so slot-less duplicates are also
-- prevented under concurrent inserts (application check alone races). SQL-only
-- partial expression index: not representable in Prisma schema, enforced by DB.
CREATE UNIQUE INDEX IF NOT EXISTS "malpractice_cases_open_unique_idx"
  ON "malpractice_cases"("examId", "studentId", "subjectId", COALESCE("slotId", '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE "status" <> 'CLOSED';

CREATE TABLE IF NOT EXISTS "malpractice_case_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "caseId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" "MalpracticeCaseStatus",
  "toStatus" "MalpracticeCaseStatus",
  "actorId" TEXT,
  "actorName" TEXT NOT NULL,
  "actorRole" TEXT,
  "notes" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "malpractice_case_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "malpractice_case_history_caseId_createdAt_idx"
  ON "malpractice_case_history"("caseId", "createdAt");

CREATE TABLE IF NOT EXISTS "malpractice_case_evidence" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "caseId" UUID NOT NULL,
  "fileName" TEXT NOT NULL,
  "storageUri" TEXT NOT NULL,
  "contentType" TEXT,
  "byteLength" INTEGER,
  "uploadedById" TEXT,
  "uploadedByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "malpractice_case_evidence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "malpractice_case_evidence_caseId_createdAt_idx"
  ON "malpractice_case_evidence"("caseId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'malpractice_cases_examId_fkey') THEN
    ALTER TABLE "malpractice_cases" ADD CONSTRAINT "malpractice_cases_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'malpractice_cases_studentId_fkey') THEN
    ALTER TABLE "malpractice_cases" ADD CONSTRAINT "malpractice_cases_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'malpractice_cases_subjectId_fkey') THEN
    ALTER TABLE "malpractice_cases" ADD CONSTRAINT "malpractice_cases_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'malpractice_cases_slotId_fkey') THEN
    ALTER TABLE "malpractice_cases" ADD CONSTRAINT "malpractice_cases_slotId_fkey"
      FOREIGN KEY ("slotId") REFERENCES "ExamTimetableSlot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'malpractice_cases_roomId_fkey') THEN
    ALTER TABLE "malpractice_cases" ADD CONSTRAINT "malpractice_cases_roomId_fkey"
      FOREIGN KEY ("roomId") REFERENCES "ExamRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'malpractice_cases_registrationId_fkey') THEN
    ALTER TABLE "malpractice_cases" ADD CONSTRAINT "malpractice_cases_registrationId_fkey"
      FOREIGN KEY ("registrationId") REFERENCES "ExamRegistration"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'malpractice_cases_candidateAttendanceId_fkey') THEN
    ALTER TABLE "malpractice_cases" ADD CONSTRAINT "malpractice_cases_candidateAttendanceId_fkey"
      FOREIGN KEY ("candidateAttendanceId") REFERENCES "ExamCandidateAttendance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'malpractice_case_history_caseId_fkey') THEN
    ALTER TABLE "malpractice_case_history" ADD CONSTRAINT "malpractice_case_history_caseId_fkey"
      FOREIGN KEY ("caseId") REFERENCES "malpractice_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'malpractice_case_evidence_caseId_fkey') THEN
    ALTER TABLE "malpractice_case_evidence" ADD CONSTRAINT "malpractice_case_evidence_caseId_fkey"
      FOREIGN KEY ("caseId") REFERENCES "malpractice_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
