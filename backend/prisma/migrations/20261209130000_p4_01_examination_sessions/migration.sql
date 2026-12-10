-- P4-01: Examination Session Master (verified-defect fix during final audit:
-- the session module was previously reported complete but no model/endpoints existed)
-- Additive only: new enum/table, nullable FK column on Examination.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ExaminationSessionStatus') THEN
    CREATE TYPE "ExaminationSessionStatus" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE', 'LOCKED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "examination_sessions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "name" TEXT NOT NULL,
  "description" TEXT,
  "sessionType" TEXT NOT NULL DEFAULT 'SEMESTER',
  "academicYearId" UUID NOT NULL,
  "semesterId" UUID NOT NULL,
  "startDate" DATE NOT NULL,
  "endDate" DATE NOT NULL,
  "status" "ExaminationSessionStatus" NOT NULL DEFAULT 'DRAFT',
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "examination_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "examination_sessions_name_academicYearId_semesterId_key"
  ON "examination_sessions"("name", "academicYearId", "semesterId");
CREATE INDEX IF NOT EXISTS "examination_sessions_academicYearId_semesterId_status_idx"
  ON "examination_sessions"("academicYearId", "semesterId", "status");

ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "sessionId" UUID;
CREATE INDEX IF NOT EXISTS "Examination_sessionId_idx" ON "Examination"("sessionId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'examination_sessions_academicYearId_fkey') THEN
    ALTER TABLE "examination_sessions" ADD CONSTRAINT "examination_sessions_academicYearId_fkey"
      FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'examination_sessions_semesterId_fkey') THEN
    ALTER TABLE "examination_sessions" ADD CONSTRAINT "examination_sessions_semesterId_fkey"
      FOREIGN KEY ("semesterId") REFERENCES "Semester"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Examination_sessionId_fkey') THEN
    ALTER TABLE "Examination" ADD CONSTRAINT "Examination_sessionId_fkey"
      FOREIGN KEY ("sessionId") REFERENCES "examination_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
