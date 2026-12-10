-- Add blockedSeats column to ExamRoom table safely
ALTER TABLE "ExamRoom"
  ADD COLUMN IF NOT EXISTS "blockedSeats" TEXT[] NOT NULL DEFAULT '{}';