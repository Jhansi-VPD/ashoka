export type Role = 'student' | 'faculty' | 'exam' | 'accounts' | 'admin';

export interface UserAccount {
  id: string;
  email: string;
  password: string;
  mustResetPassword?: boolean;
  name: string;
  gender?: 'Male' | 'Female' | string;
  avatarUrl?: string;
  role: Role;
  refId: string;
  active: boolean;
  permissions: string[];
  pushToken?: string;
  isDepartmentHead?: boolean;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  status: 'Active' | 'Inactive';
}

export interface AcademicYear {
  id: string;
  label: string;
  isCurrent: boolean;
  startDate?: string | null;
  endDate?: string | null;
  applicableDepartmentIds?: string[];
  applicableCourseIds?: string[];
  applicableRegulations?: string[];
  semesterMapping?: Record<string, unknown> | null;
  calendarTemplate?: Record<string, unknown> | null;
}

export interface Course {
  id: string;
  code: string;
  name: string;
  departmentId: string;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  courseId: string;
  departmentId: string;
}

export interface Semester {
  id: string;
  number: number;
  label: string;
}

export interface Batch {
  id: string;
  name: string;
  branchId: string;
  semesterId: string;
  academicYearId: string;
  classInChargeFacultyId?: string | null;
  classInCharge?: { id: string; name: string; facultyCode: string } | null;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  credits: number;
  branchId: string;
  semesterId: string;
  isElective: boolean;
  maxMarks: number;
}

export interface ProfileHistoryItem {
  id: string;
  field: string;
  previousValue: string;
  newValue: string;
  modifiedBy: string;
  modifiedAt: string;
}

export type StudentLifecycleStatus = 'Active' | 'Passed Out' | 'Discontinued' | 'Transferred' | 'Suspended';

export interface StudentStatusHistoryItem {
  id: string;
  previousStatus: StudentLifecycleStatus;
  newStatus: StudentLifecycleStatus;
  effectiveDate: string;
  reason: string;
  changedBy: string;
  changedAt: string;
}

export interface RollNumberConfig {
  id: string;
  academicYearId: string;
  courseId: string;
  branchId: string;
  prefix: string;
  yearCode: string;
  branchCode: string;
  sequenceLength: number;
  nextSequence: number;
  suffix?: string;
  active: boolean;
}

export interface StudentImportErrorItem {
  rowNumber: number;
  field: string;
  message: string;
  name?: string;
  email?: string;
}

export interface StudentImportBatch {
  id: string;
  fileName: string;
  uploadedBy: string;
  uploadedAt: string;
  totalRows: number;
  validCount: number;
  importedCount: number;
  failedCount: number;
  status: 'Validated' | 'Confirmed';
  errors: StudentImportErrorItem[];
}

export interface Student {
  id: string;
  rollNumber: string;
  registrationNumber: string;
  admissionNumber?: string;
  admissionDate?: string;
  admissionCategory?: string;
  name: string;
  dateOfBirth?: string;
  gender?: string;
  nationality?: string;
  institutionalEmail: string;
  personalEmail: string;
  mobile: string;
  emergencyContactName: string;
  emergencyContactRelation: string;
  emergencyContactNumber: string;
  address: string;
  guardianName?: string;
  guardianRelation?: string;
  guardianMobile?: string;
  guardianEmail?: string;
  previousQualification?: string;
  previousInstitution?: string;
  passingYear?: string;
  departmentId: string;
  courseId: string;
  branchId: string;
  batchId: string;
  academicYearId: string;
  semesterId: string;
  status: StudentLifecycleStatus;
  statusReason?: string;
  statusEffectiveDate?: string;
  aadhaarMasked: string;
  enrolledSubjectIds: string[];
  profileHistory: ProfileHistoryItem[];
  statusHistory?: StudentStatusHistoryItem[];
}

export interface Faculty {
  id: string;
  facultyCode: string;
  name: string;
  institutionalEmail: string;
  mobile: string;
  departmentId: string;
  designation: string;
  status: 'Active' | 'Inactive';
  isDepartmentHead?: boolean;
}

export interface FacultyAllocation {
  id: string;
  facultyId: string;
  subjectId: string;
  courseId: string;
  branchId: string;
  academicYearId: string;
  semesterId: string;
  batchId: string;
  className: string;
  status: 'Active' | 'Inactive';
  effectiveFrom: string;
}

export type AttendanceRecordStatus =
  | 'Present'
  | 'Absent'
  | 'Late'
  | 'On Duty'
  | 'Medical Leave'
  | 'Unmarked';

export interface AttendanceStatusConfig {
  code: Exclude<AttendanceRecordStatus, 'Unmarked'>;
  label: string;
  countsAsAttended: boolean;
  weight: number;
}

export interface AttendanceSession {
  id: string;
  facultyId: string;
  subjectId: string;
  batchId: string;
  timetableEntryId?: string;
  date: string;
  period: string;
  periodCount?: number;
  status: 'Draft' | 'Submitted' | 'Locked';
  submittedAt?: string;
  lockedAt?: string;
  lockedBy?: string;
  lockReason?: string;
  records: Record<string, AttendanceRecordStatus>;
  recordHistory?: Array<{
    studentId: string;
    oldStatus: string;
    newStatus: string;
    changedBy: string;
    changedAt: string;
    reason: string;
  }>;
}

export interface AttendanceCorrectionRequest {
  id: string;
  sessionId: string;
  studentId: string;
  subjectId: string;
  originalStatus: Exclude<AttendanceRecordStatus, 'Unmarked'>;
  correctedStatus: Exclude<AttendanceRecordStatus, 'Unmarked'>;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  facultyReviewDeadline?: string;
  reviewLevel?: 'Faculty' | 'Admin';
  status: 'Pending' | 'Approved' | 'Rejected';
  reviewedBy?: string;
  reviewedAt?: string;
  remarks?: string;
  approvalHistory?: Array<{
    level: 'Faculty' | 'Admin';
    decision: 'Approved' | 'Rejected';
    reviewedBy: string;
    reviewedAt: string;
    remarks?: string;
  }>;
}

export interface DocumentRequest {
  id: string;
  title: string;
  description: string;
  category: string;
  subjectId?: string;
  targetBatchId?: string;
  deadline: string;
  allowedFormats: string;
  maxSizeMb: number;
  createdBy: string;
  createdAt: string;
}

export interface StudentDocumentSubmission {
  id: string;
  requestId: string;
  studentId: string;
  fileName: string;
  fileSizeKb: number;
  submittedAt: string;
  status: 'Submitted' | 'Approved' | 'Rejected';
  remarks?: string;
  allowResubmit: boolean;
  signedUrl?: string;
  version?: number;
  history?: { version: number; fileName: string; status: string; remarks?: string; submittedAt: string }[];
}

export interface Certificate {
  id: string;
  studentId: string;
  title: string;
  type: string;
  certificateNo: string;
  issuedAt: string;
  source: 'Template' | 'Uploaded';
  fileName: string;
  signedUrl?: string;
  status?: string;
  revokeReason?: string;
}

export interface StudentRequest {
  id: string;
  studentId: string;
  type: 'Elective Change' | 'Condonation' | 'Other';
  currentSubjectId?: string;
  requestedSubjectId?: string;
  examId?: string;
  subjectId?: string;
  reason: string;
  submittedAt: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  reviewedBy?: string;
  reviewedAt?: string;
  remarks?: string;
}

export interface FeeStructure {
  id: string;
  name: string;
  category: 'Semester Fee' | 'Examination Fee' | 'Condonation Fee' | 'Revaluation Fee';
  academicYearId: string;
  courseId: string;
  branchId: string;
  semesterId: string;
  amount: number;
  dueDate: string;
  description: string;
  version: string;
  status: 'Active' | 'Inactive';
}

export interface StudentFeeRecord {
  id: string;
  studentId: string;
  feeStructureId: string;
  feeName: string;
  category: 'Semester Fee' | 'Examination Fee' | 'Condonation Fee' | 'Revaluation Fee';
  academicYearId: string;
  semesterId: string;
  examId?: string;
  assignedAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  dueDate: string;
  status: 'Unpaid' | 'Partial' | 'Paid';
  createdAt: string;
}

export type TransactionStatus =
  | 'Initiated'
  | 'Gateway Processing'
  | 'Successful'
  | 'Pending'
  | 'Failed'
  | 'Reconciliation Required'
  | 'Reconciled';

export interface PaymentTransaction {
  id: string;
  studentFeeRecordId: string;
  studentId: string;
  gatewayTxId: string;
  amount: number;
  status: TransactionStatus;
  initiatedAt: string;
  completedAt?: string;
  gatewayEventId?: string;
  reconciliationNote?: string;
  receiptNumber?: string;
}

export interface Receipt {
  id: string;
  receiptNumber: string;
  transactionId: string;
  studentId: string;
  feeName: string;
  category: string;
  amount: number;
  issuedAt: string;
}

export interface PaymentOrder {
  id: string;
  orderId: string;
  paymentId?: string;
  signature?: string;
  transactionId: string;
  studentId: string;
  studentFeeRecordId: string;
  amount: number;
  currency: 'INR';
  mode: 'dummy' | 'live';
  status: 'Created' | 'Scanned' | 'Paid' | 'Failed' | 'Refunded';
  createdAt: string;
  paidAt?: string;
  feeName: string;
  refundId?: string;
  refundAmount?: number;
  refundedAt?: string;
  refundNote?: string;
}

export type ExamStatus =
  | 'Draft'
  | 'Registration Open'
  | 'Registration Closed'
  | 'Eligibility Evaluated'
  | 'Timetable & Seating Approved'
  | 'Completed'
  | 'Results Published';

export interface Examination {
  id: string;
  name: string;
  type: 'Regular' | 'Supplementary' | 'Internal';
  academicYearId: string;
  semesterId: string;
  courseId: string;
  branchId: string;
  subjectIds: string[];
  regStart: string;
  regEnd: string;
  examStart: string;
  examEnd: string;
  shifts: string[];
  minAttendancePct: number;
  condonationAllowed: boolean;
  condonationFeeAmount: number;
  examFeeAmount: number;
  status: ExamStatus;
}

export interface ExamRegistration {
  id: string;
  examId: string;
  studentId: string;
  applicationNo: string;
  subjectIds: string[];
  feePaid: boolean;
  feeRecordId?: string;
  transactionId?: string;
  registeredAt: string;
  status: 'Pending Payment' | 'Confirmed';
}

export type EligibilityStatus =
  | 'Eligible'
  | 'Approved Override'
  | 'Attendance Shortage'
  | 'Fee Due'
  | 'Attendance & Fee Block'
  | 'Review Required'
  | 'Not Enrolled'
  | 'Ineligible';

export interface EligibilityRecord {
  id: string;
  examId: string;
  studentId: string;
  subjectId: string;
  attendedClasses: number;
  conductedClasses: number;
  attendancePct: number;
  requiredPct: number;
  outstandingFeeAmount: number;
  feeCleared: boolean;
  status: EligibilityStatus;
  reasonCode: string;
  condonationStatus: 'None' | 'Requested' | 'Approved & Paid' | 'Rejected';
  evaluatedAt: string;
  approvedBy?: string;
}

export interface ExamTimetableSlot {
  id: string;
  examId: string;
  subjectId: string;
  date: string;
  shift: 'Morning (09:30 - 12:30)' | 'Afternoon (14:00 - 17:00)';
  approved: boolean;
}

export interface ExamRoom {
  blockCode?: string | null;
  benchCount?: number | null;
  seatsPerBench?: number | null;
  plannedCapacity?: number | null;
  id: string;
  centreId?: string;
  centreCode?: string;
  centreName?: string;
  roomNumber: string;
  building: string;
  floor?: string;
  rowsCount?: number;
  columnsCount?: number;
  capacity: number;
  unavailableSeats?: string[];
  accessible: boolean;
  status: 'Available' | 'Maintenance';
}

export type SeatingPolicy = 'CONSECUTIVE' | 'RANDOM' | 'ALTERNATE' | 'INTERLEAVED';

export interface SeatingAllocation {
  id: string;
  examId: string;
  slotId: string;
  roomId: string;
  studentId: string;
  seatNumber: string;
  rowLabel?: string;
  colNumber?: number;
  benchNumber?: string | null;
  planVersion?: number;
  policy?: SeatingPolicy;
  approved: boolean;
}

export interface HallTicket {
  id: string;
  examId: string;
  studentId: string;
  ticketNumber: string;
  generatedAt: string;
  status: 'Generated' | 'Verified' | 'Published' | 'Blocked' | 'Revoked';
  version: number;
  verifiedBy?: string;
  revokeReason?: string;
}

export interface ExamDayAttendance {
  id: string;
  examId: string;
  slotId: string;
  roomId: string;
  studentId: string;
  status: 'Present' | 'Absent' | 'Malpractice';
  incidentNote?: string;
  recordedBy: string;
  recordedAt: string;
}

export type ResultCase = 'Present' | 'Absent' | 'Withheld' | 'Exempted';

export interface MarksRecord {
  id: string;
  examId: string;
  studentId: string;
  subjectId: string;
  maxMarks: number;
  marksObtained: number;
  grade: string;
  resultCase?: ResultCase;
  status: 'Draft' | 'Submitted' | 'Reviewed' | 'Approved' | 'Published';
  importBatchId?: string;
  remarks?: string;
  originalMarks?: number;
  correctionReason?: string;
  memoVersion?: number;
  correctedBy?: string;
  correctedAt?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: 'Exam' | 'Fee' | 'Attendance' | 'Document' | 'Certificate' | 'General';
  targetRoles: Role[];
  targetStudentId?: string;
  targetFacultyIds?: string[];
  targetExamId?: string;
  targetCourseId?: string;
  targetBranchId?: string;
  targetSemesterId?: string;
  targetBatchId?: string;
  createdBy: string;
  createdAt: string;
  readBy: string[];
}

export type NotificationChannel = 'IN_APP' | 'EMAIL' | 'SMS' | 'PUSH';

export interface NotificationChannelsConfig {
  IN_APP: boolean;
  EMAIL: boolean;
  SMS: boolean;
  PUSH: boolean;
}

export interface NotificationDelivery {
  id: string;
  notificationId: string;
  channel: NotificationChannel;
  recipient: string;
  status: 'Queued' | 'Delivered' | 'Skipped' | 'Failed';
  providerMessageId?: string;
  error?: string;
  sentAt?: string;
  createdAt: string;
}

export type RevaluationType = 'REVALUATION' | 'RECOUNT';

export interface RevaluationRequest {
  id: string;
  studentId: string;
  examId: string;
  subjectId: string;
  marksRecordId?: string;
  type: RevaluationType;
  status: 'Pending' | 'Paid' | 'Approved' | 'Rejected' | 'Completed';
  originalMarks: number;
  revisedMarks?: number;
  revisedGrade?: string;
  feeAmount: number;
  feePaid: boolean;
  feeRecordId?: string;
  reason?: string;
  reviewRemarks?: string;
  reviewedBy?: string;
  requestedAt: string;
  completedAt?: string;
}

export interface AuditLog {
  id: string;
  actor: string;
  role: string;
  action: string;
  module: string;
  details: string;
  timestamp: string;
}

export interface GradeBand {
  minPct: number;
  grade: string;
  passed: boolean;
}

export interface InstitutionSettings {
  institutionName: string;
  academicYear: string;
  minAttendancePct: number;
  condonationThresholdPct: number;
  roundingMethod: 'Round Nearest' | 'Floor' | 'Ceil';
  facultyDirectCorrection: boolean;
  editWindowHours: number;
  overallCalculationMethod?: 'WEIGHTED' | 'SIMPLE_AVERAGE';
  practicalCountingMode?: 'PERIOD_WISE' | 'SESSION_WISE';
  autoLockEnabled?: boolean;
  autoLockAfterHours?: number;
  attendanceStatusConfigs?: AttendanceStatusConfig[];
  resultApprovalRequired: boolean;
  examFeeAmount?: number;
  condonationFeeAmount?: number;
  revaluationFeeAmount?: number;
  revaluationWindowDays?: number;
  revaluationDiffThreshold?: number;
  notificationChannels?: NotificationChannelsConfig;
  gradeBands?: GradeBand[];
}

export interface TimetablePeriod {
  id: string;
  periodNumber: number;
  name: string;
  startTime: string;
  endTime: string;
  periodType: 'CLASS' | 'BREAK';
}

export interface ClassTimetableVersion {
  id: string;
  academicYearId: string;
  courseId: string;
  branchId: string;
  semesterId: string;
  batchId: string;
  versionNumber: number;
  creationMethod: 'MANUAL' | 'AUTO_GENERATED';
  status: 'Draft' | 'Under Review' | 'Approved' | 'Published' | 'Superseded';
  effectiveFrom: string;
  effectiveTo: string;
  createdBy: string;
  approvedBy?: string;
  publishedAt?: string;
}

export interface ClassTimetableEntry {
  id: string;
  versionId: string;
  subjectId: string;
  facultyId: string;
  batchId: string;
  roomLabel: string;
  dayOfWeek: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';
  classType: 'THEORY' | 'LAB' | 'PRACTICAL' | 'TUTORIAL';
  periodNumbers: number[];
  startTime: string;
  endTime: string;
}

export interface TimetableChangeRequest {
  id: string;
  entryId: string;
  requestedBy: string;
  proposedDay: ClassTimetableEntry['dayOfWeek'];
  proposedPeriods: number[];
  proposedRoom: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  reviewedBy?: string;
  remarks?: string;
}

export interface InternalAssessmentComponent {
  id: string;
  subjectId: string;
  semesterId: string;
  name: string;
  componentType: 'ASSIGNMENT' | 'TEST' | 'PRACTICAL' | 'PROJECT' | 'INTERNSHIP' | 'OTHER';
  maxMarks: number;
  weightagePct: number;
  createdBy: string;
}

export interface InternalAssessmentEntry {
  id: string;
  componentId: string;
  studentId: string;
  subjectId: string;
  semesterId: string;
  sourceAssignmentId?: string;
  maxMarks: number;
  marksAwarded: number;
  remarks?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface InternalAssessmentResult {
  id: string;
  studentId: string;
  subjectId: string;
  semesterId: string;
  totalMarks: number;
  maxMarks: number;
  breakdown: Array<{ componentId: string; name: string; componentType: string; maxMarks: number; marksAwarded: number }>;
  calculatedAt: string;
  history?: Array<{ previousTotal: number; updatedTotal: number; reason: string; changedBy: string; changedAt: string }>;
}

export type AssignmentSubmissionStatus =
  | 'Assigned'
  | 'Submitted'
  | 'Late Submitted'
  | 'Under Review'
  | 'Evaluated'
  | 'Returned'
  | 'Missing';

export interface AssignmentItem {
  id: string;
  title: string;
  description: string;
  subjectId: string;
  batchId: string;
  facultyId: string;
  academicYearId: string;
  semesterId: string;
  internalAssessmentComponentId?: string;
  maxMarks: number;
  assignedDate: string;
  dueDate: string;
  allowedFileTypes: string[];
  maxFileSizeMb: number;
  allowResubmission: boolean;
  allowLateSubmission: boolean;
  attachmentFileName?: string;
  status: 'Draft' | 'Published' | 'Closed' | 'Cancelled';
}

export interface AssignmentRecipient {
  id: string;
  assignmentId: string;
  studentId: string;
  assignedAt: string;
  individualDeadline?: string;
  submissionStatus: AssignmentSubmissionStatus;
}

export interface AssignmentSubmission {
  id: string;
  assignmentId: string;
  studentId: string;
  versionNumber: number;
  fileName: string;
  fileType: string;
  fileSizeKb: number;
  storageKey: string;
  submittedAt: string;
  submissionStatus: AssignmentSubmissionStatus;
  isLate: boolean;
  isLatestVersion: boolean;
  history?: Array<{ versionNumber: number; action: string; details: string; recordedAt: string }>;
}

export interface AssignmentExtension {
  id: string;
  assignmentId: string;
  studentId: string;
  originalDeadline: string;
  extendedDeadline: string;
  extensionReason: string;
  approvedBy: string;
  approvedAt: string;
  status: 'Approved';
}

export interface AssignmentEvaluation {
  id: string;
  assignmentId: string;
  studentId: string;
  submissionId?: string;
  internalAssessmentComponentId?: string;
  maxMarks: number;
  marksAwarded: number;
  feedback?: string;
  evaluationStatus: 'Not Evaluated' | 'Draft' | 'Finalized' | 'Published';
  evaluatedBy: string;
  evaluatedAt: string;
  finalizedAt?: string;
  publishedAt?: string;
  history?: Array<{ previousMarks?: number; updatedMarks: number; changedBy: string; reason: string; changedAt: string }>;
}

export type CurriculumSemesterType = 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR';
export type CurriculumComponentCategory = 'CORE' | 'ELECTIVE' | 'MAJOR_PROJECT' | 'INTERNSHIP';
export type ProjectInternshipStatus =
  | 'Configured'
  | 'Submitted'
  | 'Under Review'
  | 'Approved'
  | 'In Progress'
  | 'Final Submitted'
  | 'Evaluated';

export interface CurriculumStructure {
  id: string;
  academicYearId: string;
  courseId: string;
  branchId?: string;
  regulationName: string;
  name: string;
  isActive: boolean;
}

export interface CurriculumSemester {
  id: string;
  curriculumStructureId: string;
  semesterId: string;
  semesterNumber: number;
  structureType: CurriculumSemesterType;
  hasCoreSubjects: boolean;
  hasElectives: boolean;
  hasMajorProject: boolean;
  hasInternship: boolean;
  minElectives: number;
  maxElectives: number;
  selectionStartDate?: string;
  selectionEndDate?: string;
  changeDeadlineDate?: string;
  notes?: string;
}

export interface CurriculumSubject {
  id: string;
  curriculumSemesterId: string;
  subjectId: string;
  category: CurriculumComponentCategory;
  electiveGroupId?: string;
  credits: number;
  isMandatory: boolean;
}

export interface ElectiveGroup {
  id: string;
  curriculumSemesterId: string;
  academicYearId: string;
  courseId: string;
  branchId: string;
  semesterId: string;
  name: string;
  minSelections: number;
  maxSelections: number;
  selectionStartDate?: string;
  selectionEndDate?: string;
  changeDeadlineDate?: string;
  isActive: boolean;
}

export interface ElectiveOption {
  id: string;
  electiveGroupId: string;
  subjectId: string;
  facultyId?: string;
  maxCapacity?: number;
  prerequisiteSubjectIds: string[];
  isActive: boolean;
}

export interface StudentElectiveSelection {
  id: string;
  studentId: string;
  semesterId: string;
  electiveGroupId: string;
  electiveOptionId: string;
  subjectId: string;
  status: 'Draft' | 'Submitted' | 'Confirmed' | 'Changed';
  selectedAt: string;
  confirmedBy?: string;
  confirmedAt?: string;
}

export interface ElectiveChangeRequest {
  id: string;
  studentId: string;
  semesterId: string;
  electiveGroupId?: string;
  currentSubjectId: string;
  requestedSubjectId: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  reviewedBy?: string;
  reviewedAt?: string;
  remarks?: string;
  submittedAt: string;
}

export interface MajorProject {
  id: string;
  studentId: string;
  academicYearId: string;
  semesterId: string;
  internalAssessmentComponentId?: string;
  title: string;
  description: string;
  domain?: string;
  status: ProjectInternshipStatus;
  maxMarks: number;
  marksAwarded?: number;
  remarks?: string;
  submittedAt: string;
  evaluatedAt?: string;
}

export interface ProjectSupervisorAssignment {
  id: string;
  majorProjectId: string;
  facultyId: string;
  assignedBy: string;
  assignedAt: string;
  isActive: boolean;
}

export interface ProjectMilestone {
  id: string;
  majorProjectId: string;
  title: string;
  description?: string;
  dueDate?: string;
  status: 'Pending' | 'Completed';
  sortOrder: number;
}

export interface ProjectSubmission {
  id: string;
  majorProjectId: string;
  submissionType: 'PROPOSAL' | 'PROGRESS' | 'DELIVERABLE' | 'FINAL_REPORT';
  fileName: string;
  notes?: string;
  submittedAt: string;
}

export interface ProjectReview {
  id: string;
  majorProjectId: string;
  facultyId: string;
  milestoneId?: string;
  reviewDate: string;
  feedback: string;
  progressPct: number;
  status: 'Satisfactory' | 'Needs Revision' | 'Approved';
}

export interface InternshipRecord {
  id: string;
  studentId: string;
  academicYearId: string;
  semesterId: string;
  internalAssessmentComponentId?: string;
  organizationName: string;
  roleTitle: string;
  location?: string;
  startDate: string;
  endDate: string;
  durationWeeks: number;
  externalMentorName?: string;
  externalMentorContact?: string;
  status: ProjectInternshipStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  maxMarks: number;
  marksAwarded?: number;
}

export interface InternshipSupervisorAssignment {
  id: string;
  internshipRecordId: string;
  facultyId: string;
  assignedBy: string;
  assignedAt: string;
  isActive: boolean;
}

export interface InternshipSubmission {
  id: string;
  internshipRecordId: string;
  documentType: 'OFFER_LETTER' | 'PROGRESS_LOG' | 'COMPLETION_CERTIFICATE' | 'FINAL_REPORT';
  fileName: string;
  notes?: string;
  submittedAt: string;
}

export interface InternshipEvaluation {
  id: string;
  internshipRecordId: string;
  evaluatorName: string;
  supervisorMarks: number;
  vivaMarks: number;
  reportMarks: number;
  totalMarks: number;
  maxMarks: number;
  feedback?: string;
  finalized: boolean;
  evaluatedAt: string;
}

export interface CmsState {
  users: UserAccount[];
  departments: Department[];
  academicYears: AcademicYear[];
  courses: Course[];
  branches: Branch[];
  semesters: Semester[];
  batches: Batch[];
  subjects: Subject[];
  students: Student[];
  rollNumberConfigs: RollNumberConfig[];
  studentImportBatches: StudentImportBatch[];
  faculty: Faculty[];
  facultyAllocations: FacultyAllocation[];
  timetablePeriods: TimetablePeriod[];
  classTimetableVersions: ClassTimetableVersion[];
  classTimetableEntries: ClassTimetableEntry[];
  timetableChangeRequests: TimetableChangeRequest[];
  attendanceSessions: AttendanceSession[];
  attendanceCorrections: AttendanceCorrectionRequest[];
  documentRequests: DocumentRequest[];
  documentSubmissions: StudentDocumentSubmission[];
  certificates: Certificate[];
  studentRequests: StudentRequest[];
  feeStructures: FeeStructure[];
  studentFeeRecords: StudentFeeRecord[];
  transactions: PaymentTransaction[];
  receipts: Receipt[];
  paymentOrders?: PaymentOrder[];
  examinations: Examination[];
  examRegistrations: ExamRegistration[];
  eligibilityRecords: EligibilityRecord[];
  timetableSlots: ExamTimetableSlot[];
  examRooms: ExamRoom[];
  seatingAllocations: SeatingAllocation[];
  hallTickets: HallTicket[];
  examDayAttendance: ExamDayAttendance[];
  marksRecords: MarksRecord[];
  internalAssessmentComponents: InternalAssessmentComponent[];
  internalAssessmentEntries: InternalAssessmentEntry[];
  internalAssessmentResults: InternalAssessmentResult[];
  assignments: AssignmentItem[];
  assignmentRecipients: AssignmentRecipient[];
  assignmentSubmissions: AssignmentSubmission[];
  assignmentExtensions: AssignmentExtension[];
  assignmentEvaluations: AssignmentEvaluation[];
  curriculumStructures?: CurriculumStructure[];
  curriculumSemesters?: CurriculumSemester[];
  curriculumSubjects?: CurriculumSubject[];
  electiveGroups?: ElectiveGroup[];
  electiveOptions?: ElectiveOption[];
  studentElectiveSelections?: StudentElectiveSelection[];
  electiveChangeRequests?: ElectiveChangeRequest[];
  majorProjects?: MajorProject[];
  projectSupervisors?: ProjectSupervisorAssignment[];
  projectMilestones?: ProjectMilestone[];
  projectSubmissions?: ProjectSubmission[];
  projectReviews?: ProjectReview[];
  internshipRecords?: InternshipRecord[];
  internshipSupervisors?: InternshipSupervisorAssignment[];
  internshipSubmissions?: InternshipSubmission[];
  internshipEvaluations?: InternshipEvaluation[];
  notifications: NotificationItem[];
  notificationDeliveries?: NotificationDelivery[];
  revaluationRequests?: RevaluationRequest[];
  auditLogs: AuditLog[];
  settings: InstitutionSettings;
}
