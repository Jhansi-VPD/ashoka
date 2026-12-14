-- Block, bench and planned-capacity data for the Excel-driven seating workflow.
ALTER TABLE "ExamRoom"
  ADD COLUMN IF NOT EXISTS "blockCode" TEXT,
  ADD COLUMN IF NOT EXISTS "benchCount" INTEGER,
  ADD COLUMN IF NOT EXISTS "seatsPerBench" INTEGER,
  ADD COLUMN IF NOT EXISTS "plannedCapacity" INTEGER;

ALTER TABLE "SeatingAllocation"
  ADD COLUMN IF NOT EXISTS "benchNumber" TEXT;
