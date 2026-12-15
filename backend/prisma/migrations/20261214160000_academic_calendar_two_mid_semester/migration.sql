-- Academic Calendar Generation (Two Mid + One Semester Examination Pattern),
-- Enhanced AcademicYear Configuration, Workflow States (Submitted / Approved),
-- and Calendar Window Exception Override Audit Fields.

ALTER TYPE "AcademicCalendarStatus" ADD VALUE IF NOT EXISTS 'SUBMITTED';
ALTER TYPE "AcademicCalendarStatus" ADD VALUE IF NOT EXISTS 'APPROVED';

ALTER TYPE "AcademicCalendarEventType" ADD VALUE IF NOT EXISTS 'CLASS_COMMENCEMENT';
ALTER TYPE "AcademicCalendarEventType" ADD VALUE IF NOT EXISTS 'RESULT_PUBLICATION';
ALTER TYPE "AcademicCalendarEventType" ADD VALUE IF NOT EXISTS 'VACATION';
ALTER TYPE "AcademicCalendarEventType" ADD VALUE IF NOT EXISTS 'ACADEMIC_BREAK';
ALTER TYPE "AcademicCalendarEventType" ADD VALUE IF NOT EXISTS 'REOPENING_DATE';

ALTER TYPE "CalendarEventStatus" ADD VALUE IF NOT EXISTS 'APPROVED';

ALTER TABLE "AcademicYear"
  ADD COLUMN IF NOT EXISTS "startDate" TEXT,
  ADD COLUMN IF NOT EXISTS "endDate" TEXT,
  ADD COLUMN IF NOT EXISTS "applicableDepartmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "applicableCourseIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "applicableRegulations" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "semesterMapping" JSONB,
  ADD COLUMN IF NOT EXISTS "calendarTemplate" JSONB;

ALTER TABLE "Examination"
  ADD COLUMN IF NOT EXISTS "scheduleSlot" TEXT,
  ADD COLUMN IF NOT EXISTS "overrideAuthorizedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "overrideAuthorizedAt" TIMESTAMPTZ(6);

ALTER TABLE "academic_calendars"
  ADD COLUMN IF NOT EXISTS "applicableDepartmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "applicableBatchIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "templateConfig" JSONB,
  ADD COLUMN IF NOT EXISTS "approvedSnapshot" JSONB;

ALTER TABLE "academic_calendar_applicability"
  ADD COLUMN IF NOT EXISTS "departmentId" UUID,
  ADD COLUMN IF NOT EXISTS "batchId" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'academic_calendar_applicability_departmentId_fkey'
  ) THEN
    ALTER TABLE "academic_calendar_applicability"
      ADD CONSTRAINT "academic_calendar_applicability_departmentId_fkey"
      FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'academic_calendar_applicability_batchId_fkey'
  ) THEN
    ALTER TABLE "academic_calendar_applicability"
      ADD CONSTRAINT "academic_calendar_applicability_batchId_fkey"
      FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "academic_calendar_events"
  ADD COLUMN IF NOT EXISTS "departmentId" UUID,
  ADD COLUMN IF NOT EXISTS "batchId" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'academic_calendar_events_departmentId_fkey'
  ) THEN
    ALTER TABLE "academic_calendar_events"
      ADD CONSTRAINT "academic_calendar_events_departmentId_fkey"
      FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'academic_calendar_events_batchId_fkey'
  ) THEN
    ALTER TABLE "academic_calendar_events"
      ADD CONSTRAINT "academic_calendar_events_batchId_fkey"
      FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
