-- Safe additive migration for JNTUA-style Academic Calendar fields
ALTER TABLE "academic_calendars"
  ADD COLUMN IF NOT EXISTS "monthlyWorkingDays" JSONB,
  ADD COLUMN IF NOT EXISTS "generalNotes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "annualActivities" JSONB,
  ADD COLUMN IF NOT EXISTS "rejectedReason" TEXT;
