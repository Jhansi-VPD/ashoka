-- P5-03: Script Photocopy Management
-- Additive only: new enum + 2 new tables (plus one SQL-only partial unique index).
-- Existing SQL-only indexes from P4-03/P5-02 are untouched.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PhotocopyRequestStatus') THEN
    CREATE TYPE "PhotocopyRequestStatus" AS ENUM (
      'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'READY', 'RELEASED', 'REJECTED'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "photocopy_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "requestReference" TEXT NOT NULL,
  "examId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "studentId" UUID NOT NULL,
  "scriptEvaluationId" UUID,
  "marksRecordId" UUID,
  "status" "PhotocopyRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
  "reason" TEXT,
  "scanFileName" TEXT,
  "scanStorageUri" TEXT,
  "scanContentType" TEXT,
  "scanByteLength" INTEGER,
  "scanChecksumSha256" TEXT,
  "feeReference" TEXT,
  "reviewedById" TEXT,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMPTZ(6),
  "reviewRemarks" TEXT,
  "uploadedById" TEXT,
  "uploadedByName" TEXT,
  "uploadedAt" TIMESTAMPTZ(6),
  "releasedById" TEXT,
  "releasedByName" TEXT,
  "releasedAt" TIMESTAMPTZ(6),
  "deliveryNote" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "photocopy_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "photocopy_requests_requestReference_key"
  ON "photocopy_requests"("requestReference");
CREATE INDEX IF NOT EXISTS "photocopy_requests_examId_status_idx"
  ON "photocopy_requests"("examId", "status");
CREATE INDEX IF NOT EXISTS "photocopy_requests_studentId_status_idx"
  ON "photocopy_requests"("studentId", "status");
-- At most one OPEN photocopy request per (examination, student, subject).
-- Rejected requests may be re-requested. SQL-only partial index (enforced by DB
-- under concurrent submissions; also checked in application code).
CREATE UNIQUE INDEX IF NOT EXISTS "photocopy_requests_open_unique_idx"
  ON "photocopy_requests"("examId", "studentId", "subjectId") WHERE "status" <> 'REJECTED';

CREATE TABLE IF NOT EXISTS "photocopy_request_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "requestId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" "PhotocopyRequestStatus",
  "toStatus" "PhotocopyRequestStatus",
  "actorId" TEXT,
  "actorName" TEXT NOT NULL,
  "actorRole" TEXT,
  "notes" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "photocopy_request_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "photocopy_request_history_requestId_createdAt_idx"
  ON "photocopy_request_history"("requestId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'photocopy_requests_examId_fkey') THEN
    ALTER TABLE "photocopy_requests" ADD CONSTRAINT "photocopy_requests_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'photocopy_requests_subjectId_fkey') THEN
    ALTER TABLE "photocopy_requests" ADD CONSTRAINT "photocopy_requests_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'photocopy_requests_studentId_fkey') THEN
    ALTER TABLE "photocopy_requests" ADD CONSTRAINT "photocopy_requests_studentId_fkey"
      FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'photocopy_requests_scriptEvaluationId_fkey') THEN
    ALTER TABLE "photocopy_requests" ADD CONSTRAINT "photocopy_requests_scriptEvaluationId_fkey"
      FOREIGN KEY ("scriptEvaluationId") REFERENCES "script_evaluations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'photocopy_requests_marksRecordId_fkey') THEN
    ALTER TABLE "photocopy_requests" ADD CONSTRAINT "photocopy_requests_marksRecordId_fkey"
      FOREIGN KEY ("marksRecordId") REFERENCES "MarksRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'photocopy_request_history_requestId_fkey') THEN
    ALTER TABLE "photocopy_request_history" ADD CONSTRAINT "photocopy_request_history_requestId_fkey"
      FOREIGN KEY ("requestId") REFERENCES "photocopy_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
