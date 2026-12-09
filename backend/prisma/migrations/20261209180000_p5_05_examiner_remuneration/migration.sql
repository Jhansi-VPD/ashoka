-- P5-05: Examiner Remuneration Management
-- Additive only: 3 new enums + 2 new tables (plus one SQL-only partial unique index).
-- No remuneration rates are seeded: amounts derive from institution-configured
-- examinerRemuneration.*Paise settings when present, otherwise a manually entered
-- approved amount captured on the claim. dutyId is polymorphic
-- (InvigilationDuty / EvaluationBatch / PracticalSession by dutyType), validated
-- in application code against the source table within the same examination.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RemunerationDutyType') THEN
    CREATE TYPE "RemunerationDutyType" AS ENUM (
      'INVIGILATION', 'EVALUATION', 'PRACTICAL_EXAMINER'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RemunerationClaimStatus') THEN
    CREATE TYPE "RemunerationClaimStatus" AS ENUM (
      'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'REVERSED'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RemunerationBasis') THEN
    CREATE TYPE "RemunerationBasis" AS ENUM (
      'RATE_CONFIGURED', 'MANUAL'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "examiner_remuneration_claims" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "claimReference" TEXT NOT NULL,
  "examId" UUID NOT NULL,
  "facultyId" UUID NOT NULL,
  "subjectId" UUID,
  "dutyType" "RemunerationDutyType" NOT NULL,
  "dutyId" UUID NOT NULL,
  "dutyRole" TEXT NOT NULL,
  "dutyDate" TEXT,
  "status" "RemunerationClaimStatus" NOT NULL DEFAULT 'SUBMITTED',
  "quantity" INTEGER NOT NULL,
  "unitPaiseSnapshot" INTEGER,
  "amountPaise" INTEGER NOT NULL,
  "calculationBasis" "RemunerationBasis" NOT NULL,
  "rateReference" TEXT,
  "claimNotes" TEXT,
  "reviewRemarks" TEXT,
  "reviewedById" TEXT,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMPTZ(6),
  "reversedById" TEXT,
  "reversedByName" TEXT,
  "reversedAt" TIMESTAMPTZ(6),
  "reversalReason" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "examiner_remuneration_claims_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "examiner_remuneration_claims_claimReference_key"
  ON "examiner_remuneration_claims"("claimReference");
CREATE INDEX IF NOT EXISTS "examiner_remuneration_claims_examId_status_idx"
  ON "examiner_remuneration_claims"("examId", "status");
CREATE INDEX IF NOT EXISTS "examiner_remuneration_claims_facultyId_status_idx"
  ON "examiner_remuneration_claims"("facultyId", "status");
-- At most one ACTIVE (non-REJECTED, non-REVERSED) claim per duty. SQL-only
-- partial index (DB-enforced under concurrent submissions; also checked in code).
CREATE UNIQUE INDEX IF NOT EXISTS "examiner_remuneration_claims_open_unique_idx"
  ON "examiner_remuneration_claims"("dutyType", "dutyId")
  WHERE "status" NOT IN ('REJECTED', 'REVERSED');

CREATE TABLE IF NOT EXISTS "examiner_remuneration_claim_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "claimId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" "RemunerationClaimStatus",
  "toStatus" "RemunerationClaimStatus",
  "actorId" TEXT,
  "actorName" TEXT NOT NULL,
  "actorRole" TEXT,
  "notes" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "examiner_remuneration_claim_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "examiner_remuneration_claim_history_claimId_createdAt_idx"
  ON "examiner_remuneration_claim_history"("claimId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'examiner_remuneration_claims_examId_fkey') THEN
    ALTER TABLE "examiner_remuneration_claims" ADD CONSTRAINT "examiner_remuneration_claims_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'examiner_remuneration_claims_facultyId_fkey') THEN
    ALTER TABLE "examiner_remuneration_claims" ADD CONSTRAINT "examiner_remuneration_claims_facultyId_fkey"
      FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'examiner_remuneration_claims_subjectId_fkey') THEN
    ALTER TABLE "examiner_remuneration_claims" ADD CONSTRAINT "examiner_remuneration_claims_subjectId_fkey"
      FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'examiner_remuneration_claim_history_claimId_fkey') THEN
    ALTER TABLE "examiner_remuneration_claim_history" ADD CONSTRAINT "examiner_remuneration_claim_history_claimId_fkey"
      FOREIGN KEY ("claimId") REFERENCES "examiner_remuneration_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
