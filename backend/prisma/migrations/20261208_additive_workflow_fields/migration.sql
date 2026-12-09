-- Safe additive migration: preserves all existing rows and tables.
ALTER TABLE "Certificate"
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'Issued',
  ADD COLUMN IF NOT EXISTS "revokedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "revokedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "revokeReason" TEXT,
  ADD COLUMN IF NOT EXISTS "replacedByCertId" TEXT;

ALTER TABLE "FeeStructure"
  ADD COLUMN IF NOT EXISTS "examId" UUID;

ALTER TABLE "StudentFeeRecord"
  ADD COLUMN IF NOT EXISTS "examId" UUID;

ALTER TABLE "HallTicket"
  ADD COLUMN IF NOT EXISTS "verificationToken" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "HallTicket_verificationToken_key" ON "HallTicket"("verificationToken");

ALTER TABLE "examination_timetable_sessions"
  ADD COLUMN IF NOT EXISTS "roomId" UUID,
  ADD COLUMN IF NOT EXISTS "facultyId" UUID,
  ADD COLUMN IF NOT EXISTS "sessionType" TEXT NOT NULL DEFAULT 'THEORY',
  ADD COLUMN IF NOT EXISTS "periodNumbers" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
