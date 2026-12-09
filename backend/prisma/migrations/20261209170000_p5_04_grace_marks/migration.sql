-- P5-04: Grace Marks Management
-- Additive only: new enum + 2 new tables (plus one SQL-only partial unique index).
-- Grace application never overwrites original marks without a record:
-- originalMarks is snapshotted on the request and on MarksRecord.originalMarks.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'GraceMarkRequestStatus') THEN
    CREATE TYPE "GraceMarkRequestStatus" AS ENUM (
      'REQUESTED', 'APPROVED', 'REJECTED', 'APPLIED', 'REVERSED'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "grace_mark_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "requestReference" TEXT NOT NULL,
  "examId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "studentId" UUID NOT NULL,
  "marksRecordId" UUID,
  "status" "GraceMarkRequestStatus" NOT NULL DEFAULT 'REQUESTED',
  "regulationReference" TEXT,
  "passingMarksSnapshot" INTEGER NOT NULL,
  "originalMarks" INTEGER NOT NULL,
  "requiredGraceMarks" INTEGER NOT NULL,
  "requestedGraceMarks" INTEGER NOT NULL,
  "adjustedMarks" INTEGER,
  "resultingGrade" TEXT,
  "resultingPassed" BOOLEAN,
  "reason" TEXT,
  "reviewRemarks" TEXT,
  "reviewedById" TEXT,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMPTZ(6),
  "appliedById" TEXT,
  "appliedByName" TEXT,
  "appliedAt" TIMESTAMPTZ(6),
  "reversedById" TEXT,
  "reversedByName" TEXT,
  "reversedAt" TIMESTAMPTZ(6),
  "reversalReason" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "grace_mark_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "grace_mark_requests_requestReference_key"
  ON "grace_mark_requests"("requestReference");
CREATE INDEX IF NOT EXISTS "grace_mark_requests_examId_status_idx"
  ON "grace_mark_requests"("examId", "status");
CREATE INDEX IF NOT EXISTS "grace_mark_requests_studentId_status_idx"
  ON "grace_mark_requests"("studentId", "status");
-- At most one ACTIVE (non-REJECTED, non-REVERSED) grace request per
-- (examination, student, subject). SQL-only partial index (DB-enforced under
-- concurrent submissions; also checked in application code).
CREATE UNIQUE INDEX IF NOT EXISTS "grace_mark_requests_open_unique_idx"
  ON "grace_mark_requests"("examId", "studentId", "subjectId")
  WHERE "status" NOT IN ('REJECTED', 'REVERSED');

CREATE TABLE IF NOT EXISTS "grace_mark_request_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "requestId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" "GraceMarkRequestStatus",
  "toStatus" "GraceMarkRequestStatus",
  "actorId" TEXT,
  "actorName" TEXT NOT NULL,
  "actorRole" TEXT,
  "notes" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "grace_mark_request_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "grace_mark_request_history_requestId_createdAt_idx"
  ON "grace_mark_request_history"("requestId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'grace_mark_requests_examId_fkey') THEN
    ALTER TABLE "grace_mark_requests" ADD CONSTRAINT "grace_mark_requests_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'grace_mark_requests_subjectId_fkey') THEN
    ALTER TABLE "grace_mark_requests" ADD CONSTRAINT "grace_mark_requests_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'grace_mark_requests_studentId_fkey') THEN
    ALTER TABLE "grace_mark_requests" ADD CONSTRAINT "grace_mark_requests_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'grace_mark_requests_marksRecordId_fkey') THEN
    ALTER TABLE "grace_mark_requests" ADD CONSTRAINT "grace_mark_requests_marksRecordId_fkey"
      FOREIGN KEY ("marksRecordId") REFERENCES "MarksRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'grace_mark_request_history_requestId_fkey') THEN
    ALTER TABLE "grace_mark_request_history" ADD CONSTRAINT "grace_mark_request_history_requestId_fkey"
      FOREIGN KEY ("requestId") REFERENCES "grace_mark_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
