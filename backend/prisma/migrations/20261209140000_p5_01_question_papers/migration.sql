-- P5-01: Question Paper Security & Moderation
-- Additive only: new enum + 3 new tables. Paper files live in the existing
-- private storage bucket (StorageService); only metadata/checksums in DB.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'QuestionPaperStatus') THEN
    CREATE TYPE "QuestionPaperStatus" AS ENUM (
      'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REVISION_REQUIRED', 'REJECTED'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "question_papers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "examId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "slotId" UUID,
  "title" TEXT,
  "setterFacultyId" UUID,
  "status" "QuestionPaperStatus" NOT NULL DEFAULT 'DRAFT',
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "question_papers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "question_papers_examId_subjectId_key"
  ON "question_papers"("examId", "subjectId");
CREATE INDEX IF NOT EXISTS "question_papers_examId_status_idx"
  ON "question_papers"("examId", "status");

CREATE TABLE IF NOT EXISTS "question_paper_versions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "paperId" UUID NOT NULL,
  "versionNumber" INTEGER NOT NULL,
  "fileName" TEXT NOT NULL,
  "storageUri" TEXT NOT NULL,
  "contentType" TEXT,
  "byteLength" INTEGER,
  "checksumSha256" TEXT NOT NULL,
  "status" "QuestionPaperStatus" NOT NULL DEFAULT 'DRAFT',
  "remarks" TEXT,
  "submittedById" TEXT,
  "submittedByName" TEXT,
  "submittedAt" TIMESTAMPTZ(6),
  "reviewedById" TEXT,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMPTZ(6),
  "approvedById" TEXT,
  "approvedByName" TEXT,
  "approvedAt" TIMESTAMPTZ(6),
  "rejectedReason" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "question_paper_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "question_paper_versions_paperId_versionNumber_key"
  ON "question_paper_versions"("paperId", "versionNumber");
CREATE INDEX IF NOT EXISTS "question_paper_versions_paperId_status_idx"
  ON "question_paper_versions"("paperId", "status");

CREATE TABLE IF NOT EXISTS "question_paper_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "paperId" UUID NOT NULL,
  "versionId" UUID,
  "action" TEXT NOT NULL,
  "fromStatus" "QuestionPaperStatus",
  "toStatus" "QuestionPaperStatus",
  "actorId" TEXT,
  "actorName" TEXT NOT NULL,
  "actorRole" TEXT,
  "notes" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "question_paper_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "question_paper_history_paperId_createdAt_idx"
  ON "question_paper_history"("paperId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'question_papers_examId_fkey') THEN
    ALTER TABLE "question_papers" ADD CONSTRAINT "question_papers_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'question_papers_subjectId_fkey') THEN
    ALTER TABLE "question_papers" ADD CONSTRAINT "question_papers_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'question_papers_slotId_fkey') THEN
    ALTER TABLE "question_papers" ADD CONSTRAINT "question_papers_slotId_fkey"
      FOREIGN KEY ("slotId") REFERENCES "ExamTimetableSlot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'question_papers_setterFacultyId_fkey') THEN
    ALTER TABLE "question_papers" ADD CONSTRAINT "question_papers_setterFacultyId_fkey"
      FOREIGN KEY ("setterFacultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'question_paper_versions_paperId_fkey') THEN
    ALTER TABLE "question_paper_versions" ADD CONSTRAINT "question_paper_versions_paperId_fkey"
      FOREIGN KEY ("paperId") REFERENCES "question_papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'question_paper_history_paperId_fkey') THEN
    ALTER TABLE "question_paper_history" ADD CONSTRAINT "question_paper_history_paperId_fkey"
      FOREIGN KEY ("paperId") REFERENCES "question_papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'question_paper_history_versionId_fkey') THEN
    ALTER TABLE "question_paper_history" ADD CONSTRAINT "question_paper_history_versionId_fkey"
      FOREIGN KEY ("versionId") REFERENCES "question_paper_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
