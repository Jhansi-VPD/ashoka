-- P0-03: Scope SeatingAllocation seatNumber uniqueness per (slotId, roomId, seatNumber)
-- Prevents collisions across distinct examination rooms sharing seat labels in the same slot.
DROP INDEX IF EXISTS "SeatingAllocation_slotId_seatNumber_key";
CREATE UNIQUE INDEX IF NOT EXISTS "SeatingAllocation_slotId_roomId_seatNumber_key"
  ON "SeatingAllocation"("slotId", "roomId", "seatNumber");
CREATE INDEX IF NOT EXISTS "SeatingAllocation_examId_studentId_roomId_idx"
  ON "SeatingAllocation"("examId", "studentId", "roomId");
