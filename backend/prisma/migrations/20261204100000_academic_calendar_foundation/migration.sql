-- Academic Calendar Foundation Extensions (Multi-course, Regulation, Year-wise Sem 1/2 Schedules, Holiday Types, Published Snapshot)

ALTER TYPE "AcademicCalendarEventType" ADD VALUE IF NOT EXISTS 'PROJECT_EVALUATION';

ALTER TABLE "academic_calendars"
  ADD COLUMN IF NOT EXISTS "applicableRegulations" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "publishedSnapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "updatedBy" TEXT;

CREATE TABLE IF NOT EXISTS "academic_calendar_applicability" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "academicCalendarId" UUID NOT NULL,
  "courseId" UUID NOT NULL,
  "regulationName" TEXT,
  "academicYearLevel" INTEGER,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "academic_calendar_applicability_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_calendar_applicability_academicCalendarId_fkey"
    FOREIGN KEY ("academicCalendarId") REFERENCES "academic_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "academic_calendar_applicability_courseId_fkey"
    FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "academic_calendar_applicability_unique_idx"
  ON "academic_calendar_applicability"("academicCalendarId", "courseId", "regulationName", "academicYearLevel");
CREATE INDEX IF NOT EXISTS "academic_calendar_applicability_calendar_course_idx"
  ON "academic_calendar_applicability"("academicCalendarId", "courseId");

ALTER TABLE "academic_calendar_events"
  ADD COLUMN IF NOT EXISTS "eventCategory" TEXT,
  ADD COLUMN IF NOT EXISTS "yearNumber" INTEGER,
  ADD COLUMN IF NOT EXISTS "semesterInYear" INTEGER,
  ADD COLUMN IF NOT EXISTS "regulationName" TEXT,
  ADD COLUMN IF NOT EXISTS "scheduleSlot" TEXT,
  ADD COLUMN IF NOT EXISTS "holidayType" TEXT;

CREATE INDEX IF NOT EXISTS "academic_calendar_events_year_sem_idx"
  ON "academic_calendar_events"("academicCalendarId", "courseId", "yearNumber", "semesterInYear");
