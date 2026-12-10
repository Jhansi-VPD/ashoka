-- P1-01: Link ExamTimetableSlot to the ExaminationTimetableVersion that published it
ALTER TABLE "ExamTimetableSlot"
  ADD COLUMN IF NOT EXISTS "versionId" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ExamTimetableSlot_versionId_fkey'
  ) THEN
    ALTER TABLE "ExamTimetableSlot"
      ADD CONSTRAINT "ExamTimetableSlot_versionId_fkey"
      FOREIGN KEY ("versionId")
      REFERENCES "examination_timetable_versions"("id")
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "ExamTimetableSlot_versionId_idx"
  ON "ExamTimetableSlot"("versionId");
