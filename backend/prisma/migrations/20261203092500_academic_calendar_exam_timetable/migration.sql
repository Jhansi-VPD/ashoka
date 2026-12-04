-- Academic Calendar & Examination Planning / Timetable Versioning Migration

-- 1. New Enums (guarded)
DO $$ BEGIN
    CREATE TYPE "AcademicCalendarStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'REVISION_REQUIRED', 'ARCHIVED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE "AcademicCalendarEventType" AS ENUM (
        'SEMESTER_START',
        'SEMESTER_END',
        'INTERNAL_ASSESSMENT',
        'PRACTICAL_EXAMINATION',
        'SEMESTER_END_EXAMINATION',
        'SUPPLEMENTARY_EXAMINATION',
        'REGISTRATION_PERIOD',
        'HOLIDAY',
        'COLLEGE_EVENT',
        'OTHER_ACADEMIC_ACTIVITY'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE "CalendarEventStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'REVISION_REQUIRED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE "ExamTimetableVersionStatus" AS ENUM ('DRAFT', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'REJECTED', 'REVISION_REQUIRED', 'ARCHIVED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Academic Calendar Tables
CREATE TABLE IF NOT EXISTS "academic_calendars" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "academicYearId" UUID NOT NULL,
    "courseId" UUID,
    "branchId" UUID,
    "semesterId" UUID,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" "AcademicCalendarStatus" NOT NULL DEFAULT 'DRAFT',
    "revisionNumber" INTEGER NOT NULL DEFAULT 1,
    "revisionReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "submittedBy" TEXT,
    "submittedAt" TIMESTAMPTZ(6),
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "publishedBy" TEXT,
    "publishedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "academic_calendars_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "academic_calendars_academicYearId_status_idx" ON "academic_calendars"("academicYearId", "status");

CREATE TABLE IF NOT EXISTS "academic_calendar_events" (
    "id" UUID NOT NULL,
    "academicCalendarId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "eventType" "AcademicCalendarEventType" NOT NULL,
    "courseId" UUID,
    "branchId" UUID,
    "semesterId" UUID,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "instructions" TEXT,
    "status" "CalendarEventStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "academic_calendar_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "academic_calendar_events_academicCalendarId_eventType_status_idx" ON "academic_calendar_events"("academicCalendarId", "eventType", "status");
CREATE INDEX IF NOT EXISTS "academic_calendar_events_semesterId_branchId_idx" ON "academic_calendar_events"("semesterId", "branchId");

CREATE TABLE IF NOT EXISTS "academic_calendar_history" (
    "id" UUID NOT NULL,
    "academicCalendarId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" UUID,
    "actorName" TEXT NOT NULL,
    "previousStatus" "AcademicCalendarStatus",
    "newStatus" "AcademicCalendarStatus" NOT NULL,
    "notes" TEXT,
    "snapshot" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "academic_calendar_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "academic_calendar_history_academicCalendarId_createdAt_idx" ON "academic_calendar_history"("academicCalendarId", "createdAt");

-- 3. Extend Examination, ExaminationSubject, Notification
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "academicCalendarEventId" UUID;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "examinationCode" TEXT;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "category" TEXT;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "timetablePublishDate" TEXT;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "hallTicketReleaseDate" TEXT;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "instructions" TEXT;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "defaultMaxMarks" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "defaultPassingMarks" INTEGER NOT NULL DEFAULT 40;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "sessionConfig" JSONB;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "calendarRevisionFlagged" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "calendarRevisionNote" TEXT;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "outsideCalendarOverride" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "overrideJustification" TEXT;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "createdBy" TEXT;
ALTER TABLE "Examination" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX IF NOT EXISTS "Examination_examinationCode_key" ON "Examination"("examinationCode");
CREATE INDEX IF NOT EXISTS "Examination_academicCalendarEventId_idx" ON "Examination"("academicCalendarEventId");
CREATE INDEX IF NOT EXISTS "Examination_academicYearId_semesterId_branchId_idx" ON "Examination"("academicYearId", "semesterId", "branchId");

ALTER TABLE "ExaminationSubject" ADD COLUMN IF NOT EXISTS "maximumMarks" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "ExaminationSubject" ADD COLUMN IF NOT EXISTS "passingMarks" INTEGER NOT NULL DEFAULT 40;
ALTER TABLE "ExaminationSubject" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "targetFacultyIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "targetExamId" UUID;
ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "targetCalendarId" UUID;

-- 4. Timetable Versioning, Sessions, Approvals & Audit
CREATE TABLE IF NOT EXISTS "examination_timetable_versions" (
    "id" UUID NOT NULL,
    "examinationId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "ExamTimetableVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "revisionReason" TEXT,
    "submittedById" UUID,
    "submittedByName" TEXT,
    "submittedAt" TIMESTAMPTZ(6),
    "approvedById" UUID,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "publishedById" UUID,
    "publishedByName" TEXT,
    "publishedAt" TIMESTAMPTZ(6),
    "rejectedReason" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "examination_timetable_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "examination_timetable_versions_examinationId_versionNumber_key" ON "examination_timetable_versions"("examinationId", "versionNumber");
CREATE INDEX IF NOT EXISTS "examination_timetable_versions_examinationId_status_idx" ON "examination_timetable_versions"("examinationId", "status");

CREATE TABLE IF NOT EXISTS "examination_timetable_sessions" (
    "id" UUID NOT NULL,
    "timetableVersionId" UUID NOT NULL,
    "examinationId" UUID NOT NULL,
    "examinationSubjectId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "examinationDate" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "reportingTime" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "sessionName" TEXT NOT NULL,
    "instructions" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "examination_timetable_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "examination_timetable_sessions_timetableVersionId_subjectId_key" ON "examination_timetable_sessions"("timetableVersionId", "subjectId");
CREATE INDEX IF NOT EXISTS "examination_timetable_sessions_examinationId_examinationDate_idx" ON "examination_timetable_sessions"("examinationId", "examinationDate");

CREATE TABLE IF NOT EXISTS "examination_timetable_approvals" (
    "id" UUID NOT NULL,
    "timetableVersionId" UUID NOT NULL,
    "approverId" UUID,
    "approverName" TEXT NOT NULL,
    "approverRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "comments" TEXT,
    "actionAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "examination_timetable_approvals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "examination_timetable_approvals_timetableVersionId_actionAt_idx" ON "examination_timetable_approvals"("timetableVersionId", "actionAt");

CREATE TABLE IF NOT EXISTS "examination_audit_logs" (
    "id" UUID NOT NULL,
    "examinationId" UUID NOT NULL,
    "timetableVersionId" UUID,
    "action" TEXT NOT NULL,
    "oldValues" JSONB,
    "newValues" JSONB,
    "performedById" UUID,
    "performedByName" TEXT NOT NULL,
    "performedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "examination_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "examination_audit_logs_examinationId_performedAt_idx" ON "examination_audit_logs"("examinationId", "performedAt");

-- 5. Foreign Keys (guarded)
DO $$ BEGIN
    ALTER TABLE "academic_calendars" ADD CONSTRAINT "academic_calendars_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "academic_calendars" ADD CONSTRAINT "academic_calendars_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "academic_calendars" ADD CONSTRAINT "academic_calendars_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "academic_calendars" ADD CONSTRAINT "academic_calendars_semesterId_fkey" FOREIGN KEY ("semesterId") REFERENCES "Semester"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "academic_calendar_events" ADD CONSTRAINT "academic_calendar_events_academicCalendarId_fkey" FOREIGN KEY ("academicCalendarId") REFERENCES "academic_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "academic_calendar_events" ADD CONSTRAINT "academic_calendar_events_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "academic_calendar_events" ADD CONSTRAINT "academic_calendar_events_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "academic_calendar_events" ADD CONSTRAINT "academic_calendar_events_semesterId_fkey" FOREIGN KEY ("semesterId") REFERENCES "Semester"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "academic_calendar_history" ADD CONSTRAINT "academic_calendar_history_academicCalendarId_fkey" FOREIGN KEY ("academicCalendarId") REFERENCES "academic_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "Examination" ADD CONSTRAINT "Examination_academicCalendarEventId_fkey" FOREIGN KEY ("academicCalendarEventId") REFERENCES "academic_calendar_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "examination_timetable_versions" ADD CONSTRAINT "examination_timetable_versions_examinationId_fkey" FOREIGN KEY ("examinationId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "examination_timetable_sessions" ADD CONSTRAINT "examination_timetable_sessions_timetableVersionId_fkey" FOREIGN KEY ("timetableVersionId") REFERENCES "examination_timetable_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "examination_timetable_sessions" ADD CONSTRAINT "examination_timetable_sessions_examinationSubjectId_fkey" FOREIGN KEY ("examinationSubjectId") REFERENCES "ExaminationSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "examination_timetable_sessions" ADD CONSTRAINT "examination_timetable_sessions_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "examination_timetable_approvals" ADD CONSTRAINT "examination_timetable_approvals_timetableVersionId_fkey" FOREIGN KEY ("timetableVersionId") REFERENCES "examination_timetable_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "examination_audit_logs" ADD CONSTRAINT "examination_audit_logs_examinationId_fkey" FOREIGN KEY ("examinationId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "examination_audit_logs" ADD CONSTRAINT "examination_audit_logs_timetableVersionId_fkey" FOREIGN KEY ("timetableVersionId") REFERENCES "examination_timetable_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
