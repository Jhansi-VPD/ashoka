-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MarksWorkflowStatus" ADD VALUE 'HOD_VERIFIED';
ALTER TYPE "MarksWorkflowStatus" ADD VALUE 'SENT_BACK';

-- AlterTable
ALTER TABLE "Faculty" ADD COLUMN     "isDepartmentHead" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ExamRoom" ADD COLUMN     "centreId" UUID;

-- AlterTable
ALTER TABLE "MarksRecord" ADD COLUMN     "batchId" UUID,
ADD COLUMN     "correctionStatus" TEXT DEFAULT 'NONE',
ADD COLUMN     "enteredByFacultyId" UUID,
ADD COLUMN     "hodRemarks" TEXT,
ADD COLUMN     "hodVerifiedAt" TIMESTAMPTZ(6),
ADD COLUMN     "hodVerifiedBy" TEXT,
ADD COLUMN     "malpracticeFlag" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requestedMarks" INTEGER,
ADD COLUMN     "withheldFlag" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "RevaluationRequest" ADD COLUMN     "assignedAt" TIMESTAMPTZ(6),
ADD COLUMN     "assignedFacultyId" UUID,
ADD COLUMN     "marksDiffAlert" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "questionBreakdown" JSONB,
ADD COLUMN     "revaluationDeadline" TEXT;

-- AlterTable
ALTER TABLE "RefreshToken" ADD COLUMN     "ipAddress" TEXT,
ADD COLUMN     "userAgent" TEXT;

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "ipAddress" TEXT,
ADD COLUMN     "newValue" TEXT,
ADD COLUMN     "oldValue" TEXT;

-- CreateTable
CREATE TABLE "exam_centres" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "city" TEXT NOT NULL DEFAULT 'Gurugram',
    "status" TEXT NOT NULL DEFAULT 'Active',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exam_centres_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_faculty_authorizations" (
    "id" UUID NOT NULL,
    "examId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "batchId" UUID,
    "facultyId" UUID NOT NULL,
    "authorizedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exam_faculty_authorizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessments" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "facultyId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "maxMarks" INTEGER NOT NULL DEFAULT 25,
    "passMarks" INTEGER NOT NULL DEFAULT 10,
    "weightagePct" DOUBLE PRECISION NOT NULL DEFAULT 20,
    "date" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 60,
    "syllabusCoverage" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_marks" (
    "id" UUID NOT NULL,
    "assessmentId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "marksObtained" DOUBLE PRECISION,
    "isAbsent" BOOLEAN NOT NULL DEFAULT false,
    "isMalpractice" BOOLEAN NOT NULL DEFAULT false,
    "isWithheld" BOOLEAN NOT NULL DEFAULT false,
    "remarks" TEXT,
    "grade" TEXT,
    "passed" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMPTZ(6),
    "verifiedBy" TEXT,
    "verifiedAt" TIMESTAMPTZ(6),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assessment_marks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marks_correction_requests" (
    "id" UUID NOT NULL,
    "targetType" TEXT NOT NULL,
    "assessmentId" UUID,
    "examId" UUID,
    "subjectId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "facultyId" UUID NOT NULL,
    "oldMarks" DOUBLE PRECISION,
    "requestedMarks" DOUBLE PRECISION NOT NULL,
    "oldFlag" TEXT,
    "requestedFlag" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "reviewRemarks" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(6),

    CONSTRAINT "marks_correction_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_batches" (
    "id" UUID NOT NULL,
    "examId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "facultyId" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'EVALUATOR',
    "scriptCount" INTEGER NOT NULL DEFAULT 0,
    "deadline" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "conflictFlagged" BOOLEAN NOT NULL DEFAULT false,
    "conflictReason" TEXT,
    "assignedBy" TEXT NOT NULL,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMPTZ(6),

    CONSTRAINT "evaluation_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "script_evaluations" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "barcode" TEXT NOT NULL,
    "studentId" UUID,
    "maxMarks" INTEGER NOT NULL DEFAULT 100,
    "questionMarks" JSONB NOT NULL DEFAULT '[]',
    "totalMarks" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "remarks" TEXT,
    "evaluatedAt" TIMESTAMPTZ(6),

    CONSTRAINT "script_evaluations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invigilation_duties" (
    "id" UUID NOT NULL,
    "examId" UUID NOT NULL,
    "subjectId" UUID,
    "slotId" UUID,
    "centreId" UUID,
    "roomId" UUID NOT NULL,
    "facultyId" UUID NOT NULL,
    "date" TEXT NOT NULL,
    "shift" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'ROOM_INVIGILATOR',
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "declineReason" TEXT,
    "respondedAt" TIMESTAMPTZ(6),
    "assignedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invigilation_duties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duty_swap_requests" (
    "id" UUID NOT NULL,
    "dutyId" UUID NOT NULL,
    "fromFacultyId" UUID NOT NULL,
    "toFacultyId" UUID,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "reviewRemarks" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(6),

    CONSTRAINT "duty_swap_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hall_attendance_submissions" (
    "id" UUID NOT NULL,
    "examId" UUID NOT NULL,
    "slotId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "submittedByFacultyId" UUID NOT NULL,
    "presentCount" INTEGER NOT NULL DEFAULT 0,
    "absentCount" INTEGER NOT NULL DEFAULT 0,
    "malpracticeCount" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "submittedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hall_attendance_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "result_verification_logs" (
    "id" UUID NOT NULL,
    "examId" UUID,
    "assessmentId" UUID,
    "departmentId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "batchId" UUID,
    "scopeLabel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "comment" TEXT,
    "decidedByFacultyId" UUID NOT NULL,
    "decidedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "result_verification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_queries" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "facultyId" UUID NOT NULL,
    "subjectId" UUID,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "escalatedNote" TEXT,
    "unreadByFaculty" BOOLEAN NOT NULL DEFAULT true,
    "lastUpdatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_queries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "query_replies" (
    "id" UUID NOT NULL,
    "queryId" UUID NOT NULL,
    "senderUserId" UUID NOT NULL,
    "senderRole" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "attachmentName" TEXT,
    "attachmentUrl" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "query_replies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canned_replies" (
    "id" UUID NOT NULL,
    "facultyId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "canned_replies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "syllabus_units" (
    "id" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "facultyId" UUID,
    "unitNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "plannedDate" TEXT,
    "actualDate" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "syllabus_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "syllabus_topics" (
    "id" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "plannedDate" TEXT,
    "actualDate" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "syllabus_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_histories" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "facultyId" UUID,
    "reportType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "parameters" JSONB NOT NULL DEFAULT '{}',
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "generatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_preferences" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "inAppNotifications" BOOLEAN NOT NULL DEFAULT true,
    "emailNotifications" BOOLEAN NOT NULL DEFAULT false,
    "defaultLandingView" TEXT NOT NULL DEFAULT 'overview',
    "theme" TEXT NOT NULL DEFAULT 'light',
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "exam_centres_code_key" ON "exam_centres"("code");

-- CreateIndex
CREATE UNIQUE INDEX "exam_faculty_authorizations_examId_subjectId_facultyId_key" ON "exam_faculty_authorizations"("examId", "subjectId", "facultyId");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_marks_assessmentId_studentId_key" ON "assessment_marks"("assessmentId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "script_evaluations_barcode_key" ON "script_evaluations"("barcode");

-- CreateIndex
CREATE UNIQUE INDEX "hall_attendance_submissions_slotId_roomId_key" ON "hall_attendance_submissions"("slotId", "roomId");

-- CreateIndex
CREATE UNIQUE INDEX "syllabus_units_subjectId_unitNumber_key" ON "syllabus_units"("subjectId", "unitNumber");

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_userId_key" ON "user_preferences"("userId");

-- AddForeignKey
ALTER TABLE "ExamRoom" ADD CONSTRAINT "ExamRoom_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "exam_centres"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarksRecord" ADD CONSTRAINT "MarksRecord_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevaluationRequest" ADD CONSTRAINT "RevaluationRequest_assignedFacultyId_fkey" FOREIGN KEY ("assignedFacultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_faculty_authorizations" ADD CONSTRAINT "exam_faculty_authorizations_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_faculty_authorizations" ADD CONSTRAINT "exam_faculty_authorizations_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_faculty_authorizations" ADD CONSTRAINT "exam_faculty_authorizations_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_faculty_authorizations" ADD CONSTRAINT "exam_faculty_authorizations_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_marks" ADD CONSTRAINT "assessment_marks_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_marks" ADD CONSTRAINT "assessment_marks_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marks_correction_requests" ADD CONSTRAINT "marks_correction_requests_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marks_correction_requests" ADD CONSTRAINT "marks_correction_requests_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marks_correction_requests" ADD CONSTRAINT "marks_correction_requests_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marks_correction_requests" ADD CONSTRAINT "marks_correction_requests_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marks_correction_requests" ADD CONSTRAINT "marks_correction_requests_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_batches" ADD CONSTRAINT "evaluation_batches_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_batches" ADD CONSTRAINT "evaluation_batches_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_batches" ADD CONSTRAINT "evaluation_batches_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "script_evaluations" ADD CONSTRAINT "script_evaluations_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "evaluation_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invigilation_duties" ADD CONSTRAINT "invigilation_duties_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invigilation_duties" ADD CONSTRAINT "invigilation_duties_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invigilation_duties" ADD CONSTRAINT "invigilation_duties_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "ExamTimetableSlot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invigilation_duties" ADD CONSTRAINT "invigilation_duties_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "exam_centres"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invigilation_duties" ADD CONSTRAINT "invigilation_duties_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ExamRoom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invigilation_duties" ADD CONSTRAINT "invigilation_duties_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_swap_requests" ADD CONSTRAINT "duty_swap_requests_dutyId_fkey" FOREIGN KEY ("dutyId") REFERENCES "invigilation_duties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_swap_requests" ADD CONSTRAINT "duty_swap_requests_fromFacultyId_fkey" FOREIGN KEY ("fromFacultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_swap_requests" ADD CONSTRAINT "duty_swap_requests_toFacultyId_fkey" FOREIGN KEY ("toFacultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hall_attendance_submissions" ADD CONSTRAINT "hall_attendance_submissions_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hall_attendance_submissions" ADD CONSTRAINT "hall_attendance_submissions_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "ExamTimetableSlot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hall_attendance_submissions" ADD CONSTRAINT "hall_attendance_submissions_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ExamRoom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hall_attendance_submissions" ADD CONSTRAINT "hall_attendance_submissions_submittedByFacultyId_fkey" FOREIGN KEY ("submittedByFacultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result_verification_logs" ADD CONSTRAINT "result_verification_logs_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result_verification_logs" ADD CONSTRAINT "result_verification_logs_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result_verification_logs" ADD CONSTRAINT "result_verification_logs_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result_verification_logs" ADD CONSTRAINT "result_verification_logs_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result_verification_logs" ADD CONSTRAINT "result_verification_logs_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result_verification_logs" ADD CONSTRAINT "result_verification_logs_decidedByFacultyId_fkey" FOREIGN KEY ("decidedByFacultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_queries" ADD CONSTRAINT "student_queries_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_queries" ADD CONSTRAINT "student_queries_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_queries" ADD CONSTRAINT "student_queries_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "query_replies" ADD CONSTRAINT "query_replies_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "student_queries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "query_replies" ADD CONSTRAINT "query_replies_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canned_replies" ADD CONSTRAINT "canned_replies_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "syllabus_units" ADD CONSTRAINT "syllabus_units_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "syllabus_units" ADD CONSTRAINT "syllabus_units_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "syllabus_topics" ADD CONSTRAINT "syllabus_topics_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "syllabus_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_histories" ADD CONSTRAINT "report_histories_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

