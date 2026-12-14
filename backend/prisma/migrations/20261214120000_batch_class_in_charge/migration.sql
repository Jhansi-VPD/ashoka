-- Add a class in-charge (faculty) to each batch / section.

ALTER TABLE "Batch" ADD COLUMN IF NOT EXISTS "classInChargeFacultyId" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Batch_classInChargeFacultyId_fkey'
  ) THEN
    ALTER TABLE "Batch"
      ADD CONSTRAINT "Batch_classInChargeFacultyId_fkey"
      FOREIGN KEY ("classInChargeFacultyId") REFERENCES "Faculty"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "Batch_classInChargeFacultyId_idx" ON "Batch"("classInChargeFacultyId");
