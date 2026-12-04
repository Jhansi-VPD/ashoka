-- Technical Specification v2.0 Extensions (idempotent)

ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'EXAM_ADMIN';

ALTER TABLE "ExamRegistration"
  ADD COLUMN IF NOT EXISTS "attemptNumber" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "originExamId" UUID;

ALTER TABLE "ExamRoom"
  ADD COLUMN IF NOT EXISTS "unavailableSeats" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "elective_change_requests"
  ADD COLUMN IF NOT EXISTS "examId" UUID,
  ADD COLUMN IF NOT EXISTS "attendancePctSnapshot" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "examRegistrationStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "effectiveDate" TEXT,
  ADD COLUMN IF NOT EXISTS "workflowStatus" TEXT NOT NULL DEFAULT 'SUBMITTED';

CREATE TABLE IF NOT EXISTS "elective_change_request_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "requestId" UUID NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "actorId" TEXT,
  "actorRole" TEXT,
  "remarks" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "elective_change_request_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "elective_change_request_history_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "elective_change_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "attendance_adjustments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "studentId" UUID NOT NULL,
  "semesterId" UUID NOT NULL,
  "sourceSubjectId" UUID NOT NULL,
  "targetSubjectId" UUID NOT NULL,
  "electiveChangeRequestId" UUID NOT NULL,
  "creditedWeightedSessions" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "creditedConductedSessions" INTEGER NOT NULL DEFAULT 0,
  "policyMode" TEXT NOT NULL DEFAULT 'CARRY_FORWARD',
  "approvedBy" TEXT NOT NULL,
  "approvedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_adjustments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_adjustments_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_adjustments_electiveChangeRequestId_targetSubjectId_key"
  ON "attendance_adjustments"("electiveChangeRequestId", "targetSubjectId");

CREATE TABLE IF NOT EXISTS "examination_shift_configurations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "academicYearId" UUID,
  "shiftCode" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL,
  "reportingTime" TEXT NOT NULL,
  "durationMinutes" INTEGER NOT NULL DEFAULT 180,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "examination_shift_configurations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "examination_shift_configurations_shiftCode_label_key"
  ON "examination_shift_configurations"("shiftCode", "label");

CREATE TABLE IF NOT EXISTS "examination_generation_batches" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "examId" UUID NOT NULL,
  "generatedBy" TEXT NOT NULL,
  "policyConfigJson" JSONB,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "totalStudents" INTEGER NOT NULL DEFAULT 0,
  "unallocatedCount" INTEGER NOT NULL DEFAULT 0,
  "conflictCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "examination_generation_batches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "examination_generation_batches_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "examination_shift_allocations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "generationBatchId" UUID,
  "examId" UUID NOT NULL,
  "subjectId" UUID NOT NULL,
  "shiftConfigId" UUID NOT NULL,
  "examDate" TEXT NOT NULL,
  "roomIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "examination_shift_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "examination_shift_allocations_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "examination_shift_allocations_shiftConfigId_fkey" FOREIGN KEY ("shiftConfigId") REFERENCES "examination_shift_configurations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "examination_shift_allocations_generationBatchId_fkey" FOREIGN KEY ("generationBatchId") REFERENCES "examination_generation_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "examination_shift_allocations_examId_subjectId_key"
  ON "examination_shift_allocations"("examId", "subjectId");

CREATE TABLE IF NOT EXISTS "examination_generation_conflicts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "batchId" UUID NOT NULL,
  "conflictType" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'CRITICAL',
  "subjectIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "studentIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "roomId" TEXT,
  "description" TEXT NOT NULL,
  "resolved" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "examination_generation_conflicts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "examination_generation_conflicts_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "examination_generation_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "seating_generation_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "seatingPlanId" UUID NOT NULL,
  "batchId" UUID,
  "slotDate" TEXT NOT NULL,
  "shiftConfigId" UUID,
  "adjacencyMode" TEXT NOT NULL DEFAULT 'HORIZONTAL',
  "usableCapacity" INTEGER NOT NULL DEFAULT 0,
  "requiredCandidates" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'SUCCESS',
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "seating_generation_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seating_generation_logs_seatingPlanId_fkey" FOREIGN KEY ("seatingPlanId") REFERENCES "SeatingPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "student_archive_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "studentId" UUID NOT NULL,
  "graduationAcademicYearId" UUID,
  "graduatedAt" TEXT NOT NULL,
  "finalCgpa" DOUBLE PRECISION,
  "totalCreditsEarned" INTEGER NOT NULL DEFAULT 0,
  "backlogsPending" INTEGER NOT NULL DEFAULT 0,
  "archivedBy" TEXT NOT NULL,
  "readOnlyVerified" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_archive_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_archive_records_studentId_key" UNIQUE ("studentId"),
  CONSTRAINT "student_archive_records_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "condonation_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "studentId" UUID NOT NULL,
  "examId" UUID NOT NULL,
  "subjectId" UUID,
  "eligibilityRecordId" UUID,
  "attendancePctAtReq" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL,
  "supportingDocUri" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "condonation_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "condonation_requests_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "condonation_requests_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "condonation_approvals" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "condonationRequestId" UUID NOT NULL,
  "approved" BOOLEAN NOT NULL,
  "feeRecordId" UUID,
  "feeClearedSnapshot" BOOLEAN NOT NULL DEFAULT false,
  "approverId" TEXT,
  "approverRole" TEXT,
  "remarks" TEXT,
  "decidedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "condonation_approvals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "condonation_approvals_condonationRequestId_key" UNIQUE ("condonationRequestId"),
  CONSTRAINT "condonation_approvals_condonationRequestId_fkey" FOREIGN KEY ("condonationRequestId") REFERENCES "condonation_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
