-- P5-02: Practical Batch Scheduling & Lab Record Management
-- Additive only: new enums + 5 new tables (plus one SQL-only partial unique index).
-- Existing SQL-only indexes from P4-03 are untouched.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PracticalSessionStatus') THEN
    CREATE TYPE "PracticalSessionStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LabRecordStatus') THEN
    CREATE TYPE "LabRecordStatus" AS ENUM ('SUBMITTED', 'VERIFIED', 'RETURNED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "practical_batches" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "examId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "sessionId" UUID,
  "name" TEXT NOT NULL,
  "maxStudents" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "practical_batches_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "practical_batches_examId_subjectId_name_key"
  ON "practical_batches"("examId", "subjectId", "name");
CREATE INDEX IF NOT EXISTS "practical_batches_examId_subjectId_idx"
  ON "practical_batches"("examId", "subjectId");

CREATE TABLE IF NOT EXISTS "practical_batch_students" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "batchId" UUID NOT NULL,
  "examId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "studentId" UUID NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "allocatedById" TEXT,
  "allocatedByName" TEXT NOT NULL,
  "allocatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "removedAt" TIMESTAMPTZ(6),
  "removedById" TEXT,
  "removedByName" TEXT,
  "removedReason" TEXT,
  CONSTRAINT "practical_batch_students_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "practical_batch_students_batchId_studentId_key"
  ON "practical_batch_students"("batchId", "studentId");
CREATE INDEX IF NOT EXISTS "practical_batch_students_examId_subjectId_studentId_idx"
  ON "practical_batch_students"("examId", "subjectId", "studentId");
-- At most one ACTIVE allocation per (examination, subject, student) — SQL-only
-- partial index (not representable in Prisma schema); enforced by the DB under
-- concurrent allocation requests. Preserved historical rows have active=false.
CREATE UNIQUE INDEX IF NOT EXISTS "practical_batch_students_active_unique_idx"
  ON "practical_batch_students"("examId", "subjectId", "studentId") WHERE "active";

CREATE TABLE IF NOT EXISTS "practical_sessions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "batchId" UUID NOT NULL,
  "examId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "roomId" UUID NOT NULL,
  "examinerFacultyId" UUID,
  "date" TEXT NOT NULL,
  "shift" TEXT NOT NULL,
  "startTime" TEXT,
  "endTime" TEXT,
  "submissionDeadline" TEXT,
  "status" "PracticalSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
  "notes" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "practical_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "practical_sessions_batchId_date_shift_idx"
  ON "practical_sessions"("batchId", "date", "shift");
CREATE INDEX IF NOT EXISTS "practical_sessions_examId_date_shift_idx"
  ON "practical_sessions"("examId", "date", "shift");

CREATE TABLE IF NOT EXISTS "lab_record_submissions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "examId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "studentId" UUID NOT NULL,
  "practicalBatchId" UUID,
  "sessionId" UUID,
  "fileName" TEXT NOT NULL,
  "storageUri" TEXT NOT NULL,
  "contentType" TEXT,
  "byteLength" INTEGER,
  "checksumSha256" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" "LabRecordStatus" NOT NULL DEFAULT 'SUBMITTED',
  "deadline" TEXT,
  "reviewRemarks" TEXT,
  "reviewedById" TEXT,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMPTZ(6),
  "submittedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lab_record_submissions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "lab_record_submissions_examId_studentId_subjectId_key"
  ON "lab_record_submissions"("examId", "studentId", "subjectId");
CREATE INDEX IF NOT EXISTS "lab_record_submissions_examId_subjectId_status_idx"
  ON "lab_record_submissions"("examId", "subjectId", "status");
CREATE INDEX IF NOT EXISTS "lab_record_submissions_studentId_status_idx"
  ON "lab_record_submissions"("studentId", "status");

CREATE TABLE IF NOT EXISTS "lab_record_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "submissionId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" "LabRecordStatus",
  "toStatus" "LabRecordStatus",
  "actorId" TEXT,
  "actorName" TEXT NOT NULL,
  "actorRole" TEXT,
  "notes" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lab_record_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "lab_record_history_submissionId_createdAt_idx"
  ON "lab_record_history"("submissionId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_batches_examId_fkey') THEN
    ALTER TABLE "practical_batches" ADD CONSTRAINT "practical_batches_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_batches_subjectId_fkey') THEN
    ALTER TABLE "practical_batches" ADD CONSTRAINT "practical_batches_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_batches_sessionId_fkey') THEN
    ALTER TABLE "practical_batches" ADD CONSTRAINT "practical_batches_sessionId_fkey"
      FOREIGN KEY ("sessionId") REFERENCES "examination_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_batch_students_batchId_fkey') THEN
    ALTER TABLE "practical_batch_students" ADD CONSTRAINT "practical_batch_students_batchId_fkey"
      FOREIGN KEY ("batchId") REFERENCES "practical_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_batch_students_examId_fkey') THEN
    ALTER TABLE "practical_batch_students" ADD CONSTRAINT "practical_batch_students_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_batch_students_subjectId_fkey') THEN
    ALTER TABLE "practical_batch_students" ADD CONSTRAINT "practical_batch_students_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_batch_students_studentId_fkey') THEN
    ALTER TABLE "practical_batch_students" ADD CONSTRAINT "practical_batch_students_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_sessions_batchId_fkey') THEN
    ALTER TABLE "practical_sessions" ADD CONSTRAINT "practical_sessions_batchId_fkey"
      FOREIGN KEY ("batchId") REFERENCES "practical_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_sessions_examId_fkey') THEN
    ALTER TABLE "practical_sessions" ADD CONSTRAINT "practical_sessions_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_sessions_subjectId_fkey') THEN
    ALTER TABLE "practical_sessions" ADD CONSTRAINT "practical_sessions_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_sessions_roomId_fkey') THEN
    ALTER TABLE "practical_sessions" ADD CONSTRAINT "practical_sessions_roomId_fkey"
      FOREIGN KEY ("roomId") REFERENCES "ExamRoom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'practical_sessions_examinerFacultyId_fkey') THEN
    ALTER TABLE "practical_sessions" ADD CONSTRAINT "practical_sessions_examinerFacultyId_fkey"
      FOREIGN KEY ("examinerFacultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_record_submissions_examId_fkey') THEN
    ALTER TABLE "lab_record_submissions" ADD CONSTRAINT "lab_record_submissions_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_record_submissions_subjectId_fkey') THEN
    ALTER TABLE "lab_record_submissions" ADD CONSTRAINT "lab_record_submissions_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_record_submissions_studentId_fkey') THEN
    ALTER TABLE "lab_record_submissions" ADD CONSTRAINT "lab_record_submissions_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_record_submissions_practicalBatchId_fkey') THEN
    ALTER TABLE "lab_record_submissions" ADD CONSTRAINT "lab_record_submissions_practicalBatchId_fkey"
      FOREIGN KEY ("practicalBatchId") REFERENCES "practical_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_record_submissions_sessionId_fkey') THEN
    ALTER TABLE "lab_record_submissions" ADD CONSTRAINT "lab_record_submissions_sessionId_fkey"
      FOREIGN KEY ("sessionId") REFERENCES "practical_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lab_record_history_submissionId_fkey') THEN
    ALTER TABLE "lab_record_history" ADD CONSTRAINT "lab_record_history_submissionId_fkey"
      FOREIGN KEY ("submissionId") REFERENCES "lab_record_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
