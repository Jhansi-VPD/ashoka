-- Examination Stages 2 to 6 schema extensions (idempotent)

ALTER TABLE "ExaminationSubject"
  ADD COLUMN IF NOT EXISTS "internalMaxMarks" INTEGER NOT NULL DEFAULT 40,
  ADD COLUMN IF NOT EXISTS "externalMaxMarks" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS "internalWeightPct" DOUBLE PRECISION NOT NULL DEFAULT 40,
  ADD COLUMN IF NOT EXISTS "externalWeightPct" DOUBLE PRECISION NOT NULL DEFAULT 60;

ALTER TABLE "ExamRegistration"
  ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT NOT NULL DEFAULT 'SUBMITTED',
  ADD COLUMN IF NOT EXISTS "verificationNotes" TEXT,
  ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "verifiedBy" TEXT;

CREATE TABLE IF NOT EXISTS "FeeExtensionRequest" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "studentId" UUID NOT NULL,
  "examId" UUID,
  "feeRecordId" UUID,
  "outstandingPaise" INTEGER NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL,
  "requestedPaymentDate" TEXT NOT NULL,
  "extendedDeadline" TEXT,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "reviewedBy" TEXT,
  "reviewRemarks" TEXT,
  "reviewedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeeExtensionRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FeeExtensionRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FeeExtensionRequest_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "HallTicketBatch" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "examId" UUID NOT NULL,
  "branchId" UUID,
  "semesterId" UUID,
  "batchId" UUID,
  "registeredCount" INTEGER NOT NULL DEFAULT 0,
  "eligibleCount" INTEGER NOT NULL DEFAULT 0,
  "ineligibleCount" INTEGER NOT NULL DEFAULT 0,
  "generatedCount" INTEGER NOT NULL DEFAULT 0,
  "skippedExistingCount" INTEGER NOT NULL DEFAULT 0,
  "generatedBy" TEXT NOT NULL,
  "publishedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HallTicketBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HallTicketBatch_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

ALTER TABLE "HallTicket"
  ADD COLUMN IF NOT EXISTS "batchRecordId" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'HallTicket_batchRecordId_fkey'
  ) THEN
    ALTER TABLE "HallTicket"
      ADD CONSTRAINT "HallTicket_batchRecordId_fkey"
      FOREIGN KEY ("batchRecordId") REFERENCES "HallTicketBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "MarksRecord"
  ADD COLUMN IF NOT EXISTS "internalMarks" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "externalMarks" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "gradePoints" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "credits" INTEGER,
  ADD COLUMN IF NOT EXISTS "passed" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "enteredById" TEXT,
  ADD COLUMN IF NOT EXISTS "enteredByName" TEXT,
  ADD COLUMN IF NOT EXISTS "verifiedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "publishedBy" TEXT;

ALTER TABLE "MarksMemo"
  ADD COLUMN IF NOT EXISTS "sgpa" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "totalCredits" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "earnedCredits" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "backlogCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "approvedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "publishedBy" TEXT;

CREATE TABLE IF NOT EXISTS "ResultApproval" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "examId" UUID NOT NULL,
  "submittedById" TEXT,
  "submittedByName" TEXT NOT NULL,
  "submittedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "totalRecords" INTEGER NOT NULL DEFAULT 0,
  "totalStudents" INTEGER NOT NULL DEFAULT 0,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "approverId" TEXT,
  "approverName" TEXT,
  "comments" TEXT,
  "actionAt" TIMESTAMPTZ(6),
  CONSTRAINT "ResultApproval_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ResultApproval_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
