-- Accounts Phase 1 integrity hardening (additive only; generated offline via
-- `prisma migrate diff` from the pre-Phase-1 schema; NOT applied by the audit/implementation session).
--
-- PRE-MIGRATION DATA CHECK (run manually before applying, must return 0 rows):
--   SELECT "studentId", "feeStructureId", "feeName", COUNT(*) AS dup_count
--   FROM "StudentFeeRecord"
--   GROUP BY "studentId", "feeStructureId", "feeName"
--   HAVING COUNT(*) > 1;
-- If duplicates exist, resolve them through the Accounts adjustment process
-- first. Do NOT delete financial records to satisfy this migration.
--
-- ReceiptSequence (DB-2): starts empty; the first allocated number per
-- financial year is 1 (RCP-<year>-000001). Allocation increments the row
-- inside the settlement transaction, so issued numbers are monotonic per
-- financial year and never reused. Gapless numbering is NOT guaranteed
-- (a rolled-back/failed concurrent settlement may consume serialization
-- retries) and must not be claimed. Existing random-format numbers
-- (RCP-<year>-<10000..99999>, zero-padded form differs) remain valid and
-- cannot collide with the new zero-padded sequence strings.
-- Apply only after the duplicate check above returns 0 rows, and only to
-- a non-production database during verification.

-- CreateTable
CREATE TABLE "ReceiptSequence" (
    "financialYear" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ReceiptSequence_pkey" PRIMARY KEY ("financialYear")
);

-- CreateIndex
CREATE INDEX "FeeStructure_category_semesterId_idx" ON "FeeStructure"("category", "semesterId");

-- CreateIndex
CREATE INDEX "StudentFeeRecord_studentId_status_idx" ON "StudentFeeRecord"("studentId", "status");

-- CreateIndex
CREATE INDEX "StudentFeeRecord_category_semesterId_idx" ON "StudentFeeRecord"("category", "semesterId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentFeeRecord_studentId_feeStructureId_feeName_key" ON "StudentFeeRecord"("studentId", "feeStructureId", "feeName");

-- CreateIndex
CREATE INDEX "PaymentTransaction_studentId_status_idx" ON "PaymentTransaction"("studentId", "status");

-- CreateIndex
CREATE INDEX "PaymentTransaction_status_initiatedAt_idx" ON "PaymentTransaction"("status", "initiatedAt");
