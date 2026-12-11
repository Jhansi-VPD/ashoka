-- Examiner Workflow Enhancement (additive only)
-- 3 additive columns + 6 new tables. No existing table/column is dropped,
-- renamed or re-typed; existing rows take the stated defaults.
-- Policy non-invention: no remuneration rates, practical/viva weightages,
-- moderation hierarchy or examination regulations are seeded or assumed.
-- Practical/viva maxima are explicit per-record inputs; how components
-- combine into results remains a documented pending institutional decision.
-- This migration is created with the enhancement and intentionally NOT
-- applied by the implementation task (deployment applies it through the
-- normal controlled release process).

ALTER TABLE "Faculty" ADD COLUMN IF NOT EXISTS "isExternalExaminer" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Faculty" ADD COLUMN IF NOT EXISTS "externalInstitution" TEXT;
ALTER TABLE "question_paper_versions" ADD COLUMN IF NOT EXISTS "blueprint" JSONB;
ALTER TABLE "practical_sessions" ADD COLUMN IF NOT EXISTS "externalExaminerFacultyId" UUID;

CREATE TABLE IF NOT EXISTS "script_packets" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "examId" UUID NOT NULL,
  "batchId" UUID NOT NULL,
  "packetReference" TEXT NOT NULL,
  "scriptCount" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'CREATED',
  "notes" TEXT,
  "flagReason" TEXT,
  "dispatchedById" TEXT,
  "dispatchedByName" TEXT,
  "dispatchedAt" TIMESTAMPTZ(6),
  "receivedByFacultyId" UUID,
  "receivedByName" TEXT,
  "receivedAt" TIMESTAMPTZ(6),
  "returnedById" TEXT,
  "returnedByName" TEXT,
  "returnedAt" TIMESTAMPTZ(6),
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "script_packets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "script_packet_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "packetId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT,
  "actorId" TEXT,
  "actorName" TEXT NOT NULL,
  "actorRole" TEXT,
  "notes" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "script_packet_history_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "practical_evaluation_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "examId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "studentId" UUID NOT NULL,
  "practicalSessionId" UUID,
  "examinerFacultyId" UUID,
  "attendanceStatus" TEXT NOT NULL DEFAULT 'PRESENT',
  "practicalMaxMarks" DOUBLE PRECISION,
  "practicalMarks" DOUBLE PRECISION,
  "vivaMaxMarks" DOUBLE PRECISION,
  "vivaMarks" DOUBLE PRECISION,
  "remarks" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "evaluatedAt" TIMESTAMPTZ(6),
  "submittedById" TEXT,
  "submittedByName" TEXT,
  "submittedAt" TIMESTAMPTZ(6),
  "verifiedById" TEXT,
  "verifiedByName" TEXT,
  "verifiedAt" TIMESTAMPTZ(6),
  "returnRemarks" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "practical_evaluation_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "practical_evaluation_record_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "recordId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT,
  "actorId" TEXT,
  "actorName" TEXT NOT NULL,
  "actorRole" TEXT,
  "notes" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "practical_evaluation_record_history_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "faculty_subject_expertise" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "facultyId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "level" TEXT,
  "areas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "isPreferred" BOOLEAN NOT NULL DEFAULT false,
  "verifiedById" TEXT,
  "verifiedByName" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "faculty_subject_expertise_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "examiner_availabilities" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "facultyId" UUID NOT NULL,
  "examId" UUID NOT NULL,
  "date" TEXT NOT NULL,
  "shift" TEXT NOT NULL,
  "available" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "examiner_availabilities_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "script_packets_packetReference_key"
  ON "script_packets"("packetReference");
CREATE INDEX IF NOT EXISTS "script_packets_examId_batchId_idx"
  ON "script_packets"("examId", "batchId");
CREATE INDEX IF NOT EXISTS "script_packets_examId_status_idx"
  ON "script_packets"("examId", "status");
CREATE INDEX IF NOT EXISTS "script_packet_history_packetId_createdAt_idx"
  ON "script_packet_history"("packetId", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "practical_evaluation_records_examId_studentId_subjectId_key"
  ON "practical_evaluation_records"("examId", "studentId", "subjectId");
CREATE INDEX IF NOT EXISTS "practical_evaluation_records_examId_practicalSessionId_idx"
  ON "practical_evaluation_records"("examId", "practicalSessionId");
CREATE INDEX IF NOT EXISTS "practical_evaluation_records_examId_status_idx"
  ON "practical_evaluation_records"("examId", "status");
CREATE INDEX IF NOT EXISTS "practical_evaluation_record_history_recordId_createdAt_idx"
  ON "practical_evaluation_record_history"("recordId", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "faculty_subject_expertise_facultyId_subjectId_key"
  ON "faculty_subject_expertise"("facultyId", "subjectId");

CREATE UNIQUE INDEX IF NOT EXISTS "examiner_availabilities_facultyId_examId_date_shift_key"
  ON "examiner_availabilities"("facultyId", "examId", "date", "shift");
CREATE INDEX IF NOT EXISTS "examiner_availabilities_examId_date_shift_idx"
  ON "examiner_availabilities"("examId", "date", "shift");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'script_packets_examId_fkey') THEN
    ALTER TABLE "script_packets" ADD CONSTRAINT "script_packets_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'script_packets_batchId_fkey') THEN
    ALTER TABLE "script_packets" ADD CONSTRAINT "script_packets_batchId_fkey"
      FOREIGN KEY ("batchId") REFERENCES "evaluation_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'script_packets_receivedByFacultyId_fkey') THEN
    ALTER TABLE "script_packets" ADD CONSTRAINT "script_packets_receivedByFacultyId_fkey"
      FOREIGN KEY ("receivedByFacultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'script_packet_history_packetId_fkey') THEN
    ALTER TABLE "script_packet_history" ADD CONSTRAINT "script_packet_history_packetId_fkey"
      FOREIGN KEY ("packetId") REFERENCES "script_packets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_evaluation_records_examId_fkey') THEN
    ALTER TABLE "practical_evaluation_records" ADD CONSTRAINT "practical_evaluation_records_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_evaluation_records_subjectId_fkey') THEN
    ALTER TABLE "practical_evaluation_records" ADD CONSTRAINT "practical_evaluation_records_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_evaluation_records_studentId_fkey') THEN
    ALTER TABLE "practical_evaluation_records" ADD CONSTRAINT "practical_evaluation_records_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_evaluation_records_practicalSessionId_fkey') THEN
    ALTER TABLE "practical_evaluation_records" ADD CONSTRAINT "practical_evaluation_records_practicalSessionId_fkey"
      FOREIGN KEY ("practicalSessionId") REFERENCES "practical_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_evaluation_records_examinerFacultyId_fkey') THEN
    ALTER TABLE "practical_evaluation_records" ADD CONSTRAINT "practical_evaluation_records_examinerFacultyId_fkey"
      FOREIGN KEY ("examinerFacultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_evaluation_record_history_recordId_fkey') THEN
    ALTER TABLE "practical_evaluation_record_history" ADD CONSTRAINT "practical_evaluation_record_history_recordId_fkey"
      FOREIGN KEY ("recordId") REFERENCES "practical_evaluation_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'faculty_subject_expertise_facultyId_fkey') THEN
    ALTER TABLE "faculty_subject_expertise" ADD CONSTRAINT "faculty_subject_expertise_facultyId_fkey"
      FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'faculty_subject_expertise_subjectId_fkey') THEN
    ALTER TABLE "faculty_subject_expertise" ADD CONSTRAINT "faculty_subject_expertise_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'examiner_availabilities_facultyId_fkey') THEN
    ALTER TABLE "examiner_availabilities" ADD CONSTRAINT "examiner_availabilities_facultyId_fkey"
      FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'examiner_availabilities_examId_fkey') THEN
    ALTER TABLE "examiner_availabilities" ADD CONSTRAINT "examiner_availabilities_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_sessions_externalExaminerFacultyId_fkey') THEN
    ALTER TABLE "practical_sessions" ADD CONSTRAINT "practical_sessions_externalExaminerFacultyId_fkey"
      FOREIGN KEY ("externalExaminerFacultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
