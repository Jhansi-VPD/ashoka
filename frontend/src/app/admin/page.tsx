'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  Lock,
  Settings,
  Shield,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
import type { AcademicSubTab } from '@/components/admin/AcademicConfigPanel';
import { TimetableManagementWorkspace } from '@/components/admin/TimetableManagementWorkspace';
import {
  ActionTile,
  Badge,
  Card,
  EmptyState,
  KeepAliveTab,
  Modal,
  NotificationTimeline,
  PaginationBar,
  SectionHeader,
  StatCard,
  TabPanelFallback,
  TableWrap,
  Toast,
  WelcomeBanner,
  Select,
} from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  addClassTimetableEntryApi,
  adjustStudentFeeApi,
  approveClassTimetableApi,
  approveStudentRequestAdminApi,
  approveTimetableChangeRequestApi,
  autoGenerateClassTimetableApi,
  autoLockAttendanceSessionsApi,
  bulkCreateFacultyAdminApi,
  bulkEnrolStudentsApi,
  confirmStudentImportApi,
  createAdminUserApi,
  createClassTimetableVersionApi,
  createCircularApi,
  createDocumentRequestApi,
  createFacultyAdminApi,
  dedupePortalLoad,
  deleteAdminUserApi,
  deleteClassTimetableVersionApi,
  deleteDocumentRequestAdminApi,
  deleteFacultyAllocationAdminApi,
  deleteRollConfigApi,
  deleteTimetablePeriodApi,
  createFacultyAllocationAdminApi,
  createStudentAdminApi,
  createTimetablePeriodApi,
  dispatchNotificationApi,
  downloadAdminReportCsvApi,
  enrolStudentAcademicApi,
  fetchBackendNotificationsApi,
  fetchMasterRefsApi,
  getAdminAssignmentsOverviewApi,
  getAdminDashboardStatsApi,
  getInstitutionSettingsApi,
  issueCertificateAdminApi,
  listAdminQueriesApi,
  listAdminUsersApi,
  listAllCertificatesAdminApi,
  listAttendanceCorrectionsApi,
  listAttendanceSessionsApi,
  listAttendanceShortagesAdminApi,
  listAuditLogsApi,
  listBackendExaminationsApi,
  listBatchesApi,
  setBatchClassInChargeApi,
  listClassTimetableVersionsApi,
  listCurriculumStructuresApi,
  listDepartmentsApi,
  listDocumentRequestsAdminApi,
  listElectiveOverviewApi,
  listExamEligibilityApi,
  listExamRegistrationsApi,
  listExamRoomsApi,
  listExamSeatingApi,
  listExamTimetableSlotsApi,
  listFacultyAdminApi,
  listFacultyAllocationsAdminApi,
  listFeeExtensionRequestsApi,
  listFeeStructuresApi,
  listFeeTransactionsAdminApi,
  listInternshipsAdminApi,
  listMajorProjectsAdminApi,
  listBatchNotificationDeliveriesApi,
  listRollConfigsApi,
  listStudentDocumentsAdminApi,
  listStudentFeesAdminApi,
  listStudentImportBatchesApi,
  listStudentRequestsAdminApi,
  listStudentsAdminApi,
  listTimetableChangeRequestsApi,
  listTimetablePeriodsApi,
  lockAttendanceSessionApi,
  markBackendNotificationReadApi,
  openProtectedFile,
  publishClassTimetableVersionApi,
  putInstitutionSettingApi,
  rejectClassTimetableVersionApi,
  rejectStudentRequestAdminApi,
  rejectTimetableChangeRequestApi,
  removeClassTimetableEntryApi,
  replyAdminQueryApi,
  resetAdminUserPasswordApi,
  resetFacultyPasswordAdminApi,
  resetStudentPasswordAdminApi,
  reviewAttendanceCorrectionApi,
  reviewDocumentSubmissionApi,
  revokeCertificateAdminApi,
  submitClassTimetableApi,
  updateAdminQueryStatusApi,
  updateAdminUserApi,
  updateClassTimetableEntryApi,
  updateFacultyAdminApi,
  updateFacultyAllocationAdminApi,
  updateStudentAdminApi,
  updateStudentLifecycleStatusApi,
  upsertRollConfigApi,
  validateClassTimetableVersionApi,
  validateStudentImportApi,
} from '@/lib/apiClient';
import {
  ALLOWED_FACULTY_DESIGNATIONS,
  computeAttendancePct,
  DEFAULT_ATTENDANCE_STATUS_CONFIGS,
  DEFAULT_GRADE_BANDS,
  DEFAULT_INITIAL_PASSWORD,
  detectClassTimetableConflicts,
  downloadCsv,
  downloadXlsx,
  fileToBase64,
  formatCurrency,
  formatRollNumberFromConfig,
  parseFacultyCsvText,
  parseFacultyHodFlag,
  parseFacultySpreadsheetFile,
  parseStudentCsvText,
  parseStudentSpreadsheetFile,
  type FacultyFieldErrors,
  type FacultyFormField,
  type StudentFieldErrors,
  type StudentFormField,
  validateEmailValue,
  validateFacultyFormFields,
  validateMobileValue,
  validatePersonNameValue,
  validateStudentFormFields,
} from '@/lib/cmsUtils';
import { apiRequest } from '@/lib/apiClient';
import {
  AttendanceSession,
  AttendanceStatusConfig,
  AuditLog,
  Certificate,
  ClassTimetableEntry,
  ClassTimetableVersion,
  CmsState,
  CurriculumComponentCategory,
  ElectiveChangeRequest,
  ElectiveGroup,
  ElectiveOption,
  FeeStructure,
  GradeBand,
  InstitutionSettings,
  NotificationChannelsConfig,
  NotificationDelivery,
  NotificationItem,
  Role,
  RollNumberConfig,
  Student,
  StudentLifecycleStatus,
  StudentStatusHistoryItem,
  TimetablePeriod,
} from '@/types/cms';

const CertificatePreviewCard = dynamic(
  () => import('@/components/certificates/CertificatePreviewCard').then((m) => m.CertificatePreviewCard),
  { loading: () => <TabPanelFallback /> },
);
const AdminCalendarOversightPanel = dynamic(
  () => import('@/components/calendar/AdminCalendarOversightPanel').then((m) => m.AdminCalendarOversightPanel),
  { loading: () => <TabPanelFallback /> },
);
const AdminFeeExtensionsPanel = dynamic(
  () => import('@/components/exam/AdminExamStagesPanel').then((m) => m.AdminFeeExtensionsPanel),
  { loading: () => <TabPanelFallback /> },
);
const AdminResultApprovalPanel = dynamic(
  () => import('@/components/exam/AdminExamStagesPanel').then((m) => m.AdminResultApprovalPanel),
  { loading: () => <TabPanelFallback /> },
);
const ExamAdminElectiveQueuePanel = dynamic(
  () => import('@/components/exam/TechSpecV2Panels').then((m) => m.ExamAdminElectiveQueuePanel),
  { loading: () => <TabPanelFallback /> },
);
const PassedOutArchiveSearchPanel = dynamic(
  () => import('@/components/exam/TechSpecV2Panels').then((m) => m.PassedOutArchiveSearchPanel),
  { loading: () => <TabPanelFallback /> },
);
const PendingPolicyConfigPanel = dynamic(
  () => import('@/components/exam/TechSpecV2Panels').then((m) => m.PendingPolicyConfigPanel),
  { loading: () => <TabPanelFallback /> },
);
const AcademicConfigPanel = dynamic(
  () => import('@/components/admin/AcademicConfigPanel').then((m) => m.AcademicConfigPanel),
  { loading: () => <TabPanelFallback /> },
);
const AdminResultVerification = dynamic(
  () => import('@/components/admin/AdminResultVerification').then((m) => m.AdminResultVerification),
  { loading: () => <TabPanelFallback /> },
);
const ExamFacultyBridge = dynamic(
  () => import('@/components/admin/ExamFacultyBridge').then((m) => m.ExamFacultyBridge),
  { loading: () => <TabPanelFallback /> },
);

const STATUS_LABEL_MAP: Record<string, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  PASSED_OUT: 'Passed Out',
  DISCONTINUED: 'Discontinued',
  TRANSFERRED: 'Transferred',
  SUSPENDED: 'Suspended',
  DETAINED: 'Detained',
  PENDING: 'Pending',
  PENDING_FACULTY_REVIEW: 'Pending',
  PENDING_ADMIN_REVIEW: 'Pending',
  PENDING_VERIFICATION: 'Pending Verification',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  DRAFT: 'Draft',
  UNDER_REVIEW: 'Under Review',
  PUBLISHED: 'Published',
  SUPERSEDED: 'Superseded',
  SUBMITTED: 'Submitted',
  LOCKED: 'Locked',
  IN_PROGRESS: 'In Progress',
  FINAL_SUBMITTED: 'Final Submitted',
  EVALUATED: 'Evaluated',
  CHANGED: 'Changed',
  CONFIRMED: 'Confirmed',
  PAID: 'Paid',
  UNPAID: 'Unpaid',
  PARTIAL: 'Partial',
  OVERDUE: 'Overdue',
  WAIVED: 'Waived',
  ELIGIBLE: 'Eligible',
  INELIGIBLE: 'Ineligible',
  APPROVED_OVERRIDE: 'Approved Override',
  ATTENDANCE_SHORTAGE: 'Attendance Shortage',
  FEE_DUE: 'Fee Due',
  ATTENDANCE_AND_FEE_BLOCK: 'Attendance & Fee Block',
  REVIEW_REQUIRED: 'Review Required',
  NOT_ENROLLED: 'Not Enrolled',
  NONE: 'None',
  REQUESTED: 'Requested',
  APPROVED_AND_PAID: 'Approved & Paid',
  INITIATED: 'Initiated',
  GATEWAY_PROCESSING: 'Gateway Processing',
  SUCCESSFUL: 'Successful',
  FAILED: 'Failed',
  RECONCILIATION_REQUIRED: 'Reconciliation Required',
  RECONCILED: 'Reconciled',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  OPEN: 'Open',
  ESCALATED: 'Escalated',
  RESOLVED: 'Resolved',
  HOD_VERIFIED: 'HOD Verified',
  REVIEWED: 'Reviewed',
  SENT_BACK: 'Sent Back',
  ISSUED: 'Issued',
  REVOKED: 'Revoked',
  REPLACED: 'Replaced',
  DELIVERED: 'Delivered',
  SKIPPED: 'Skipped',
  SEMESTER_FEE: 'Semester Fee',
  EXAMINATION_FEE: 'Examination Fee',
  CONDONATION_FEE: 'Condonation Fee',
  REVALUATION_FEE: 'Revaluation Fee',
  GENERAL: 'General',
  ACADEMIC: 'Academic',
  EXAM: 'Exam',
  ATTENDANCE: 'Attendance',
  FEE: 'Fee',
  DOCUMENT: 'Document',
  EMERGENCY: 'Emergency',
  PRESENT: 'Present',
  ABSENT: 'Absent',
  LATE: 'Late',
  ON_DUTY: 'On Duty',
  MEDICAL_LEAVE: 'Medical Leave',
};

const toUiStatus = (val?: string | null): string => {
  if (!val) return '';
  return STATUS_LABEL_MAP[val] ?? val;
};

const toBackendLifecycleStatus = (label: StudentLifecycleStatus): 'ACTIVE' | 'DISCONTINUED' | 'PASSED_OUT' | 'SUSPENDED' | 'TRANSFERRED' => {
  if (label === 'Passed Out') return 'PASSED_OUT';
  if (label === 'Discontinued') return 'DISCONTINUED';
  if (label === 'Suspended') return 'SUSPENDED';
  if (label === 'Transferred') return 'TRANSFERRED';
  return 'ACTIVE';
};

const toBackendRole = (r: Role): string => {
  if (r === 'student') return 'STUDENT';
  if (r === 'faculty') return 'FACULTY';
  if (r === 'exam') return 'EXAMINATION';
  if (r === 'accounts') return 'ACCOUNTS';
  return 'SUPER_ADMIN';
};

const EMPTY_ADMIN_STATE: CmsState = {
  users: [],
  departments: [],
  academicYears: [],
  courses: [],
  branches: [],
  semesters: [],
  batches: [],
  subjects: [],
  curriculumStructures: [],
  curriculumSemesters: [],
  electiveGroups: [],
  electiveOptions: [],
  studentElectiveSelections: [],
  electiveChangeRequests: [],
  majorProjects: [],
  projectSupervisors: [],
  internshipRecords: [],
  internshipSupervisors: [],
  internalAssessmentComponents: [],
  internalAssessmentEntries: [],
  internalAssessmentResults: [],
  assignments: [],
  assignmentRecipients: [],
  assignmentSubmissions: [],
  assignmentEvaluations: [],
  assignmentExtensions: [],
  students: [],
  studentImportBatches: [],
  rollNumberConfigs: [],
  faculty: [],
  facultyAllocations: [],
  timetablePeriods: [],
  classTimetableVersions: [],
  classTimetableEntries: [],
  timetableChangeRequests: [],
  attendanceSessions: [],
  attendanceCorrections: [],
  documentRequests: [],
  documentSubmissions: [],
  certificates: [],
  feeStructures: [],
  studentFeeRecords: [],
  transactions: [],
  receipts: [],
  examinations: [],
  examRegistrations: [],
  eligibilityRecords: [],
  examRooms: [],
  timetableSlots: [],
  seatingAllocations: [],
  examDayAttendance: [],
  hallTickets: [],
  marksRecords: [],
  revaluationRequests: [],
  notifications: [],
  notificationDeliveries: [],
  studentRequests: [],
  auditLogs: [],
  settings: {
    institutionName: 'Ashoka Institute of Technology',
    academicYear: '2026-2027',
    minAttendancePct: 75,
    condonationThresholdPct: 65,
    roundingMethod: 'Round Nearest',
    facultyDirectCorrection: false,
    editWindowHours: 48,
    overallCalculationMethod: 'WEIGHTED',
    practicalCountingMode: 'PERIOD_WISE',
    autoLockEnabled: false,
    autoLockAfterHours: 72,
    examFeeAmount: 2500,
    condonationFeeAmount: 1500,
    revaluationFeeAmount: 1500,
    revaluationWindowDays: 7,
    resultApprovalRequired: true,
    notificationChannels: { IN_APP: true, EMAIL: false, SMS: false, PUSH: false },
    attendanceStatusConfigs: DEFAULT_ATTENDANCE_STATUS_CONFIGS,
    gradeBands: DEFAULT_GRADE_BANDS,
  },
};

let adminReloadNonce = 0;

export default function AdminDashboardPage() {
  const { currentUser } = useCms();
  const [liveState, setLiveState] = useState<CmsState>(EMPTY_ADMIN_STATE);
  const [adminLoading, setAdminLoading] = useState(true);
  const [shortageRows, setShortageRows] = useState<
    Array<{
      student: { id: string; rollNumber: string; name: string; batchId: string };
      subject: { id: string; code: string; name: string } | undefined;
      attended: number;
      conducted: number;
      pct: number;
    }>
  >([]);
  const [assignmentOverview, setAssignmentOverview] = useState<
    Array<{
      id: string;
      title: string;
      status: string;
      dueDate: string;
      maxMarks: number;
      recipientCount: number;
      submittedCount: number;
      evaluatedCount: number;
      extensionCount: number;
      subject: { code: string; name: string };
      batch: { name: string };
      faculty: { name: string };
    }>
  >([]);
  const [tab, setTab] = useState('overview');
  const [acadSubTab, setAcadSubTab] = useState<AcademicSubTab>('departments');
  const [toast, setToast] = useState<string | null>(null);
  const state = liveState;

  // Student management sub-navigation & forms
  const [stuView, setStuView] = useState<'directory' | 'register' | 'bulk' | 'enrolments' | 'certificates' | 'archive'>('directory');
  const [stuPage, setStuPage] = useState(1);
  const lastAdminLoadedKeyRef = useRef<string | null>(null);
  const lastAdminSecondaryKeyRef = useRef<string | null>(null);
  const [coreLoading, setCoreLoading] = useState(true);
  const [coreError, setCoreError] = useState<string | null>(null);
  const [secondaryError, setSecondaryError] = useState<string | null>(null);
  const currentUserId = currentUser?.id ?? null;
  const [stuTotal, setStuTotal] = useState(0);
  // Changes after every save so lists reload with fresh data, never a stale in-flight load.
  const [stuCounts, setStuCounts] = useState<{ active: number; passedOut: number; certificates: number } | null>(null);
  const [stuQuery, setStuQuery] = useState('');
  const [stuDeptFilter, setStuDeptFilter] = useState('');
  const [stuBranchFilter, setStuBranchFilter] = useState('');
  const [stuBatchFilter, setStuBatchFilter] = useState('');
  const [stuSemFilter, setStuSemFilter] = useState('');
  const [stuStatusFilter, setStuStatusFilter] = useState<string>('Active');
  const [stuDirPage, setStuDirPage] = useState(1);
  const [stuDirPageSize, setStuDirPageSize] = useState(10);
  const [stuExportMenuOpen, setStuExportMenuOpen] = useState(false);
  const stuExportMenuRef = useRef<HTMLDivElement | null>(null);
  const [newStuRollNo, setNewStuRollNo] = useState('');
  const [newStuName, setNewStuName] = useState('');
  const [newStuEmail, setNewStuEmail] = useState('');
  const [newStuMobile, setNewStuMobile] = useState('');
  const [newStuDob, setNewStuDob] = useState('');
  const [newStuGender, setNewStuGender] = useState('');
  const [newStuAdmissionNo, setNewStuAdmissionNo] = useState('');
  const [newStuGuardian, setNewStuGuardian] = useState('');
  const [newStuGuardianMobile, setNewStuGuardianMobile] = useState('');
  const [newStuPrevQual, setNewStuPrevQual] = useState('');
  const [newStuBranchId, setNewStuBranchId] = useState('');
  const [newStuEntryType, setNewStuEntryType] = useState<'REGULAR' | 'LATERAL' | ''>('');
  const [newStuBatchId, setNewStuBatchId] = useState('');
  const [newStuPassword, setNewStuPassword] = useState('');
  const [showNewStuPwd, setShowNewStuPwd] = useState(false);
  const [stuFieldErrors, setStuFieldErrors] = useState<StudentFieldErrors>({});
  const [stuRegisterSubmitting, setStuRegisterSubmitting] = useState(false);

  const runStudentFieldCheck = (overrides?: Partial<Record<StudentFormField, string>>) =>
    validateStudentFormFields(
      {
        rollNumber: overrides?.rollNumber ?? newStuRollNo,
        name: overrides?.name ?? newStuName,
        institutionalEmail: overrides?.institutionalEmail ?? newStuEmail,
        mobile: overrides?.mobile ?? newStuMobile,
        dateOfBirth: overrides?.dateOfBirth ?? newStuDob,
        gender: overrides?.gender ?? newStuGender,
        admissionNumber: overrides?.admissionNumber ?? newStuAdmissionNo,
        guardianName: overrides?.guardianName ?? newStuGuardian,
        guardianMobile: overrides?.guardianMobile ?? newStuGuardianMobile,
        branchId: overrides?.branchId ?? newStuBranchId,
        entryType: overrides?.entryType ?? newStuEntryType,
        batchId: overrides?.batchId ?? newStuBatchId,
        password: overrides?.password ?? newStuPassword,
      },
      { existingStudents: state.students, existingFaculty: state.faculty }
    );

  const resetNewStudentForm = () => {
    setNewStuRollNo('');
    setNewStuName('');
    setNewStuEmail('');
    setNewStuMobile('');
    setNewStuDob('');
    setNewStuGender('');
    setNewStuAdmissionNo('');
    setNewStuGuardian('');
    setNewStuGuardianMobile('');
    setNewStuPrevQual('');
    setNewStuBranchId('');
    setNewStuEntryType('');
    setNewStuBatchId('');
    setNewStuPassword('');
    setShowNewStuPwd(false);
    setStuFieldErrors({});
  };

  const clearStudentFieldError = (field: StudentFormField) => {
    setStuFieldErrors((prev) =>
      prev[field] || prev.form ? { ...prev, [field]: undefined, form: undefined } : prev
    );
  };

  // Bulk CSV / XLSX registration state (staged table awaiting Admin edits & approval)
  const [stuCsvText, setStuCsvText] = useState(
    'Roll Number,Full Name,Email,Mobile,Admission No,Branch Code,Semester,Gender\n'
  );
  const [stuBulkUploadError, setStuBulkUploadError] = useState<string | null>(null);
  const [stuBulkServerErrors, setStuBulkServerErrors] = useState<Array<{ rowNumber: number; message: string }>>([]);
  const [stuBulkSubmitting, setStuBulkSubmitting] = useState(false);
  type StagedBulkRow = {
    rowNumber: number;
    rollNumber: string;
    name: string;
    email: string;
    mobile: string;
    admissionNumber: string;
    branchCode: string;
    semesterNumber: string;
    gender: string;
    columnCount?: number;
  };
  const [stuBulkPreview, setStuBulkPreview] = useState<{
    fileName: string;
    rows: StagedBulkRow[];
  } | null>(null);

  // Roll Number configuration state
  const [cfgPrefix, setCfgPrefix] = useState('ASH');
  const [cfgYear, setCfgYear] = useState('26');
  const [cfgBranch, setCfgBranch] = useState('CSE');
  const [cfgSeqLen, setCfgSeqLen] = useState(3);
  const [cfgNextSeq, setCfgNextSeq] = useState(5);
  const [cfgSuffix, setCfgSuffix] = useState('');
  const [rollCfgError, setRollCfgError] = useState<string | null>(null);
  const [savingRollCfg, setSavingRollCfg] = useState(false);
  const [importBatches, setImportBatches] = useState<Array<Awaited<ReturnType<typeof listStudentImportBatchesApi>>[number]>>([]);

  // Academic Enrolment & Progression form
  const [enrolStuId, setEnrolStuId] = useState('');
  const [enrolSemId, setEnrolSemId] = useState('');
  const [enrolBatchId, setEnrolBatchId] = useState('');
  const [enrolError, setEnrolError] = useState<string | null>(null);
  const [bulkEnrolBranchId, setBulkEnrolBranchId] = useState('');
  const [bulkEnrolSrcSemId, setBulkEnrolSrcSemId] = useState('');
  const [bulkEnrolDstSemId, setBulkEnrolDstSemId] = useState('');
  const [bulkEnrolDstBatchId, setBulkEnrolDstBatchId] = useState('');
  const [bulkEnrolSelectedIds, setBulkEnrolSelectedIds] = useState<string[]>([]);
  const [bulkEnrolBusy, setBulkEnrolBusy] = useState(false);

  // Certificates form (System-Generated OR Uploaded)
  const [certStudentId, setCertStudentId] = useState('');
  const [certStudentQuery, setCertStudentQuery] = useState('');
  const [certType, setCertType] = useState<'Bonafide' | 'Course Completion' | 'Study & Conduct' | 'Transfer & Conduct' | 'Merit' | 'Official'>('Bonafide');
  const [certTitle, setCertTitle] = useState('Bonafide Student Certificate');
  const [certRemarks, setCertRemarks] = useState('Scholarship Application');
  const [certMethod, setCertMethod] = useState<'Template' | 'Uploaded'>('Template');
  const [certFileName, setCertFileName] = useState('');
  const [certFileMime, setCertFileMime] = useState('');
  const [certFileBase64, setCertFileBase64] = useState('');
  const [certFileSizeBytes, setCertFileSizeBytes] = useState<number | null>(null);
  const [certFileInputKey, setCertFileInputKey] = useState(0);
  const [certError, setCertError] = useState<string | null>(null);
  const [certSearch, setCertSearch] = useState('');
  const [previewAdminCert, setPreviewAdminCert] = useState<Certificate | null>(null);
  const [revokeCertTarget, setRevokeCertTarget] = useState<Certificate | null>(null);
  const [revokeCertReason, setRevokeCertReason] = useState('');
  const [revokingCert, setRevokingCert] = useState(false);
  const [inspectStatusHistory, setInspectStatusHistory] = useState<StudentStatusHistoryItem[]>([]);

  // Profile & Lifecycle modal (Admin edit authority)
  const [inspectStudentId, setInspectStudentId] = useState<string | null>(null);
  const [lifecycleNextStatus, setLifecycleNextStatus] = useState<StudentLifecycleStatus>('Passed Out');
  const [lifecycleReason, setLifecycleReason] = useState('');
  const [editStuName, setEditStuName] = useState('');
  const [editStuEmail, setEditStuEmail] = useState('');
  const [editStuMobile, setEditStuMobile] = useState('');
  const [editStuGuardian, setEditStuGuardian] = useState('');
  const [editStuBranchId, setEditStuBranchId] = useState('');
  const [editStuSemId, setEditStuSemId] = useState('');
  const [editStuBatchId, setEditStuBatchId] = useState('');
  const [editStuError, setEditStuError] = useState<string | null>(null);
  const [stuLifecycleConfirm, setStuLifecycleConfirm] = useState(false);
  const [stuResetPwdConfirm, setStuResetPwdConfirm] = useState(false);
  const [stuModalSubmitting, setStuModalSubmitting] = useState(false);

  // Faculty management (directory + add/edit modal + bulk import)
  const [facView, setFacView] = useState<'directory' | 'bulk'>('directory');
  const [facModalOpen, setFacModalOpen] = useState(false);
  const [editingFacultyId, setEditingFacultyId] = useState<string | null>(null);
  const [facSubmitting, setFacSubmitting] = useState(false);
  const [newFacName, setNewFacName] = useState('');
  const [newFacEmail, setNewFacEmail] = useState('');
  const [newFacMobile, setNewFacMobile] = useState('');
  const [newFacCode, setNewFacCode] = useState('');
  const [newFacDesig, setNewFacDesig] = useState('');
  const [newFacDeptId, setNewFacDeptId] = useState('');
  const [newFacPassword, setNewFacPassword] = useState('');
  const [newFacHod, setNewFacHod] = useState(false);
  const [facSearch, setFacSearch] = useState('');
  const [facDeptFilter, setFacDeptFilter] = useState('');
  const [facStatusFilter, setFacStatusFilter] = useState<'all' | 'Active' | 'Inactive'>('all');
  const [facPage, setFacPage] = useState(1);
  const [facPageSize, setFacPageSize] = useState(10);
  const [actionBusy, setActionBusy] = useState(false);
  const [facExportMenuOpen, setFacExportMenuOpen] = useState(false);
  const [facFieldErrors, setFacFieldErrors] = useState<FacultyFieldErrors>({});
  const [facActionConfirm, setFacActionConfirm] = useState<{
    type: 'toggleStatus' | 'resetPassword';
    faculty: CmsState['faculty'][number];
  } | null>(null);
  const [facBulkUploadError, setFacBulkUploadError] = useState<string | null>(null);
  const [facBulkServerErrors, setFacBulkServerErrors] = useState<Array<{ rowNumber: number; email: string; message: string }>>([]);
  const facExportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!facExportMenuOpen && !stuExportMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (facExportMenuOpen && facExportMenuRef.current && !facExportMenuRef.current.contains(target)) {
        setFacExportMenuOpen(false);
      }
      if (stuExportMenuOpen && stuExportMenuRef.current && !stuExportMenuRef.current.contains(target)) {
        setStuExportMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFacExportMenuOpen(false);
        setStuExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [facExportMenuOpen, stuExportMenuOpen]);
  const [facCsvText, setFacCsvText] = useState(
    'Name,Institutional Email,Mobile,Department Code,Designation,Faculty Code,HOD\n'
  );
  type StagedFacultyBulkRow = {
    rowNumber: number;
    name: string;
    email: string;
    mobile: string;
    departmentCode: string;
    designation: string;
    facultyCode: string;
    hodRaw: string;
    isDepartmentHead: boolean;
    columnCount?: number;
  };
  const [facBulkPreview, setFacBulkPreview] = useState<{ fileName: string; rows: StagedFacultyBulkRow[] } | null>(null);

  const runFacultyFieldCheck = (
    overrides?: Partial<Record<FacultyFormField, string>>
  ) => {
    return validateFacultyFormFields(
      {
        name: overrides?.name ?? newFacName,
        institutionalEmail: overrides?.institutionalEmail ?? newFacEmail,
        mobile: overrides?.mobile ?? newFacMobile,
        facultyCode: overrides?.facultyCode ?? newFacCode,
        departmentId: overrides?.departmentId ?? newFacDeptId,
        designation: overrides?.designation ?? newFacDesig,
      },
      { existingFaculty: state.faculty, editingId: editingFacultyId }
    );
  };

  const clearFacultyFieldError = (field: FacultyFormField) => {
    setFacFieldErrors((prev) =>
      prev[field] || prev.form ? { ...prev, [field]: undefined, form: undefined } : prev
    );
  };

  const openAddFacultyModal = () => {
    setEditingFacultyId(null);
    setNewFacName('');
    setNewFacEmail('');
    setNewFacMobile('');
    setNewFacCode('');
    setNewFacDesig('');
    setNewFacDeptId('');
    setNewFacPassword('');
    setNewFacHod(false);
    setFacFieldErrors({});
    setFacModalOpen(true);
  };

  const openEditFacultyModal = (fac: CmsState['faculty'][number]) => {
    setEditingFacultyId(fac.id);
    setNewFacName(fac.name);
    setNewFacEmail(fac.institutionalEmail);
    setNewFacMobile(fac.mobile ?? '');
    setNewFacCode(fac.facultyCode);
    setNewFacDesig(fac.designation);
    setNewFacDeptId(fac.departmentId);
    setNewFacPassword('');
    setNewFacHod(Boolean(fac.isDepartmentHead));
    setFacFieldErrors({});
    setFacModalOpen(true);
  };

  const evaluateStagedFacultyRows = (rows: StagedFacultyBulkRow[]) => {
    const existingEmails = new Map(state.faculty.map((f) => [f.institutionalEmail.toLowerCase(), f.facultyCode]));
    const existingCodes = new Map(state.faculty.map((f) => [f.facultyCode.trim().toUpperCase(), f.name]));
    const seenEmails = new Map<string, number>();
    const seenCodes = new Map<string, number>();
    const validDeptCodes = state.departments.filter((d) => d.status === 'Active').map((d) => d.code).join(', ');
    const validRows: Array<{
      facultyCode?: string;
      name: string;
      institutionalEmail: string;
      mobile: string;
      departmentId: string;
      designation: string;
      isDepartmentHead: boolean;
    }> = [];
    const errors: Array<{ rowNumber: number; field: string; message: string; name?: string; email?: string }> = [];
    type BulkCellKey = 'name' | 'email' | 'mobile' | 'departmentCode' | 'designation' | 'facultyCode' | 'hod';
    const rowStatus = new Map<
      number,
      { valid: boolean; error?: string; cellErrors: Partial<Record<BulkCellKey, string>> }
    >();

    rows.forEach((row) => {
      const cellErrors: Partial<Record<BulkCellKey, string>> = {};
      const fieldCheck = validateFacultyFormFields(
        {
          name: row.name,
          institutionalEmail: row.email,
          mobile: row.mobile,
          facultyCode: row.facultyCode,
          designation: row.designation,
        },
        { skipDepartmentCheck: true }
      );
      if (fieldCheck.errors.name) cellErrors.name = fieldCheck.errors.name;
      if (fieldCheck.errors.institutionalEmail) cellErrors.email = fieldCheck.errors.institutionalEmail;
      if (fieldCheck.errors.mobile) cellErrors.mobile = fieldCheck.errors.mobile;
      if (fieldCheck.errors.facultyCode) cellErrors.facultyCode = fieldCheck.errors.facultyCode;
      if (fieldCheck.errors.designation) cellErrors.designation = fieldCheck.errors.designation;

      const cleanEmail = row.email.trim().toLowerCase();
      if (!cellErrors.email) {
        const existingCodeForEmail = existingEmails.get(cleanEmail);
        const firstSeenRow = seenEmails.get(cleanEmail);
        if (existingCodeForEmail) {
          cellErrors.email = `Email "${cleanEmail}" already exists in directory (${existingCodeForEmail}).`;
        } else if (firstSeenRow !== undefined) {
          cellErrors.email = `Duplicate email "${cleanEmail}" in file (same as Row ${firstSeenRow}).`;
        }
      }

      const cleanCode = row.facultyCode.trim().toUpperCase();
      if (cleanCode && !cellErrors.facultyCode) {
        const existingNameForCode = existingCodes.get(cleanCode);
        const firstSeenCodeRow = seenCodes.get(cleanCode);
        if (existingNameForCode) {
          cellErrors.facultyCode = `Faculty code "${cleanCode}" already exists (${existingNameForCode}).`;
        } else if (firstSeenCodeRow !== undefined) {
          cellErrors.facultyCode = `Duplicate faculty code "${cleanCode}" in file (same as Row ${firstSeenCodeRow}).`;
        }
      }

      const deptInput = row.departmentCode.trim();
      const dept = state.departments.find(
        (d) =>
          d.code.trim().toUpperCase() === deptInput.toUpperCase() ||
          d.name.trim().toLowerCase() === deptInput.toLowerCase()
      );
      if (!deptInput) {
        cellErrors.departmentCode = `Department code is required${validDeptCodes ? ` (${validDeptCodes})` : ''}.`;
      } else if (!dept) {
        cellErrors.departmentCode = `Unknown department "${deptInput}".${validDeptCodes ? ` Valid codes: ${validDeptCodes}.` : ''}`;
      } else if (dept.status !== 'Active') {
        cellErrors.departmentCode = `Department "${dept.code}" is inactive.`;
      }

      const hodParsed = parseFacultyHodFlag(row.hodRaw);
      if (!hodParsed.valid) {
        cellErrors.hod = `Invalid HOD value "${row.hodRaw}". Use true/false or yes/no.`;
      }

      const rowErrorList = Object.entries(cellErrors) as Array<[BulkCellKey, string]>;
      if (rowErrorList.length > 0 || !dept) {
        rowErrorList.forEach(([field, message]) => {
          errors.push({ rowNumber: row.rowNumber, field, message, name: row.name, email: row.email });
        });
        rowStatus.set(row.rowNumber, {
          valid: false,
          error: rowErrorList.map(([, msg]) => msg).join(' | '),
          cellErrors,
        });
        return;
      }

      seenEmails.set(cleanEmail, row.rowNumber);
      if (cleanCode) seenCodes.set(cleanCode, row.rowNumber);
      rowStatus.set(row.rowNumber, { valid: true, cellErrors: {} });
      validRows.push({
        ...(cleanCode ? { facultyCode: cleanCode } : {}),
        name: row.name.trim(),
        institutionalEmail: cleanEmail,
        mobile: row.mobile.trim(),
        departmentId: dept.id,
        designation: fieldCheck.canonicalDesignation ?? row.designation.trim(),
        isDepartmentHead: hodParsed.value,
      });
    });

    return { validRows, errors, rowStatus };
  };

  const handlePreviewBulkFacultyCsv = () => {
    setFacBulkUploadError(null);
    setFacBulkServerErrors([]);
    if (!facCsvText.trim()) {
      setFacBulkPreview(null);
      setFacBulkUploadError('Please paste CSV rows or upload a .csv / .xlsx file before previewing.');
      return;
    }
    const parsed = parseFacultyCsvText(facCsvText);
    if (parsed.length === 0) {
      setFacBulkPreview(null);
      setFacBulkUploadError('No data rows found. Ensure there is at least one faculty row below the header.');
      return;
    }
    if (parsed.length > 500) {
      setFacBulkPreview(null);
      setFacBulkUploadError(`Found ${parsed.length} rows. Please split uploads into batches of 500 rows or fewer.`);
      return;
    }
    const shortRow = parsed.findIndex((r) => r.columnCount < 4);
    if (shortRow >= 0) {
      setFacBulkUploadError(
        `Row ${shortRow + 1} has only ${parsed[shortRow].columnCount} column(s). Expected at least 4 comma-separated columns: Name, Institutional Email, Mobile, Department Code.`
      );
    }
    const rows: StagedFacultyBulkRow[] = parsed.map((r, idx) => ({ rowNumber: idx + 1, ...r }));
    setFacBulkPreview({
      fileName: `bulk_faculty_${new Date().toISOString().slice(0, 10)}.csv`,
      rows,
    });
  };

  const handleUploadBulkFacultyFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFacBulkUploadError(null);
    setFacBulkServerErrors([]);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx')) {
      setFacBulkUploadError(`Unsupported file "${file.name}". Only .csv and .xlsx files are accepted.`);
      setToast('Only .csv and .xlsx files are supported.');
      return;
    }
    if (file.size === 0) {
      setFacBulkUploadError(`File "${file.name}" is empty.`);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFacBulkUploadError(`File "${file.name}" exceeds the 5 MB upload limit.`);
      return;
    }
    try {
      const parsed = await parseFacultySpreadsheetFile(file);
      if (parsed.length === 0) {
        setFacBulkUploadError(`No faculty rows found in "${file.name}". Verify that Sheet1 / CSV contains data rows.`);
        return;
      }
      if (parsed.length > 500) {
        setFacBulkUploadError(`"${file.name}" has ${parsed.length} rows. Please limit each import to 500 rows.`);
        return;
      }
      const rows: StagedFacultyBulkRow[] = parsed.map((r, idx) => ({ rowNumber: idx + 1, ...r }));
      setFacCsvText(
        [
          'Name,Institutional Email,Mobile,Department Code,Designation,Faculty Code,HOD',
          ...rows.map((r) => `${r.name},${r.email},${r.mobile},${r.departmentCode},${r.designation},${r.facultyCode},${r.hodRaw || r.isDepartmentHead}`),
        ].join('\n')
      );
      setFacBulkPreview({ fileName: file.name, rows });
      setToast(`Loaded ${rows.length} faculty row(s) from ${file.name}. Review validation status before importing.`);
    } catch {
      setFacBulkUploadError(`Unable to read "${file.name}". Confirm it is a valid UTF-8 CSV or Excel (.xlsx) workbook.`);
    }
  };

  const handleConfirmBulkFacultyImport = async () => {
    if (!facBulkPreview) return;
    setFacBulkUploadError(null);
    setFacBulkServerErrors([]);
    const evaluated = evaluateStagedFacultyRows(facBulkPreview.rows);
    if (evaluated.validRows.length === 0) {
      setFacBulkUploadError(
        `Cannot import: all ${facBulkPreview.rows.length} row(s) have validation errors. Fix the highlighted cells or drop invalid rows.`
      );
      return;
    }
    setFacSubmitting(true);
    try {
      const result = await bulkCreateFacultyAdminApi(evaluated.validRows);
      await reloadAdminData();
      if (result.failedCount > 0) {
        setFacBulkServerErrors(result.errors);
        setToast(
          `Imported ${result.importedCount} faculty row(s), while ${result.failedCount} failed on server validation.`
        );
      } else {
        setFacBulkPreview(null);
        setFacView('directory');
        setToast(`Bulk faculty import complete: ${result.importedCount} faculty member(s) created in PostgreSQL.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bulk faculty import failed.';
      setFacBulkUploadError(msg);
      setToast(msg);
    } finally {
      setFacSubmitting(false);
    }
  };

  // Faculty allocation form
  const [allocFacId, setAllocFacId] = useState('');
  const [allocSubId, setAllocSubId] = useState('');
  const [allocBatchId, setAllocBatchId] = useState('');
  const [allocEffectiveFrom, setAllocEffectiveFrom] = useState('');
  const [allocAllowCoTeaching, setAllocAllowCoTeaching] = useState(false);
  const [allocSearch, setAllocSearch] = useState('');
  const [allocStatusFilter, setAllocStatusFilter] = useState<'ALL' | 'Active' | 'Inactive'>('ALL');
  const [allocBranchFilter, setAllocBranchFilter] = useState('');
  const [allocPage, setAllocPage] = useState(1);
  const [allocPageSize, setAllocPageSize] = useState(10);
  const [allocConfirmDeactivateId, setAllocConfirmDeactivateId] = useState<string | null>(null);
  const [editingAllocId, setEditingAllocId] = useState<string | null>(null);
  const [editAllocFacultyId, setEditAllocFacultyId] = useState('');
  const [editAllocEffectiveFrom, setEditAllocEffectiveFrom] = useState('');
  const [editAllocSubmitting, setEditAllocSubmitting] = useState(false);
  const [cicSearch, setCicSearch] = useState('');
  const [cicPage, setCicPage] = useState(1);
  const [cicPageSize, setCicPageSize] = useState(10);
  const [cicBatchId, setCicBatchId] = useState('');
  const [cicFacultyId, setCicFacultyId] = useState('');
  const [cicSaving, setCicSaving] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editSlotDay, setEditSlotDay] = useState<ClassTimetableEntry['dayOfWeek']>('Monday');
  const [editSlotSubId, setEditSlotSubId] = useState('');
  const [editSlotFacId, setEditSlotFacId] = useState('');
  const [editSlotRoom, setEditSlotRoom] = useState('');
  const [editSlotType, setEditSlotType] = useState<ClassTimetableEntry['classType']>('THEORY');
  const [editSlotPeriods, setEditSlotPeriods] = useState<number[]>([1]);

  // Request review remarks
  const [reqRemarks, setReqRemarks] = useState<Record<string, string>>({});

  // Class Timetable Studio state
  const [ttVersionId, setTtVersionId] = useState<string>('');
  const [ttBatchId, setTtBatchId] = useState<string>('');
  const [ttEffectiveFrom, setTtEffectiveFrom] = useState<string>('2026-07-01');
  const [ttEffectiveTo, setTtEffectiveTo] = useState<string>('2026-12-20');
  const [ttDay, setTtDay] = useState<ClassTimetableEntry['dayOfWeek']>('Monday');
  const [ttSubId, setTtSubId] = useState<string>('');
  const [ttFacId, setTtFacId] = useState<string>('');
  const [ttRoom, setTtRoom] = useState<string>('A-204');
  const [ttClassType, setTtClassType] = useState<ClassTimetableEntry['classType']>('THEORY');
  const [ttPeriods, setTtPeriods] = useState<number[]>([1]);
  const [newPeriodNo, setNewPeriodNo] = useState(1);
  const [editingPeriodNo, setEditingPeriodNo] = useState<number | null>(null);
  const [newPeriodName, setNewPeriodName] = useState('');
  const [newPeriodStart, setNewPeriodStart] = useState('09:00');
  const [newPeriodEnd, setNewPeriodEnd] = useState('10:00');
  const [newPeriodType, setNewPeriodType] = useState<'CLASS' | 'BREAK'>('CLASS');

  // Documents, Escalated Queries, Fee Extensions/Concessions, Users & Settings Admin state
  const [pendingFeeExtCount, setPendingFeeExtCount] = useState(0);
  const [adminQueries, setAdminQueries] = useState<Awaited<ReturnType<typeof listAdminQueriesApi>>>([]);
  const [docReqTitle, setDocReqTitle] = useState('');
  const [docReqDesc, setDocReqDesc] = useState('');
  const [docReqCat, setDocReqCat] = useState('Identity');
  const [docReqDeadline, setDocReqDeadline] = useState('2026-12-31');
  const [docReqBatchId, setDocReqBatchId] = useState('');
  const [docReviewRemarks, setDocReviewRemarks] = useState<Record<string, string>>({});
  const [reconTxs, setReconTxs] = useState<Awaited<ReturnType<typeof listFeeTransactionsAdminApi>>>([]);
  const [adjustFeeId, setAdjustFeeId] = useState('');
  const [adjustFeeAmt, setAdjustFeeAmt] = useState(0);
  const [adjustFeeReason, setAdjustFeeReason] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState('FACULTY');
  const [newUserRollNo, setNewUserRollNo] = useState('');
  const [newUserBranchId, setNewUserBranchId] = useState('');
  const [newUserSemId, setNewUserSemId] = useState('');
  const [newUserBatchId, setNewUserBatchId] = useState('');
  const [newUserPerms, setNewUserPerms] = useState('');
  const [editUserId, setEditUserId] = useState<string | null>(null);
  const [editUserRole, setEditUserRole] = useState('FACULTY');
  const [editUserPerms, setEditUserPerms] = useState('');
  const [resetPwdUser, setResetPwdUser] = useState<{ id: string; email: string; name: string } | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState('');
  const [resetPwdBusy, setResetPwdBusy] = useState(false);
  const [instName, setInstName] = useState(state.settings.institutionName);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditModuleFilter, setAuditModuleFilter] = useState('ALL');
  const [auditFromDate, setAuditFromDate] = useState('');
  const [auditToDate, setAuditToDate] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(10);

  // Attendance monitoring filters & rules form
  const [attBatchFilter, setAttBatchFilter] = useState('all');
  const [attSubFilter, setAttSubFilter] = useState('all');
  const [attSessPage, setAttSessPage] = useState(1);
  const [attSessPageSize, setAttSessPageSize] = useState(10);
  const [reconTxPage, setReconTxPage] = useState(1);
  const [reconTxPageSize, setReconTxPageSize] = useState(10);

  // Settings form
  const [minAtt, setMinAtt] = useState(state.settings.minAttendancePct);
  const [condPct, setCondPct] = useState(state.settings.condonationThresholdPct);
  const [rounding, setRounding] = useState<InstitutionSettings['roundingMethod']>(state.settings.roundingMethod);
  const [directCorr, setDirectCorr] = useState(state.settings.facultyDirectCorrection);
  const [editWinHours, setEditWinHours] = useState(state.settings.editWindowHours ?? 48);
  const [overallCalc, setOverallCalc] = useState<'WEIGHTED' | 'SIMPLE_AVERAGE'>(state.settings.overallCalculationMethod ?? 'WEIGHTED');
  const [practicalMode, setPracticalMode] = useState<'PERIOD_WISE' | 'SESSION_WISE'>(state.settings.practicalCountingMode ?? 'PERIOD_WISE');
  const [autoLockOn, setAutoLockOn] = useState(state.settings.autoLockEnabled ?? false);
  const [autoLockHrs, setAutoLockHrs] = useState(state.settings.autoLockAfterHours ?? 72);
  const [statusConfigs, setStatusConfigs] = useState<AttendanceStatusConfig[]>(
    state.settings.attendanceStatusConfigs ?? DEFAULT_ATTENDANCE_STATUS_CONFIGS
  );
  const [examFeeAmt, setExamFeeAmt] = useState(state.settings.examFeeAmount ?? 2500);
  const [condFeeAmt, setCondFeeAmt] = useState(state.settings.condonationFeeAmount ?? 1500);
  const [revalFeeAmt, setRevalFeeAmt] = useState(state.settings.revaluationFeeAmount ?? 1500);
  const [revalWindowDays, setRevalWindowDays] = useState(state.settings.revaluationWindowDays ?? 7);
  const [revalDiffThreshold, setRevalDiffThreshold] = useState(state.settings.revaluationDiffThreshold ?? 5);
  const [resultApprovalReq, setResultApprovalReq] = useState<boolean>(state.settings.resultApprovalRequired ?? true);
  const [queryReplyText, setQueryReplyText] = useState<Record<string, string>>({});
  const [backendAuditLogs, setBackendAuditLogs] = useState<Array<{ id: string; actorName: string; action: string; module: string; details: string; oldValue?: string; newValue?: string; ipAddress?: string; timestamp: string }>>([]);
  const [channelCfg, setChannelCfg] = useState<NotificationChannelsConfig>(
    state.settings.notificationChannels ?? { IN_APP: true, EMAIL: false, SMS: false, PUSH: false }
  );
  const [bandsText, setBandsText] = useState(
    JSON.stringify(state.settings.gradeBands ?? DEFAULT_GRADE_BANDS, null, 2)
  );

  // Circular / notice composer (PRD §4 role + scope targeting)
  const [circTitle, setCircTitle] = useState('');
  const [circMessage, setCircMessage] = useState('');
  const [circType, setCircType] = useState<NotificationItem['type']>('General');
  const [circRoles, setCircRoles] = useState<Role[]>(['student']);
  const [circCourseId, setCircCourseId] = useState('all');
  const [circBranchId, setCircBranchId] = useState('all');
  const [circSemesterId, setCircSemesterId] = useState('all');
  const [circBatchId, setCircBatchId] = useState('all');
  const [deliveriesLoading, setDeliveriesLoading] = useState(true);
  const [expandedDeliveryNotifId, setExpandedDeliveryNotifId] = useState<string | null>(null);

  const loadAdminCore = useCallback(async (force = false, syncSettings = force) => {
    setAdminLoading(true);
    setCoreError(null);
    const serverStuFilters =
      stuTotal > 500
        ? {
            ...(stuQuery.trim() ? { search: stuQuery.trim() } : {}),
            ...(stuBranchFilter ? { branchId: stuBranchFilter } : {}),
            ...(stuSemFilter ? { semesterId: stuSemFilter } : {}),
            ...(stuStatusFilter !== 'all' ? { status: toBackendLifecycleStatus(stuStatusFilter as StudentLifecycleStatus) } : {}),
          }
        : undefined;
    const dedupeKey = `admin-core:${stuPage}:${adminReloadNonce}:${JSON.stringify(serverStuFilters ?? {})}`;
    return dedupePortalLoad(dedupeKey, async () => {
    try {
      const [
        masterRes,
        deptsRes,
        batchesRes,
        studentsRes,
        dashRes,
        facultyRes,
        allocsRes,
        electivesRes,
        ttChangesRes,
        attShortagesRes,
        attCorrectionsRes,
        requestsRes,
        feesRes,
        settingsRes,
        notifsRes,
        asgnOverviewRes,
        docSubsRes,
        feeExtRes,
        queriesRes,
      ] = await Promise.allSettled([
        fetchMasterRefsApi(),
        listDepartmentsApi(),
        listBatchesApi(),
        listStudentsAdminApi(500, stuPage, serverStuFilters),
        getAdminDashboardStatsApi(),
        listFacultyAdminApi(),
        listFacultyAllocationsAdminApi(),
        listElectiveOverviewApi(),
        listTimetableChangeRequestsApi(),
        listAttendanceShortagesAdminApi(),
        listAttendanceCorrectionsApi(),
        listStudentRequestsAdminApi(),
        listStudentFeesAdminApi(),
        getInstitutionSettingsApi(),
        fetchBackendNotificationsApi(),
        getAdminAssignmentsOverviewApi(),
        listStudentDocumentsAdminApi(),
        listFeeExtensionRequestsApi('PENDING'),
        listAdminQueriesApi(),
      ]);

      const coreCriticalResults = [
        { label: 'Master References', res: masterRes },
        { label: 'Departments', res: deptsRes },
        { label: 'Students', res: studentsRes },
        { label: 'Faculty', res: facultyRes },
        { label: 'Settings', res: settingsRes },
      ];
      const failedCore = coreCriticalResults.filter((x) => x.res.status === 'rejected');
      if (failedCore.length > 0) {
        setCoreError(`Partial backend load error (${failedCore.map((f) => f.label).join(', ')}). Click Retry to reload.`);
      }

      const master = masterRes.status === 'fulfilled' ? masterRes.value : null;
      const depts = deptsRes.status === 'fulfilled' ? deptsRes.value : [];
      const batches = batchesRes.status === 'fulfilled' ? batchesRes.value : [];
      const studentsRaw = studentsRes.status === 'fulfilled' ? studentsRes.value.data : [];
      const dashStats = dashRes.status === 'fulfilled' ? dashRes.value : null;
      const totalStudentsCount = dashStats?.students ?? (studentsRes.status === 'fulfilled' ? studentsRes.value.total : studentsRaw.length);
      if (dashStats) {
        setStuCounts({
          active: dashStats.activeStudents,
          passedOut: dashStats.passedOutStudents,
          certificates: dashStats.certificatesTotal,
        });
      }
      const facultyRaw = facultyRes.status === 'fulfilled' ? facultyRes.value : [];
      const allocsRaw = allocsRes.status === 'fulfilled' ? allocsRes.value : [];
      const electivesRaw = electivesRes.status === 'fulfilled' ? electivesRes.value : null;
      const ttChangesRaw = ttChangesRes.status === 'fulfilled' ? ttChangesRes.value : [];
      const attShortagesRaw = attShortagesRes.status === 'fulfilled' ? attShortagesRes.value : [];
      const attCorrectionsRaw = attCorrectionsRes.status === 'fulfilled' ? attCorrectionsRes.value : [];
      const requestsRaw = requestsRes.status === 'fulfilled' ? requestsRes.value : [];
      const feesRaw = feesRes.status === 'fulfilled' ? feesRes.value : [];
      const settingsRaw = settingsRes.status === 'fulfilled' ? settingsRes.value : [];
      const notifsRaw = notifsRes.status === 'fulfilled' ? notifsRes.value : [];
      const asgnOverview = asgnOverviewRes.status === 'fulfilled' ? asgnOverviewRes.value : [];
      const docSubsRaw = docSubsRes.status === 'fulfilled' ? docSubsRes.value : [];
      const feeExtPending = feeExtRes.status === 'fulfilled' ? feeExtRes.value.length : 0;
      const queriesRaw = queriesRes.status === 'fulfilled' ? queriesRes.value : [];

      setStuTotal(totalStudentsCount);
      setPendingFeeExtCount(feeExtPending);
      setAdminQueries(queriesRaw);

      // Delivery details are secondary. Load them in one batch call after the main screen shows.
      const topNotifIds = notifsRaw.slice(0, 8).map((n) => n.id);
      if (topNotifIds.length === 0) {
        setDeliveriesLoading(false);
      } else {
        setDeliveriesLoading(true);
        void listBatchNotificationDeliveriesApi(topNotifIds)
          .then((rows) => {
            const deliveries: NotificationDelivery[] = rows.map((d) => ({
              id: d.id,
              notificationId: d.notificationId,
              channel: d.channel,
              recipient: d.recipient ?? d.recipientAddress ?? d.targetRole ?? '',
              status: toUiStatus(d.status) as NotificationDelivery['status'],
              error: d.error ?? d.failureReason ?? undefined,
              createdAt: d.sentAt ?? d.createdAt ?? d.attemptedAt ?? '',
            }));
            setLiveState((prev) => ({ ...prev, notificationDeliveries: deliveries }));
          })
          .catch(() => {
            // Keep prior delivery state on transient ledger failure
          })
          .finally(() => {
            setDeliveriesLoading(false);
          });
      }

      const settingMap = Object.fromEntries(settingsRaw.map((s) => [s.key, s.value]));
      const nextSettings: InstitutionSettings = {
        ...EMPTY_ADMIN_STATE.settings,
        institutionName: String(settingMap['institution.name'] ?? settingMap.institutionName ?? EMPTY_ADMIN_STATE.settings.institutionName),
        academicYear: master?.academicYears.find((a) => a.isCurrent)?.label ?? EMPTY_ADMIN_STATE.settings.academicYear,
        minAttendancePct: Number(settingMap['attendance.minAttendancePct'] ?? settingMap.minAttendancePct ?? 75),
        condonationThresholdPct: Number(settingMap['attendance.condonationMinPct'] ?? 65),
        roundingMethod: (settingMap.roundingMethod as InstitutionSettings['roundingMethod']) ?? 'Round Nearest',
        facultyDirectCorrection: Boolean(settingMap.facultyDirectCorrection ?? false),
        editWindowHours: Number(settingMap.editWindowHours ?? 48),
        overallCalculationMethod: (settingMap['attendance.overallCalculationMethod'] as 'WEIGHTED' | 'SIMPLE_AVERAGE') ?? 'WEIGHTED',
        practicalCountingMode: (settingMap['attendance.practicalCountingMode'] as 'PERIOD_WISE' | 'SESSION_WISE') ?? 'PERIOD_WISE',
        autoLockEnabled: Boolean(settingMap['attendance.autoLockEnabled'] ?? false),
        autoLockAfterHours: Number(settingMap['attendance.autoLockAfterHours'] ?? 72),
        examFeeAmount: Math.round(Number(settingMap['fees.examFeePaise'] ?? 250000) / 100),
        condonationFeeAmount: Math.round(Number(settingMap['fees.condonationFeePaise'] ?? 150000) / 100),
        revaluationFeeAmount: Math.round(Number(settingMap['fees.revaluationFeePaise'] ?? 150000) / 100),
        revaluationWindowDays: Number(settingMap['exams.revaluationWindowDays'] ?? 7),
        revaluationDiffThreshold: Number(settingMap['exams.revaluationDiffThreshold'] ?? 5),
        resultApprovalRequired: Boolean(settingMap['exams.resultApprovalRequired'] ?? true),
        notificationChannels: (settingMap['notifications.channels'] as NotificationChannelsConfig) ?? { IN_APP: true, EMAIL: false, SMS: false, PUSH: false },
        attendanceStatusConfigs: (settingMap['attendance.statusConfigs'] as AttendanceStatusConfig[]) ?? DEFAULT_ATTENDANCE_STATUS_CONFIGS,
        gradeBands: (settingMap['grading.gradeBands'] as GradeBand[]) ?? DEFAULT_GRADE_BANDS,
      };

      const normStudents: Student[] = studentsRaw.map((s) => ({
        id: s.id,
        rollNumber: s.rollNumber,
        registrationNumber: s.registrationNumber,
        admissionNumber: s.admissionNumber ?? undefined,
        name: s.name,
        institutionalEmail: s.institutionalEmail,
        personalEmail: s.personalEmail ?? '',
        mobile: s.mobile,
        guardianName: s.guardianName ?? undefined,
        emergencyContactName: s.emergencyContactName,
        emergencyContactRelation: s.emergencyContactRelation,
        emergencyContactNumber: s.emergencyContactNumber,
        address: s.address,
        aadhaarMasked: s.aadhaarMasked,
        departmentId: s.departmentId,
        courseId: s.courseId,
        branchId: s.branchId,
        batchId: s.batchId,
        academicYearId: s.academicYearId,
        semesterId: s.semesterId,
        status: toUiStatus(s.status) as StudentLifecycleStatus,
        enrolledSubjectIds: (s.subjectEnrolments ?? []).filter((e) => e.active).map((e) => e.subjectId),
        profileHistory: (s.profileHistory ?? []).map((ph) => ({
          id: ph.id,
          field: ph.field,
          previousValue: ph.previousValue,
          newValue: ph.newValue,
          modifiedBy: ph.modifiedBy,
          modifiedAt: ph.modifiedAt,
        })),
        statusHistory: [],
      }));

      const normElectiveGroups: ElectiveGroup[] = (electivesRaw?.groups ?? []).map((g) => ({
        id: g.id,
        curriculumSemesterId: '',
        academicYearId: '',
        courseId: '',
        branchId: '',
        semesterId: g.semesterId ?? '',
        name: g.name,
        minSelections: g.minSelections,
        maxSelections: g.maxSelections,
        isActive: true,
      }));
      const normElectiveOptions: ElectiveOption[] = (electivesRaw?.groups ?? []).flatMap((g) =>
        g.options.map((o) => ({
          id: o.id,
          electiveGroupId: g.id,
          subjectId: o.subjectId,
          facultyId: o.faculty?.id,
          maxCapacity: o.maxCapacity ?? undefined,
          prerequisiteSubjectIds: [],
          isActive: true,
        }))
      );
      const normElectiveChanges: ElectiveChangeRequest[] = (electivesRaw?.changeRequests ?? []).map((r) => ({
        id: r.id,
        studentId: r.student?.id ?? '',
        semesterId: '',
        currentSubjectId: r.currentSubjectId,
        requestedSubjectId: r.requestedSubjectId,
        reason: r.reason,
        status: toUiStatus(r.status) as 'Pending' | 'Approved' | 'Rejected',
        submittedAt: r.submittedAt,
      }));

      setAssignmentOverview(asgnOverview);
      setShortageRows(
        attShortagesRaw.map((row) => {
          const matchedStu = normStudents.find((s) => s.id === row.studentId);
          return {
            student: {
              id: row.studentId,
              rollNumber: row.rollNumber,
              name: row.studentName,
              batchId: row.batchId ?? matchedStu?.batchId ?? '',
            },
            subject: { id: row.subjectId, code: row.subjectCode, name: row.subjectName },
            attended: row.attended,
            conducted: row.conducted,
            pct: row.percentage,
          };
        })
      );

      setLiveState((prev) => ({
        ...prev,
        departments: depts.map((d) => ({
          ...d,
          status: d.status === 'Inactive' ? ('Inactive' as const) : ('Active' as const),
        })),
        academicYears: master?.academicYears ?? [],
        courses: master?.courses ?? [],
        branches: master?.branches ?? [],
        semesters: master?.semesters ?? [],
        batches,
        subjects: master?.subjects ?? [],
        students: normStudents,
        faculty: facultyRaw.map((f) => ({ ...f, status: toUiStatus(f.status) as 'Active' | 'Inactive' })),
        facultyAllocations: allocsRaw.map((a) => ({
          id: a.id,
          facultyId: a.facultyId,
          subjectId: a.subjectId,
          courseId: a.courseId ?? '',
          branchId: a.branchId,
          academicYearId: a.academicYearId ?? '',
          semesterId: a.semesterId,
          batchId: a.batchId,
          className: a.className,
          status: (toUiStatus(a.status) as 'Active' | 'Inactive') || 'Active',
          effectiveFrom: a.effectiveFrom ? String(a.effectiveFrom).slice(0, 10) : '2026-07-01',
        })),
        electiveGroups: normElectiveGroups,
        electiveOptions: normElectiveOptions,
        studentElectiveSelections: (electivesRaw?.groups ?? []).flatMap((g) =>
          g.options.flatMap((o) =>
            (o.selections ?? []).map((sel) => ({
              id: sel.id,
              studentId: sel.studentId,
              semesterId: g.semesterId ?? '',
              electiveGroupId: g.id,
              electiveOptionId: o.id,
              subjectId: o.subjectId,
              status: (toUiStatus(sel.status) as 'Draft' | 'Submitted' | 'Confirmed' | 'Changed') || 'Confirmed',
              selectedAt: '',
            })),
          ),
        ),
        electiveChangeRequests: normElectiveChanges,
        timetableChangeRequests: ttChangesRaw.map((r) => ({
          id: r.id,
          entryId: r.entryId,
          requestedBy:
            (r.entry as { faculty?: { name?: string }; subject?: { code?: string } } | undefined)?.faculty?.name ??
            r.requestedBy ??
            (r.entry?.subject?.code ? `${r.entry.subject.code} Faculty` : 'Faculty'),
          proposedDay: r.proposedDay as ClassTimetableEntry['dayOfWeek'],
          proposedPeriods: r.proposedPeriods,
          proposedRoom: r.proposedRoom,
          reason: r.reason,
          status: toUiStatus(r.status) as 'Pending' | 'Approved' | 'Rejected',
        })),
        attendanceCorrections: attCorrectionsRaw.map((c) => ({
          id: c.id,
          sessionId: c.sessionId,
          studentId: c.studentId,
          subjectId: c.subjectId ?? c.subject?.id ?? '',
          originalStatus: toUiStatus(c.originalStatus) as 'Present' | 'Absent',
          correctedStatus: toUiStatus(c.correctedStatus) as 'Present' | 'Absent',
          reason: c.reason,
          requestedBy: c.requestedBy ?? 'Faculty',
          requestedAt: c.requestedAt ?? c.session?.date ?? '',
          status: toUiStatus(c.status) as 'Pending' | 'Approved' | 'Rejected',
        })),
        documentSubmissions: docSubsRaw.map((ds) => ({
          id: ds.id,
          requestId: ds.requestId ?? ds.documentRequestId ?? '',
          studentId: ds.studentId,
          fileName: ds.fileName,
          fileSizeKb: ds.fileSizeKb ?? 0,
          submittedAt: ds.submittedAt,
          status: (toUiStatus(ds.status) as 'Submitted' | 'Approved' | 'Rejected') || 'Submitted',
          remarks: ds.remarks ?? undefined,
          allowResubmit: false,
          signedUrl: ds.signedUrl ?? undefined,
        })),
        studentRequests: requestsRaw.map((r) => {
          const rExtra = r as { currentSubjectId?: string | null };
          return {
            id: r.id,
            studentId: r.studentId,
            type: r.type === 'CONDONATION' ? 'Condonation' : 'Elective Change',
            examId: r.examId ?? undefined,
            currentSubjectId: rExtra.currentSubjectId ?? undefined,
            requestedSubjectId: r.subjectId ?? undefined,
            reason: r.reason,
            status: toUiStatus(r.status) as 'Pending' | 'Approved' | 'Rejected',
            submittedAt: r.submittedAt.slice(0, 10),
          };
        }),
        studentFeeRecords: feesRaw.map((f) => ({
          id: f.id,
          studentId: f.studentId,
          feeStructureId: f.feeStructureId,
          feeName: f.feeName,
          category: (toUiStatus(f.category) as 'Semester Fee') ?? 'Semester Fee',
          academicYearId: '',
          semesterId: '',
          assignedAmount: Math.round(f.assignedPaise / 100),
          paidAmount: Math.round(f.paidPaise / 100),
          outstandingAmount: Math.round(f.outstandingPaise / 100),
          dueDate: f.dueDate,
          status: toUiStatus(f.status) as 'Paid' | 'Unpaid' | 'Partial',
          createdAt: '',
        })),
        settings: nextSettings,
        notifications: notifsRaw.map((n): NotificationItem => ({
          id: n.id,
          title: n.title,
          message: n.message,
          type: (toUiStatus(n.type) as NotificationItem['type']) || 'General',
          targetRoles: ['admin'],
          createdBy: n.createdBy,
          createdAt: n.createdAt.slice(0, 16).replace('T', ' '),
          readBy: n.read && currentUserId ? [currentUserId] : [],
        })),
        notificationDeliveries: [],
      }));

      if (syncSettings) {
        setInstName(nextSettings.institutionName);
        setMinAtt(nextSettings.minAttendancePct);
        setCondPct(nextSettings.condonationThresholdPct);
        setRounding(nextSettings.roundingMethod);
        setDirectCorr(nextSettings.facultyDirectCorrection);
        setEditWinHours(nextSettings.editWindowHours ?? 48);
        setOverallCalc(nextSettings.overallCalculationMethod ?? 'WEIGHTED');
        setPracticalMode(nextSettings.practicalCountingMode ?? 'PERIOD_WISE');
        setAutoLockOn(nextSettings.autoLockEnabled ?? false);
        setAutoLockHrs(nextSettings.autoLockAfterHours ?? 72);
        setStatusConfigs(nextSettings.attendanceStatusConfigs ?? DEFAULT_ATTENDANCE_STATUS_CONFIGS);
        setExamFeeAmt(nextSettings.examFeeAmount ?? 2500);
        setCondFeeAmt(nextSettings.condonationFeeAmount ?? 1500);
        setRevalFeeAmt(nextSettings.revaluationFeeAmount ?? 1500);
        setRevalWindowDays(nextSettings.revaluationWindowDays ?? 7);
        setRevalDiffThreshold(nextSettings.revaluationDiffThreshold ?? 5);
        setResultApprovalReq(nextSettings.resultApprovalRequired ?? true);
        setChannelCfg(nextSettings.notificationChannels ?? { IN_APP: true, EMAIL: false, SMS: false, PUSH: false });
        setBandsText(JSON.stringify(nextSettings.gradeBands ?? DEFAULT_GRADE_BANDS, null, 2));
      }

      const defaultStu = normStudents[0]?.id ?? '';
      const defaultSem = master?.semesters[0]?.id ?? '';
      const defaultBatch = batches[0]?.id ?? '';
      const defaultSubObj = master?.subjects[0];
      const defaultSub = defaultSubObj?.id ?? '';
      const defaultFac = facultyRaw.find((f) => toUiStatus(f.status) === 'Active')?.id ?? facultyRaw[0]?.id ?? '';
      const defaultAllocBatchId =
        batches.find(
          (b) =>
            (!defaultSubObj?.branchId || b.branchId === defaultSubObj.branchId) &&
            (!defaultSubObj?.semesterId || b.semesterId === defaultSubObj.semesterId),
        )?.id ?? defaultBatch;
      const firstStuObj = normStudents[0];
      const defaultEnrolSemId = firstStuObj?.semesterId || defaultSem;
      const defaultEnrolBatchId =
        batches.find((b) => b.branchId === firstStuObj?.branchId && b.semesterId === defaultEnrolSemId)?.id ?? '';
      setEnrolStuId((p) => p || defaultStu);
      setEnrolSemId((p) => p || defaultEnrolSemId);
      setEnrolBatchId((p) => p || defaultEnrolBatchId);
      setCertStudentId((p) => p || defaultStu);
      setAllocFacId((p) => p || defaultFac);
      setAllocSubId((p) => p || defaultSub);
      setAllocBatchId((p) => p || defaultAllocBatchId);
      setAllocEffectiveFrom((p) => p || new Date().toISOString().slice(0, 10));
      const firstBatch = batches[0];
      setCicBatchId((p) => p || firstBatch?.id || '');
      if (firstBatch?.classInCharge?.id) {
        setCicFacultyId((cur) => cur || firstBatch.classInCharge!.id);
      }
      setTtBatchId((p) => p || defaultBatch);
      setTtSubId((p) => p || defaultSub);
      setTtFacId((p) => p || defaultFac);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load admin workspace from backend.';
      setCoreError(msg);
      setToast(msg);
    } finally {
      setCoreLoading(false);
      setAdminLoading(false);
    }
    }, force);
  }, [
    currentUserId,
    stuPage,
    stuTotal,
    stuQuery,
    stuBranchFilter,
    stuSemFilter,
    stuStatusFilter,
    setAdminQueries,
    setAllocBatchId,
    setAllocFacId,
    setAllocSubId,
    setAssignmentOverview,
    setAutoLockHrs,
    setAutoLockOn,
    setBandsText,
    setCertStudentId,
    setChannelCfg,
    setCondFeeAmt,
    setCondPct,
    setDirectCorr,
    setEditWinHours,
    setEnrolBatchId,
    setEnrolSemId,
    setEnrolStuId,
    setExamFeeAmt,
    setInstName,
    setLiveState,
    setMinAtt,
    setOverallCalc,
    setPendingFeeExtCount,
    setPracticalMode,
    setResultApprovalReq,
    setRevalDiffThreshold,
    setRevalFeeAmt,
    setRevalWindowDays,
    setRounding,
    setShortageRows,
    setStatusConfigs,
    setStuTotal,
    setToast,
    setTtBatchId,
    setTtFacId,
    setTtSubId,
  ]);

  const loadAdminSecondary = useCallback(async (force = false) => {
    return dedupePortalLoad(`admin-secondary:${adminReloadNonce}`, async () => {
    setSecondaryError(null);
    try {
      const [
        currRes,
        projectsRes,
        internshipsRes,
        roomsRes,
        ttPeriodsRes,
        ttVersionsRes,
        attSessionsRes,
        certsRes,
        rollCfgRes,
        usersRes,
        auditsRes,
        examsRes,
        feeStructsRes,
        feeTxsRes,
        docReqsRes,
        importBatchesRes,
      ] = await Promise.allSettled([
        listCurriculumStructuresApi(),
        listMajorProjectsAdminApi(),
        listInternshipsAdminApi(),
        listExamRoomsApi(),
        listTimetablePeriodsApi(),
        listClassTimetableVersionsApi(),
        listAttendanceSessionsApi(),
        listAllCertificatesAdminApi(),
        listRollConfigsApi(),
        listAdminUsersApi(),
        listAuditLogsApi(),
        listBackendExaminationsApi(),
        listFeeStructuresApi(),
        listFeeTransactionsAdminApi(),
        listDocumentRequestsAdminApi(),
        listStudentImportBatchesApi(),
      ]);

      const currRaw = currRes.status === 'fulfilled' ? currRes.value : [];
      const projectsRaw = projectsRes.status === 'fulfilled' ? projectsRes.value : [];
      const internshipsRaw = internshipsRes.status === 'fulfilled' ? internshipsRes.value : [];
      const roomsRaw = roomsRes.status === 'fulfilled' ? roomsRes.value : [];
      const ttPeriodsRaw = ttPeriodsRes.status === 'fulfilled' ? ttPeriodsRes.value : [];
      const ttVersionsRaw = ttVersionsRes.status === 'fulfilled' ? ttVersionsRes.value : [];
      const attSessionsRaw = attSessionsRes.status === 'fulfilled' ? attSessionsRes.value : [];
      const certsRaw = certsRes.status === 'fulfilled' ? certsRes.value : [];
      const rollCfgRaw = rollCfgRes.status === 'fulfilled' ? rollCfgRes.value : [];
      const usersRaw = usersRes.status === 'fulfilled' ? usersRes.value : [];
      const auditsRaw = auditsRes.status === 'fulfilled' ? auditsRes.value : [];
      const examsRaw = examsRes.status === 'fulfilled' ? examsRes.value : [];
      const feeStructsRaw = feeStructsRes.status === 'fulfilled' ? feeStructsRes.value : [];
      const feeTxsRaw = feeTxsRes.status === 'fulfilled' ? feeTxsRes.value : [];
      const docReqsRaw = docReqsRes.status === 'fulfilled' ? docReqsRes.value : [];
      const importBatchesRaw = importBatchesRes.status === 'fulfilled' ? importBatchesRes.value : [];

      setImportBatches(importBatchesRaw);
      setReconTxs(feeTxsRaw);
      setBackendAuditLogs(auditsRaw);

      // Exam detail rows are secondary. Show the main screen first, then add them in the background.
      const hydratedExams: {
        examId: string;
        regs: Awaited<ReturnType<typeof listExamRegistrationsApi>>;
        eligs: Awaited<ReturnType<typeof listExamEligibilityApi>>;
        slots: Awaited<ReturnType<typeof listExamTimetableSlotsApi>>;
        seatings: Awaited<ReturnType<typeof listExamSeatingApi>>;
      }[] = [];
      void Promise.allSettled(
        examsRaw.map(async (ex) => {
          const [regs, eligs, slots, seatings] = await Promise.allSettled([
            listExamRegistrationsApi(ex.id),
            listExamEligibilityApi(ex.id),
            listExamTimetableSlotsApi(ex.id),
            listExamSeatingApi(ex.id),
          ]);
          return {
            examId: ex.id,
            regs: regs.status === 'fulfilled' ? regs.value : [],
            eligs: eligs.status === 'fulfilled' ? eligs.value : [],
            slots: slots.status === 'fulfilled' ? slots.value : [],
            seatings: seatings.status === 'fulfilled' ? seatings.value : [],
          };
        }),
      ).then((examDetailSettled) => {
        const details = examDetailSettled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
        if (details.length === 0) return;
        setLiveState((prev) => ({
          ...prev,
          examRegistrations: details.flatMap((h) =>
            h.regs.map((r) => ({
              id: r.id,
              examId: h.examId,
              studentId: r.studentId,
              applicationNo: r.applicationNo,
              subjectIds: [],
              feePaid: r.feePaid,
              registeredAt: '',
              status: (r.status === 'CONFIRMED' ? 'Confirmed' : 'Pending Payment') as 'Confirmed' | 'Pending Payment',
            })),
          ),
          eligibilityRecords: details.flatMap((h) =>
            h.eligs.map((el) => ({
              id: el.id,
              examId: h.examId,
              studentId: el.studentId,
              subjectId: el.subjectId,
              attendedClasses: el.attendedClasses ?? 0,
              conductedClasses: el.conductedClasses ?? 0,
              attendancePct: el.attendancePct,
              requiredPct: el.requiredPct ?? 75,
              outstandingFeeAmount: Math.round((el.outstandingFeePaise ?? 0) / 100),
              feeCleared: el.feeCleared,
              status: (toUiStatus(el.status) as 'Eligible' | 'Approved Override') || 'Eligible',
              reasonCode: el.reasonCode ?? '',
              condonationStatus: (toUiStatus(el.condonationStatus) as 'None' | 'Requested' | 'Approved & Paid' | 'Rejected') || 'None',
              evaluatedAt: '',
            })),
          ),
          timetableSlots: details.flatMap((h) =>
            h.slots.map((sl) => ({
              id: sl.id,
              examId: h.examId,
              subjectId: sl.subjectId,
              date: sl.date,
              shift: sl.shift as 'Morning (09:30 - 12:30)',
              approved: sl.approved,
            })),
          ),
          seatingAllocations: details.flatMap((h) =>
            h.seatings.map((st) => ({
              id: st.id,
              examId: h.examId,
              slotId: st.slotId,
              roomId: st.roomId,
              studentId: st.studentId,
              seatNumber: st.seatNumber,
              approved: st.approved,
            })),
          ),
        }));
      });

      const normVersions: ClassTimetableVersion[] = ttVersionsRaw.map((v) => ({
        id: v.id,
        academicYearId: v.academicYearId,
        courseId: v.courseId,
        branchId: v.branchId,
        semesterId: v.semesterId,
        batchId: v.batchId,
        versionNumber: v.versionNumber,
        creationMethod: (v.creationMethod as 'MANUAL' | 'AUTO_GENERATED') ?? 'MANUAL',
        status: toUiStatus(v.status) as ClassTimetableVersion['status'],
        effectiveFrom: v.effectiveFrom ?? '2026-07-01',
        effectiveTo: v.effectiveTo ?? '2026-12-20',
        createdBy: 'Admin',
        approvedBy: v.approvedBy ?? undefined,
        publishedAt: v.publishedAt ?? undefined,
      }));

      const normEntries: ClassTimetableEntry[] = ttVersionsRaw.flatMap((v) =>
        (v.entries ?? []).map((e) => ({
          id: e.id,
          versionId: v.id,
          subjectId: e.subjectId,
          facultyId: e.facultyId,
          batchId: e.batchId ?? v.batchId,
          roomLabel: e.roomLabel,
          dayOfWeek: e.dayOfWeek as ClassTimetableEntry['dayOfWeek'],
          classType: (e.classType as ClassTimetableEntry['classType']) ?? 'THEORY',
          periodNumbers: e.periodNumbers,
          startTime: e.startTime ?? '09:00',
          endTime: e.endTime ?? '10:00',
        }))
      );

      const normSessions: AttendanceSession[] = attSessionsRaw.map((sess) => ({
        id: sess.id,
        subjectId: sess.subjectId,
        facultyId: '',
        batchId: sess.batchId,
        date: sess.date,
        period: sess.period,
        periodCount: sess.periodCount,
        status: toUiStatus(sess.status) as AttendanceSession['status'],
        recordHistory: (sess.recordHistory ?? []).map((rh) => ({
          studentId: rh.id,
          oldStatus: '',
          newStatus: '',
          changedBy: '',
          changedAt: '',
          reason: '',
        })),
        records: Object.fromEntries(sess.records.map((r) => [r.studentId, toUiStatus(r.status) as 'Present' | 'Absent' | 'Late' | 'On Duty' | 'Medical Leave'])),
      }));

      const normCurrSubjects = currRaw.flatMap((cs) =>
        cs.semesters.flatMap((sem) =>
          (sem.subjects ?? []).map((m) => ({
            id: m.id,
            curriculumSemesterId: sem.id,
            subjectId: m.subjectId,
            category: m.category as CurriculumComponentCategory,
            electiveGroupId: m.electiveGroupId ?? undefined,
            credits: m.credits ?? 3,
            isMandatory: m.isMandatory ?? true,
          })),
        ),
      );

      const normCurrSemesters = currRaw.flatMap((cs) =>
        cs.semesters.map((s) => ({
          id: s.id,
          curriculumStructureId: cs.id,
          semesterId: s.semesterId,
          semesterNumber: s.semesterNumber,
          structureType: s.structureType,
          hasCoreSubjects: s.hasCoreSubjects,
          hasElectives: s.hasElectives,
          hasMajorProject: s.hasMajorProject,
          hasInternship: s.hasInternship,
          minElectives: s.minElectives,
          maxElectives: s.maxElectives,
          selectionStartDate: s.selectionStartDate ?? undefined,
          selectionEndDate: s.selectionEndDate ?? undefined,
          changeDeadlineDate: s.changeDeadlineDate ?? undefined,
          notes: s.notes ?? undefined,
        }))
      );

      setLiveState((prev) => ({
        ...prev,
        rollNumberConfigs: rollCfgRaw.map((c): RollNumberConfig => ({
          id: c.id,
          academicYearId: c.academicYearId,
          courseId: c.courseId,
          branchId: c.branchId,
          prefix: c.prefix,
          yearCode: c.yearCode,
          branchCode: c.branchCode,
          sequenceLength: c.sequenceLength,
          nextSequence: c.nextSequence,
          suffix: c.suffix ?? undefined,
          active: true,
        })),
        curriculumStructures: currRaw.map((c) => ({
          id: c.id,
          academicYearId: c.academicYearId,
          courseId: c.courseId,
          branchId: c.branchId ?? undefined,
          regulationName: c.regulationName,
          name: c.name,
          isActive: true,
        })),
        curriculumSemesters: normCurrSemesters,
        curriculumSubjects: normCurrSubjects,
        majorProjects: projectsRaw.map((p) => ({
          id: p.id,
          studentId: p.student.id,
          academicYearId: '',
          semesterId: '',
          title: p.title,
          description: '',
          status: toUiStatus(p.status) as 'Submitted' | 'Approved',
          maxMarks: 100,
          submittedAt: '',
        })),
        projectSupervisors: projectsRaw.flatMap((p) =>
          p.supervisors.map((s) => ({
            id: `${p.id}-${s.facultyId}`,
            majorProjectId: p.id,
            facultyId: s.facultyId,
            assignedBy: 'Admin',
            assignedAt: '',
            isActive: s.isActive,
          }))
        ),
        internshipRecords: internshipsRaw.map((i) => ({
          id: i.id,
          studentId: i.student.id,
          academicYearId: '',
          semesterId: '',
          organizationName: i.organizationName,
          roleTitle: i.roleTitle,
          startDate: '',
          endDate: '',
          durationWeeks: i.durationWeeks,
          status: toUiStatus(i.status) as 'Submitted' | 'Approved' | 'Evaluated',
          maxMarks: 100,
        })),
        internshipSupervisors: internshipsRaw.flatMap((i) =>
          i.supervisors.map((s) => ({
            id: `${i.id}-${s.facultyId}`,
            internshipRecordId: i.id,
            facultyId: s.facultyId,
            assignedBy: 'Admin',
            assignedAt: '',
            isActive: s.isActive,
          }))
        ),
        examRooms: roomsRaw.map((r) => ({
          id: r.id,
          centreId: r.centreId ?? undefined,
          centreCode: r.centre?.code ?? undefined,
          centreName: r.centre?.name ?? undefined,
          roomNumber: r.roomNumber,
          building: r.building,
          floor: r.floor ?? 'Floor 1',
          rowsCount: r.rowsCount,
          columnsCount: r.columnsCount,
          capacity: r.capacity,
          accessible: r.accessible ?? true,
          status: r.status as 'Available' | 'Maintenance',
        })),
        timetablePeriods: [...ttPeriodsRaw]
          .sort((a, b) => a.startTime.localeCompare(b.startTime))
          .map((p): TimetablePeriod => ({
            id: p.id,
            periodNumber: p.periodNumber,
            name: p.name ?? p.label ?? `Period ${p.periodNumber}`,
            startTime: p.startTime,
            endTime: p.endTime,
            periodType: p.periodType === 'BREAK' ? 'BREAK' : 'CLASS',
          })),
        classTimetableVersions: normVersions,
        classTimetableEntries: normEntries,
        attendanceSessions: normSessions,
        documentRequests: docReqsRaw.map((dr) => ({
          id: dr.id,
          title: dr.title,
          description: dr.description,
          category: dr.category,
          subjectId: dr.subjectId ?? undefined,
          targetBatchId: dr.targetBatchId ?? undefined,
          deadline: dr.deadline,
          allowedFormats: dr.allowedFormats,
          maxSizeMb: dr.maxSizeMb,
          createdBy: dr.createdBy,
          createdAt: dr.createdAt,
        })),
        certificates: certsRaw.map((c) => ({
          id: c.id,
          studentId: c.studentId,
          title: c.title,
          type: c.type,
          certificateNo: c.certificateNo,
          issuedAt: c.issuedAt,
          source: (c.source as 'Template' | 'Uploaded') ?? 'Template',
          fileName: c.fileName,
          signedUrl: c.signedUrl ?? undefined,
          status: c.status ?? 'Issued',
          revokeReason: c.revokeReason ?? undefined,
        })),
        feeStructures: feeStructsRaw.map((fs): FeeStructure => ({
          id: fs.id,
          name: fs.name,
          category: (toUiStatus(fs.category) as FeeStructure['category']) ?? 'Semester Fee',
          academicYearId: fs.academicYearId,
          courseId: fs.courseId,
          branchId: fs.branchId,
          semesterId: fs.semesterId,
          amount: Math.round(fs.amountPaise / 100),
          dueDate: fs.dueDate,
          description: '',
          version: fs.version ?? '1.0',
          status: 'Active',
        })),
        users: usersRaw.map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name,
          role: (u.role === 'SUPER_ADMIN'
            ? 'admin'
            : u.role === 'EXAMINATION'
              ? 'exam'
              : u.role === 'ACCOUNTS'
                ? 'accounts'
                : u.role === 'FACULTY'
                  ? 'faculty'
                  : 'student') as Role,
          password: u.role,
          refId: u.id,
          active: u.active,
          permissions: u.permissions ?? [],
        })),
        examRegistrations: hydratedExams.flatMap((h) =>
          h.regs.map((r) => ({
            id: r.id,
            examId: h.examId,
            studentId: r.studentId,
            applicationNo: r.applicationNo,
            subjectIds: [],
            feePaid: r.feePaid,
            registeredAt: '',
            status: (r.status === 'CONFIRMED' ? 'Confirmed' : 'Pending Payment') as 'Confirmed' | 'Pending Payment',
          })),
        ),
        eligibilityRecords: hydratedExams.flatMap((h) =>
          h.eligs.map((el) => ({
            id: el.id,
            examId: h.examId,
            studentId: el.studentId,
            subjectId: el.subjectId,
            attendedClasses: el.attendedClasses ?? 0,
            conductedClasses: el.conductedClasses ?? 0,
            attendancePct: el.attendancePct,
            requiredPct: el.requiredPct ?? 75,
            outstandingFeeAmount: Math.round((el.outstandingFeePaise ?? 0) / 100),
            feeCleared: el.feeCleared,
            status: (toUiStatus(el.status) as 'Eligible' | 'Approved Override') || 'Eligible',
            reasonCode: el.reasonCode ?? '',
            condonationStatus: (toUiStatus(el.condonationStatus) as 'None' | 'Requested' | 'Approved & Paid' | 'Rejected') || 'None',
            evaluatedAt: '',
          })),
        ),
        timetableSlots: hydratedExams.flatMap((h) =>
          h.slots.map((sl) => ({
            id: sl.id,
            examId: h.examId,
            subjectId: sl.subjectId,
            date: sl.date,
            shift: sl.shift as 'Morning (09:30 - 12:30)',
            approved: sl.approved,
          })),
        ),
        seatingAllocations: hydratedExams.flatMap((h) =>
          h.seatings.map((st) => ({
            id: st.id,
            examId: h.examId,
            slotId: st.slotId,
            roomId: st.roomId,
            studentId: st.studentId,
            seatNumber: st.seatNumber,
            approved: st.approved,
          })),
        ),
        auditLogs: auditsRaw.map((a): AuditLog => ({
          id: a.id,
          timestamp: a.timestamp.slice(0, 16).replace('T', ' '),
          actor: a.actorName,
          role: a.role,
          action: a.action,
          module: a.module,
          details: a.details,
        })),
        examinations: examsRaw.map((e) => ({
          id: e.id,
          name: e.name,
          type: (e.type === 'SUPPLEMENTARY' ? 'Supplementary' : 'Regular') as 'Regular' | 'Supplementary',
          academicYearId: e.academicYearId,
          semesterId: e.semesterId,
          courseId: e.courseId,
          branchId: e.branchId,
          subjectIds: (e.subjects ?? []).map((s) => s.subjectId),
          regStart: e.regStart,
          regEnd: e.regEnd,
          examStart: e.examStart,
          examEnd: e.examEnd,
          shifts: ['Morning (09:30 - 12:30)'],
          minAttendancePct: e.minAttendancePct ?? 75,
          condonationAllowed: e.condonationAllowed ?? true,
          condonationFeeAmount: Math.round((e.condonationFeePaise ?? 0) / 100),
          examFeeAmount: Math.round((e.examFeePaise ?? 0) / 100),
          status: toUiStatus(e.status) as 'Draft' | 'Registration Open' | 'Completed',
        })),
      }));

      if (rollCfgRaw[0]) {
        setCfgPrefix(rollCfgRaw[0].prefix);
        setCfgYear(rollCfgRaw[0].yearCode);
        setCfgBranch(rollCfgRaw[0].branchCode);
        setCfgSeqLen(rollCfgRaw[0].sequenceLength);
        setCfgNextSeq(rollCfgRaw[0].nextSequence);
        setCfgSuffix(rollCfgRaw[0].suffix ?? '');
      }
      setTtVersionId((p) => p || normVersions[0]?.id || '');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load secondary admin datasets.';
      setSecondaryError(msg);
    }
    }, force);
  }, [
    setBackendAuditLogs,
    setCfgBranch,
    setCfgNextSeq,
    setCfgPrefix,
    setCfgSeqLen,
    setCfgSuffix,
    setCfgYear,
    setLiveState,
    setReconTxs,
    setTtVersionId,
  ]);

  const handleSetClassInCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cicBatchId) {
      setToast('Select a class / batch first.');
      return;
    }
    setCicSaving(true);
    try {
      await setBatchClassInChargeApi(cicBatchId, cicFacultyId || null);
      await reloadAdminData();
      const fac = state.faculty.find((f) => f.id === cicFacultyId);
      const batch = state.batches.find((b) => b.id === cicBatchId);
      setToast(
        fac
          ? `${fac.name} is now class in-charge of ${batch?.name ?? 'the selected class'}.`
          : `Class in-charge cleared for ${batch?.name ?? 'the selected class'}.`,
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not save the class in-charge.');
    } finally {
      setCicSaving(false);
    }
  };

  const reloadAdminData = useCallback(async () => {
    // Bump the nonce so a reload never reuses an in-flight load that started
    // before this save. Without it the directory stayed on the old list.
    adminReloadNonce += 1;
    if (tab === 'overview') {
      await loadAdminCore(true);
      return;
    }
    await Promise.all([loadAdminCore(true), loadAdminSecondary(true)]);
  }, [tab, loadAdminCore, loadAdminSecondary]);

  useEffect(() => {
    if (!currentUserId || currentUser?.role !== 'admin') return;
    const isInitialLoad = lastAdminLoadedKeyRef.current === null;
    const serverKey =
      stuTotal > 500 ? `${stuQuery.trim()}:${stuBranchFilter}:${stuSemFilter}:${stuStatusFilter}` : '';
    const loadKey = `${currentUserId}:${stuPage}:${serverKey}`;
    if (lastAdminLoadedKeyRef.current === loadKey) return;
    const id = window.setTimeout(() => {
      if (lastAdminLoadedKeyRef.current === loadKey) return;
      lastAdminLoadedKeyRef.current = loadKey;
      void loadAdminCore(false, isInitialLoad);
    }, 0);
    return () => window.clearTimeout(id);
  }, [currentUserId, currentUser?.role, stuPage, stuTotal, stuQuery, stuBranchFilter, stuSemFilter, stuStatusFilter, loadAdminCore]);

  useEffect(() => {
    if (!currentUserId || currentUser?.role !== 'admin' || tab === 'overview') return;
    if (lastAdminSecondaryKeyRef.current === currentUserId) return;
    const id = window.setTimeout(() => {
      if (lastAdminSecondaryKeyRef.current === currentUserId) return;
      lastAdminSecondaryKeyRef.current = currentUserId;
      void loadAdminSecondary();
    }, 0);
    return () => window.clearTimeout(id);
  }, [currentUserId, currentUser?.role, tab, loadAdminSecondary]);

  const handlePublishCircular = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!circTitle.trim() || !circMessage.trim()) {
      setToast('Circular title and message are required.');
      return;
    }
    if (circRoles.length === 0) {
      setToast('Select at least one target role.');
      return;
    }
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const typeMap: Record<NotificationItem['type'], 'GENERAL' | 'EXAM' | 'FEE' | 'ATTENDANCE' | 'DOCUMENT'> = {
        General: 'GENERAL',
        Exam: 'EXAM',
        Fee: 'FEE',
        Attendance: 'ATTENDANCE',
        Document: 'DOCUMENT',
        Certificate: 'DOCUMENT',
      };
      const res = (await createCircularApi({
        title: circTitle.trim(),
        message: circMessage.trim(),
        type: typeMap[circType] ?? 'GENERAL',
        targetRoles: circRoles.map(toBackendRole),
        ...(circCourseId !== 'all' ? { targetCourseId: circCourseId } : {}),
        ...(circBranchId !== 'all' ? { targetBranchId: circBranchId } : {}),
        ...(circSemesterId !== 'all' ? { targetSemesterId: circSemesterId } : {}),
        ...(circBatchId !== 'all' ? { targetBatchId: circBatchId } : {}),
      })) as { delivery?: { delivered?: number; skipped?: number } };
      setCircTitle('');
      setCircMessage('');
      setCircType('General');
      setCircRoles(['student']);
      setCircCourseId('all');
      setCircBranchId('all');
      setCircSemesterId('all');
      setCircBatchId('all');
      await reloadAdminData();
      setToast(
        `Circular published & persisted (${res?.delivery?.delivered ?? 0} in-app delivery(ies), ${res?.delivery?.skipped ?? 0} external channel(s) skipped).`
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to publish circular.');
    } finally {
      setActionBusy(false);
    }
  };

  // Attendance shortages computed from backend AttendanceService
  const shortageList = shortageRows;

  const pendingCorrections = state.attendanceCorrections.filter((c) => c.status === 'Pending');
  const pendingRequests = state.studentRequests.filter((r) => r.status === 'Pending');
  const pendingElectiveReqs = (state.electiveChangeRequests ?? []).filter((r) => r.status === 'Pending');
  const pendingDocsCount = (state.documentSubmissions ?? []).filter((d) => d.status === 'Submitted').length;
  const escalatedQueriesCount = adminQueries.filter((q) => q.status === 'ESCALATED').length;
  const totalPendingApprovalsCount = pendingRequests.length + pendingElectiveReqs.length + pendingFeeExtCount + pendingDocsCount + escalatedQueriesCount;
  const pendingTtRequests = (state.timetableChangeRequests ?? []).filter((r) => r.status === 'Pending');

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'students', label: 'Student Management', icon: <GraduationCap className="h-4 w-4" /> },
    { id: 'faculty', label: 'Faculty Management', icon: <Users className="h-4 w-4" /> },
    { id: 'academic', label: 'Academic Configuration', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'calendar', label: 'Academic Calendar & Exams', icon: <Calendar className="h-4 w-4" /> },
    { id: 'timetables', label: 'Timetable Management', icon: <Calendar className="h-4 w-4" />, badge: pendingTtRequests.length },
    { id: 'assignments', label: 'Assignment Oversight', icon: <FileCheck2 className="h-4 w-4" />, badge: assignmentOverview.length },
    { id: 'allocations', label: 'Faculty Allocation', icon: <UserCheck className="h-4 w-4" /> },
    { id: 'attendance', label: 'Attendance Monitoring', icon: <ClipboardCheck className="h-4 w-4" />, badge: pendingCorrections.length },
    { id: 'requests', label: 'Student Requests', icon: <Inbox className="h-4 w-4" />, badge: totalPendingApprovalsCount },
    { id: 'fees', label: 'Fee Oversight', icon: <CreditCard className="h-4 w-4" /> },
    { id: 'results', label: 'Result Verification', icon: <CheckCircle2 className="h-4 w-4" /> },
    { id: 'reports', label: 'Reports', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'users', label: 'User & Role Mgmt', icon: <Shield className="h-4 w-4" /> },
    { id: 'settings', label: 'System Settings', icon: <Settings className="h-4 w-4" /> },
  ];

  const handleRegisterStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = runStudentFieldCheck();
    if (!check.valid) {
      setStuFieldErrors({
        ...check.errors,
        form: 'Please fix the highlighted validation errors before registering the student.',
      });
      return;
    }

    const branch = state.branches.find((b) => b.id === newStuBranchId);
    const course = branch ? state.courses.find((c) => c.id === branch.courseId) : undefined;
    const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
    const targetSemNum = newStuEntryType === 'LATERAL' ? 3 : 1;
    const joiningSem = state.semesters.find((s) => s.number === targetSemNum);
    const batch =
      branch && joiningSem
        ? state.batches.find((bt) => bt.id === newStuBatchId && bt.branchId === branch.id && bt.semesterId === joiningSem.id)
        : undefined;

    if (!branch || !course || !ay || !joiningSem) {
      setStuFieldErrors({
        branchId: !branch ? 'Select a valid branch.' : undefined,
        entryType: !joiningSem ? `Semester ${targetSemNum} is not configured.` : undefined,
        form: 'Configure Academic Year, Course, Branch, and Semesters before registering students.',
      });
      return;
    }

    if (!batch) {
      const hasAnyBatch = state.batches.some((bt) => bt.branchId === branch.id && bt.semesterId === joiningSem.id);
      const msg = hasAnyBatch
        ? `Select a valid batch for ${branch.code} (${joiningSem.label}).`
        : `No batch is configured for ${branch.code} (${joiningSem.label}). Create a matching batch under Academic Configuration first.`;
      setStuFieldErrors({ batchId: msg, form: msg });
      return;
    }

    const cleanRoll = check.normalizedRoll ?? newStuRollNo.trim().toUpperCase();
    const cleanEmail = newStuEmail.trim().toLowerCase();
    const customPassword = newStuPassword.trim();
    setStuFieldErrors({});
    setStuRegisterSubmitting(true);

    try {
      await createStudentAdminApi({
        rollNumber: cleanRoll,
        name: newStuName.trim(),
        institutionalEmail: cleanEmail,
        mobile: newStuMobile.trim(),
        ...(newStuDob.trim() ? { dateOfBirth: newStuDob.trim() } : {}),
        gender: newStuGender,
        admissionNumber: newStuAdmissionNo.trim() || undefined,
        admissionCategory: newStuEntryType === 'LATERAL' ? 'Lateral Entry' : 'Regular',
        guardianName: newStuGuardian.trim() || undefined,
        guardianMobile: newStuGuardianMobile.trim() || undefined,
        previousQualification: newStuPrevQual.trim() || undefined,
        departmentId: branch.departmentId,
        courseId: course.id,
        branchId: branch.id,
        batchId: batch.id,
        academicYearId: ay.id,
        semesterId: joiningSem.id,
        provisionAccount: true,
        ...(customPassword ? { password: customPassword } : {}),
      });
      resetNewStudentForm();
      await reloadAdminData();
      setToast(`Enrolled ${cleanRoll} in ${batch.name} & provisioned login (${cleanEmail} / Password: ${customPassword || DEFAULT_INITIAL_PASSWORD}).`);
      setStuView('directory');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Student registration failed.';
      const lower = msg.toLowerCase();
      setStuFieldErrors({
        form: msg,
        ...(lower.includes('roll') ? { rollNumber: msg } : {}),
        ...(lower.includes('email') ? { institutionalEmail: msg } : {}),
        ...(lower.includes('mobile') && !lower.includes('guardian') ? { mobile: msg } : {}),
        ...(lower.includes('guardian name') ? { guardianName: msg } : {}),
        ...(lower.includes('guardian mobile') || (lower.includes('guardian') && !lower.includes('name')) ? { guardianMobile: msg } : {}),
        ...(lower.includes('admission') ? { admissionNumber: msg } : {}),
        ...(lower.includes('birth') || lower.includes('14 years') ? { dateOfBirth: msg } : {}),
        ...(lower.includes('gender') ? { gender: msg } : {}),
        ...(lower.includes('batch') ? { batchId: msg } : {}),
        ...(lower.includes('branch') || lower.includes('course') || lower.includes('department') ? { branchId: msg } : {}),
        ...(lower.includes('password') ? { password: msg } : {}),
        ...(lower.includes('full name') || (lower.includes('name') && !lower.includes('guardian')) ? { name: msg } : {}),
      });
      setToast(msg);
    } finally {
      setStuRegisterSubmitting(false);
    }
  };

  type ValidatedStudentRow = {
    rollNumber: string;
    name: string;
    institutionalEmail: string;
    mobile: string;
    gender?: string;
    admissionNumber?: string;
    departmentId: string;
    courseId: string;
    branchId: string;
    batchId: string;
    academicYearId: string;
    semesterId: string;
  };

  const evaluateStagedStudentRows = (rows: StagedBulkRow[]) => {
    const existingEmails = new Map(state.students.map((s) => [s.institutionalEmail.toLowerCase(), s.rollNumber]));
    const existingRolls = new Map(state.students.map((s) => [s.rollNumber.trim().toUpperCase(), s.name]));
    const existingAdmissions = new Map(
      state.students
        .filter((s) => Boolean(s.admissionNumber?.trim()))
        .map((s) => [s.admissionNumber!.trim().toUpperCase(), s.rollNumber])
    );
    const seenEmails = new Map<string, number>();
    const seenRolls = new Map<string, number>();
    const seenAdmissions = new Map<string, number>();
    const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
    const validBranchCodes = state.branches.map((b) => b.code).join(', ');
    const validSemNumbers = state.semesters.map((s) => s.number).join(', ');
    const validRows: ValidatedStudentRow[] = [];
    const errors: { rowNumber: number; field: string; message: string; name?: string; email?: string }[] = [];
    type StudentBulkCellKey = 'rollNumber' | 'name' | 'email' | 'mobile' | 'admissionNumber' | 'branchCode' | 'semesterNumber' | 'gender';
    const rowStatus = new Map<
      number,
      { valid: boolean; error?: string; cellErrors: Partial<Record<StudentBulkCellKey, string>> }
    >();

    rows.forEach((row) => {
      const cellErrors: Partial<Record<StudentBulkCellKey, string>> = {};
      const fieldCheck = validateStudentFormFields({
        rollNumber: row.rollNumber,
        name: row.name,
        institutionalEmail: row.email,
        mobile: row.mobile,
        admissionNumber: row.admissionNumber,
        gender: row.gender.trim() || undefined,
        branchId: 'skip',
        entryType: 'skip',
      });
      if (fieldCheck.errors.rollNumber) cellErrors.rollNumber = fieldCheck.errors.rollNumber;
      if (fieldCheck.errors.name) cellErrors.name = fieldCheck.errors.name;
      if (fieldCheck.errors.institutionalEmail) cellErrors.email = fieldCheck.errors.institutionalEmail;
      if (fieldCheck.errors.mobile) cellErrors.mobile = fieldCheck.errors.mobile;
      if (fieldCheck.errors.admissionNumber) cellErrors.admissionNumber = fieldCheck.errors.admissionNumber;

      const cleanRoll = row.rollNumber.trim().toUpperCase();
      if (!cellErrors.rollNumber) {
        const existingNameForRoll = existingRolls.get(cleanRoll);
        const firstRollRow = seenRolls.get(cleanRoll);
        if (existingNameForRoll) {
          cellErrors.rollNumber = `Roll "${cleanRoll}" already assigned to ${existingNameForRoll}.`;
        } else if (firstRollRow !== undefined) {
          cellErrors.rollNumber = `Duplicate roll "${cleanRoll}" in file (same as Row ${firstRollRow}).`;
        }
      }

      const cleanEmail = row.email.trim().toLowerCase();
      if (!cellErrors.email) {
        const existingRollForEmail = existingEmails.get(cleanEmail);
        const firstEmailRow = seenEmails.get(cleanEmail);
        if (existingRollForEmail) {
          cellErrors.email = `Email "${cleanEmail}" already assigned to ${existingRollForEmail}.`;
        } else if (firstEmailRow !== undefined) {
          cellErrors.email = `Duplicate email "${cleanEmail}" in file (same as Row ${firstEmailRow}).`;
        }
      }

      const cleanAdm = row.admissionNumber.trim().toUpperCase();
      if (cleanAdm && !cellErrors.admissionNumber) {
        const existingRollForAdm = existingAdmissions.get(cleanAdm);
        const firstAdmRow = seenAdmissions.get(cleanAdm);
        if (existingRollForAdm) {
          cellErrors.admissionNumber = `Admission No "${row.admissionNumber.trim()}" already assigned to ${existingRollForAdm}.`;
        } else if (firstAdmRow !== undefined) {
          cellErrors.admissionNumber = `Duplicate admission No "${row.admissionNumber.trim()}" in file (same as Row ${firstAdmRow}).`;
        }
      }

      const genderNorm = row.gender.trim().toLowerCase();
      let canonicalGender: string | undefined;
      if (genderNorm) {
        if (genderNorm === 'male' || genderNorm === 'm') {
          canonicalGender = 'Male';
        } else if (genderNorm === 'female' || genderNorm === 'f') {
          canonicalGender = 'Female';
        } else if (genderNorm === 'other' || genderNorm === 'o') {
          canonicalGender = 'Other';
        } else {
          cellErrors.gender = `Invalid gender "${row.gender}". Use Male, Female, or Other.`;
        }
      }

      const branchInput = row.branchCode.trim();
      const br = state.branches.find(
        (b) =>
          b.code.trim().toUpperCase() === branchInput.toUpperCase() ||
          b.name.trim().toLowerCase() === branchInput.toLowerCase()
      );
      if (!branchInput) {
        cellErrors.branchCode = `Branch code is required${validBranchCodes ? ` (${validBranchCodes})` : ''}.`;
      } else if (!br) {
        cellErrors.branchCode = `Unknown branch "${branchInput}".${validBranchCodes ? ` Valid: ${validBranchCodes}.` : ''}`;
      }

      const semInput = row.semesterNumber.trim();
      const sem = state.semesters.find((s) => String(s.number) === semInput);
      if (!semInput) {
        cellErrors.semesterNumber = `Semester is required${validSemNumbers ? ` (${validSemNumbers})` : ''}.`;
      } else if (!sem) {
        cellErrors.semesterNumber = `Unknown semester "${semInput}".${validSemNumbers ? ` Valid: ${validSemNumbers}.` : ''}`;
      }

      const crs = br ? state.courses.find((c) => c.id === br.courseId) : undefined;
      const bat = br && sem ? state.batches.find((bt) => bt.branchId === br.id && bt.semesterId === sem.id) : undefined;
      if (br && sem && !bat) {
        cellErrors.branchCode = cellErrors.branchCode ?? `No batch configured for ${br.code} Sem ${sem.number}.`;
      }
      if (br && !crs) {
        cellErrors.branchCode = cellErrors.branchCode ?? `Course configuration missing for ${br.code}.`;
      }

      const rowErrorList = Object.entries(cellErrors) as Array<[StudentBulkCellKey, string]>;
      if (rowErrorList.length > 0 || !br || !sem || !crs || !ay || !bat) {
        if (rowErrorList.length === 0 && !ay) {
          errors.push({ rowNumber: row.rowNumber, field: 'academic', message: 'No active Academic Year configured.', name: row.name, email: row.email });
          rowStatus.set(row.rowNumber, { valid: false, error: 'No active Academic Year configured.', cellErrors });
        } else {
          rowErrorList.forEach(([field, message]) => {
            errors.push({ rowNumber: row.rowNumber, field, message, name: row.name, email: row.email });
          });
          rowStatus.set(row.rowNumber, {
            valid: false,
            error: rowErrorList.map(([, msg]) => msg).join(' | '),
            cellErrors,
          });
        }
        return;
      }

      seenRolls.set(cleanRoll, row.rowNumber);
      seenEmails.set(cleanEmail, row.rowNumber);
      if (cleanAdm) seenAdmissions.set(cleanAdm, row.rowNumber);
      rowStatus.set(row.rowNumber, { valid: true, cellErrors: {} });
      const admTrimmed = row.admissionNumber.trim();
      validRows.push({
        rollNumber: cleanRoll,
        name: row.name.trim(),
        institutionalEmail: cleanEmail,
        mobile: row.mobile.trim(),
        ...(canonicalGender ? { gender: canonicalGender } : {}),
        ...(admTrimmed ? { admissionNumber: admTrimmed } : {}),
        departmentId: br.departmentId,
        courseId: crs.id,
        branchId: br.id,
        batchId: bat.id,
        academicYearId: ay.id,
        semesterId: sem.id,
      });
    });

    return { validRows, errors, rowStatus };
  };

  const handlePreviewBulkStudentCsv = () => {
    setStuBulkUploadError(null);
    setStuBulkServerErrors([]);
    if (!stuCsvText.trim()) {
      setStuBulkPreview(null);
      setStuBulkUploadError('Please paste CSV rows or upload a .csv / .xlsx file before previewing.');
      return;
    }
    const parsed = parseStudentCsvText(stuCsvText);
    if (parsed.length === 0) {
      setStuBulkPreview(null);
      setStuBulkUploadError('No student data rows found. Add at least one student row below the header.');
      return;
    }
    if (parsed.length > 500) {
      setStuBulkPreview(null);
      setStuBulkUploadError(`Found ${parsed.length} rows. Please split imports into batches of 500 rows or fewer.`);
      return;
    }
    const shortRow = parsed.findIndex((r) => r.columnCount < 4);
    if (shortRow >= 0) {
      setStuBulkUploadError(
        `Row ${shortRow + 1} has only ${parsed[shortRow].columnCount} column(s). Expected at least Roll Number, Full Name, Email, Mobile.`
      );
    }
    const rows: StagedBulkRow[] = parsed.map((r, idx) => ({ rowNumber: idx + 1, ...r }));
    setStuBulkPreview({
      fileName: `bulk_students_${new Date().toISOString().slice(0, 10)}.csv`,
      rows,
    });
  };

  const handleUploadBulkStudentFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStuBulkUploadError(null);
    setStuBulkServerErrors([]);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx')) {
      setStuBulkUploadError(`Unsupported file "${file.name}". Only .csv and .xlsx files are accepted.`);
      setToast('Only .csv and .xlsx files are supported.');
      return;
    }
    if (file.size === 0) {
      setStuBulkUploadError(`File "${file.name}" is empty.`);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setStuBulkUploadError(`File "${file.name}" exceeds the 5 MB upload limit.`);
      return;
    }
    try {
      const parsed = await parseStudentSpreadsheetFile(file);
      if (parsed.length === 0) {
        setStuBulkUploadError(`No student rows found in "${file.name}". Verify that Sheet1 / CSV contains data rows.`);
        return;
      }
      if (parsed.length > 500) {
        setStuBulkUploadError(`"${file.name}" has ${parsed.length} rows. Please limit each import to 500 rows.`);
        return;
      }
      const rows: StagedBulkRow[] = parsed.map((r, idx) => ({ rowNumber: idx + 1, ...r }));
      setStuCsvText(
        [
          'Roll Number,Full Name,Email,Mobile,Admission No,Branch Code,Semester,Gender',
          ...rows.map((r) => `${r.rollNumber},${r.name},${r.email},${r.mobile},${r.admissionNumber},${r.branchCode},${r.semesterNumber},${r.gender}`),
        ].join('\n')
      );
      setStuBulkPreview({ fileName: file.name, rows });
      setToast(`Loaded ${rows.length} student row(s) from ${file.name}. Review validation status before approving.`);
    } catch {
      setStuBulkUploadError(`Unable to read "${file.name}". Confirm it is a valid UTF-8 CSV or Excel (.xlsx) workbook.`);
    }
  };

  const handleConfirmBulkStudentImport = async () => {
    if (!stuBulkPreview) return;
    setStuBulkUploadError(null);
    setStuBulkServerErrors([]);
    const evaluated = evaluateStagedStudentRows(stuBulkPreview.rows);
    if (evaluated.validRows.length === 0) {
      setStuBulkUploadError(
        `Cannot approve: all ${stuBulkPreview.rows.length} row(s) have validation errors. Fix the highlighted cells or remove invalid rows.`
      );
      return;
    }
    setStuBulkSubmitting(true);
    try {
      const validated = await validateStudentImportApi({
        fileName: stuBulkPreview.fileName,
        rows: evaluated.validRows,
      });
      if (validated.validRows.length === 0) {
        setStuBulkUploadError('Server validation rejected all rows. Check error details and try again.');
        return;
      }
      const confirmed = await confirmStudentImportApi(validated.batch.id, validated.validRows);
      await reloadAdminData();
      if (confirmed.runtimeErrors && confirmed.runtimeErrors.length > 0) {
        setStuBulkServerErrors(confirmed.runtimeErrors);
        setToast(
          `Imported ${confirmed.batch.importedCount} student(s), while ${confirmed.runtimeErrors.length} failed on server validation.`
        );
      } else {
        setStuBulkPreview(null);
        setStuView('directory');
        setToast(
          `Bulk import confirmed: ${confirmed.batch.importedCount} student(s) provisioned in PostgreSQL.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bulk student import failed.';
      setStuBulkUploadError(msg);
      setToast(msg);
    } finally {
      setStuBulkSubmitting(false);
    }
  };

  const handleSaveRollNumberConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setRollCfgError(null);
    const prefix = cfgPrefix.trim().toUpperCase();
    const yearCode = cfgYear.trim().toUpperCase();
    const branchCode = cfgBranch.trim().toUpperCase();
    const suffix = cfgSuffix.trim().toUpperCase();
    const seqLen = Number(cfgSeqLen);
    const nextSeq = Number(cfgNextSeq);

    if (!prefix || !yearCode || !branchCode) {
      setRollCfgError('Prefix, Year Code, and Branch Code are required.');
      return;
    }
    if (!/^[A-Z0-9-]+$/.test(prefix) || !/^[A-Z0-9-]+$/.test(yearCode) || !/^[A-Z0-9-]+$/.test(branchCode)) {
      setRollCfgError('Prefix, Year Code, and Branch Code may only use letters, digits, and hyphens.');
      return;
    }
    if (suffix && !/^[A-Z0-9-]+$/.test(suffix)) {
      setRollCfgError('Optional suffix may only use letters, digits, and hyphens.');
      return;
    }
    if (!Number.isInteger(seqLen) || seqLen < 1 || seqLen > 6) {
      setRollCfgError('Sequence Length must be an integer between 1 and 6.');
      return;
    }
    if (!Number.isInteger(nextSeq) || nextSeq < 1) {
      setRollCfgError('Next Sequence must be a positive integer (1 or greater).');
      return;
    }
    const br = state.branches.find((b) => b.code.toUpperCase() === branchCode);
    if (!br) {
      setRollCfgError(
        `Branch code "${branchCode}" does not match any configured branch (${state.branches.map((b) => b.code).join(', ') || 'none'}).`
      );
      return;
    }
    const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
    const crs = state.courses.find((c) => c.id === br.courseId);
    if (!ay || !crs) {
      setRollCfgError('Active academic year or parent course is missing for the selected branch.');
      return;
    }

    setSavingRollCfg(true);
    try {
      await upsertRollConfigApi({
        academicYearId: ay.id,
        courseId: crs.id,
        branchId: br.id,
        prefix,
        yearCode,
        branchCode,
        sequenceLength: seqLen,
        nextSequence: nextSeq,
        suffix: suffix || undefined,
      });
      await reloadAdminData();
      setToast(
        `Roll number rule saved for ${br.code}. Next generated ID: ${formatRollNumberFromConfig(
          { prefix, yearCode, branchCode, sequenceLength: seqLen, suffix: suffix || undefined },
          nextSeq
        )}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save roll number configuration.';
      setRollCfgError(msg);
      setToast(msg);
    } finally {
      setSavingRollCfg(false);
    }
  };

  const handleEnrolOrProgressStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnrolError(null);
    const stu = state.students.find((s) => s.id === enrolStuId);
    if (!stu) {
      setEnrolError('Select a student to enrol or progress.');
      return;
    }
    if (stu.status !== 'Active') {
      const msg = `Blocked: ${stu.name} has status "${stu.status}". Only Active students can be enrolled or progressed.`;
      setEnrolError(msg);
      setToast(msg);
      return;
    }
    if (!enrolSemId) {
      setEnrolError('Select a target semester.');
      return;
    }
    const matchingBatches = state.batches.filter(
      (b) => b.branchId === stu.branchId && b.semesterId === enrolSemId
    );
    const selectedBatch = matchingBatches.find((b) => b.id === enrolBatchId);
    if (!selectedBatch) {
      const brName = state.branches.find((b) => b.id === stu.branchId)?.code ?? stu.branchId;
      const semName = state.semesters.find((s) => s.id === enrolSemId)?.label ?? enrolSemId;
      setEnrolError(`Select a valid batch belonging to ${brName} and ${semName}.`);
      return;
    }
    const semLabel = state.semesters.find((x) => x.id === enrolSemId)?.label ?? enrolSemId;
    if (stu.semesterId === enrolSemId && stu.batchId === selectedBatch.id) {
      setEnrolError(`${stu.name} is already enrolled in ${semLabel} (${selectedBatch.name}). Choose a new semester or batch.`);
      return;
    }
    const coreSubs = state.subjects
      .filter((s) => s.branchId === stu.branchId && s.semesterId === enrolSemId && !s.isElective)
      .map((s) => s.id);

    try {
      await enrolStudentAcademicApi(stu.id, {
        academicYearId: stu.academicYearId,
        courseId: stu.courseId,
        branchId: stu.branchId,
        batchId: selectedBatch.id,
        semesterId: enrolSemId,
        subjectIds: coreSubs,
      });
      await reloadAdminData();
      setToast(`Updated academic enrolment for ${stu.name} (${semLabel} - ${selectedBatch.name}). Previous academic history preserved.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update academic enrolment.';
      setEnrolError(msg);
      setToast(msg);
    }
  };

  const handleAdminEditStudentDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = state.students.find((s) => s.id === inspectStudentId);
    if (!stu) return;
    setEditStuError(null);

    const nameErr = validatePersonNameValue(editStuName, 'Student full name');
    if (nameErr) {
      setEditStuError(nameErr);
      return;
    }
    const emailErr = validateEmailValue(editStuEmail, 'Institutional email');
    if (emailErr) {
      setEditStuError(emailErr);
      return;
    }
    const cleanEmail = editStuEmail.trim().toLowerCase();
    const dupStu = state.students.find(
      (s) => s.id !== stu.id && s.institutionalEmail.trim().toLowerCase() === cleanEmail
    );
    if (dupStu) {
      setEditStuError(`Email "${cleanEmail}" is already assigned to ${dupStu.rollNumber} (${dupStu.name}).`);
      return;
    }
    const mobileErr = validateMobileValue(editStuMobile, 'Mobile number');
    if (mobileErr) {
      setEditStuError(mobileErr);
      return;
    }
    const matchingBatches = state.batches.filter(
      (b) => b.branchId === editStuBranchId && b.semesterId === editStuSemId,
    );
    if (matchingBatches.length > 0 && !matchingBatches.some((b) => b.id === editStuBatchId)) {
      setEditStuError('Select a section batch matching the chosen branch and semester.');
      return;
    }

    const nextBranch = state.branches.find((b) => b.id === editStuBranchId);
    setStuModalSubmitting(true);
    try {
      await updateStudentAdminApi(stu.id, {
        name: editStuName.trim(),
        mobile: editStuMobile.trim(),
        institutionalEmail: cleanEmail,
        ...(editStuGuardian.trim() ? { guardianName: editStuGuardian.trim() } : {}),
        branchId: editStuBranchId,
        courseId: nextBranch?.courseId ?? stu.courseId,
        departmentId: nextBranch?.departmentId ?? stu.departmentId,
        semesterId: editStuSemId,
        batchId: editStuBatchId,
      });
      await reloadAdminData();
      setToast(`Updated student details for ${stu.rollNumber}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update student profile.';
      setEditStuError(msg);
      setToast(msg);
    } finally {
      setStuModalSubmitting(false);
    }
  };

  const handleTransitionStudentLifecycle = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = state.students.find((s) => s.id === inspectStudentId);
    if (!stu) return;
    if (!lifecycleReason.trim()) {
      setEditStuError('Mandatory audit reason is required for status transitions.');
      setToast('Mandatory audit reason is required for status transitions.');
      return;
    }
    if (lifecycleNextStatus === stu.status) {
      setEditStuError(`Student is already marked ${stu.status}.`);
      return;
    }
    if (!stuLifecycleConfirm && lifecycleNextStatus !== 'Active') {
      setStuLifecycleConfirm(true);
      return;
    }
    setStuModalSubmitting(true);
    try {
      await updateStudentLifecycleStatusApi(stu.id, {
        status: toBackendLifecycleStatus(lifecycleNextStatus),
        reason: lifecycleReason.trim(),
      });
      setLifecycleReason('');
      setStuLifecycleConfirm(false);
      setEditStuError(null);
      await reloadAdminData();
      setToast(`Updated ${stu.name} lifecycle status to ${lifecycleNextStatus}. Historical records preserved.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update lifecycle status.';
      setEditStuError(msg);
      setToast(msg);
    } finally {
      setStuModalSubmitting(false);
    }
  };

  const handleIssueCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCertError(null);
    const st = state.students.find((s) => s.id === certStudentId);
    if (!st) {
      setCertError('Select a student before issuing a certificate.');
      return;
    }
    if (certTitle.trim().length < 3) {
      setCertError('Certificate title must be at least 3 characters.');
      return;
    }
    if (certMethod === 'Uploaded') {
      if (!certFileName.trim() || !certFileBase64) {
        setCertError('Select a PDF, PNG, JPG, or JPEG file (max 5 MB) to upload.');
        return;
      }
      const ext = certFileName.split('.').pop()?.toLowerCase() ?? '';
      if (!['pdf', 'png', 'jpg', 'jpeg'].includes(ext)) {
        setCertError('Certificate file must be PDF, PNG, JPG, or JPEG.');
        return;
      }
    }
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const created = await issueCertificateAdminApi({
        studentId: st.id,
        title: certTitle.trim(),
        type: certType,
        source: certMethod,
        ...(certMethod === 'Template' && certRemarks.trim() ? { remarks: certRemarks.trim() } : {}),
        ...(certMethod === 'Uploaded'
          ? { fileName: certFileName.trim(), mimeType: certFileMime || 'application/pdf', contentBase64: certFileBase64 }
          : {}),
      });
      setCertFileName('');
      setCertFileMime('');
      setCertFileBase64('');
      setCertFileSizeBytes(null);
      setCertRemarks('');
      setCertFileInputKey((k) => k + 1);
      await reloadAdminData();
      setToast(`Issued certificate ${created.certificateNo} (${created.fileName}) for ${st.name}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to issue certificate.';
      setCertError(msg);
      setToast(msg);
    } finally {
      setActionBusy(false);
    }
  };

  const handleAllocateFaculty = async (e: React.FormEvent) => {
    e.preventDefault();
    const fac = state.faculty.find((f) => f.id === allocFacId && f.status === 'Active');
    const batch = state.batches.find((b) => b.id === allocBatchId);
    const sub = state.subjects.find((s) => s.id === allocSubId);
    const br = state.branches.find((b) => b.id === (batch?.branchId || sub?.branchId));
    const ay =
      state.academicYears.find((a) => a.id === batch?.academicYearId) ??
      state.academicYears.find((a) => a.isCurrent) ??
      state.academicYears[0];
    if (!fac || !sub || !batch || !br || !ay) {
      setToast('Select a valid Active faculty member, subject, and section batch.');
      return;
    }
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await createFacultyAllocationAdminApi({
        facultyId: allocFacId,
        subjectId: sub.id,
        courseId: br.courseId,
        branchId: br.id,
        academicYearId: ay.id,
        semesterId: batch.semesterId || sub.semesterId,
        batchId: batch.id,
        className: batch.name,
        effectiveFrom: allocEffectiveFrom || undefined,
        allowCoTeaching: allocAllowCoTeaching,
      });
      setAllocAllowCoTeaching(false);
      await reloadAdminData();
      setToast(`Allocated ${fac.name} to ${sub.code} (${batch.name}).`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to allocate faculty.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveReassignAllocation = async (allocId: string) => {
    if (!editAllocFacultyId || editAllocSubmitting) return;
    setEditAllocSubmitting(true);
    try {
      await updateFacultyAllocationAdminApi(allocId, {
        facultyId: editAllocFacultyId,
        effectiveFrom: editAllocEffectiveFrom || undefined,
        status: 'Active',
      });
      setEditingAllocId(null);
      await reloadAdminData();
      const targetFac = state.faculty.find((f) => f.id === editAllocFacultyId);
      setToast(`Allocation reassigned${targetFac ? ` to ${targetFac.name}` : ''}.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to update allocation.');
    } finally {
      setEditAllocSubmitting(false);
    }
  };

  const handleToggleAllocationStatus = async (allocId: string, nextStatus: 'Active' | 'Inactive') => {
    if (editAllocSubmitting) return;
    setEditAllocSubmitting(true);
    try {
      if (nextStatus === 'Inactive') {
        const res = await deleteFacultyAllocationAdminApi(allocId);
        setAllocConfirmDeactivateId(null);
        await reloadAdminData();
        setToast(
          res.activeTimetableEntries && res.activeTimetableEntries > 0
            ? `Deactivated allocation (${res.activeTimetableEntries} published timetable slot(s) still reference this pair).`
            : 'Deactivated teaching allocation.',
        );
      } else {
        await updateFacultyAllocationAdminApi(allocId, { status: 'Active' });
        await reloadAdminData();
        setToast('Reactivated teaching allocation.');
      }
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to update allocation status.');
    } finally {
      setEditAllocSubmitting(false);
    }
  };

  const handleReviewCorrection = async (corrId: string, decision: 'Approved' | 'Rejected') => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await reviewAttendanceCorrectionApi(corrId, decision === 'Approved' ? 'APPROVED' : 'REJECTED');
      await reloadAdminData();
      setToast(`Attendance correction ${decision.toLowerCase()}. Student & Eligibility views updated.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to review attendance correction.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReviewStudentRequest = async (reqId: string, decision: 'Approved' | 'Rejected') => {
    if (actionBusy) return;
    setActionBusy(true);
    const remarks =
      reqRemarks[reqId] ??
      (decision === 'Approved' ? 'Approved by Administration.' : 'Rejected by Academic Committee.');
    try {
      if (decision === 'Approved') {
        await approveStudentRequestAdminApi(reqId, remarks);
      } else {
        await rejectStudentRequestAdminApi(reqId, remarks);
      }
      await reloadAdminData();
      setToast(`Student request ${decision.toLowerCase()} in PostgreSQL.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to review student request.');
    } finally {
      setActionBusy(false);
    }
  };

  const totalAssignedFees = state.studentFeeRecords.reduce((a, f) => a + f.assignedAmount, 0);
  const totalCollectedFees = state.studentFeeRecords.reduce((a, f) => a + f.paidAmount, 0);
  const totalOutstandingFees = state.studentFeeRecords.reduce((a, f) => a + f.outstandingAmount, 0);

  return (
    <DashboardShell
      role="admin"
      navItems={navItems}
      activeTab={tab}
      onSelectTab={setTab}
      institutionName={state.settings.institutionName}
      academicYear={state.settings.academicYear}
    >
      <Toast message={toast} onClear={() => setToast(null)} />
      {(coreError || secondaryError) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          <span>{coreError ?? secondaryError}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void reloadAdminData()}
              className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
            >
              Retry Load
            </button>
            <button
              type="button"
              onClick={() => {
                setCoreError(null);
                setSecondaryError(null);
              }}
              className="font-semibold text-rose-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* ACADEMIC CALENDAR & EXAM OVERSIGHT */}
      <KeepAliveTab active={tab === 'calendar'}>
        <AdminCalendarOversightPanel onToast={setToast} institutionName={state.settings.institutionName} />
      </KeepAliveTab>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* FIRST IMPACT: Interactive KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              tag="Students"
              label="Total Enrolled Students"
              loading={adminLoading}
              value={stuTotal || state.students.length}
              subtext={`${stuCounts?.active ?? state.students.filter((s) => s.status === 'Active').length} Active - ${stuCounts?.passedOut ?? state.students.filter((s) => s.status === 'Passed Out').length} Passed Out`}
              progress={Math.round(((stuCounts?.active ?? state.students.filter((s) => s.status === 'Active').length) / Math.max(1, stuTotal || state.students.length)) * 100)}
              icon={<GraduationCap className="h-5 w-5" />}
              accent="blue"
              onClick={() => setTab('students')}
            />
            <StatCard
              tag="Academics"
              label="Faculty Members"
              loading={adminLoading}
              value={state.faculty.length}
              subtext={`${state.departments.length} Depts · ${state.subjects.length} Subjects`}
              progress={100}
              icon={<Users className="h-5 w-5" />}
              accent="amber"
              onClick={() => setTab('allocations')}
            />
            <StatCard
              tag="Shortages"
              label="Attendance Shortages"
              loading={adminLoading}
              value={shortageList.length}
              subtext={`Below ${state.settings.minAttendancePct}% threshold`}
              progress={Math.max(0, 100 - shortageList.length * 15)}
              icon={<AlertTriangle className="h-5 w-5" />}
              accent={shortageList.length > 0 ? 'coral' : 'green'}
              onClick={() => setTab('attendance')}
            />
            <StatCard
              tag="Approvals"
              label="Pending Requests"
              loading={adminLoading}
              value={pendingCorrections.length + totalPendingApprovalsCount}
              subtext={`${pendingCorrections.length} corrections · ${totalPendingApprovalsCount} requests`}
              progress={pendingCorrections.length + totalPendingApprovalsCount === 0 ? 100 : Math.max(15, 100 - (pendingCorrections.length + totalPendingApprovalsCount) * 10)}
              icon={<Inbox className="h-5 w-5" />}
              accent="cyan"
              onClick={() => setTab('requests')}
            />
          </div>

          <WelcomeBanner
            name={currentUser?.name ?? 'Administrator'}
            subtitle={`Admin Control Center - ${state.settings.institutionName}`}
            meta={`AY ${state.settings.academicYear} - Fee Collection Oversight: ${formatCurrency(totalCollectedFees)} / ${formatCurrency(totalAssignedFees)}`}
            ctaLabel="Review Pending Requests"
            onCtaClick={() => setTab('requests')}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 items-stretch">
            <Card
              title="Administrative Attention"
              topAccent="coral"
              className="h-full"
              action={
                <button type="button" onClick={() => setTab('attendance')} className="text-xs font-semibold text-[#0061F2] hover:underline">
                  View All
                </button>
              }
            >
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="font-bold text-rose-900">Attendance Shortages</p>
                    <p className="text-rose-700">{shortageList.length} subject-level flag(s)</p>
                  </div>
                  <button type="button" onClick={() => setTab('attendance')} className="rounded-lg bg-[#F64E60] px-3 py-1.5 font-semibold text-white shrink-0">Review</button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="font-bold text-amber-900">Pending Approvals</p>
                    <p className="text-amber-700">{totalPendingApprovalsCount} student req(s)/escalations - {pendingCorrections.length} correction(s)</p>
                  </div>
                  <button type="button" onClick={() => setTab('requests')} className="rounded-lg bg-[#FFA800] px-3 py-1.5 font-semibold text-white shrink-0">Queue</button>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Outstanding Dues (Accounts)</span>
                  <span className="font-bold text-slate-900">{formatCurrency(totalOutstandingFees)}</span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Fee Extension Queue</span>
                  <button type="button" onClick={() => setTab('requests')} className="font-bold text-[#0061F2] hover:underline">
                    {pendingFeeExtCount} pending
                  </button>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Timetable Change Requests</span>
                  <button type="button" onClick={() => setTab('timetables')} className="font-bold text-[#0061F2] hover:underline">
                    {pendingTtRequests.length} pending
                  </button>
                </div>
              </div>
            </Card>

            <div className="space-y-3 flex flex-col justify-between">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-bold text-slate-900">Institution Shortcuts</h3>
                <span className="text-[11px] text-slate-500">Admin workflows</span>
              </div>
              <ActionTile tone="blue" icon={<GraduationCap className="h-5 w-5" />} title="Student Directory & Certs" subtitle="Register students & issue certificates" onClick={() => setTab('students')} />
              <ActionTile tone="amber" icon={<UserCheck className="h-5 w-5" />} title="Faculty Allocation" subtitle={`${state.facultyAllocations.filter((a) => a.status === 'Active').length} active assignments`} onClick={() => setTab('allocations')} />
              <ActionTile tone="coral" icon={<BookOpen className="h-5 w-5" />} title="Academic Configuration" subtitle="Courses, branches, semesters & subjects" onClick={() => setTab('academic')} />
              <ActionTile tone="cyan" icon={<Shield className="h-5 w-5" />} title="Users, Roles & Settings" subtitle="Manage accounts, roles & policies" onClick={() => setTab('users')} />
            </div>

            <NotificationTimeline
              className="h-full"
              items={state.notifications}
              userId={currentUser?.id ?? ''}
              onMarkRead={async (notifId) => {
                try {
                  await markBackendNotificationReadApi(notifId);
                  await reloadAdminData();
                } catch (err) {
                  setToast(err instanceof Error ? err.message : 'Unable to mark notification read.');
                }
              }}
              onViewAll={() => {
                if (typeof document !== 'undefined') {
                  document.getElementById('circular-delivery-ledger')?.scrollIntoView({ behavior: 'smooth' });
                }
              }}
            />
          </div>

          <div id="circular-delivery-ledger">
          <Card title="Publish Circular / Notice" subtitle="Target by role and narrow the student audience by course, branch, semester, or batch" topAccent="coral">
            <form onSubmit={handlePublishCircular} className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              <div className="lg:col-span-2 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="circ-title" className="block font-semibold text-slate-600 mb-1">Title</label>
                    <input id="circ-title" name="circTitle" value={circTitle} onChange={(e) => setCircTitle(e.target.value)} placeholder="Mid-Semester Examination Timetable Released" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label htmlFor="circ-type" className="block font-semibold text-slate-600 mb-1">Type</label>
                    <Select id="circ-type" name="circType" value={circType} onChange={(e) => setCircType(e.target.value as NotificationItem['type'])} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option>General</option>
                      <option>Exam</option>
                      <option>Fee</option>
                      <option>Attendance</option>
                      <option>Document</option>
                      <option>Certificate</option>
                    </Select>
                  </div>
                </div>
                <div>
                  <label htmlFor="circ-message" className="block font-semibold text-slate-600 mb-1">Message</label>
                  <textarea id="circ-message" name="circMessage" rows={3} value={circMessage} onChange={(e) => setCircMessage(e.target.value)} placeholder="Circular body displayed in every recipient's notification bell…" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <span className="block font-semibold text-slate-600 mb-1">Target Roles</span>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ['student', 'Students'],
                        ['faculty', 'Faculty'],
                        ['exam', 'Examination'],
                        ['accounts', 'Accounts'],
                        ['admin', 'Admin'],
                      ] as Array<[Role, string]>
                    ).map(([r, label]) => (
                      <label key={r} className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          name={`targetRole-${r}`}
                          checked={circRoles.includes(r)}
                          onChange={(e) =>
                            setCircRoles((prev) => (e.target.checked ? [...prev, r] : prev.filter((x) => x !== r)))
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              {(() => {
                const scopedBranches = circCourseId === 'all'
                  ? state.branches
                  : state.branches.filter((b) => b.courseId === circCourseId);
                const effectiveCircBranchId =
                  circBranchId === 'all' || scopedBranches.some((b) => b.id === circBranchId) ? circBranchId : 'all';
                const scopedBatches = state.batches.filter((b) => {
                  const brOk =
                    effectiveCircBranchId !== 'all'
                      ? b.branchId === effectiveCircBranchId
                      : circCourseId === 'all' || scopedBranches.some((sb) => sb.id === b.branchId);
                  const semOk = circSemesterId === 'all' || b.semesterId === circSemesterId;
                  return brOk && semOk;
                });
                const effectiveCircBatchId =
                  circBatchId === 'all' || scopedBatches.some((b) => b.id === circBatchId) ? circBatchId : 'all';
                return (
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="font-semibold text-slate-700">Audience Scope</p>
                <p className="text-[11px] text-slate-500">Narrows Student &amp; matching Faculty (Branch/Semester) recipients; Exam, Accounts &amp; Admin see all circulars.</p>
                <div>
                  <label htmlFor="circ-course" className="block font-semibold text-slate-600 mb-1">Course</label>
                  <Select
                    id="circ-course"
                    name="circCourseId"
                    value={circCourseId}
                    onChange={(e) => {
                      const nextCrs = e.target.value;
                      setCircCourseId(nextCrs);
                      if (nextCrs !== 'all') {
                        const validBranch = state.branches.some((b) => b.id === circBranchId && b.courseId === nextCrs);
                        if (!validBranch) {
                          setCircBranchId('all');
                          setCircBatchId('all');
                        }
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="all">All Courses</option>
                    {state.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </div>
                <div>
                  <label htmlFor="circ-branch" className="block font-semibold text-slate-600 mb-1">Branch</label>
                  <Select
                    id="circ-branch"
                    name="circBranchId"
                    value={effectiveCircBranchId}
                    onChange={(e) => {
                      const nextBr = e.target.value;
                      setCircBranchId(nextBr);
                      if (nextBr !== 'all') {
                        const validBatch = state.batches.some((b) => b.id === circBatchId && b.branchId === nextBr);
                        if (!validBatch) setCircBatchId('all');
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="all">All Branches</option>
                    {scopedBranches.map((b) => <option key={b.id} value={b.id}>{b.code} - {b.name}</option>)}
                  </Select>
                </div>
                <div>
                  <label htmlFor="circ-semester" className="block font-semibold text-slate-600 mb-1">Semester</label>
                  <Select
                    id="circ-semester"
                    name="circSemesterId"
                    value={circSemesterId}
                    onChange={(e) => {
                      const nextSem = e.target.value;
                      setCircSemesterId(nextSem);
                      if (nextSem !== 'all') {
                        const validBatch = state.batches.some((b) => b.id === circBatchId && b.semesterId === nextSem);
                        if (!validBatch) setCircBatchId('all');
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="all">All Semesters</option>
                    {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </Select>
                </div>
                <div>
                  <label htmlFor="circ-batch" className="block font-semibold text-slate-600 mb-1">Batch</label>
                  <Select id="circ-batch" name="circBatchId" value={effectiveCircBatchId} onChange={(e) => setCircBatchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                    <option value="all">All Batches</option>
                    {scopedBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </Select>
                </div>
                <button type="submit" disabled={actionBusy} className="w-full rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                  {actionBusy ? 'Publishing...' : 'Publish Circular'}
                </button>
              </div>
                );
              })()}
            </form>

            <div className="mt-5 border-t border-slate-200 pt-4">
              <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Circular Delivery Ledger</p>
              <p className="mb-2 text-[11px] text-slate-500">In-portal notifications are marked delivered on dispatch; optional external channels are skipped unless a delivery gateway is configured.</p>
              {(() => {
                const deliveries = state.notificationDeliveries ?? [];
                const recent = state.notifications.slice(0, 8);
                if (recent.length === 0) {
                  return <p className="text-xs text-slate-400">No notifications published yet - dispatch rows appear here after publishing a circular.</p>;
                }
                if (deliveriesLoading && deliveries.length === 0) {
                  return <p className="text-xs text-slate-500">Checking channel delivery ledger...</p>;
                }
                return (
                  <div className="space-y-2">
                    {recent.map((n) => {
                      const mine = deliveries.filter((d) => d.notificationId === n.id);
                      const delivered = mine.filter((d) => d.status === 'Delivered').length;
                      const skipped = mine.filter((d) => d.status === 'Skipped').length;
                      const isExpanded = expandedDeliveryNotifId === n.id;
                      const channelParts: string[] = [];
                      for (const ch of ['IN_APP', 'EMAIL', 'SMS', 'PUSH'] as const) {
                        const cd = mine.filter((d) => d.channel === ch);
                        if (cd.length > 0) {
                          channelParts.push(`${ch}: ${cd.filter((d) => d.status === 'Delivered').length} delivered / ${cd.filter((d) => d.status === 'Skipped').length} skipped`);
                        }
                      }
                      return (
                        <div key={n.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-slate-700">{n.title}</p>
                              <p className="text-[11px] text-slate-500">
                                {mine.length === 0
                                  ? 'No dispatch recorded yet.'
                                  : `${mine.length} delivery row(s) - ${delivered} delivered, ${skipped} skipped${channelParts.length > 0 ? ` - ${channelParts.join(' - ')}` : ''}`}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {mine.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedDeliveryNotifId(isExpanded ? null : n.id)}
                                  className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  {isExpanded ? 'Hide Details' : 'Details'}
                                </button>
                              )}
                              {mine.length === 0 ? (
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={async () => {
                                    if (actionBusy) return;
                                    setActionBusy(true);
                                    try {
                                      const res = await dispatchNotificationApi(n.id);
                                      await reloadAdminData();
                                      setToast(
                                        res.idempotent
                                          ? 'Delivery ledger was already recorded for this notification.'
                                          : `Dispatched (${res.delivered} delivered, ${res.skipped} skipped).`
                                      );
                                    } catch (err) {
                                      setToast(err instanceof Error ? err.message : 'Dispatch failed.');
                                    } finally {
                                      setActionBusy(false);
                                    }
                                  }}
                                  className="rounded-lg bg-[#14233C] px-3 py-1.5 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                                >
                                  Record Dispatch
                                </button>
                              ) : (
                                <Badge tone={delivered > 0 ? 'green' : 'amber'}>
                                  {delivered > 0 ? 'Dispatched' : 'All channels skipped'}
                                </Badge>
                              )}
                            </div>
                          </div>
                          {isExpanded && mine.length > 0 && (
                            <div className="max-h-48 overflow-y-auto rounded border border-slate-100 bg-slate-50 p-2 text-[11px] divide-y divide-slate-200/70">
                              {mine.map((row) => (
                                <div key={row.id} className="py-1 flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-mono text-slate-700">
                                    <strong>{row.channel}</strong> · {row.recipient || '-'}
                                  </span>
                                  <span className={row.status === 'Delivered' ? 'text-emerald-700 font-semibold' : 'text-amber-700'}>
                                    {row.status}{row.error ? ` — ${row.error}` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </Card>
          </div>
        </div>
      )}

      {/* STUDENT MANAGEMENT */}
      {tab === 'students' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard loading={adminLoading} tag="Total" label="Student Records" value={stuTotal || state.students.length} accent="blue" icon={<GraduationCap className="h-5 w-5" />} onClick={() => { setStuView('directory'); setStuStatusFilter('all'); setStuDirPage(1); }} />
            <StatCard loading={adminLoading} tag="Active" label="Currently Enrolled" value={stuCounts?.active ?? state.students.filter((s) => s.status === 'Active').length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} onClick={() => { setStuView('directory'); setStuStatusFilter('Active'); setStuDirPage(1); }} />
            <StatCard loading={adminLoading} tag="Alumni" label="Passed Out Students" value={stuCounts?.passedOut ?? state.students.filter((s) => s.status === 'Passed Out').length} accent="cyan" icon={<Users className="h-5 w-5" />} onClick={() => setStuView('archive')} />
            <StatCard loading={adminLoading} tag="Certs" label="Issued Certificates" value={stuCounts?.certificates ?? state.certificates.length} accent="amber" icon={<FileCheck2 className="h-5 w-5" />} onClick={() => setStuView('certificates')} />
          </div>

          <SectionHeader
            title="Student Management Module"
            description="Single source of student identity, atomic roll numbers, bulk import, academic enrolments, lifecycle transitions, and certificates."
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  ['directory', 'All Students'],
                  ['bulk', 'Bulk Import'],
                  ['enrolments', 'Academic Enrolments'],
                  ['certificates', 'Certificates'],
                  ['archive', 'Passed-Out Archive'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStuView(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition ${stuView === key
                      ? 'bg-[#14233C] text-white border-[#14233C] shadow-xs'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setStuView('register')}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${stuView === 'register'
                    ? 'bg-[#0052CC] text-white ring-2 ring-blue-300'
                    : 'bg-[#0061F2] text-white hover:bg-[#0052CC]'
                    }`}
                >
                  + Add Student
                </button>
              </div>
            }
          />

          {stuView === 'directory' && (() => {
            const q = stuQuery.trim().toLowerCase();
            const filteredStudents = state.students.filter((s) => {
              const matchQ =
                !q ||
                s.name.toLowerCase().includes(q) ||
                s.rollNumber.toLowerCase().includes(q) ||
                s.registrationNumber.toLowerCase().includes(q) ||
                s.institutionalEmail.toLowerCase().includes(q);
              const matchStatus = stuStatusFilter === 'all' || s.status === stuStatusFilter;
              const matchDept = !stuDeptFilter || s.departmentId === stuDeptFilter;
              const matchBranch = !stuBranchFilter || s.branchId === stuBranchFilter;
              const matchBatch = !stuBatchFilter || s.batchId === stuBatchFilter;
              const matchSem = !stuSemFilter || s.semesterId === stuSemFilter;
              return matchQ && matchStatus && matchDept && matchBranch && matchBatch && matchSem;
            });

            const totalDirPages = Math.max(1, Math.ceil(filteredStudents.length / stuDirPageSize));
            const safeDirPage = Math.min(stuDirPage, totalDirPages);
            const dirStartIdx = filteredStudents.length === 0 ? 0 : (safeDirPage - 1) * stuDirPageSize;
            const paginatedStudents = filteredStudents.slice(dirStartIdx, dirStartIdx + stuDirPageSize);

            const exportStudentDirectory = (format: 'csv' | 'xlsx') => {
              setStuExportMenuOpen(false);
              if (format === 'csv' && stuTotal > 500) {
                void downloadAdminReportCsvApi('/reports/students', `student_directory_full_${new Date().toISOString().slice(0, 10)}.csv`)
                  .then(() => setToast(`Downloaded full ${stuTotal} student records CSV from server.`))
                  .catch((err) => setToast(err instanceof Error ? err.message : 'Failed to export students CSV.'));
                return;
              }
              if (filteredStudents.length === 0) {
                setToast('No matching student rows to download.');
                return;
              }
              const headers = ['Roll No', 'Reg No', 'Full Name', 'Institutional Email', 'Mobile', 'Department', 'Branch', 'Semester', 'Status'];
              const rows = filteredStudents.map((s) => {
                const dept = state.departments.find((d) => d.id === s.departmentId);
                const br = state.branches.find((b) => b.id === s.branchId);
                const sem = state.semesters.find((x) => x.id === s.semesterId);
                return [
                  s.rollNumber,
                  s.registrationNumber,
                  s.name,
                  s.institutionalEmail,
                  s.mobile,
                  dept?.code ?? '',
                  br ? `${br.code} - ${br.name}` : '',
                  sem?.label ?? '',
                  s.status,
                ];
              });
              const stamp = new Date().toISOString().slice(0, 10);
              if (format === 'xlsx') {
                downloadXlsx(`student_directory_${stamp}.xlsx`, 'Student Directory', headers, rows);
                setToast(`Downloaded ${rows.length} student record(s) as Excel (.xlsx).`);
              } else {
                downloadCsv(`student_directory_${stamp}.csv`, headers, rows);
                setToast(`Downloaded ${rows.length} student record(s) as CSV (.csv).`);
              }
            };

            const hasStuFilters = Boolean(
              stuQuery || stuDeptFilter || stuBranchFilter || stuSemFilter || stuBatchFilter || stuStatusFilter !== 'Active'
            );

            return (
              <Card
                title="Institutional Student Directory"
                subtitle={`Showing ${paginatedStudents.length} of ${filteredStudents.length} matching student(s)`}
                topAccent="blue"
                action={
                  hasStuFilters ? (
                    <button
                      type="button"
                      onClick={() => {
                        setStuQuery('');
                        setStuDeptFilter('');
                        setStuBranchFilter('');
                        setStuSemFilter('');
                        setStuBatchFilter('');
                        setStuStatusFilter('Active');
                        setStuDirPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Clear Filters
                    </button>
                  ) : undefined
                }
              >
                <div className="mb-4 flex flex-wrap lg:flex-nowrap items-center gap-1.5 text-xs">
                  <div className="relative w-full lg:w-auto lg:flex-1 lg:min-w-[140px]">
                    <input
                      type="search"
                      value={stuQuery}
                      onChange={(e) => {
                        setStuQuery(e.target.value);
                        setStuDirPage(1);
                      }}
                      placeholder="Search roll, name, email..."
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 pr-11 text-xs focus:border-[#0061F2] focus:outline-none"
                    />
                    {stuQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setStuQuery('');
                          setStuDirPage(1);
                        }}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded px-1 py-0.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <Select
                    aria-label="Filter by department"
                    value={stuDeptFilter}
                    onChange={(e) => {
                      setStuDeptFilter(e.target.value);
                      setStuBranchFilter('');
                      setStuBatchFilter('');
                      setStuDirPage(1);
                    }}
                    className="h-9 w-full sm:w-[98px] shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-xs"
                  >
                    <option value="">All Depts</option>
                    {state.departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.code}</option>
                    ))}
                  </Select>

                  <Select
                    aria-label="Filter by branch"
                    value={stuBranchFilter}
                    onChange={(e) => {
                      setStuBranchFilter(e.target.value);
                      setStuBatchFilter('');
                      setStuDirPage(1);
                    }}
                    className="h-9 w-full sm:w-[108px] shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-xs"
                  >
                    <option value="">All Branches</option>
                    {state.branches
                      .filter((b) => !stuDeptFilter || b.departmentId === stuDeptFilter)
                      .map((b) => (
                        <option key={b.id} value={b.id}>{b.code}</option>
                      ))}
                  </Select>

                  <Select
                    aria-label="Filter by semester"
                    value={stuSemFilter}
                    onChange={(e) => {
                      setStuSemFilter(e.target.value);
                      setStuBatchFilter('');
                      setStuDirPage(1);
                    }}
                    className="h-9 w-full sm:w-[98px] shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-xs"
                  >
                    <option value="">All Sems</option>
                    {state.semesters
                      .slice()
                      .sort((a, b) => a.number - b.number)
                      .map((sm) => (
                        <option key={sm.id} value={sm.id}>{sm.label}</option>
                      ))}
                  </Select>

                  <Select
                    aria-label="Filter by batch"
                    value={stuBatchFilter}
                    onChange={(e) => {
                      setStuBatchFilter(e.target.value);
                      setStuDirPage(1);
                    }}
                    className="h-9 w-full sm:w-[112px] shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-xs"
                  >
                    <option value="">All Batches</option>
                    {state.batches
                      .filter((bt) => {
                        if (stuBranchFilter && bt.branchId !== stuBranchFilter) return false;
                        if (stuDeptFilter && !stuBranchFilter) {
                          const br = state.branches.find((b) => b.id === bt.branchId);
                          if (br?.departmentId !== stuDeptFilter) return false;
                        }
                        if (stuSemFilter && bt.semesterId !== stuSemFilter) return false;
                        return true;
                      })
                      .map((bt) => (
                        <option key={bt.id} value={bt.id}>{bt.name}</option>
                      ))}
                  </Select>

                  <Select
                    aria-label="Filter by status"
                    value={stuStatusFilter}
                    onChange={(e) => {
                      setStuStatusFilter(e.target.value);
                      setStuDirPage(1);
                    }}
                    className="h-9 w-full sm:w-[98px] shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-xs"
                  >
                    <option value="all">All Status</option>
                    <option value="Active">Active</option>
                    <option value="Passed Out">Passed Out</option>
                    <option value="Discontinued">Discontinued</option>
                    <option value="Transferred">Transferred</option>
                    <option value="Suspended">Suspended</option>
                  </Select>

                  <div ref={stuExportMenuRef} className="relative w-full sm:w-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => setStuExportMenuOpen((o) => !o)}
                      aria-expanded={stuExportMenuOpen}
                      aria-haspopup="menu"
                      className="inline-flex h-9 min-h-[44px] sm:min-h-0 w-full sm:w-auto items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download</span>
                      <span className="text-[10px] text-slate-400">▾</span>
                    </button>
                    {stuExportMenuOpen && (
                      <div
                        role="menu"
                        className="absolute left-0 right-0 sm:left-auto sm:right-0 z-20 mt-1.5 sm:w-52 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
                      >
                        <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Choose Format ({filteredStudents.length} row{filteredStudents.length === 1 ? '' : 's'})
                        </p>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => exportStudentDirectory('csv')}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <span>CSV File</span>
                          <span className="font-mono text-[11px] text-slate-400">.csv</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => exportStudentDirectory('xlsx')}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <span>Excel Workbook</span>
                          <span className="font-mono text-[11px] text-emerald-600">.xlsx</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {filteredStudents.length === 0 ? (
                  <EmptyState title="No matching students" description="Try clearing your search or Department / Branch / Semester / Batch / Status filters." />
                ) : (
                  <>
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Roll No</th>
                          <th className="px-4 py-2.5">Reg No</th>
                          <th className="px-4 py-2.5">Name &amp; Email</th>
                          <th className="px-4 py-2.5">Branch / Sem · Batch</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Profile &amp; Lifecycle</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {paginatedStudents.map((s) => {
                          const br = state.branches.find((b) => b.id === s.branchId);
                          const sem = state.semesters.find((x) => x.id === s.semesterId);
                          const bt = state.batches.find((x) => x.id === s.batchId);
                          return (
                            <tr key={s.id}>
                              <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap">{s.rollNumber}</td>
                              <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">{s.registrationNumber}</td>
                              <td className="px-4 py-2.5">
                                <p className="font-medium text-slate-900">{s.name}</p>
                                <p className="text-[11px] text-slate-500">{s.institutionalEmail}</p>
                              </td>
                              <td className="px-4 py-2.5 whitespace-nowrap">
                                <span
                                  title={br?.name ?? ''}
                                  className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700 mr-1.5"
                                >
                                  {br?.code ?? '-'}
                                </span>
                                <span>{sem?.label}</span>
                                {bt?.name && (
                                  <span className="ml-1.5 inline-flex items-center rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0052CC]">
                                    {bt.name}
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-2.5"><Badge tone={s.status === 'Active' ? 'green' : s.status === 'Passed Out' ? 'blue' : 'red'}>{s.status}</Badge></td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInspectStudentId(s.id);
                                    setLifecycleNextStatus(s.status === 'Active' ? 'Passed Out' : 'Active');
                                    setLifecycleReason('');
                                    setEditStuError(null);
                                    setStuLifecycleConfirm(false);
                                    setStuResetPwdConfirm(false);
                                    setEditStuName(s.name);
                                    setEditStuEmail(s.institutionalEmail);
                                    setEditStuMobile(s.mobile);
                                    setEditStuGuardian(s.guardianName || s.emergencyContactName || '');
                                    setEditStuBranchId(s.branchId);
                                    setEditStuSemId(s.semesterId);
                                    setEditStuBatchId(s.batchId);
                                    setInspectStatusHistory([]);
                                    void apiRequest<{ statusHistory?: Array<{ id: string; previousStatus: string; newStatus: string; effectiveDate?: string; reason: string; changedBy: string; changedAt: string }> }>(`/students/${s.id}`)
                                      .then((detail) => {
                                        setInspectStatusHistory(
                                          (detail.statusHistory ?? []).map((sh) => ({
                                            id: sh.id,
                                            previousStatus: toUiStatus(sh.previousStatus) as StudentLifecycleStatus,
                                            newStatus: toUiStatus(sh.newStatus) as StudentLifecycleStatus,
                                            effectiveDate: sh.effectiveDate ?? '',
                                            reason: sh.reason,
                                            changedBy: sh.changedBy,
                                            changedAt: String(sh.changedAt).slice(0, 10),
                                          })),
                                        );
                                      })
                                      .catch((err) => {
                                        setToast(err instanceof Error ? err.message : 'Unable to load lifecycle history.');
                                      });
                                  }}
                                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#0052CC] hover:bg-blue-50"
                                >
                                  Inspect / Modify
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>

                    <PaginationBar
                      page={safeDirPage}
                      pageSize={stuDirPageSize}
                      total={filteredStudents.length}
                      itemLabel="student(s)"
                      onPageChange={setStuDirPage}
                      onPageSizeChange={setStuDirPageSize}
                    />
                  </>
                )}

                {stuTotal > state.students.length && (
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <span>
                      Backend batch {stuPage} - Loaded {state.students.length} of {stuTotal} total student(s)
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={stuPage <= 1}
                        onClick={() => {
                          setStuPage((p) => Math.max(1, p - 1));
                          setStuDirPage(1);
                        }}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                      >
                        Prev Batch
                      </button>
                      <button
                        type="button"
                        disabled={stuPage * 500 >= stuTotal}
                        onClick={() => {
                          setStuPage((p) => p + 1);
                          setStuDirPage(1);
                        }}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                      >
                        Next Batch
                      </button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })()}

          {stuView === 'register' && (() => {
            const regBranch = state.branches.find((b) => b.id === newStuBranchId);
            const regCourse = regBranch ? state.courses.find((c) => c.id === regBranch.courseId) : undefined;
            const regDept = regBranch ? state.departments.find((d) => d.id === regBranch.departmentId) : undefined;
            const regAy = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
            const regSemNum = newStuEntryType === 'LATERAL' ? 3 : newStuEntryType === 'REGULAR' ? 1 : null;
            const regSem = regSemNum ? state.semesters.find((s) => s.number === regSemNum) : undefined;
            const regBatches =
              regBranch && regSem
                ? state.batches.filter((bt) => bt.branchId === regBranch.id && bt.semesterId === regSem.id)
                : [];
            const selectedRegBatch = regBatches.find((bt) => bt.id === newStuBatchId);
            const now = new Date();
            const maxStudentDob = new Date(Date.UTC(now.getUTCFullYear() - 14, now.getUTCMonth(), now.getUTCDate()))
              .toISOString()
              .slice(0, 10);

            const rollCfgForBranch = regBranch
              ? state.rollNumberConfigs.find((rc) => rc.branchId === regBranch.id)
              : undefined;
            const existingRollSet = new Set(state.students.map((s) => s.rollNumber.trim().toUpperCase()));
            let suggestedRoll = '';
            if (rollCfgForBranch) {
              try {
                let seq = rollCfgForBranch.nextSequence;
                const maxSeq = Math.pow(10, rollCfgForBranch.sequenceLength) - 1;
                while (seq <= maxSeq) {
                  const candidate = formatRollNumberFromConfig(
                    {
                      prefix: rollCfgForBranch.prefix,
                      yearCode: rollCfgForBranch.yearCode,
                      branchCode: rollCfgForBranch.branchCode,
                      sequenceLength: rollCfgForBranch.sequenceLength,
                      suffix: rollCfgForBranch.suffix,
                    },
                    seq
                  ).toUpperCase();
                  if (!existingRollSet.has(candidate)) {
                    suggestedRoll = candidate;
                    break;
                  }
                  seq += 1;
                }
              } catch {
                suggestedRoll = '';
              }
            }

            return (
              <div className="space-y-6">
              <Card
                title="Roll Number Format Rules & Auto-Generator"
                topAccent="amber"
                subtitle="Configure atomic per-branch roll number templates used to auto-suggest roll numbers during student registration."
              >
                <div className="space-y-4 text-xs">
                  {rollCfgError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">
                      {rollCfgError}
                    </div>
                  )}
                  <form onSubmit={handleSaveRollNumberConfig} className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 items-end">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Prefix</label>
                      <input value={cfgPrefix} onChange={(e) => setCfgPrefix(e.target.value)} placeholder="ASH" className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Year Code</label>
                      <input value={cfgYear} onChange={(e) => setCfgYear(e.target.value)} placeholder="26" className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Branch Code</label>
                      <Select value={cfgBranch} onChange={(e) => setCfgBranch(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono">
                        {state.branches.map((b) => (
                          <option key={b.id} value={b.code}>{b.code}</option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Seq Digits</label>
                      <input type="number" min={1} max={6} value={cfgSeqLen} onChange={(e) => setCfgSeqLen(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Next Seq</label>
                      <input type="number" min={1} value={cfgNextSeq} onChange={(e) => setCfgNextSeq(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Suffix (Opt)</label>
                      <input value={cfgSuffix} onChange={(e) => setCfgSuffix(e.target.value)} placeholder="FT" className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase" />
                    </div>
                    <button
                      type="submit"
                      disabled={savingRollCfg}
                      className="min-h-[36px] rounded-lg bg-[#14233C] px-3 py-1.5 font-semibold text-white hover:bg-[#0061F2] disabled:opacity-60"
                    >
                      {savingRollCfg ? 'Saving...' : 'Save Rule'}
                    </button>
                  </form>
                  {state.rollNumberConfigs.length > 0 && (
                    <TableWrap>
                      <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Branch</th>
                          <th className="px-3 py-2">Sample Next ID</th>
                          <th className="px-3 py-2">Digits / Next Seq</th>
                          <th className="px-3 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {state.rollNumberConfigs.map((rc) => (
                          <tr key={rc.id}>
                            <td className="px-3 py-2 font-semibold">{rc.branchCode}</td>
                            <td className="px-3 py-2 font-mono text-[#0052CC]">
                              {formatRollNumberFromConfig(
                                { prefix: rc.prefix, yearCode: rc.yearCode, branchCode: rc.branchCode, sequenceLength: rc.sequenceLength, suffix: rc.suffix },
                                rc.nextSequence,
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600">{rc.sequenceLength} digits · next #{rc.nextSequence}</td>
                            <td className="px-3 py-2 text-right space-x-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setCfgPrefix(rc.prefix);
                                  setCfgYear(rc.yearCode);
                                  setCfgBranch(rc.branchCode);
                                  setCfgSeqLen(rc.sequenceLength);
                                  setCfgNextSeq(rc.nextSequence);
                                  setCfgSuffix(rc.suffix ?? '');
                                }}
                                className="text-[#0061F2] font-semibold hover:underline"
                              >
                                Load
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deleteRollConfigApi(rc.id);
                                    await reloadAdminData();
                                    setToast(`Deleted roll number rule for ${rc.branchCode}.`);
                                  } catch (err) {
                                    setToast(err instanceof Error ? err.message : 'Failed to delete roll config.');
                                  }
                                }}
                                className="text-rose-600 font-semibold hover:underline"
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </TableWrap>
                  )}
                </div>
              </Card>
              <Card
                title="Single Student Registration & Account Provisioning"
                topAccent="blue"
                subtitle="Assign academic placement, validate student identity, and provision Student portal credentials in one transaction."
              >
                <form noValidate onSubmit={handleRegisterStudent} className="space-y-5 text-xs">
                  {stuFieldErrors.form && (
                    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{stuFieldErrors.form}</span>
                    </div>
                  )}

                  {/* Section 1: Academic Placement & Roll Identity */}
                  <div className="space-y-3">
                    <div className="border-b border-slate-200 pb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0052CC]">
                        1. Academic Placement &amp; Roll Identity
                      </h4>
                      <span className="text-[11px] text-slate-500">
                        Active Year: <strong>{regAy?.label ?? 'Not configured'}</strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="stu-branch" className="block font-semibold text-slate-600">
                          Branch <span className="text-red-500">*</span>
                        </label>
                        <Select
                          id="stu-branch"
                          value={newStuBranchId}
                          onChange={(e) => {
                            const nextBranch = e.target.value;
                            setNewStuBranchId(nextBranch);
                            const nextSem =
                              newStuEntryType === 'LATERAL'
                                ? state.semesters.find((s) => s.number === 3)
                                : newStuEntryType === 'REGULAR'
                                  ? state.semesters.find((s) => s.number === 1)
                                  : undefined;
                            const nextBatch =
                              nextBranch && nextSem
                                ? state.batches.find((bt) => bt.branchId === nextBranch && bt.semesterId === nextSem.id)?.id ?? ''
                                : '';
                            setNewStuBatchId(nextBatch);
                            clearStudentFieldError('branchId');
                            clearStudentFieldError('batchId');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.branchId) setStuFieldErrors((p) => ({ ...p, branchId: c.errors.branchId }));
                          }}
                          aria-invalid={Boolean(stuFieldErrors.branchId)}
                          className={`w-full rounded-lg border bg-white px-3 py-2 ${stuFieldErrors.branchId
                            ? 'border-red-400 bg-red-50/40'
                            : !newStuBranchId
                              ? 'border-slate-300 text-slate-400'
                              : 'border-slate-300 text-slate-900'
                            }`}
                        >
                          <option value="">Select branch...</option>
                          {state.branches.map((b) => (
                            <option key={b.id} value={b.id} className="text-slate-900">{b.code} - {b.name}</option>
                          ))}
                        </Select>
                        {stuFieldErrors.branchId && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.branchId}</p>}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-entry" className="block font-semibold text-slate-600">
                          Admission Type / Joining Sem <span className="text-red-500">*</span>
                        </label>
                        <Select
                          id="stu-entry"
                          value={newStuEntryType}
                          onChange={(e) => {
                            const nextEntry = e.target.value as 'REGULAR' | 'LATERAL' | '';
                            setNewStuEntryType(nextEntry);
                            const nextSem =
                              nextEntry === 'LATERAL'
                                ? state.semesters.find((s) => s.number === 3)
                                : nextEntry === 'REGULAR'
                                  ? state.semesters.find((s) => s.number === 1)
                                  : undefined;
                            const nextBatch =
                              newStuBranchId && nextSem
                                ? state.batches.find((bt) => bt.branchId === newStuBranchId && bt.semesterId === nextSem.id)?.id ?? ''
                                : '';
                            setNewStuBatchId(nextBatch);
                            clearStudentFieldError('entryType');
                            clearStudentFieldError('batchId');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.entryType) setStuFieldErrors((p) => ({ ...p, entryType: c.errors.entryType }));
                          }}
                          aria-invalid={Boolean(stuFieldErrors.entryType)}
                          className={`w-full rounded-lg border bg-white px-3 py-2 ${stuFieldErrors.entryType
                            ? 'border-red-400 bg-red-50/40'
                            : !newStuEntryType
                              ? 'border-slate-300 text-slate-400'
                              : 'border-slate-300 text-slate-900'
                            }`}
                        >
                          <option value="">Select admission type...</option>
                          <option value="REGULAR" className="text-slate-900">Semester 1 - Regular Entry</option>
                          <option value="LATERAL" className="text-slate-900">Semester 3 - B.Tech Lateral Entry</option>
                        </Select>
                        {stuFieldErrors.entryType && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.entryType}</p>}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-batch" className="block font-semibold text-slate-600">
                          Batch / Section <span className="text-red-500">*</span>
                        </label>
                        <Select
                          id="stu-batch"
                          value={newStuBatchId}
                          onChange={(e) => {
                            setNewStuBatchId(e.target.value);
                            clearStudentFieldError('batchId');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.batchId) setStuFieldErrors((p) => ({ ...p, batchId: c.errors.batchId }));
                          }}
                          disabled={!newStuBranchId || !newStuEntryType || regBatches.length === 0}
                          aria-invalid={Boolean(stuFieldErrors.batchId)}
                          className={`w-full rounded-lg border bg-white px-3 py-2 disabled:bg-slate-50 disabled:text-slate-400 ${stuFieldErrors.batchId
                            ? 'border-red-400 bg-red-50/40'
                            : !newStuBatchId
                              ? 'border-slate-300 text-slate-400'
                              : 'border-slate-300 text-slate-900'
                            }`}
                        >
                          {!newStuBranchId || !newStuEntryType ? (
                            <option value="">Select branch &amp; admission type first</option>
                          ) : regBatches.length === 0 ? (
                            <option value="">No batch configured for {regBranch?.code} / {regSem?.label}</option>
                          ) : (
                            <>
                              <option value="">Select batch...</option>
                              {regBatches.map((bt) => (
                                <option key={bt.id} value={bt.id} className="text-slate-900">{bt.name}</option>
                              ))}
                            </>
                          )}
                        </Select>
                        {stuFieldErrors.batchId && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.batchId}</p>}
                        {newStuBranchId && newStuEntryType && regBatches.length === 0 && !stuFieldErrors.batchId && (
                          <p className="text-[11px] font-medium text-amber-700">
                            Create a batch for {regBranch?.code} ({regSem?.label}) under Academic Configuration first.
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="stu-roll" className="block font-semibold text-slate-600">
                            Roll Number <span className="text-red-500">*</span>
                          </label>
                          {suggestedRoll && (
                            <button
                              type="button"
                              onClick={() => {
                                setNewStuRollNo(suggestedRoll);
                                clearStudentFieldError('rollNumber');
                              }}
                              className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0052CC] hover:bg-blue-100"
                            >
                              Suggest: {suggestedRoll}
                            </button>
                          )}
                        </div>
                        <input
                          id="stu-roll"
                          value={newStuRollNo}
                          onChange={(e) => {
                            setNewStuRollNo(e.target.value);
                            clearStudentFieldError('rollNumber');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.rollNumber) setStuFieldErrors((p) => ({ ...p, rollNumber: c.errors.rollNumber }));
                          }}
                          placeholder={suggestedRoll || 'e.g. 26CSE005'}
                          aria-invalid={Boolean(stuFieldErrors.rollNumber)}
                          className={`w-full rounded-lg border px-3 py-2 font-mono uppercase ${stuFieldErrors.rollNumber ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                            }`}
                        />
                        {stuFieldErrors.rollNumber && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.rollNumber}</p>}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-adm" className="block font-semibold text-slate-600">
                          Admission No <span className="font-normal text-slate-400">(Optional)</span>
                        </label>
                        <input
                          id="stu-adm"
                          value={newStuAdmissionNo}
                          onChange={(e) => {
                            setNewStuAdmissionNo(e.target.value);
                            clearStudentFieldError('admissionNumber');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.admissionNumber) setStuFieldErrors((p) => ({ ...p, admissionNumber: c.errors.admissionNumber }));
                          }}
                          placeholder="e.g. ADM2026-099"
                          aria-invalid={Boolean(stuFieldErrors.admissionNumber)}
                          className={`w-full rounded-lg border px-3 py-2 ${stuFieldErrors.admissionNumber ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                            }`}
                        />
                        {stuFieldErrors.admissionNumber && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.admissionNumber}</p>}
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Personal & Guardian Information */}
                  <div className="space-y-3">
                    <div className="border-b border-slate-200 pb-1.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                        2. Personal &amp; Guardian Details
                      </h4>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="stu-name" className="block font-semibold text-slate-600">
                          Full Name <span className="text-red-500">*</span>
                        </label>
                        <input
                          id="stu-name"
                          value={newStuName}
                          onChange={(e) => {
                            setNewStuName(e.target.value);
                            clearStudentFieldError('name');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.name) setStuFieldErrors((p) => ({ ...p, name: c.errors.name }));
                          }}
                          placeholder="e.g. Kavya Nair"
                          aria-invalid={Boolean(stuFieldErrors.name)}
                          className={`w-full rounded-lg border px-3 py-2 ${stuFieldErrors.name ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                            }`}
                        />
                        {stuFieldErrors.name && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.name}</p>}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-email" className="block font-semibold text-slate-600">
                          Institutional Email <span className="text-red-500">*</span>
                        </label>
                        <input
                          id="stu-email"
                          name="new-student-email"
                          type="email"
                          autoComplete="off"
                          value={newStuEmail}
                          onChange={(e) => {
                            setNewStuEmail(e.target.value);
                            clearStudentFieldError('institutionalEmail');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.institutionalEmail) setStuFieldErrors((p) => ({ ...p, institutionalEmail: c.errors.institutionalEmail }));
                          }}
                          placeholder="kavya.n@ashoka.edu"
                          aria-invalid={Boolean(stuFieldErrors.institutionalEmail)}
                          className={`w-full rounded-lg border px-3 py-2 ${stuFieldErrors.institutionalEmail ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                            }`}
                        />
                        {stuFieldErrors.institutionalEmail && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.institutionalEmail}</p>}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-mobile" className="block font-semibold text-slate-600">
                          Mobile Number <span className="text-red-500">*</span>
                        </label>
                        <input
                          id="stu-mobile"
                          type="tel"
                          value={newStuMobile}
                          onChange={(e) => {
                            setNewStuMobile(e.target.value);
                            clearStudentFieldError('mobile');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.mobile) setStuFieldErrors((p) => ({ ...p, mobile: c.errors.mobile }));
                          }}
                          placeholder="e.g. +91 98765 43219"
                          aria-invalid={Boolean(stuFieldErrors.mobile)}
                          className={`w-full rounded-lg border px-3 py-2 ${stuFieldErrors.mobile ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                            }`}
                        />
                        {stuFieldErrors.mobile && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.mobile}</p>}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-dob" className="block font-semibold text-slate-600">
                          Date of Birth <span className="font-normal text-slate-400">(14+ yrs)</span>
                        </label>
                        <input
                          id="stu-dob"
                          type="date"
                          min="1950-01-01"
                          max={maxStudentDob}
                          value={newStuDob}
                          onChange={(e) => {
                            setNewStuDob(e.target.value);
                            clearStudentFieldError('dateOfBirth');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.dateOfBirth) setStuFieldErrors((p) => ({ ...p, dateOfBirth: c.errors.dateOfBirth }));
                          }}
                          aria-invalid={Boolean(stuFieldErrors.dateOfBirth)}
                          className={`w-full rounded-lg border px-3 py-2 ${stuFieldErrors.dateOfBirth ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                            }`}
                        />
                        {stuFieldErrors.dateOfBirth && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.dateOfBirth}</p>}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-gender" className="block font-semibold text-slate-600">
                          Gender <span className="text-red-500">*</span>
                        </label>
                        <Select
                          id="stu-gender"
                          value={newStuGender}
                          onChange={(e) => {
                            setNewStuGender(e.target.value);
                            clearStudentFieldError('gender');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.gender) setStuFieldErrors((p) => ({ ...p, gender: c.errors.gender }));
                          }}
                          aria-invalid={Boolean(stuFieldErrors.gender)}
                          className={`w-full rounded-lg border bg-white px-3 py-2 ${stuFieldErrors.gender
                            ? 'border-red-400 bg-red-50/40'
                            : !newStuGender
                              ? 'border-slate-300 text-slate-400'
                              : 'border-slate-300 text-slate-900'
                            }`}
                        >
                          <option value="">Select gender...</option>
                          <option value="Male" className="text-slate-900">Male</option>
                          <option value="Female" className="text-slate-900">Female</option>
                          <option value="Other" className="text-slate-900">Other</option>
                        </Select>
                        {stuFieldErrors.gender && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.gender}</p>}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-prev-qual" className="block font-semibold text-slate-600">Previous Qualification</label>
                        <input
                          id="stu-prev-qual"
                          value={newStuPrevQual}
                          onChange={(e) => setNewStuPrevQual(e.target.value)}
                          maxLength={120}
                          placeholder="e.g. Class XII (CBSE)"
                          className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-guardian" className="block font-semibold text-slate-600">Guardian Name</label>
                        <input
                          id="stu-guardian"
                          value={newStuGuardian}
                          onChange={(e) => {
                            setNewStuGuardian(e.target.value);
                            clearStudentFieldError('guardianName');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.guardianName) setStuFieldErrors((p) => ({ ...p, guardianName: c.errors.guardianName }));
                          }}
                          placeholder="Parent / Guardian full name"
                          aria-invalid={Boolean(stuFieldErrors.guardianName)}
                          className={`w-full rounded-lg border px-3 py-2 ${stuFieldErrors.guardianName ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                            }`}
                        />
                        {stuFieldErrors.guardianName && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.guardianName}</p>}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="stu-guardian-mobile" className="block font-semibold text-slate-600">Guardian Mobile</label>
                        <input
                          id="stu-guardian-mobile"
                          type="tel"
                          value={newStuGuardianMobile}
                          onChange={(e) => {
                            setNewStuGuardianMobile(e.target.value);
                            clearStudentFieldError('guardianMobile');
                          }}
                          onBlur={() => {
                            const c = runStudentFieldCheck();
                            if (c.errors.guardianMobile) setStuFieldErrors((p) => ({ ...p, guardianMobile: c.errors.guardianMobile }));
                          }}
                          placeholder="+91 98000 11223"
                          aria-invalid={Boolean(stuFieldErrors.guardianMobile)}
                          className={`w-full rounded-lg border px-3 py-2 ${stuFieldErrors.guardianMobile ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                            }`}
                        />
                        {stuFieldErrors.guardianMobile && <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.guardianMobile}</p>}
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Portal Security & Submission */}
                  <div className="space-y-3">
                    <div className="border-b border-slate-200 pb-1.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                        3. Portal Login &amp; Enrolment Summary
                      </h4>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
                      <div className="space-y-1">
                        <label htmlFor="stu-pwd" className="block font-semibold text-slate-600">
                          Initial Login Password <span className="font-normal text-slate-400">(Optional)</span>
                        </label>
                        <div className="relative">
                          <input
                            id="stu-pwd"
                            name="new-student-password"
                            type={showNewStuPwd ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={newStuPassword}
                            onChange={(e) => {
                              setNewStuPassword(e.target.value);
                              clearStudentFieldError('password');
                            }}
                            onBlur={() => {
                              const c = runStudentFieldCheck();
                              if (c.errors.password) setStuFieldErrors((p) => ({ ...p, password: c.errors.password }));
                            }}
                            placeholder={`Default: ${DEFAULT_INITIAL_PASSWORD}`}
                            aria-invalid={Boolean(stuFieldErrors.password)}
                            className={`w-full rounded-lg border px-3 py-2 pr-9 ${stuFieldErrors.password ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                              }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewStuPwd((v) => !v)}
                            aria-label={showNewStuPwd ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          >
                            {showNewStuPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        {stuFieldErrors.password ? (
                          <p className="text-[11px] font-medium text-red-600">{stuFieldErrors.password}</p>
                        ) : (
                          <p className="text-[11px] text-slate-500">
                            Leave blank to assign default <span className="font-mono font-semibold">{DEFAULT_INITIAL_PASSWORD}</span> (forces reset on first sign-in).
                          </p>
                        )}
                      </div>

                      <div className="lg:col-span-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3.5 py-2.5 space-y-1 text-[11px] text-slate-700">
                        <p className="font-semibold text-[#0052CC]">Auto-Enrolment Placement Preview</p>
                        <p>
                          Course: <strong>{regCourse?.name ?? '-'}</strong> - Department: <strong>{regDept?.name ?? '-'}</strong>
                        </p>
                        <p>
                          Semester: <strong>{regSem?.label ?? '-'}</strong> - Batch: <strong>{selectedRegBatch?.name ?? '-'}</strong> - Core subjects are automatically enrolled on creation.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          resetNewStudentForm();
                          setStuView('directory');
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={resetNewStudentForm}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Reset Form
                      </button>
                      <button
                        type="submit"
                        disabled={stuRegisterSubmitting}
                        className="rounded-lg bg-[#0061F2] px-5 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                      >
                        {stuRegisterSubmitting ? 'Registering...' : 'Register, Enrol & Provision Login'}
                      </button>
                    </div>
                  </div>
                </form>
              </Card>
              </div>
            );
          })()}

          {stuView === 'bulk' && (() => {
            const evaluated = stuBulkPreview ? evaluateStagedStudentRows(stuBulkPreview.rows) : null;
            const branchCodeHint = state.branches[0]?.code ?? 'CSE';
            const updateStagedCell = (rowNum: number, field: keyof StagedBulkRow, val: string) => {
              setStuBulkPreview((prev) =>
                prev
                  ? {
                    ...prev,
                    rows: prev.rows.map((r) => (r.rowNumber === rowNum ? { ...r, [field]: val } : r)),
                  }
                  : null
              );
            };
            return (
              <div className="space-y-6">
                <Card
                  title="Bulk Student Upload (.csv / .xlsx) & Approval Staging"
                  topAccent="amber"
                  subtitle="Upload a CSV or Excel (.xlsx) file to automatically stage rows into an editable review table, modify any fields if needed, and approve to create students & login credentials."
                  action={
                    <button
                      type="button"
                      onClick={() =>
                        downloadCsv(
                          'student_import_template.csv',
                          ['Roll Number', 'Full Name', 'Email', 'Mobile', 'Admission No', 'Branch Code', 'Semester', 'Gender'],
                          []
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" /> Download CSV Template
                    </button>
                  }
                >
                  <div className="space-y-3 text-xs">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1 text-slate-600">
                      <p>
                        Columns: <strong>Roll Number, Full Name, Email, Mobile, Admission No (optional), Branch Code ({state.branches.map((b) => b.code).join(' / ') || branchCodeHint}), Semester (1, 3, ...), Gender (optional: Male/Female/Other)</strong>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Example row: <code className="font-mono text-slate-700">26CSE201,Ishaan Kapur,ishaan.k@ashoka.edu,+91 98765 01122,ADM2026-201,{branchCodeHint},1,Male</code>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[#0061F2] bg-blue-50/50 p-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0061F2] px-3.5 py-2 font-semibold text-white hover:bg-[#0052CC]">
                        Upload Student CSV / XLSX File
                        <input type="file" accept=".csv,.xlsx" onChange={handleUploadBulkStudentFile} className="hidden" />
                      </label>
                      <span className="text-slate-600">
                        Automatically populates the approval table below. All approved students receive initial password <span className="font-mono font-semibold">{DEFAULT_INITIAL_PASSWORD}</span>.
                      </span>
                    </div>
                    <textarea
                      rows={4}
                      value={stuCsvText}
                      onChange={(e) => setStuCsvText(e.target.value)}
                      placeholder={`Roll Number,Full Name,Email,Mobile,Admission No,Branch Code,Semester,Gender\n26CSE201,Ishaan Kapur,ishaan.k@ashoka.edu,+91 98765 01122,ADM2026-201,${branchCodeHint},1,Male`}
                      className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={handlePreviewBulkStudentCsv} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold hover:bg-slate-50">
                        Preview &amp; Validate Rows
                      </button>
                      {stuBulkPreview && evaluated && evaluated.validRows.length > 0 && (
                        <button
                          type="button"
                          disabled={stuBulkSubmitting}
                          onClick={handleConfirmBulkStudentImport}
                          className="rounded-lg bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {stuBulkSubmitting
                            ? 'Importing...'
                            : `Approve & Create Credentials (${evaluated.validRows.length} Valid${evaluated.errors.length > 0 ? ` / ${new Set(evaluated.errors.map((e) => e.rowNumber)).size} Invalid` : ''})`}
                        </button>
                      )}
                      {stuBulkPreview && (
                        <button type="button" onClick={() => { setStuBulkPreview(null); setStuBulkUploadError(null); setStuBulkServerErrors([]); }} className="rounded-lg border border-slate-300 px-3 py-2 font-semibold text-slate-600 hover:bg-slate-50">
                          Discard Batch
                        </button>
                      )}
                      {stuBulkPreview && evaluated && evaluated.errors.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            downloadCsv(
                              'failed_rows_report.csv',
                              ['Row', 'Field', 'Error', 'Name', 'Email'],
                              evaluated.errors.map((err) => [err.rowNumber, err.field, err.message, err.name ?? '', err.email ?? ''])
                            )
                          }
                          className="rounded-lg bg-rose-50 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Download Error Report ({evaluated.errors.length})
                        </button>
                      )}
                    </div>

                    {stuBulkUploadError && (
                      <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>{stuBulkUploadError}</span>
                      </div>
                    )}

                    {stuBulkServerErrors.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                        <p className="font-semibold">Server rejected {stuBulkServerErrors.length} row(s):</p>
                        <ul className="list-disc pl-5 space-y-0.5">
                          {stuBulkServerErrors.map((er, idx) => (
                            <li key={`${er.rowNumber}-${idx}`}>
                              Row {er.rowNumber}: {er.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {stuBulkPreview && evaluated && (
                      <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-slate-800">
                            Staged Batch Review Table - {stuBulkPreview.fileName} (Edit any cell directly before Admin approval)
                          </p>
                          <div className="flex gap-2">
                            <Badge tone="green">Valid: {evaluated.validRows.length}</Badge>
                            {evaluated.errors.length > 0 && (
                              <Badge tone="red">Invalid Rows: {new Set(evaluated.errors.map((e) => e.rowNumber)).size}</Badge>
                            )}
                          </div>
                        </div>
                        {evaluated.errors.length > 0 && (
                          <div className="rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-[11px] text-red-700">
                            {evaluated.validRows.length > 0
                              ? `Only the ${evaluated.validRows.length} valid row(s) will be imported unless you fix or remove the highlighted invalid row(s) below.`
                              : 'All rows currently have validation errors. Fix the highlighted cells or remove invalid rows to continue.'}
                          </div>
                        )}
                        <TableWrap>
                          <thead className="bg-white text-[11px] uppercase text-slate-500">
                            <tr>
                              <th className="px-2.5 py-2">#</th>
                              <th className="px-2.5 py-2">Roll No *</th>
                              <th className="px-2.5 py-2">Full Name</th>
                              <th className="px-2.5 py-2">Email</th>
                              <th className="px-2.5 py-2">Mobile</th>
                              <th className="px-2.5 py-2">Adm No</th>
                              <th className="px-2.5 py-2">Branch</th>
                              <th className="px-2.5 py-2">Sem</th>
                              <th className="px-2.5 py-2">Gender</th>
                              <th className="px-2.5 py-2">Validation Status</th>
                              <th className="px-2.5 py-2 text-right">Remove</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white text-xs">
                            {stuBulkPreview.rows.map((r) => {
                              const status = evaluated.rowStatus.get(r.rowNumber);
                              const ce = status?.cellErrors ?? {};
                              const cellCls = (err?: string, w = 'w-32') =>
                                `${w} rounded border px-2 py-1 text-xs ${err ? 'border-red-400 bg-red-50/50 text-red-900' : 'border-slate-200'
                                }`;
                              return (
                                <tr key={r.rowNumber} className={status?.valid ? '' : 'bg-rose-50/30'}>
                                  <td className="px-2.5 py-1.5 font-mono text-slate-500">{r.rowNumber}</td>
                                  <td className="px-1.5 py-1.5"><input title={ce.rollNumber} value={r.rollNumber} onChange={(e) => updateStagedCell(r.rowNumber, 'rollNumber', e.target.value)} placeholder="Required" className={cellCls(ce.rollNumber, 'w-24 font-mono uppercase')} /></td>
                                  <td className="px-1.5 py-1.5"><input title={ce.name} value={r.name} onChange={(e) => updateStagedCell(r.rowNumber, 'name', e.target.value)} className={cellCls(ce.name, 'w-32')} /></td>
                                  <td className="px-1.5 py-1.5"><input title={ce.email} value={r.email} onChange={(e) => updateStagedCell(r.rowNumber, 'email', e.target.value)} className={cellCls(ce.email, 'w-40')} /></td>
                                  <td className="px-1.5 py-1.5"><input title={ce.mobile} value={r.mobile} onChange={(e) => updateStagedCell(r.rowNumber, 'mobile', e.target.value)} className={cellCls(ce.mobile, 'w-28')} /></td>
                                  <td className="px-1.5 py-1.5"><input title={ce.admissionNumber} value={r.admissionNumber} onChange={(e) => updateStagedCell(r.rowNumber, 'admissionNumber', e.target.value)} className={cellCls(ce.admissionNumber, 'w-24')} /></td>
                                  <td className="px-1.5 py-1.5">
                                    <Select title={ce.branchCode} value={r.branchCode} onChange={(e) => updateStagedCell(r.rowNumber, 'branchCode', e.target.value)} className={cellCls(ce.branchCode, 'w-24 bg-white')}>
                                      {!state.branches.some((b) => b.code.toUpperCase() === r.branchCode.trim().toUpperCase()) && (
                                        <option value={r.branchCode}>{r.branchCode || 'Select...'}</option>
                                      )}
                                      {state.branches.map((b) => <option key={b.id} value={b.code}>{b.code}</option>)}
                                    </Select>
                                  </td>
                                  <td className="px-1.5 py-1.5">
                                    <Select title={ce.semesterNumber} value={r.semesterNumber} onChange={(e) => updateStagedCell(r.rowNumber, 'semesterNumber', e.target.value)} className={cellCls(ce.semesterNumber, 'w-28 bg-white')}>
                                      {!state.semesters.some((s) => String(s.number) === r.semesterNumber.trim()) && (
                                        <option value={r.semesterNumber}>{r.semesterNumber || 'Select...'}</option>
                                      )}
                                      <option value="1">Sem 1 (Regular)</option>
                                      <option value="3">Sem 3 (Lateral)</option>
                                      {state.semesters.filter((s) => s.number !== 1 && s.number !== 3).map((s) => (
                                        <option key={s.id} value={String(s.number)}>Sem {s.number}</option>
                                      ))}
                                    </Select>
                                  </td>
                                  <td className="px-1.5 py-1.5">
                                    <Select title={ce.gender} value={r.gender} onChange={(e) => updateStagedCell(r.rowNumber, 'gender', e.target.value)} className={cellCls(ce.gender, 'w-24 bg-white')}>
                                      {!['Male', 'Female', 'Other'].includes(r.gender) && (
                                        <option value={r.gender}>{r.gender || 'Optional'}</option>
                                      )}
                                      <option value="Male">Male</option>
                                      <option value="Female">Female</option>
                                      <option value="Other">Other</option>
                                    </Select>
                                  </td>
                                  <td className="px-2.5 py-1.5 max-w-xs">
                                    {status?.valid ? (
                                      <Badge tone="green">Ready</Badge>
                                    ) : (
                                      <div className="space-y-0.5 text-[11px] font-medium text-red-700">
                                        {Object.values(ce).map((msg, idx) => (
                                          <p key={idx}>• {msg}</p>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setStuBulkPreview((prev) =>
                                          prev ? { ...prev, rows: prev.rows.filter((x) => x.rowNumber !== r.rowNumber) } : null
                                        )
                                      }
                                      className="text-rose-600 hover:underline font-semibold"
                                    >
                                      Remove
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </TableWrap>
                      </div>
                    )}
                  </div>
                </Card>

                <Card title={`Recent Bulk Import Batches (${importBatches.length})`} topAccent="cyan">
                  {importBatches.length === 0 ? (
                    <EmptyState title="No bulk student imports recorded yet" description="Validated CSV/XLSX bulk student imports will appear in this audit ledger." />
                  ) : (
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2">File Name</th>
                          <th className="px-4 py-2">Uploaded By</th>
                          <th className="px-4 py-2 text-right">Rows (Valid / Failed / Imported)</th>
                          <th className="px-4 py-2">Status</th>
                          <th className="px-4 py-2">Uploaded</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {importBatches.map((b) => (
                          <tr key={b.id}>
                            <td className="px-4 py-2 font-mono font-semibold text-slate-800">{b.fileName}</td>
                            <td className="px-4 py-2 text-slate-600">{b.uploadedBy}</td>
                            <td className="px-4 py-2 text-right font-mono">{b.totalRows} ({b.validCount} / {b.failedCount} / {b.importedCount})</td>
                            <td className="px-4 py-2"><Badge tone={b.status === 'CONFIRMED' ? 'green' : 'amber'}>{b.status}</Badge></td>
                            <td className="px-4 py-2 whitespace-nowrap">{new Date(b.uploadedAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </TableWrap>
                  )}
                </Card>
              </div>
            );
          })()}

          {stuView === 'enrolments' && (() => {
            const selectedEnrolStu = state.students.find((s) => s.id === enrolStuId);
            const matchingEnrolBatches = selectedEnrolStu
              ? state.batches.filter(
                (b) => b.branchId === selectedEnrolStu.branchId && b.semesterId === enrolSemId
              )
              : [];
            const activeBatchId = matchingEnrolBatches.some((b) => b.id === enrolBatchId)
              ? enrolBatchId
              : (matchingEnrolBatches[0]?.id ?? '');
            const currentBranchCode = state.branches.find((b) => b.id === selectedEnrolStu?.branchId)?.code ?? '-';
            const currentSemLabel = state.semesters.find((s) => s.id === selectedEnrolStu?.semesterId)?.label ?? '-';
            const currentBatchName = state.batches.find((b) => b.id === selectedEnrolStu?.batchId)?.name ?? '-';
            const isSamePlacement =
              Boolean(selectedEnrolStu) &&
              selectedEnrolStu?.semesterId === enrolSemId &&
              selectedEnrolStu?.batchId === activeBatchId;

            return (
              <div className="space-y-4">
              <Card title="Academic Enrolment & Semester Progression" topAccent="green" subtitle="Maintains one academic-year enrolment per student while recording semester transitions and subject mappings.">
                <div className="space-y-3 text-xs">
                  {enrolError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">
                      {enrolError}
                    </div>
                  )}
                  {selectedEnrolStu && (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                      <span>Current Placement: <strong className="text-slate-900">{currentBranchCode}</strong> - <strong>{currentSemLabel}</strong> - <strong>{currentBatchName}</strong></span>
                      <Badge tone={selectedEnrolStu.status === 'Active' ? 'green' : selectedEnrolStu.status === 'Passed Out' ? 'blue' : 'red'}>
                        {selectedEnrolStu.status}
                      </Badge>
                      {selectedEnrolStu.status !== 'Active' && (
                        <span className="text-rose-700 font-semibold">Progression blocked until reactivated.</span>
                      )}
                    </div>
                  )}
                  <form onSubmit={handleEnrolOrProgressStudent} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <Select
                      value={enrolStuId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        const nextStu = state.students.find((s) => s.id === nextId);
                        const nextSem = nextStu?.semesterId || enrolSemId;
                        const firstMatch = nextStu
                          ? state.batches.find((b) => b.branchId === nextStu.branchId && b.semesterId === nextSem)?.id ?? ''
                          : '';
                        setEnrolStuId(nextId);
                        setEnrolSemId(nextSem);
                        setEnrolBatchId(firstMatch);
                        setEnrolError(null);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                    >
                      {state.students.map((s) => (
                        <option key={s.id} value={s.id}>{s.rollNumber} - {s.name} ({s.status})</option>
                      ))}
                    </Select>
                    <Select
                      value={enrolSemId}
                      onChange={(e) => {
                        const nextSem = e.target.value;
                        const firstMatch = selectedEnrolStu
                          ? state.batches.find((b) => b.branchId === selectedEnrolStu.branchId && b.semesterId === nextSem)?.id ?? ''
                          : '';
                        setEnrolSemId(nextSem);
                        setEnrolBatchId(firstMatch);
                        setEnrolError(null);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                    >
                      {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </Select>
                    <Select
                      value={activeBatchId}
                      onChange={(e) => {
                        setEnrolBatchId(e.target.value);
                        setEnrolError(null);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                    >
                      {matchingEnrolBatches.length === 0 ? (
                        <option value="">No matching batch for {currentBranchCode}</option>
                      ) : (
                        matchingEnrolBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)
                      )}
                    </Select>
                    <button
                      type="submit"
                      disabled={!selectedEnrolStu || selectedEnrolStu.status !== 'Active' || matchingEnrolBatches.length === 0 || isSamePlacement}
                      className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Enrol / Progress Semester
                    </button>
                  </form>
                  {selectedEnrolStu && matchingEnrolBatches.length === 0 && (
                    <p className="text-[11px] text-amber-700 font-medium">
                      No batch is configured for branch {currentBranchCode} in the selected semester. Create a matching batch under Academics first.
                    </p>
                  )}
                  {isSamePlacement && selectedEnrolStu?.status === 'Active' && (
                    <p className="text-[11px] text-slate-500">
                      Student is already placed in this semester and batch. Choose a different target semester or batch to progress.
                    </p>
                  )}
                </div>
              </Card>

              <Card
                title="Bulk Batch Semester Promotion"
                topAccent="blue"
                subtitle="Promote multiple Active students in the same branch together to the next semester and section batch."
              >
                {(() => {
                  const activeBranchId = bulkEnrolBranchId || state.branches[0]?.id || '';
                  const eligibleBranchStudents = state.students.filter(
                    (s) =>
                      s.status === 'Active' &&
                      (!activeBranchId || s.branchId === activeBranchId) &&
                      (!bulkEnrolSrcSemId || s.semesterId === bulkEnrolSrcSemId),
                  );
                  const targetBatches = state.batches.filter(
                    (b) => (!activeBranchId || b.branchId === activeBranchId) && (!bulkEnrolDstSemId || b.semesterId === bulkEnrolDstSemId),
                  );
                  const resolvedDstBatchId = targetBatches.some((b) => b.id === bulkEnrolDstBatchId)
                    ? bulkEnrolDstBatchId
                    : (targetBatches[0]?.id ?? '');
                  const activeAy = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
                  const selectedInScope = eligibleBranchStudents.filter((s) => bulkEnrolSelectedIds.includes(s.id));

                  return (
                    <div className="space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Branch</label>
                          <Select
                            value={activeBranchId}
                            onChange={(e) => {
                              setBulkEnrolBranchId(e.target.value);
                              setBulkEnrolSelectedIds([]);
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                          >
                            {state.branches.map((b) => (
                              <option key={b.id} value={b.id}>{b.code} - {b.name}</option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Current Semester</label>
                          <Select
                            value={bulkEnrolSrcSemId}
                            onChange={(e) => {
                              setBulkEnrolSrcSemId(e.target.value);
                              setBulkEnrolSelectedIds([]);
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                          >
                            <option value="">All Semesters</option>
                            {state.semesters.map((s) => (
                              <option key={s.id} value={s.id}>{s.label}</option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Target Semester</label>
                          <Select
                            value={bulkEnrolDstSemId}
                            onChange={(e) => setBulkEnrolDstSemId(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                          >
                            <option value="">Select Target Semester...</option>
                            {state.semesters.map((s) => (
                              <option key={s.id} value={s.id}>{s.label}</option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Target Batch</label>
                          <Select
                            value={resolvedDstBatchId}
                            onChange={(e) => setBulkEnrolDstBatchId(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                          >
                            {targetBatches.length === 0 ? (
                              <option value="">No matching batch</option>
                            ) : (
                              targetBatches.map((b) => (
                                <option key={b.id} value={b.id}>{b.name}</option>
                              ))
                            )}
                          </Select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setBulkEnrolSelectedIds(eligibleBranchStudents.map((s) => s.id))}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Select All ({eligibleBranchStudents.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setBulkEnrolSelectedIds([])}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Clear
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={bulkEnrolBusy || selectedInScope.length === 0 || !bulkEnrolDstSemId || !resolvedDstBatchId || !activeAy}
                          onClick={async () => {
                            if (!activeAy || !bulkEnrolDstSemId || !resolvedDstBatchId || selectedInScope.length === 0) return;
                            setBulkEnrolBusy(true);
                            try {
                              const res = await bulkEnrolStudentsApi({
                                studentIds: selectedInScope.map((s) => s.id),
                                academicYearId: activeAy.id,
                                semesterId: bulkEnrolDstSemId,
                                batchId: resolvedDstBatchId,
                              });
                              setBulkEnrolSelectedIds([]);
                              await reloadAdminData();
                              setToast(`Bulk promoted ${res.promotedCount} student(s) successfully.`);
                            } catch (err) {
                              setToast(err instanceof Error ? err.message : 'Bulk semester promotion failed.');
                            } finally {
                              setBulkEnrolBusy(false);
                            }
                          }}
                          className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                        >
                          {bulkEnrolBusy ? 'Promoting...' : `Promote ${selectedInScope.length} Selected Student(s)`}
                        </button>
                      </div>

                      {eligibleBranchStudents.length === 0 ? (
                        <EmptyState title="No matching Active students" description="Adjust branch or semester filter to view Active students eligible for promotion." />
                      ) : (
                        <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                          {eligibleBranchStudents.map((s) => {
                            const checked = bulkEnrolSelectedIds.includes(s.id);
                            const semLabel = state.semesters.find((sm) => sm.id === s.semesterId)?.label ?? '-';
                            const batLabel = state.batches.find((bt) => bt.id === s.batchId)?.name ?? '-';
                            return (
                              <label key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 cursor-pointer">
                                <span className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setBulkEnrolSelectedIds((prev) =>
                                        e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id),
                                      )
                                    }
                                  />
                                  <span className="font-mono font-semibold text-slate-900">{s.rollNumber}</span>
                                  <span className="text-slate-700 truncate">{s.name}</span>
                                </span>
                                <span className="text-[11px] text-slate-500 shrink-0">{semLabel} · {batLabel}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </Card>
              </div>
            );
          })()}

          {stuView === 'certificates' && (() => {
            const CERT_TYPE_TITLES: Record<string, string> = {
              Bonafide: 'Bonafide Student Certificate',
              'Course Completion': 'Course Completion Certificate',
              'Study & Conduct': 'Study & Conduct Certificate',
              'Transfer & Conduct': 'Transfer & Conduct Certificate',
              Merit: 'Certificate of Academic Merit',
              Official: 'Official Institutional Certificate',
            };
            const stuSq = certStudentQuery.trim().toLowerCase();
            const matchingCertStudents = state.students.filter((s) => {
              if (!stuSq) return true;
              return (
                s.rollNumber.toLowerCase().includes(stuSq) ||
                s.name.toLowerCase().includes(stuSq) ||
                s.registrationNumber.toLowerCase().includes(stuSq)
              );
            });
            const selectedCertStu =
              state.students.find((s) => s.id === certStudentId) ?? matchingCertStudents[0];
            const selectedCertCourse = state.courses.find((c) => c.id === selectedCertStu?.courseId);
            const selectedCertBranch = state.branches.find((b) => b.id === selectedCertStu?.branchId);
            const selectedCertYear = state.academicYears.find((y) => y.id === selectedCertStu?.academicYearId);
            const selectedCertSem = state.semesters.find((sem) => sem.id === selectedCertStu?.semesterId);

            const cq = certSearch.trim().toLowerCase();
            const visibleCerts = state.certificates.filter((c) => {
              if (!cq) return true;
              const stu = state.students.find((s) => s.id === c.studentId);
              return (
                c.certificateNo.toLowerCase().includes(cq) ||
                c.title.toLowerCase().includes(cq) ||
                c.type.toLowerCase().includes(cq) ||
                c.fileName.toLowerCase().includes(cq) ||
                (stu?.rollNumber.toLowerCase().includes(cq) ?? false) ||
                (stu?.name.toLowerCase().includes(cq) ?? false)
              );
            });
            return (
              <div className="space-y-4">
                <Card
                  title="Certificate Issuance Studio"
                  topAccent="cyan"
                  subtitle="Configure an institutional template with live preview or attach a pre-signed document to a student's portal."
                >
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    {/* Left Column: Structured Form */}
                    <form onSubmit={handleIssueCertificate} className="xl:col-span-5 space-y-4 text-xs">
                      {certError && (
                        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">
                          {certError}
                        </div>
                      )}

                      <div>
                        <label className="block font-semibold text-slate-700 mb-1.5">Issuance Mode</label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 rounded-lg border border-slate-300 bg-slate-100 p-1 gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setCertMethod('Template');
                              setCertError(null);
                            }}
                            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${certMethod === 'Template'
                                ? 'bg-white text-[#0052CC] shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                              }`}
                          >
                            <FileCheck2 className="h-3.5 w-3.5" /> Generate from Template
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCertMethod('Uploaded');
                              setCertError(null);
                            }}
                            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${certMethod === 'Uploaded'
                                ? 'bg-white text-[#0052CC] shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                              }`}
                          >
                            <Upload className="h-3.5 w-3.5" /> Upload Signed File
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="font-semibold text-slate-700">Student Recipient</label>
                          <input
                            value={certStudentQuery}
                            onChange={(e) => {
                              const nextQ = e.target.value;
                              setCertStudentQuery(nextQ);
                              const q = nextQ.trim().toLowerCase();
                              const firstMatch = state.students.find(
                                (s) =>
                                  !q ||
                                  s.rollNumber.toLowerCase().includes(q) ||
                                  s.name.toLowerCase().includes(q) ||
                                  s.registrationNumber.toLowerCase().includes(q)
                              );
                              if (firstMatch) setCertStudentId(firstMatch.id);
                            }}
                            placeholder="Filter roll no or name..."
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] w-44"
                          />
                        </div>
                        <Select
                          value={selectedCertStu?.id ?? ''}
                          onChange={(e) => {
                            setCertStudentId(e.target.value);
                            setCertError(null);
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                        >
                          {matchingCertStudents.length === 0 ? (
                            <option value="">No students match &quot;{certStudentQuery}&quot;</option>
                          ) : (
                            matchingCertStudents.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.rollNumber} - {s.name} ({s.status})
                              </option>
                            ))
                          )}
                        </Select>
                        {selectedCertStu && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-2 space-y-1 text-[11px]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-800">
                                {selectedCertCourse?.code ?? selectedCertCourse?.name ?? '-'} - {selectedCertBranch?.code ?? selectedCertBranch?.name ?? '-'} - {selectedCertSem?.label ?? '-'}
                              </span>
                              <Badge
                                tone={
                                  selectedCertStu.status === 'Active'
                                    ? 'green'
                                    : selectedCertStu.status === 'Passed Out'
                                      ? 'blue'
                                      : 'red'
                                }
                              >
                                {selectedCertStu.status}
                              </Badge>
                            </div>
                            {(selectedCertStu.status === 'Discontinued' || selectedCertStu.status === 'Suspended') && (
                              <p className="text-amber-700 font-medium">
                                Note: Student status is {selectedCertStu.status}; this status will reflect on any generated template.
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Certificate Type</label>
                          <Select
                            value={certType}
                            onChange={(e) => {
                              const nextType = e.target.value as typeof certType;
                              setCertType(nextType);
                              setCertTitle(CERT_TYPE_TITLES[nextType] ?? 'Official Institutional Certificate');
                              setCertError(null);
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                          >
                            <option value="Bonafide">Bonafide</option>
                            <option value="Course Completion">Course Completion</option>
                            <option value="Study & Conduct">Study &amp; Conduct</option>
                            <option value="Transfer & Conduct">Transfer &amp; Conduct</option>
                            <option value="Merit">Academic Merit</option>
                            <option value="Official">Official / Other</option>
                          </Select>
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Certificate Title</label>
                          <input
                            value={certTitle}
                            onChange={(e) => {
                              setCertTitle(e.target.value);
                              setCertError(null);
                            }}
                            placeholder="Min 3 characters"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2"
                          />
                        </div>
                      </div>

                      {certMethod === 'Template' ? (
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            Purpose / Remarks <span className="font-normal text-slate-400">(Optional)</span>
                          </label>
                          <textarea
                            rows={2}
                            value={certRemarks}
                            onChange={(e) => {
                              setCertRemarks(e.target.value);
                              setCertError(null);
                            }}
                            maxLength={260}
                            placeholder="e.g., Issued for Passport verification / Education loan / Higher studies application"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 resize-none"
                          />
                          <p className="mt-1 text-[11px] text-slate-500">
                            Auto-generates a framed landscape PDF with a unique <span className="font-mono">ASH-CERT</span> serial number.
                          </p>
                        </div>
                      ) : (
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Certificate File</label>
                          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3 space-y-2">
                            <input
                              key={certFileInputKey}
                              type="file"
                              accept=".pdf,.png,.jpg,.jpeg"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                setCertError(null);
                                if (!file) return;
                                const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
                                if (!['pdf', 'png', 'jpg', 'jpeg'].includes(ext)) {
                                  setCertError('Invalid file type. Select a PDF, PNG, JPG, or JPEG file.');
                                  setCertFileName('');
                                  setCertFileBase64('');
                                  setCertFileSizeBytes(null);
                                  return;
                                }
                                if (file.size > 5 * 1024 * 1024) {
                                  setCertError('Certificate file exceeds the 5 MB size limit.');
                                  setCertFileName('');
                                  setCertFileBase64('');
                                  setCertFileSizeBytes(null);
                                  return;
                                }
                                try {
                                  const base64 = await fileToBase64(file);
                                  setCertFileName(file.name);
                                  setCertFileMime(file.type || 'application/pdf');
                                  setCertFileBase64(base64);
                                  setCertFileSizeBytes(file.size);
                                } catch {
                                  setCertError('Failed to read selected certificate file.');
                                }
                              }}
                              className="w-full text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#0061F2] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-[#0052CC]"
                            />
                            <div className="flex items-center justify-between text-[11px]">
                              {certFileName ? (
                                <span className="text-emerald-700 font-medium truncate">
                                  Selected: {certFileName}
                                </span>
                              ) : (
                                <span className="text-slate-500">PDF, PNG, JPG, or JPEG (max 5 MB)</span>
                              )}
                              {certFileName && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCertFileName('');
                                    setCertFileMime('');
                                    setCertFileBase64('');
                                    setCertFileSizeBytes(null);
                                    setCertFileInputKey((k) => k + 1);
                                  }}
                                  className="text-rose-600 font-semibold hover:underline ml-2 shrink-0"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={!selectedCertStu}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <FileCheck2 className="h-4 w-4" />
                        {certMethod === 'Uploaded'
                          ? 'Upload & Link Official Certificate'
                          : 'Generate & Publish Official Certificate'}
                      </button>
                    </form>

                    {/* Right Column: Live Certificate Preview */}
                    <div className="xl:col-span-7 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-700">
                          {certMethod === 'Template' ? 'Live Certificate Layout Preview' : 'Upload Attachment Preview'}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {certMethod === 'Template'
                            ? 'Matches the generated A4 landscape PDF output'
                            : 'Stored securely in private document storage'}
                        </span>
                      </div>
                      <CertificatePreviewCard
                        title={certTitle}
                        certificateType={certType}
                        studentName={selectedCertStu?.name}
                        rollNumber={selectedCertStu?.rollNumber}
                        registrationNumber={selectedCertStu?.registrationNumber}
                        courseName={selectedCertCourse?.name}
                        branchName={selectedCertBranch?.name}
                        academicYearLabel={selectedCertYear?.label}
                        semesterLabel={selectedCertSem?.label}
                        studentStatus={selectedCertStu?.status}
                        authorizedBy={currentUser?.name ?? 'Academic Administrator'}
                        remarks={certRemarks}
                        mode={certMethod}
                        uploadedFileName={certFileName}
                        uploadedFileSizeBytes={certFileSizeBytes}
                        institutionName={state.settings.institutionName}
                        compact
                      />
                    </div>
                  </div>
                </Card>

                <Card
                  title="Issued Certificates Register"
                  subtitle={`${visibleCerts.length} of ${state.certificates.length} certificate(s)`}
                  action={
                    <input
                      value={certSearch}
                      onChange={(e) => setCertSearch(e.target.value)}
                      placeholder="Search roll no, student, type, or cert #"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs w-full sm:w-64"
                    />
                  }
                >
                  {visibleCerts.length === 0 ? (
                    <EmptyState title="No issued certificates found" description="Try clearing the search query or issue a certificate above." />
                  ) : (
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5 whitespace-nowrap">Certificate No</th>
                          <th className="px-3 py-2.5">Student</th>
                          <th className="px-3 py-2.5">Title &amp; Type</th>
                          <th className="px-3 py-2.5">Source</th>
                          <th className="px-3 py-2.5">File</th>
                          <th className="px-3 py-2.5 whitespace-nowrap">Issued Date</th>
                          <th className="px-3 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {visibleCerts.map((c) => {
                          const stu = state.students.find((s) => s.id === c.studentId);
                          return (
                            <tr key={c.id}>
                              <td className="px-3 py-2.5 font-mono font-semibold text-[#0052CC] whitespace-nowrap">{c.certificateNo}</td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <div className="font-semibold text-slate-800">{stu?.name ?? c.studentId}</div>
                                <div className="text-[11px] font-mono text-slate-500">{stu?.rollNumber ?? '-'}</div>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-medium text-slate-900">{c.title}</div>
                                <div className="text-[11px] text-slate-500">{c.type}</div>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <div className="flex flex-wrap items-center gap-1">
                                  <Badge tone={c.source === 'Uploaded' ? 'blue' : 'green'}>{c.source}</Badge>
                                  {(c.status === 'Revoked' || c.status === 'Replaced') ? (
                                    <Badge tone="red">{c.status}</Badge>
                                  ) : (
                                    <Badge tone="green">{c.status || 'Issued'}</Badge>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                                <span className="block max-w-[165px] truncate" title={c.fileName}>{c.fileName}</span>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">{new Date(c.issuedAt).toLocaleDateString()}</td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewAdminCert(c)}
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    <Eye className="h-3 w-3" /> Preview
                                  </button>
                                  {c.signedUrl ? (
                                    <button
                                      type="button"
                                      onClick={() => void openProtectedFile(c.signedUrl, c.fileName)}
                                      className="inline-flex min-h-[36px] items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-100"
                                    >
                                      <Download className="h-3 w-3" /> Open
                                    </button>
                                  ) : (
                                    <span className="text-slate-400 px-1">-</span>
                                  )}
                                  {c.status !== 'Revoked' && c.status !== 'Replaced' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRevokeCertTarget(c);
                                        setRevokeCertReason('');
                                      }}
                                      className="inline-flex min-h-[36px] items-center rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                    >
                                      Revoke
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                  )}
                </Card>
              </div>
            );
          })()}

          {stuView === 'archive' && null}
        </div>
      )}

      <KeepAliveTab active={tab === 'students' && stuView === 'archive'}>
        <PassedOutArchiveSearchPanel onToast={setToast} />
      </KeepAliveTab>

      {/* FACULTY MANAGEMENT */}
      {tab === 'faculty' && (() => {
        const filteredFaculty = state.faculty.filter((f) => {
          const matchesDept = !facDeptFilter || f.departmentId === facDeptFilter;
          const matchesStatus = facStatusFilter === 'all' || f.status === facStatusFilter;
          const q = facSearch.trim().toLowerCase();
          const matchesSearch =
            !q ||
            f.name.toLowerCase().includes(q) ||
            f.facultyCode.toLowerCase().includes(q) ||
            f.institutionalEmail.toLowerCase().includes(q);
          return matchesDept && matchesStatus && matchesSearch;
        });
        const activeFacultyCount = state.faculty.filter((f) => f.status === 'Active').length;
        const hodCount = state.faculty.filter((f) => f.isDepartmentHead).length;
        const coveredDeptsCount = new Set(state.faculty.map((f) => f.departmentId)).size;
        const totalFacPages = Math.max(1, Math.ceil(filteredFaculty.length / facPageSize));
        const safeFacPage = Math.min(facPage, totalFacPages);
        const facStartIdx = filteredFaculty.length === 0 ? 0 : (safeFacPage - 1) * facPageSize;
        const paginatedFaculty = filteredFaculty.slice(facStartIdx, facStartIdx + facPageSize);

        const exportFacultyDirectory = (format: 'csv' | 'xlsx') => {
          setFacExportMenuOpen(false);
          if (filteredFaculty.length === 0) {
            setToast('No matching faculty rows to download.');
            return;
          }
          const headers = ['Code', 'Name', 'Institutional Email', 'Mobile', 'Department Code', 'Department', 'Designation', 'HOD', 'Status'];
          const rows = filteredFaculty.map((f) => {
            const dept = state.departments.find((d) => d.id === f.departmentId);
            return [
              f.facultyCode,
              f.name,
              f.institutionalEmail,
              f.mobile,
              dept?.code ?? '',
              dept?.name ?? '',
              f.designation,
              f.isDepartmentHead ? 'Yes' : 'No',
              f.status,
            ];
          });
          const stamp = new Date().toISOString().slice(0, 10);
          if (format === 'xlsx') {
            downloadXlsx(`faculty_directory_${stamp}.xlsx`, 'Faculty Directory', headers, rows);
            setToast(`Downloaded ${rows.length} faculty record(s) as Excel (.xlsx).`);
          } else {
            downloadCsv(`faculty_directory_${stamp}.csv`, headers, rows);
            setToast(`Downloaded ${rows.length} faculty record(s) as CSV (.csv).`);
          }
        };

        return (
          <div className="space-y-6">
            <SectionHeader
              title="Faculty Management"
              description="Manage faculty profiles, contact details, HOD designations, and bulk onboarding."
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFacView('directory')}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${facView === 'directory'
                        ? 'bg-[#14233C] text-white border-[#14233C] shadow-xs'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                        }`}
                    >
                      Directory
                    </button>
                    <button
                      type="button"
                      onClick={() => setFacView('bulk')}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${facView === 'bulk'
                        ? 'bg-[#14233C] text-white border-[#14233C] shadow-xs'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                        }`}
                    >
                      Bulk Import (.csv / .xlsx)
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={openAddFacultyModal}
                    className="rounded-lg bg-[#0061F2] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                  >
                    + Add Faculty
                  </button>
                </div>
              }
            />

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard tag="Total" label="Faculty Members" value={state.faculty.length} accent="blue" icon={<Users className="h-5 w-5" />} onClick={() => { setFacView('directory'); setFacStatusFilter('all'); setFacPage(1); }} />
              <StatCard tag="Active" label="Active Accounts" value={activeFacultyCount} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} onClick={() => { setFacView('directory'); setFacStatusFilter('Active'); setFacPage(1); }} />
              <StatCard tag="HOD" label="Department Heads" value={hodCount} accent="amber" icon={<UserCheck className="h-5 w-5" />} onClick={() => setFacView('directory')} />
              <StatCard tag="Depts" label="Departments Covered" value={coveredDeptsCount} accent="cyan" icon={<Building className="h-5 w-5" />} onClick={() => setFacView('directory')} />
            </div>

            {facView === 'directory' && (
              <Card title="Faculty Directory" topAccent="cyan">
                <div className="mb-4 flex flex-col lg:flex-row lg:items-center gap-3">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="search"
                      value={facSearch}
                      onChange={(e) => {
                        setFacSearch(e.target.value);
                        setFacPage(1);
                      }}
                      placeholder="Search by code, name, or email..."
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3.5 pr-14 text-xs focus:border-[#0061F2] focus:outline-none"
                    />
                    {facSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setFacSearch('');
                          setFacPage(1);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto min-w-0">
                    <Select
                      aria-label="Filter by department"
                      value={facDeptFilter}
                      onChange={(e) => {
                        setFacDeptFilter(e.target.value);
                        setFacPage(1);
                      }}
                      className="h-9 w-full sm:w-auto sm:max-w-[240px] min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-xs"
                    >
                      <option value="">All Departments</option>
                      {state.departments.map((d) => (
                        <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
                      ))}
                    </Select>
                    <Select
                      aria-label="Filter by status"
                      value={facStatusFilter}
                      onChange={(e) => {
                        setFacStatusFilter(e.target.value as 'all' | 'Active' | 'Inactive');
                        setFacPage(1);
                      }}
                      className="h-9 w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-3 text-xs"
                    >
                      <option value="all">All Statuses</option>
                      <option value="Active">Active</option>
                      <option value="Inactive">Inactive</option>
                    </Select>

                    <div ref={facExportMenuRef} className="relative w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => setFacExportMenuOpen((o) => !o)}
                        aria-expanded={facExportMenuOpen}
                        aria-haspopup="menu"
                        className="inline-flex h-9 min-h-[44px] sm:min-h-0 w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                        <span className="text-[10px] text-slate-400">▾</span>
                      </button>
                      {facExportMenuOpen && (
                        <div
                          role="menu"
                          className="absolute left-0 right-0 sm:left-auto sm:right-0 z-20 mt-1.5 sm:w-52 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
                        >
                          <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Choose Format ({filteredFaculty.length} row{filteredFaculty.length === 1 ? '' : 's'})
                          </p>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => exportFacultyDirectory('csv')}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <span>CSV File</span>
                            <span className="font-mono text-[11px] text-slate-400">.csv</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => exportFacultyDirectory('xlsx')}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <span>Excel Workbook</span>
                            <span className="font-mono text-[11px] text-emerald-600">.xlsx</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {filteredFaculty.length === 0 ? (
                  <EmptyState title="No matching faculty" description="Try clearing the search/department filters or add a new faculty member." />
                ) : (
                  <>
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5">Code</th>
                          <th className="px-3 py-2.5">Name</th>
                          <th className="px-3 py-2.5">Contact</th>
                          <th className="px-3 py-2.5">Designation</th>
                          <th className="px-3 py-2.5">Dept</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {paginatedFaculty.map((f) => {
                          const dept = state.departments.find((d) => d.id === f.departmentId);
                          return (
                            <tr key={f.id}>
                              <td className="px-3 py-2.5 font-mono font-semibold whitespace-nowrap">{f.facultyCode}</td>
                              <td className="px-3 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                                {f.name}
                                {f.isDepartmentHead && (
                                  <span className="ml-1.5 rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                                    HOD
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <div className="text-slate-700">{f.institutionalEmail}</div>
                                <div className="text-[11px] font-mono text-slate-500">{f.mobile}</div>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">{f.designation}</td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <span
                                  title={dept?.name ?? ''}
                                  className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 cursor-help"
                                >
                                  {dept?.code ?? dept?.name ?? '-'}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap"><Badge>{f.status}</Badge></td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-2.5">
                                <button
                                  type="button"
                                  onClick={() => openEditFacultyModal(f)}
                                  className="font-semibold text-[#0061F2] hover:underline"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setFacActionConfirm({ type: 'resetPassword', faculty: f })}
                                  title="Reset Password"
                                  className="font-semibold text-amber-700 hover:text-amber-900 hover:underline"
                                >
                                  Reset Pwd
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setFacActionConfirm({ type: 'toggleStatus', faculty: f })}
                                  className={`font-semibold hover:underline ${f.status === 'Active' ? 'text-red-600 hover:text-red-800' : 'text-emerald-700 hover:text-emerald-900'
                                    }`}
                                >
                                  {f.status === 'Active' ? 'Deactivate' : 'Activate'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>

                    <PaginationBar
                      page={safeFacPage}
                      pageSize={facPageSize}
                      total={filteredFaculty.length}
                      itemLabel="faculty"
                      onPageChange={setFacPage}
                      onPageSizeChange={setFacPageSize}
                    />
                  </>
                )}
              </Card>
            )}

            {facView === 'bulk' && (() => {
              const evaluated = facBulkPreview ? evaluateStagedFacultyRows(facBulkPreview.rows) : null;
              const updateStagedFacCell = <K extends keyof StagedFacultyBulkRow>(rowNum: number, field: K, val: StagedFacultyBulkRow[K]) => {
                setFacBulkPreview((prev) =>
                  prev
                    ? {
                      ...prev,
                      rows: prev.rows.map((r) => (r.rowNumber === rowNum ? { ...r, [field]: val } : r)),
                    }
                    : null
                );
              };
              const deptCodeExample = state.departments[0]?.code ?? 'CSE';

              return (
                <div className="space-y-6">
                  <Card
                    title="Bulk Faculty Upload (.csv / .xlsx) & Review Staging"
                    subtitle="Upload a CSV or Excel (.xlsx) file or paste CSV rows, review/edit any cells inline, and confirm to provision faculty accounts in PostgreSQL."
                    topAccent="blue"
                  >
                    <div className="space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 p-3">
                        <div className="space-y-1 text-slate-600">
                          <p>
                            Columns: <strong>Name, Institutional Email, Mobile, Department Code ({state.departments.map((d) => d.code).join(' / ') || deptCodeExample}), Designation, Faculty Code (optional), HOD (true/false)</strong>
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Example row: <code className="font-mono text-slate-700">Dr. Meera Kulkarni,meera.k@ashoka.edu,+91 98201 44510,{deptCodeExample},Associate Professor,,true</code>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            downloadCsv(
                              'faculty_import_template.csv',
                              ['Name', 'Institutional Email', 'Mobile', 'Department Code', 'Designation', 'Faculty Code', 'HOD'],
                              []
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Download className="h-3.5 w-3.5" /> Download CSV Template
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[#0061F2] bg-blue-50/60 px-4 py-2.5 text-xs font-semibold text-[#0061F2] hover:bg-blue-50">
                          Upload Faculty CSV / XLSX File
                          <input type="file" accept=".csv,.xlsx" onChange={handleUploadBulkFacultyFile} className="hidden" />
                        </label>
                        <span className="text-xs text-slate-500">or paste CSV rows directly below and preview before saving</span>
                      </div>

                      <textarea
                        rows={4}
                        value={facCsvText}
                        onChange={(e) => setFacCsvText(e.target.value)}
                        placeholder={`Name,Institutional Email,Mobile,Department Code,Designation,Faculty Code,HOD\nDr. Meera Kulkarni,meera.k@ashoka.edu,+91 98201 44510,${deptCodeExample},Associate Professor,,true`}
                        className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
                      />

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handlePreviewBulkFacultyCsv}
                          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold hover:bg-slate-50"
                        >
                          Preview &amp; Validate Rows
                        </button>
                        {facBulkPreview && evaluated && evaluated.validRows.length > 0 && (
                          <button
                            type="button"
                            disabled={facSubmitting}
                            onClick={handleConfirmBulkFacultyImport}
                            className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {facSubmitting ? 'Importing...' : `Import ${evaluated.validRows.length} Valid Faculty`}
                          </button>
                        )}
                        {facBulkPreview && (
                          <button
                            type="button"
                            onClick={() => setFacBulkPreview(null)}
                            className="rounded-lg border border-slate-300 px-3 py-2 font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            Clear Preview
                          </button>
                        )}
                        {facBulkPreview && evaluated && evaluated.errors.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadCsv(
                                'faculty_failed_rows.csv',
                                ['Row', 'Field', 'Error', 'Name', 'Email'],
                                evaluated.errors.map((er) => [er.rowNumber, er.field, er.message, er.name ?? '', er.email ?? ''])
                              )
                            }
                            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 font-semibold text-red-700 hover:bg-red-100"
                          >
                            Download Failed Rows CSV ({evaluated.errors.length})
                          </button>
                        )}
                      </div>

                      {facBulkUploadError && (
                        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{facBulkUploadError}</span>
                        </div>
                      )}

                      {facBulkServerErrors.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                          <p className="font-semibold">Server rejected {facBulkServerErrors.length} row(s):</p>
                          <ul className="list-disc pl-5 space-y-0.5">
                            {facBulkServerErrors.map((er, idx) => (
                              <li key={`${er.rowNumber}-${idx}`}>
                                Row {er.rowNumber} ({er.email || 'no email'}): {er.message}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {facBulkPreview && evaluated && (
                        <div className="rounded-lg border border-slate-200 p-3 space-y-2.5 bg-slate-50">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-slate-800">
                              Staged Faculty Review Table - {facBulkPreview.fileName} (Edit any cell directly before import)
                            </p>
                            <div className="flex gap-2">
                              <Badge tone="green">Valid: {evaluated.validRows.length}</Badge>
                              {evaluated.errors.length > 0 && <Badge tone="red">Invalid Rows: {new Set(evaluated.errors.map((e) => e.rowNumber)).size}</Badge>}
                            </div>
                          </div>
                          {evaluated.errors.length > 0 && (
                            <div className="rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-[11px] text-red-700">
                              {evaluated.validRows.length > 0
                                ? `Only the ${evaluated.validRows.length} valid row(s) will be imported unless you fix or drop the highlighted invalid row(s) below.`
                                : 'All rows currently have validation errors. Fix highlighted cells or drop invalid rows to proceed.'}
                            </div>
                          )}
                          <TableWrap>
                            <thead className="bg-white text-[11px] uppercase text-slate-500">
                              <tr>
                                <th className="px-2.5 py-2">Row</th>
                                <th className="px-2.5 py-2">Name</th>
                                <th className="px-2.5 py-2">Email</th>
                                <th className="px-2.5 py-2">Mobile</th>
                                <th className="px-2.5 py-2">Dept Code</th>
                                <th className="px-2.5 py-2">Designation</th>
                                <th className="px-2.5 py-2">Code (Opt)</th>
                                <th className="px-2.5 py-2">HOD</th>
                                <th className="px-2.5 py-2">Validation Status</th>
                                <th className="px-2.5 py-2">Remove</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 bg-white text-xs">
                              {facBulkPreview.rows.map((r) => {
                                const st = evaluated.rowStatus.get(r.rowNumber);
                                const ce = st?.cellErrors ?? {};
                                const cellCls = (err?: string, w = 'w-36') =>
                                  `${w} rounded border px-2 py-1 text-xs ${err ? 'border-red-400 bg-red-50/50 text-red-900' : 'border-slate-200'
                                  }`;
                                return (
                                  <tr key={r.rowNumber} className={st?.valid ? '' : 'bg-red-50/30'}>
                                    <td className="px-2.5 py-1.5 font-mono text-slate-500">{r.rowNumber}</td>
                                    <td className="px-2 py-1"><input title={ce.name} value={r.name} onChange={(e) => updateStagedFacCell(r.rowNumber, 'name', e.target.value)} className={cellCls(ce.name, 'w-36')} /></td>
                                    <td className="px-2 py-1"><input title={ce.email} value={r.email} onChange={(e) => updateStagedFacCell(r.rowNumber, 'email', e.target.value)} className={cellCls(ce.email, 'w-44')} /></td>
                                    <td className="px-2 py-1"><input title={ce.mobile} value={r.mobile} onChange={(e) => updateStagedFacCell(r.rowNumber, 'mobile', e.target.value)} className={cellCls(ce.mobile, 'w-32')} /></td>
                                    <td className="px-2 py-1"><input title={ce.departmentCode} value={r.departmentCode} onChange={(e) => updateStagedFacCell(r.rowNumber, 'departmentCode', e.target.value)} className={cellCls(ce.departmentCode, 'w-20 uppercase')} /></td>
                                    <td className="px-2 py-1">
                                      <Select
                                        title={ce.designation}
                                        value={ALLOWED_FACULTY_DESIGNATIONS.find((d) => d.toLowerCase() === r.designation.trim().toLowerCase()) ?? r.designation}
                                        onChange={(e) => updateStagedFacCell(r.rowNumber, 'designation', e.target.value)}
                                        className={cellCls(ce.designation, 'w-40 bg-white')}
                                      >
                                        {!ALLOWED_FACULTY_DESIGNATIONS.some((d) => d.toLowerCase() === r.designation.trim().toLowerCase()) && (
                                          <option value={r.designation}>{r.designation || 'Select designation...'}</option>
                                        )}
                                        {ALLOWED_FACULTY_DESIGNATIONS.map((d) => (
                                          <option key={d} value={d}>{d}</option>
                                        ))}
                                      </Select>
                                    </td>
                                    <td className="px-2 py-1"><input title={ce.facultyCode} value={r.facultyCode} onChange={(e) => updateStagedFacCell(r.rowNumber, 'facultyCode', e.target.value)} placeholder="Auto" className={cellCls(ce.facultyCode, 'w-24')} /></td>
                                    <td className="px-2 py-1 text-center">
                                      <input
                                        type="checkbox"
                                        title={ce.hod}
                                        checked={r.isDepartmentHead}
                                        onChange={(e) => {
                                          const checked = e.target.checked;
                                          setFacBulkPreview((prev) =>
                                            prev
                                              ? {
                                                ...prev,
                                                rows: prev.rows.map((row) =>
                                                  row.rowNumber === r.rowNumber
                                                    ? { ...row, isDepartmentHead: checked, hodRaw: checked ? 'true' : 'false' }
                                                    : row
                                                ),
                                              }
                                              : null
                                          );
                                        }}
                                        aria-label={`HOD row ${r.rowNumber}`}
                                        className="h-4 w-4 rounded accent-[#0061F2]"
                                      />
                                    </td>
                                    <td className="px-2.5 py-1.5 max-w-xs">
                                      {st?.valid ? (
                                        <Badge tone="green">Ready</Badge>
                                      ) : (
                                        <div className="space-y-0.5 text-[11px] font-medium text-red-700">
                                          {Object.values(ce).map((msg, idx) => (
                                            <p key={idx}>• {msg}</p>
                                          ))}
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-2.5 py-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setFacBulkPreview((prev) =>
                                            prev ? { ...prev, rows: prev.rows.filter((row) => row.rowNumber !== r.rowNumber) } : null
                                          )
                                        }
                                        className="text-[11px] font-semibold text-red-600 hover:underline"
                                      >
                                        Drop
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </TableWrap>
                        </div>
                      )}
                    </div>
                  </Card>
                </div>
              );
            })()}

            <Modal
              open={facModalOpen}
              onClose={() => setFacModalOpen(false)}
              title={editingFacultyId ? 'Edit Faculty Member' : 'Add Faculty Member'}
              maxWidth="max-w-2xl"
            >
              <form
                noValidate
                onSubmit={async (e) => {
                  e.preventDefault();
                  const selectedDept = state.departments.find((d) => d.id === newFacDeptId && d.status === 'Active');
                  const check = runFacultyFieldCheck({ departmentId: selectedDept?.id ?? '' });
                  if (!check.valid) {
                    setFacFieldErrors({
                      ...check.errors,
                      form: 'Please fix the highlighted validation errors before submitting.',
                    });
                    return;
                  }
                  const email = newFacEmail.trim().toLowerCase();
                  const customPassword = newFacPassword.trim();
                  if (!editingFacultyId && customPassword && customPassword.length < 6) {
                    setFacFieldErrors({ form: 'Initial password must be at least 6 characters.' });
                    return;
                  }
                  setFacFieldErrors({});
                  setFacSubmitting(true);
                  try {
                    if (editingFacultyId) {
                      const updated = (await updateFacultyAdminApi(editingFacultyId, {
                        ...(check.normalizedCode ? { facultyCode: check.normalizedCode } : {}),
                        name: newFacName.trim(),
                        institutionalEmail: email,
                        mobile: newFacMobile.trim(),
                        departmentId: selectedDept!.id,
                        designation: check.canonicalDesignation ?? newFacDesig.trim(),
                        isDepartmentHead: newFacHod,
                      })) as { facultyCode?: string; name?: string };
                      setFacModalOpen(false);
                      await reloadAdminData();
                      setToast(`Updated faculty ${updated.facultyCode ?? ''} (${updated.name ?? newFacName.trim()}).`);
                    } else {
                      const created = (await createFacultyAdminApi({
                        ...(check.normalizedCode ? { facultyCode: check.normalizedCode } : {}),
                        name: newFacName.trim(),
                        institutionalEmail: email,
                        mobile: newFacMobile.trim(),
                        departmentId: selectedDept!.id,
                        designation: check.canonicalDesignation ?? newFacDesig.trim(),
                        isDepartmentHead: newFacHod,
                        ...(customPassword ? { password: customPassword } : {}),
                      })) as { facultyCode?: string };
                      setFacModalOpen(false);
                      await reloadAdminData();
                      setToast(
                        `Added faculty ${created.facultyCode ?? ''} (${selectedDept!.name}) & created login (${email} / Initial password: ${customPassword || DEFAULT_INITIAL_PASSWORD}).`
                      );
                    }
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : 'Failed to save faculty.';
                    const lower = msg.toLowerCase();
                    setFacFieldErrors({
                      form: msg,
                      ...(lower.includes('email') ? { institutionalEmail: msg } : {}),
                      ...(lower.includes('code') ? { facultyCode: msg } : {}),
                      ...(lower.includes('mobile') ? { mobile: msg } : {}),
                      ...(lower.includes('department') ? { departmentId: msg } : {}),
                      ...(lower.includes('designation') ? { designation: msg } : {}),
                      ...(lower.includes('name') ? { name: msg } : {}),
                    });
                  } finally {
                    setFacSubmitting(false);
                  }
                }}
                className="space-y-4"
              >
                {facFieldErrors.form && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{facFieldErrors.form}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label htmlFor="fac-name" className="block text-xs font-semibold text-slate-700">
                      Faculty Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="fac-name"
                      value={newFacName}
                      onChange={(e) => {
                        setNewFacName(e.target.value);
                        clearFacultyFieldError('name');
                      }}
                      onBlur={() => {
                        const c = runFacultyFieldCheck();
                        if (c.errors.name) setFacFieldErrors((p) => ({ ...p, name: c.errors.name }));
                      }}
                      placeholder="e.g., Dr. Meera Kulkarni"
                      aria-invalid={Boolean(facFieldErrors.name)}
                      className={`w-full rounded-lg border px-3 py-2 text-xs ${facFieldErrors.name ? 'border-red-400 bg-red-50/40 focus:outline-none' : 'border-slate-300'
                        }`}
                    />
                    {facFieldErrors.name && (
                      <p className="text-[11px] font-medium text-red-600">{facFieldErrors.name}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="fac-email" className="block text-xs font-semibold text-slate-700">
                      Institutional Email <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="fac-email"
                      name="new-faculty-email"
                      type="email"
                      autoComplete="off"
                      value={newFacEmail}
                      onChange={(e) => {
                        setNewFacEmail(e.target.value);
                        clearFacultyFieldError('institutionalEmail');
                      }}
                      onBlur={() => {
                        const c = runFacultyFieldCheck();
                        if (c.errors.institutionalEmail) {
                          setFacFieldErrors((p) => ({ ...p, institutionalEmail: c.errors.institutionalEmail }));
                        }
                      }}
                      placeholder="e.g., meera.k@ashoka.edu"
                      aria-invalid={Boolean(facFieldErrors.institutionalEmail)}
                      className={`w-full rounded-lg border px-3 py-2 text-xs ${facFieldErrors.institutionalEmail ? 'border-red-400 bg-red-50/40 focus:outline-none' : 'border-slate-300'
                        }`}
                    />
                    {facFieldErrors.institutionalEmail && (
                      <p className="text-[11px] font-medium text-red-600">{facFieldErrors.institutionalEmail}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="fac-mobile" className="block text-xs font-semibold text-slate-700">
                      Mobile Number <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="fac-mobile"
                      type="tel"
                      value={newFacMobile}
                      onChange={(e) => {
                        setNewFacMobile(e.target.value);
                        clearFacultyFieldError('mobile');
                      }}
                      onBlur={() => {
                        const c = runFacultyFieldCheck();
                        if (c.errors.mobile) setFacFieldErrors((p) => ({ ...p, mobile: c.errors.mobile }));
                      }}
                      placeholder="e.g., +91 98201 44510"
                      aria-invalid={Boolean(facFieldErrors.mobile)}
                      className={`w-full rounded-lg border px-3 py-2 text-xs ${facFieldErrors.mobile ? 'border-red-400 bg-red-50/40 focus:outline-none' : 'border-slate-300'
                        }`}
                    />
                    {facFieldErrors.mobile && (
                      <p className="text-[11px] font-medium text-red-600">{facFieldErrors.mobile}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="fac-code" className="block text-xs font-semibold text-slate-700">
                      Faculty Code <span className="font-normal text-slate-400">(Optional)</span>
                    </label>
                    <input
                      id="fac-code"
                      value={newFacCode}
                      onChange={(e) => {
                        setNewFacCode(e.target.value);
                        clearFacultyFieldError('facultyCode');
                      }}
                      onBlur={() => {
                        const c = runFacultyFieldCheck();
                        if (c.errors.facultyCode) setFacFieldErrors((p) => ({ ...p, facultyCode: c.errors.facultyCode }));
                      }}
                      placeholder="Auto-generated if blank (e.g., FAC-004)"
                      aria-invalid={Boolean(facFieldErrors.facultyCode)}
                      className={`w-full rounded-lg border px-3 py-2 text-xs uppercase ${facFieldErrors.facultyCode ? 'border-red-400 bg-red-50/40 focus:outline-none' : 'border-slate-300'
                        }`}
                    />
                    {facFieldErrors.facultyCode && (
                      <p className="text-[11px] font-medium text-red-600">{facFieldErrors.facultyCode}</p>
                    )}
                  </div>

                  {!editingFacultyId && (
                    <div className="space-y-1">
                      <label htmlFor="fac-password" className="block text-xs font-semibold text-slate-700">
                        Initial Password <span className="font-normal text-slate-400">(Optional)</span>
                      </label>
                      <input
                        id="fac-password"
                        name="new-faculty-password"
                        type="password"
                        autoComplete="new-password"
                        minLength={6}
                        value={newFacPassword}
                        onChange={(e) => setNewFacPassword(e.target.value)}
                        placeholder={`Defaults to ${DEFAULT_INITIAL_PASSWORD}`}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <label htmlFor="fac-dept" className="block text-xs font-semibold text-slate-700">
                      Department <span className="text-red-500">*</span>
                    </label>
                    <Select
                      id="fac-dept"
                      value={newFacDeptId}
                      onChange={(e) => {
                        setNewFacDeptId(e.target.value);
                        clearFacultyFieldError('departmentId');
                      }}
                      onBlur={() => {
                        const c = runFacultyFieldCheck();
                        if (c.errors.departmentId) setFacFieldErrors((p) => ({ ...p, departmentId: c.errors.departmentId }));
                      }}
                      aria-invalid={Boolean(facFieldErrors.departmentId)}
                      className={`w-full rounded-lg border bg-white px-3 py-2 text-xs ${facFieldErrors.departmentId
                        ? 'border-red-400 bg-red-50/40'
                        : !newFacDeptId
                          ? 'border-slate-300 text-slate-400'
                          : 'border-slate-300 text-slate-900'
                        }`}
                    >
                      <option value="">Select department...</option>
                      {state.departments
                        .filter((d) => d.status === 'Active')
                        .map((d) => (
                          <option key={d.id} value={d.id} className="text-slate-900">
                            {d.code} - {d.name}
                          </option>
                        ))}
                    </Select>
                    {facFieldErrors.departmentId && (
                      <p className="text-[11px] font-medium text-red-600">{facFieldErrors.departmentId}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="fac-desig" className="block text-xs font-semibold text-slate-700">
                      Designation <span className="text-red-500">*</span>
                    </label>
                    <Select
                      id="fac-desig"
                      value={newFacDesig}
                      onChange={(e) => {
                        setNewFacDesig(e.target.value);
                        clearFacultyFieldError('designation');
                      }}
                      onBlur={() => {
                        const c = runFacultyFieldCheck();
                        if (c.errors.designation) setFacFieldErrors((p) => ({ ...p, designation: c.errors.designation }));
                      }}
                      aria-invalid={Boolean(facFieldErrors.designation)}
                      className={`w-full rounded-lg border bg-white px-3 py-2 text-xs ${facFieldErrors.designation
                        ? 'border-red-400 bg-red-50/40'
                        : !newFacDesig
                          ? 'border-slate-300 text-slate-400'
                          : 'border-slate-300 text-slate-900'
                        }`}
                    >
                      <option value="">Select designation...</option>
                      {ALLOWED_FACULTY_DESIGNATIONS.map((d) => (
                        <option key={d} value={d} className="text-slate-900">{d}</option>
                      ))}
                    </Select>
                    {facFieldErrors.designation && (
                      <p className="text-[11px] font-medium text-red-600">{facFieldErrors.designation}</p>
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={newFacHod}
                      onChange={(e) => setNewFacHod(e.target.checked)}
                      className="h-4 w-4 rounded accent-[#0061F2]"
                    />
                    <span>Assign as Department Head (HOD)</span>
                  </label>
                  <span className="text-[11px] text-slate-500">Grants HOD marks verification permissions</span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
                  {!editingFacultyId && (
                    <span className="text-[11px] text-slate-500">
                      Initial password: <code className="font-mono">{DEFAULT_INITIAL_PASSWORD}</code> (forced reset on login)
                    </span>
                  )}
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => setFacModalOpen(false)}
                      className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={facSubmitting}
                      className="rounded-lg bg-[#0061F2] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                    >
                      {facSubmitting ? 'Saving...' : editingFacultyId ? 'Save Changes' : 'Create Faculty'}
                    </button>
                  </div>
                </div>
              </form>
            </Modal>

            <Modal
              open={Boolean(facActionConfirm)}
              onClose={() => !facSubmitting && setFacActionConfirm(null)}
              title={
                facActionConfirm?.type === 'resetPassword'
                  ? 'Reset Faculty Password'
                  : facActionConfirm?.faculty.status === 'Active'
                    ? 'Confirm Faculty Deactivation'
                    : 'Confirm Faculty Activation'
              }
              maxWidth="max-w-md"
            >
              {facActionConfirm && (() => {
                const target = facActionConfirm.faculty;
                const isReset = facActionConfirm.type === 'resetPassword';
                const nextStatus = target.status === 'Active' ? 'Inactive' : 'Active';
                const isDeactivating = !isReset && nextStatus === 'Inactive';

                return (
                  <div className="space-y-4 text-xs">
                    <div
                      className={`rounded-lg border p-3.5 ${isDeactivating
                        ? 'border-red-200 bg-red-50 text-red-800'
                        : isReset
                          ? 'border-amber-200 bg-amber-50 text-amber-900'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        }`}
                    >
                      {isReset ? (
                        <p>
                          Reset password for <strong>{target.name}</strong> (<span className="font-mono">{target.facultyCode}</span>)?
                          This sets their password back to <code className="font-mono font-semibold">{DEFAULT_INITIAL_PASSWORD}</code>, revokes active sessions, and forces a password change on next login.
                        </p>
                      ) : isDeactivating ? (
                        <p>
                          Deactivate <strong>{target.name}</strong> (<span className="font-mono">{target.facultyCode}</span>)?
                          Their login account will be disabled and active sessions revoked until reactivated.
                        </p>
                      ) : (
                        <p>
                          Activate <strong>{target.name}</strong> (<span className="font-mono">{target.facultyCode}</span>)?
                          They will regain portal login access.
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                      <button
                        type="button"
                        disabled={facSubmitting}
                        onClick={() => setFacActionConfirm(null)}
                        className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={facSubmitting}
                        onClick={async () => {
                          setFacSubmitting(true);
                          try {
                            if (isReset) {
                              const res = await resetFacultyPasswordAdminApi(target.id);
                              setFacActionConfirm(null);
                              setToast(
                                `Password reset for ${res.facultyCode} (${res.email}) to ${DEFAULT_INITIAL_PASSWORD}.`
                              );
                            } else {
                              await updateFacultyAdminApi(target.id, { status: nextStatus });
                              setFacActionConfirm(null);
                              await reloadAdminData();
                              setToast(`${target.name} marked ${nextStatus}.`);
                            }
                          } catch (err) {
                            setToast(err instanceof Error ? err.message : 'Action failed.');
                          } finally {
                            setFacSubmitting(false);
                          }
                        }}
                        className={`rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-50 ${isDeactivating
                          ? 'bg-red-600 hover:bg-red-700'
                          : isReset
                            ? 'bg-amber-600 hover:bg-amber-700'
                            : 'bg-emerald-600 hover:bg-emerald-700'
                          }`}
                      >
                        {facSubmitting
                          ? 'Processing...'
                          : isReset
                            ? 'Confirm Reset'
                            : isDeactivating
                              ? 'Deactivate Faculty'
                              : 'Activate Faculty'}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </Modal>
          </div>
        );
      })()}

      {/* ACADEMIC CONFIGURATION (INCLUDES DEPARTMENTS, PROGRAMS/SECTIONS, SUBJECTS/SEM 5-8 & EXAM ROOMS) */}
      <KeepAliveTab active={tab === 'academic' || tab === 'departments'}>
        <AcademicConfigPanel
          state={state}
          subTab={tab === 'departments' ? 'departments' : acadSubTab}
          onSubTabChange={(next) => {
            setAcadSubTab(next);
            if (tab === 'departments') setTab('academic');
          }}
          reloadAdminData={reloadAdminData}
          setToast={setToast}
          pendingElectiveReqsCount={pendingElectiveReqs.length}
          onOpenRequestQueue={() => setTab('requests')}
          onViewDepartmentFaculty={(deptId) => {
            setFacDeptFilter(deptId);
            setFacView('directory');
            setFacPage(1);
            setTab('faculty');
          }}
          onViewDepartmentStudents={(deptId, branchId) => {
            setStuDeptFilter(deptId);
            setStuBranchFilter(branchId ?? '');
            setStuView('directory');
            setStuDirPage(1);
            setTab('students');
          }}
        />
      </KeepAliveTab>

      {/* CLASS TIMETABLES */}
      {tab === 'timetables' && <TimetableManagementWorkspace />}
      {tab === 'legacy-timetables' && (() => {
        const versions = state.classTimetableVersions ?? [];
        const allEntries = state.classTimetableEntries ?? [];
        const periods = state.timetablePeriods ?? [];
        const classPeriods = periods.filter((p) => p.periodType === 'CLASS');
        const activeVer = versions.find((v) => v.id === ttVersionId) ?? versions[0];
        const verEntries = activeVer ? allEntries.filter((e) => e.versionId === activeVer.id) : [];
        const otherPublishedIds = new Set(
          versions
            .filter(
              (v) =>
                v.id !== activeVer?.id &&
                v.status === 'Published' &&
                (!activeVer || v.batchId !== activeVer.batchId)
            )
            .map((v) => v.id)
        );
        const otherPublishedEntries = allEntries.filter((e) => otherPublishedIds.has(e.versionId));
        const verEntryIdSet = new Set(verEntries.map((e) => e.id));
        const activeConflicts = detectClassTimetableConflicts([...verEntries, ...otherPublishedEntries]).filter(
          (c) => verEntryIdSet.has(c.entryAId) || (c.entryBId ? verEntryIdSet.has(c.entryBId) : false)
        );
        const days: ClassTimetableEntry['dayOfWeek'][] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const activeAllocations = state.facultyAllocations.filter((a) => a.status === 'Active');
        const slotBatchId = activeVer?.batchId ?? ttBatchId;
        const allocatedFacultyForSubject = (subjectId: string): string =>
          activeAllocations.find((a) => a.subjectId === subjectId && a.batchId === slotBatchId)?.facultyId ??
          activeAllocations.find((a) => a.subjectId === subjectId)?.facultyId ??
          '';
        const slotFacultyId = allocatedFacultyForSubject(ttSubId) || ttFacId;

        const handleCreateVersion = async (method: 'MANUAL' | 'AUTO_GENERATED') => {
          const batch = state.batches.find((b) => b.id === ttBatchId) ?? state.batches[0];
          const branch = state.branches.find((b) => b.id === batch?.branchId) ?? state.branches[0];
          const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
          if (!batch || !branch || !ay) {
            setToast('Configure Academic Year, Branch, and Batch first.');
            return;
          }
          if (ttEffectiveFrom && ttEffectiveTo && ttEffectiveTo < ttEffectiveFrom) {
            setToast('Timetable "Effective To" date cannot be earlier than "Effective From".');
            return;
          }
          if (actionBusy) return;
          setActionBusy(true);
          try {
            const ver = await createClassTimetableVersionApi({
              academicYearId: ay.id,
              courseId: branch.courseId,
              branchId: branch.id,
              semesterId: batch.semesterId,
              batchId: batch.id,
              effectiveFrom: ttEffectiveFrom || '2026-07-01',
              effectiveTo: ttEffectiveTo || '2026-12-20',
              creationMethod: method,
            });
            if (method === 'AUTO_GENERATED') {
              await autoGenerateClassTimetableApi(ver.id);
            }
            setTtVersionId(ver.id);
            await reloadAdminData();
            setToast(
              method === 'AUTO_GENERATED'
                ? `Auto-generated Draft timetable for ${batch.name}. Review before publishing.`
                : `Created Manual Draft timetable for ${batch.name}.`
            );
          } catch (err) {
            setToast(err instanceof Error ? err.message : 'Failed to create timetable draft.');
          } finally {
            setActionBusy(false);
          }
        };

        const handleVersionTransition = async (nextStatus: 'Under Review' | 'Approved' | 'Published') => {
          if (!activeVer || actionBusy) return;
          if (nextStatus === 'Published' && activeConflicts.length > 0) {
            setToast(`Cannot publish: ${activeConflicts.length} timetable conflict(s) must be resolved first.`);
            return;
          }
          setActionBusy(true);
          try {
            await validateClassTimetableVersionApi(activeVer.id);
            if (nextStatus === 'Under Review') {
              await submitClassTimetableApi(activeVer.id);
            } else if (nextStatus === 'Approved') {
              await approveClassTimetableApi(activeVer.id);
            } else {
              await publishClassTimetableVersionApi(activeVer.id);
            }
            await reloadAdminData();
            setToast(`Timetable v${activeVer.versionNumber} marked as ${nextStatus}.`);
          } catch (err) {
            setToast(err instanceof Error ? err.message : 'Failed to update timetable version status.');
          } finally {
            setActionBusy(false);
          }
        };

        const handleAddManualSlot = async (e: React.FormEvent) => {
          e.preventDefault();
          if (!activeVer || actionBusy) return;
          if (activeVer.status === 'Published') {
            setToast('Published timetables are locked. Create a new Draft version to make structural edits.');
            return;
          }
          const sortedPeriods = [...ttPeriods].sort((a, b) => a - b);
          if (sortedPeriods.length === 0) {
            setToast('Select at least one class period.');
            return;
          }
          const firstP = periods.find((p) => p.periodNumber === sortedPeriods[0]);
          const lastP = periods.find((p) => p.periodNumber === sortedPeriods[sortedPeriods.length - 1]);
          setActionBusy(true);
          try {
            await addClassTimetableEntryApi(activeVer.id, {
              subjectId: ttSubId,
              facultyId: slotFacultyId,
              batchId: activeVer.batchId,
              roomLabel: ttRoom.trim() || 'A-204',
              dayOfWeek: ttDay,
              classType: ttClassType,
              periodNumbers: sortedPeriods,
              startTime: firstP?.startTime ?? '09:00',
              endTime: lastP?.endTime ?? '10:00',
            });
            await reloadAdminData();
            setToast(`Added ${ttClassType} class on ${ttDay} (P${sortedPeriods.join(', P')}).`);
          } catch (err) {
            setToast(err instanceof Error ? err.message : 'Failed to add timetable slot.');
          } finally {
            setActionBusy(false);
          }
        };

        const handleReviewChangeRequest = async (reqId: string, decision: 'Approved' | 'Rejected') => {
          if (actionBusy) return;
          setActionBusy(true);
          try {
            if (decision === 'Approved') {
              await approveTimetableChangeRequestApi(reqId);
            } else {
              await rejectTimetableChangeRequestApi(reqId);
            }
            await reloadAdminData();
            setToast(`Timetable change request ${decision.toLowerCase()}.`);
          } catch (err) {
            setToast(err instanceof Error ? err.message : 'Failed to review timetable change request.');
          } finally {
            setActionBusy(false);
          }
        };

        return (
          <div className="space-y-6">
            <Card className="p-5">
              <SectionHeader
                title="Class Timetable Creation & Approval Studio"
                description="Create manual weekly grids or auto-generated drafts, verify zero clashes, and publish to Faculty & Student dashboards."
              />
              <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-3 min-w-0 max-w-full w-full sm:w-auto">
                  <div className="min-w-0 max-w-full w-full sm:w-auto">
                    <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">Active Version</label>
                    <Select
                      value={activeVer?.id ?? ''}
                      onChange={(e) => setTtVersionId(e.target.value)}
                      className="w-full sm:w-auto max-w-full min-w-0 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
                    >
                      {versions.length === 0 ? (
                        <option value="">No timetable versions yet — create a Draft →</option>
                      ) : (
                        versions.map((v) => {
                          const bName = state.batches.find((b) => b.id === v.batchId)?.name ?? v.batchId;
                          return (
                            <option key={v.id} value={v.id}>
                              {bName} - v{v.versionNumber} ({v.creationMethod}) [{v.status}]
                            </option>
                          );
                        })
                      )}
                    </Select>
                  </div>
                  {activeVer && (
                    <div className="flex flex-wrap items-center gap-2 pt-4">
                      <Badge tone={activeVer.status === 'Published' ? 'green' : activeVer.status === 'Approved' ? 'blue' : activeVer.status === 'Under Review' ? 'amber' : 'slate'}>
                        {activeVer.status}
                      </Badge>
                      {activeVer.status === 'Draft' && (
                        <button type="button" onClick={() => handleVersionTransition('Under Review')} className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700">
                          Submit for Review
                        </button>
                      )}
                      {activeVer.status === 'Under Review' && (
                        <button type="button" onClick={() => handleVersionTransition('Approved')} className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]">
                          Approve Schedule
                        </button>
                      )}
                      {activeVer.status === 'Approved' && (
                        <button type="button" onClick={() => handleVersionTransition('Published')} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                          Publish Timetable
                        </button>
                      )}
                      {(activeVer.status === 'Under Review' || activeVer.status === 'Approved') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await rejectClassTimetableVersionApi(activeVer.id);
                              await reloadAdminData();
                              setToast(`Returned timetable v${activeVer.versionNumber} to Draft.`);
                            } catch (err) {
                              setToast(err instanceof Error ? err.message : 'Failed to return timetable to draft.');
                            }
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Return to Draft
                        </button>
                      )}
                      {activeVer.status !== 'Published' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteClassTimetableVersionApi(activeVer.id);
                              setTtVersionId('');
                              await reloadAdminData();
                              setToast(`Deleted timetable draft v${activeVer.versionNumber}.`);
                            } catch (err) {
                              setToast(err instanceof Error ? err.message : 'Failed to delete timetable version.');
                            }
                          }}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Delete Draft
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="tt-effective-from" className="block text-[11px] font-semibold uppercase text-slate-500">Effective From</label>
                    <input id="tt-effective-from" name="ttEffectiveFrom" type="date" value={ttEffectiveFrom} onChange={(e) => setTtEffectiveFrom(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="tt-effective-to" className="block text-[11px] font-semibold uppercase text-slate-500">Effective To</label>
                    <input id="tt-effective-to" name="ttEffectiveTo" type="date" value={ttEffectiveTo} onChange={(e) => setTtEffectiveTo(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="tt-batch" className="block text-[11px] font-semibold uppercase text-slate-500">Section / Batch</label>
                    <Select id="tt-batch" value={ttBatchId} onChange={(e) => setTtBatchId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
                      {state.batches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </Select>
                  </div>
                  <button type="button" onClick={() => handleCreateVersion('MANUAL')} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    + Manual Draft
                  </button>
                  <button type="button" onClick={() => handleCreateVersion('AUTO_GENERATED')} className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]">
                    Auto-Generate Draft
                  </button>
                </div>
              </div>

              <div className={`mt-4 rounded-xl border p-3 text-xs ${activeConflicts.length > 0 ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                {activeConflicts.length === 0 ? (
                  <p className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-4 w-4" /> Zero faculty, room, batch, or consecutive-lab conflicts in this timetable version.
                  </p>
                ) : (
                  <div className="space-y-1">
                    <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" /> {activeConflicts.length} Hard Conflict(s) Detected:</p>
                    {activeConflicts.map((c, i) => (
                      <p key={i}>• [{c.type}] {c.description}</p>
                    ))}
                  </div>
                )}
              </div>

              {activeVer && (
                <form onSubmit={handleAddManualSlot} className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                      <label htmlFor="tt-slot-day" className="block font-semibold text-slate-600 mb-1">Day</label>
                      <Select id="tt-slot-day" value={ttDay} onChange={(e) => setTtDay(e.target.value as ClassTimetableEntry['dayOfWeek'])} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                        {days.map((d) => <option key={d} value={d}>{d}</option>)}
                      </Select>
                    </div>
                    <div>
                      <label htmlFor="tt-slot-subject" className="block font-semibold text-slate-600 mb-1">Subject</label>
                      <Select
                        id="tt-slot-subject"
                        value={ttSubId}
                        onChange={(e) => {
                          const nextSubId = e.target.value;
                          setTtSubId(nextSubId);
                          const match = allocatedFacultyForSubject(nextSubId);
                          if (match) setTtFacId(match);
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                      >
                        {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}
                      </Select>
                    </div>
                    <div>
                      <label htmlFor="tt-slot-faculty" className="block font-semibold text-slate-600 mb-1">Faculty</label>
                      <Select id="tt-slot-faculty" value={slotFacultyId} onChange={(e) => setTtFacId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                        {state.faculty.filter((f) => f.status === 'Active').map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </Select>
                    </div>
                    <div>
                      <label htmlFor="tt-slot-room" className="block font-semibold text-slate-600 mb-1">Room / Lab</label>
                      <input id="tt-slot-room" name="ttRoom" value={ttRoom} onChange={(e) => setTtRoom(e.target.value)} placeholder="A-204 / CSE-Lab-1" className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2" />
                    </div>
                    <div>
                      <label htmlFor="tt-slot-type" className="block font-semibold text-slate-600 mb-1">Class Type</label>
                      <Select id="tt-slot-type" value={ttClassType} onChange={(e) => setTtClassType(e.target.value as ClassTimetableEntry['classType'])} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                        <option value="THEORY">Theory</option>
                        <option value="LAB">Lab (Consecutive)</option>
                        <option value="PRACTICAL">Practical (Consecutive)</option>
                        <option value="TUTORIAL">Tutorial</option>
                      </Select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-600">Select Period(s):</span>
                      {classPeriods.map((p) => {
                        const active = ttPeriods.includes(p.periodNumber);
                        const timeLabel = `${p.startTime}-${p.endTime}`;
                        const pillLabel = p.name.includes(p.startTime) ? p.name : `${p.name} (${timeLabel})`;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              setTtPeriods((prev) =>
                                prev.includes(p.periodNumber) ? prev.filter((x) => x !== p.periodNumber) : [...prev, p.periodNumber]
                              )
                            }
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${active ? 'border-[#0061F2] bg-[#0061F2] text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            {pillLabel}
                          </button>
                        );
                      })}
                    </div>
                    <button type="submit" disabled={activeVer.status === 'Published'} className="shrink-0 whitespace-nowrap rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                      + Add Slot
                    </button>
                  </div>
                </form>
              )}

              <div className="mt-5">
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Day</th>
                      <th className="px-4 py-2.5">Periods & Time</th>
                      <th className="px-4 py-2.5">Subject</th>
                      <th className="px-4 py-2.5">Faculty</th>
                      <th className="px-4 py-2.5">Room / Lab</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {verEntries.length === 0 ? (
                      <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">No timetable slots configured for this version yet.</td></tr>
                    ) : (
                      days.flatMap((day) =>
                        verEntries
                          .filter((e) => e.dayOfWeek === day)
                          .sort((a, b) => (a.periodNumbers[0] ?? 0) - (b.periodNumbers[0] ?? 0))
                          .map((entry) => {
                            const sub = state.subjects.find((s) => s.id === entry.subjectId);
                            const fac = state.faculty.find((f) => f.id === entry.facultyId);
                            const isEditingSlot = editingSlotId === entry.id;
                            return (
                              <tr key={entry.id}>
                                <td className="px-4 py-2.5 font-semibold text-slate-800">
                                  {isEditingSlot ? (
                                    <Select value={editSlotDay} onChange={(e) => setEditSlotDay(e.target.value as ClassTimetableEntry['dayOfWeek'])} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                                      {days.map((d) => <option key={d} value={d}>{d}</option>)}
                                    </Select>
                                  ) : (
                                    entry.dayOfWeek
                                  )}
                                </td>
                                <td className="px-4 py-2.5 font-mono">
                                  {isEditingSlot ? (
                                    <div className="flex flex-wrap gap-1">
                                      {classPeriods.map((p) => {
                                        const sel = editSlotPeriods.includes(p.periodNumber);
                                        return (
                                          <button
                                            key={p.id}
                                            type="button"
                                            onClick={() =>
                                              setEditSlotPeriods((prev) =>
                                                prev.includes(p.periodNumber) ? prev.filter((x) => x !== p.periodNumber) : [...prev, p.periodNumber],
                                              )
                                            }
                                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${sel ? 'border-[#0061F2] bg-[#0061F2] text-white' : 'border-slate-300 bg-white text-slate-600'}`}
                                          >
                                            P{p.periodNumber}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    `P${entry.periodNumbers.join('+P')} - ${entry.startTime}-${entry.endTime}`
                                  )}
                                </td>
                                <td className="px-4 py-2.5 font-medium">
                                  {isEditingSlot ? (
                                    <Select value={editSlotSubId} onChange={(e) => setEditSlotSubId(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                                      {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}
                                    </Select>
                                  ) : (
                                    `${sub?.code ?? ''} - ${sub?.name ?? ''}`
                                  )}
                                </td>
                                <td className="px-4 py-2.5">
                                  {isEditingSlot ? (
                                    <Select value={editSlotFacId} onChange={(e) => setEditSlotFacId(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                                      {state.faculty.filter((f) => f.status === 'Active').map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                                    </Select>
                                  ) : (
                                    fac?.name
                                  )}
                                </td>
                                <td className="px-4 py-2.5 font-mono">
                                  {isEditingSlot ? (
                                    <input value={editSlotRoom} onChange={(e) => setEditSlotRoom(e.target.value)} className="w-24 rounded border border-slate-300 px-2 py-1 text-xs" />
                                  ) : (
                                    entry.roomLabel
                                  )}
                                </td>
                                <td className="px-4 py-2.5">
                                  {isEditingSlot ? (
                                    <Select value={editSlotType} onChange={(e) => setEditSlotType(e.target.value as ClassTimetableEntry['classType'])} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                                      <option value="THEORY">THEORY</option>
                                      <option value="LAB">LAB</option>
                                      <option value="PRACTICAL">PRACTICAL</option>
                                      <option value="TUTORIAL">TUTORIAL</option>
                                    </Select>
                                  ) : (
                                    <Badge tone={entry.classType === 'LAB' || entry.classType === 'PRACTICAL' ? 'amber' : 'blue'}>{entry.classType}</Badge>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                  {activeVer?.status !== 'Published' ? (
                                    isEditingSlot ? (
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            const sorted = [...editSlotPeriods].sort((a, b) => a - b);
                                            if (sorted.length === 0) {
                                              setToast('Select at least one period.');
                                              return;
                                            }
                                            const fp = periods.find((p) => p.periodNumber === sorted[0]);
                                            const lp = periods.find((p) => p.periodNumber === sorted[sorted.length - 1]);
                                            try {
                                              await updateClassTimetableEntryApi(entry.id, {
                                                dayOfWeek: editSlotDay,
                                                subjectId: editSlotSubId,
                                                facultyId: editSlotFacId,
                                                roomLabel: editSlotRoom.trim() || entry.roomLabel,
                                                classType: editSlotType,
                                                periodNumbers: sorted,
                                                startTime: fp?.startTime ?? entry.startTime,
                                                endTime: lp?.endTime ?? entry.endTime,
                                              });
                                              setEditingSlotId(null);
                                              await reloadAdminData();
                                              setToast('Updated timetable slot.');
                                            } catch (err) {
                                              setToast(err instanceof Error ? err.message : 'Failed to update slot.');
                                            }
                                          }}
                                          className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                                        >
                                          Save
                                        </button>
                                        <button type="button" onClick={() => setEditingSlotId(null)} className="text-[11px] text-slate-500 hover:underline">Cancel</button>
                                      </div>
                                    ) : (
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingSlotId(entry.id);
                                            setEditSlotDay(entry.dayOfWeek);
                                            setEditSlotSubId(entry.subjectId);
                                            setEditSlotFacId(entry.facultyId);
                                            setEditSlotRoom(entry.roomLabel);
                                            setEditSlotType(entry.classType);
                                            setEditSlotPeriods(entry.periodNumbers);
                                          }}
                                          className="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                        >
                                          Edit
                                        </button>
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            try {
                                              await removeClassTimetableEntryApi(entry.id);
                                              await reloadAdminData();
                                              setToast('Removed timetable slot.');
                                            } catch (err) {
                                              setToast(err instanceof Error ? err.message : 'Failed to remove timetable entry.');
                                            }
                                          }}
                                          className="rounded border border-rose-200 px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                        >
                                          Remove
                                        </button>
                                      </div>
                                    )
                                  ) : (
                                    <span className="text-[11px] text-slate-400">Locked</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                      )
                    )}
                  </tbody>
                </TableWrap>
              </div>
            </Card>

            <Card className="p-5">
              <SectionHeader
                title="Bell Schedule & Timetable Periods"
                description={`Configured periods (${state.timetablePeriods.length}) used when constructing weekly class schedules.`}
              />
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (actionBusy) return;
                  if (!newPeriodName.trim()) {
                    setToast('Enter a bell period label before saving.');
                    return;
                  }
                  if (newPeriodEnd <= newPeriodStart) {
                    setToast('Period end time must be after start time.');
                    return;
                  }
                  const targetNo = editingPeriodNo ?? Math.max(1, Number(newPeriodNo) || 1);
                  setActionBusy(true);
                  try {
                    await createTimetablePeriodApi({
                      periodNumber: targetNo,
                      name: newPeriodName.trim(),
                      startTime: newPeriodStart,
                      endTime: newPeriodEnd,
                      periodType: newPeriodType,
                    });
                    setNewPeriodName('');
                    setEditingPeriodNo(null);
                    setNewPeriodNo((n) => (editingPeriodNo ? n : n + 1));
                    await reloadAdminData();
                    setToast(
                      editingPeriodNo
                        ? `Updated Bell Period P${editingPeriodNo} in PostgreSQL.`
                        : 'Bell timetable period saved to PostgreSQL.'
                    );
                  } catch (err) {
                    setToast(err instanceof Error ? err.message : 'Failed to create bell period.');
                  } finally {
                    setActionBusy(false);
                  }
                }}
                className="mt-3 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end text-xs"
              >
                <div className="space-y-1">
                  <label htmlFor="bell-period-no" className="block text-[11px] font-semibold text-slate-600">Period #</label>
                  <input id="bell-period-no" name="newPeriodNo" type="number" min={1} max={15} disabled={editingPeriodNo !== null} value={newPeriodNo} onChange={(e) => setNewPeriodNo(Number(e.target.value))} placeholder="Period #" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 disabled:bg-slate-100" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="bell-period-name" className="block text-[11px] font-semibold text-slate-600">Label</label>
                  <input id="bell-period-name" name="newPeriodName" value={newPeriodName} onChange={(e) => setNewPeriodName(e.target.value)} placeholder="e.g. Period 1" className="w-full rounded-lg border border-slate-300 px-3 py-1.5" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="bell-period-start" className="block text-[11px] font-semibold text-slate-600">Start Time</label>
                  <input id="bell-period-start" name="newPeriodStart" type="time" value={newPeriodStart} onChange={(e) => setNewPeriodStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="bell-period-end" className="block text-[11px] font-semibold text-slate-600">End Time</label>
                  <input id="bell-period-end" name="newPeriodEnd" type="time" value={newPeriodEnd} onChange={(e) => setNewPeriodEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="bell-period-type" className="block text-[11px] font-semibold text-slate-600">Type</label>
                  <Select id="bell-period-type" value={newPeriodType} onChange={(e) => setNewPeriodType(e.target.value as 'CLASS' | 'BREAK')} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
                    <option value="CLASS">CLASS</option>
                    <option value="BREAK">BREAK</option>
                  </Select>
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="submit" disabled={actionBusy} className="flex-1 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                    {editingPeriodNo ? `Update P${editingPeriodNo}` : 'Save Period'}
                  </button>
                  {editingPeriodNo !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPeriodNo(null);
                        setNewPeriodName('');
                      }}
                      className="rounded-lg border border-slate-300 px-2 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
              {periods.length > 0 && (
                <div className="mt-4">
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Label</th>
                        <th className="px-3 py-2">Timing</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {periods.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-mono font-semibold">{p.periodType === 'BREAK' ? 'Break' : `P${p.periodNumber}`}</td>
                          <td className="px-3 py-2 font-medium">{p.name}</td>
                          <td className="px-3 py-2 font-mono">{p.startTime} - {p.endTime}</td>
                          <td className="px-3 py-2"><Badge tone={p.periodType === 'BREAK' ? 'amber' : 'blue'}>{p.periodType}</Badge></td>
                          <td className="px-3 py-2 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPeriodNo(p.periodNumber);
                                setNewPeriodNo(p.periodNumber);
                                setNewPeriodName(p.name);
                                setNewPeriodStart(p.startTime);
                                setNewPeriodEnd(p.endTime);
                                setNewPeriodType((p.periodType as 'CLASS' | 'BREAK') || 'CLASS');
                                setToast(`Loaded ${p.name} (P${p.periodNumber}) into editor above — click Update P${p.periodNumber} to save.`);
                              }}
                              className="font-semibold text-[#0061F2] hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await deleteTimetablePeriodApi(p.id);
                                  await reloadAdminData();
                                  setToast(`Deleted period P${p.periodNumber}.`);
                                } catch (err) {
                                  setToast(err instanceof Error ? err.message : 'Cannot delete bell period.');
                                }
                              }}
                              className="font-semibold text-rose-600 hover:underline"
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                </div>
              )}
            </Card>

            <Card className="p-5">
              <SectionHeader
                title="Faculty Timetable Change Requests"
                description="Faculty may propose slot or room swaps; only Admin approval updates the live published timetable."
              />
              {(state.timetableChangeRequests ?? []).length === 0 ? (
                <div className="mt-4">
                  <EmptyState title="No timetable change requests" description="Requests submitted by faculty from their Teaching Schedule will appear here for Admin review." />
                </div>
              ) : (
                <div className="mt-4">
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2">Faculty</th>
                        <th className="px-4 py-2">Proposed Slot & Room</th>
                        <th className="px-4 py-2">Reason</th>
                        <th className="px-4 py-2">Status</th>
                        <th className="px-4 py-2 text-right">Decision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {(state.timetableChangeRequests ?? []).map((r) => {
                        const fac = state.faculty.find((f) => f.id === r.requestedBy || f.name === r.requestedBy);
                        return (
                          <tr key={r.id}>
                            <td className="px-4 py-2 font-medium">{fac?.name ?? r.requestedBy}</td>
                            <td className="px-4 py-2 font-mono">{r.proposedDay} - P{r.proposedPeriods.join(',')} - {r.proposedRoom}</td>
                            <td className="px-4 py-2 text-slate-600">{r.reason}</td>
                            <td className="px-4 py-2"><Badge tone={r.status === 'Approved' ? 'green' : r.status === 'Rejected' ? 'red' : 'amber'}>{r.status}</Badge></td>
                            <td className="px-4 py-2 text-right space-x-2">
                              {r.status === 'Pending' && (
                                <>
                                  <button type="button" onClick={() => handleReviewChangeRequest(r.id, 'Approved')} className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700">Approve</button>
                                  <button type="button" onClick={() => handleReviewChangeRequest(r.id, 'Rejected')} className="rounded border border-rose-300 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50">Reject</button>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TableWrap>
                </div>
              )}
            </Card>
          </div>
        );
      })()}

      {/* ASSIGNMENT OVERSIGHT */}
      {tab === 'assignments' && (() => {
        const totalSubs = assignmentOverview.reduce((s, a) => s + a.submittedCount, 0);
        const totalExts = assignmentOverview.reduce((s, a) => s + a.extensionCount, 0);
        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <StatCard tag="Total" label="Assignments Created" value={assignmentOverview.length} accent="blue" icon={<FileCheck2 className="h-5 w-5" />} />
              <StatCard tag="Published" label="Active Assignments" value={assignmentOverview.filter((a) => a.status === 'PUBLISHED').length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
              <StatCard tag="Submissions" label="Student Submissions" value={totalSubs} accent="cyan" icon={<ClipboardCheck className="h-5 w-5" />} />
              <StatCard tag="Extensions" label="Individual Extensions" value={totalExts} accent="amber" icon={<Calendar className="h-5 w-5" />} />
            </div>
            <SectionHeader
              title="Assignment Activity & Internal Marks Oversight"
              description="Monitor subject-wise assignment publishing, submission rates, individual deadline extensions, and finalized evaluations."
              actions={
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'assignments_oversight_report.csv',
                      ['Title', 'Subject', 'Faculty', 'Due Date', 'Max Marks', 'Assigned', 'Submitted', 'Evaluated'],
                      assignmentOverview.map((a) => [
                        a.title,
                        a.subject.code,
                        a.faculty.name,
                        a.dueDate,
                        a.maxMarks,
                        a.recipientCount,
                        a.submittedCount,
                        a.evaluatedCount,
                      ])
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Export Report CSV
                </button>
              }
            />
            <Card title="All Assignments Overview" topAccent="blue">
              {assignmentOverview.length === 0 ? (
                <EmptyState title="No assignments created yet" description="Faculty assignments and grading completion appear here." />
              ) : (
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Assignment</th>
                      <th className="px-4 py-2.5">Subject & Faculty</th>
                      <th className="px-4 py-2.5">Due Date</th>
                      <th className="px-4 py-2.5 text-right">Submitted / Assigned</th>
                      <th className="px-4 py-2.5 text-right">Evaluated</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {assignmentOverview.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2.5 font-medium">{a.title} ({a.maxMarks} marks)</td>
                        <td className="px-4 py-2.5">{a.subject.code} - {a.faculty.name}</td>
                        <td className="px-4 py-2.5 font-mono">{a.dueDate}</td>
                        <td className="px-4 py-2.5 text-right">{a.submittedCount} / {a.recipientCount}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">{a.evaluatedCount}</td>
                        <td className="px-4 py-2.5"><Badge tone={a.status === 'PUBLISHED' ? 'green' : 'amber'}>{toUiStatus(a.status)}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              )}
            </Card>
          </div>
        );
      })()}

      {/* FACULTY ALLOCATION */}
      {tab === 'allocations' && (() => {
        const activeFaculty = state.faculty.filter((f) => f.status === 'Active');
        const activeAllocations = state.facultyAllocations.filter((a) => a.status === 'Active');
        const coveredFacultyIds = new Set(activeAllocations.map((a) => a.facultyId));
        const coveredSubjectIds = new Set(activeAllocations.map((a) => a.subjectId));
        const assignedCicCount = state.batches.filter((b) => Boolean(b.classInCharge)).length;

        const selectedAllocSub = state.subjects.find((s) => s.id === allocSubId);
        const matchingAllocBatches = selectedAllocSub
          ? state.batches.filter(
              (b) => b.branchId === selectedAllocSub.branchId && b.semesterId === selectedAllocSub.semesterId,
            )
          : state.batches;
        const displayedAllocBatches = matchingAllocBatches.length > 0 ? matchingAllocBatches : state.batches;

        const cq = cicSearch.trim().toLowerCase();
        const filteredCicBatches = state.batches.filter((b) => {
          const branch = state.branches.find((br) => br.id === b.branchId);
          const sem = state.semesters.find((s) => s.id === b.semesterId);
          return (
            !cq ||
            b.name.toLowerCase().includes(cq) ||
            (branch?.code ?? '').toLowerCase().includes(cq) ||
            (sem?.label ?? '').toLowerCase().includes(cq) ||
            (b.classInCharge?.name ?? '').toLowerCase().includes(cq)
          );
        });
        const totalCicPages = Math.max(1, Math.ceil(filteredCicBatches.length / cicPageSize));
        const safeCicPage = Math.min(cicPage, totalCicPages);
        const paginatedCicBatches = filteredCicBatches.slice((safeCicPage - 1) * cicPageSize, safeCicPage * cicPageSize);

        const q = allocSearch.trim().toLowerCase();
        const visibleAllocs = state.facultyAllocations.filter((a) => {
          const fac = state.faculty.find((f) => f.id === a.facultyId);
          const sub = state.subjects.find((s) => s.id === a.subjectId);
          const bat = state.batches.find((b) => b.id === a.batchId);
          const matchS = allocStatusFilter === 'ALL' || a.status === allocStatusFilter;
          const matchB = !allocBranchFilter || a.branchId === allocBranchFilter;
          const matchQ =
            !q ||
            (fac?.name ?? '').toLowerCase().includes(q) ||
            (fac?.facultyCode ?? '').toLowerCase().includes(q) ||
            (sub?.code ?? '').toLowerCase().includes(q) ||
            (sub?.name ?? '').toLowerCase().includes(q) ||
            (bat?.name ?? '').toLowerCase().includes(q) ||
            a.className.toLowerCase().includes(q);
          return matchS && matchB && matchQ;
        });
        const totalAllocPages = Math.max(1, Math.ceil(visibleAllocs.length / allocPageSize));
        const safeAllocPage = Math.min(allocPage, totalAllocPages);
        const paginatedAllocs = visibleAllocs.slice((safeAllocPage - 1) * allocPageSize, safeAllocPage * allocPageSize);

        return (
          <div className="space-y-6">
            <SectionHeader title="Faculty Allocation" description="Assign faculty to subjects, classes, and batches with duplicate and co-teaching conflict checking." />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard loading={adminLoading} tag="Active" label="Active Allocations" value={activeAllocations.length} subtext={`${state.facultyAllocations.length - activeAllocations.length} inactive history`} accent="amber" icon={<UserCheck className="h-5 w-5" />} />
              <StatCard loading={adminLoading} tag="Faculty" label="Allocated Faculty" value={coveredFacultyIds.size} subtext={`of ${activeFaculty.length} active faculty`} accent="blue" icon={<Users className="h-5 w-5" />} />
              <StatCard loading={adminLoading} tag="Subjects" label="Subjects Covered" value={coveredSubjectIds.size} subtext={`of ${state.subjects.length} curriculum subjects`} accent="green" icon={<BookOpen className="h-5 w-5" />} />
              <StatCard loading={adminLoading} tag="Batches" label="Class In-charges" value={assignedCicCount} subtext={`of ${state.batches.length} total sections`} accent="cyan" icon={<ClipboardCheck className="h-5 w-5" />} />
            </div>

            <Card title="Assign Faculty to Subject & Batch" topAccent="blue">
              <form onSubmit={handleAllocateFaculty} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="alloc-faculty" className="block text-xs font-semibold text-slate-600">Faculty Member (Active)</label>
                    <Select
                      id="alloc-faculty"
                      value={allocFacId}
                      onChange={(e) => setAllocFacId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {activeFaculty.map((f) => {
                        const dept = state.departments.find((d) => d.id === f.departmentId);
                        return (
                          <option key={f.id} value={f.id}>
                            {f.name} ({dept?.code ?? 'GEN'} · {f.facultyCode})
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="alloc-subject" className="block text-xs font-semibold text-slate-600">Subject</label>
                    <Select
                      id="alloc-subject"
                      value={allocSubId}
                      onChange={(e) => {
                        const nextSubId = e.target.value;
                        setAllocSubId(nextSubId);
                        const subObj = state.subjects.find((s) => s.id === nextSubId);
                        if (subObj) {
                          const matched = state.batches.filter(
                            (b) => b.branchId === subObj.branchId && b.semesterId === subObj.semesterId,
                          );
                          if (matched.length > 0 && !matched.some((b) => b.id === allocBatchId)) {
                            setAllocBatchId(matched[0].id);
                          }
                        }
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {state.subjects.map((s) => {
                        const br = state.branches.find((b) => b.id === s.branchId);
                        const sem = state.semesters.find((sm) => sm.id === s.semesterId);
                        return (
                          <option key={s.id} value={s.id}>
                            {s.code} - {s.name} ({br?.code ?? '-'} · {sem?.label ?? '-'})
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="alloc-batch" className="block text-xs font-semibold text-slate-600">
                      Matched Section / Batch
                      {matchingAllocBatches.length === 0 && (
                        <span className="ml-1 font-normal text-amber-600">(Showing all batches)</span>
                      )}
                    </label>
                    <Select
                      id="alloc-batch"
                      value={allocBatchId}
                      onChange={(e) => setAllocBatchId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {displayedAllocBatches.map((b) => {
                        const br = state.branches.find((x) => x.id === b.branchId);
                        const sem = state.semesters.find((x) => x.id === b.semesterId);
                        const ay = state.academicYears.find((x) => x.id === b.academicYearId);
                        return (
                          <option key={b.id} value={b.id}>
                            {b.name} ({br?.code ?? '-'} · {sem?.label ?? '-'}{ay ? ` · ${ay.label}` : ''})
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="alloc-effective-from" className="block text-xs font-semibold text-slate-600">Effective From</label>
                    <input
                      id="alloc-effective-from"
                      type="date"
                      value={allocEffectiveFrom}
                      onChange={(e) => setAllocEffectiveFrom(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label htmlFor="alloc-coteach" className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      id="alloc-coteach"
                      type="checkbox"
                      checked={allocAllowCoTeaching}
                      onChange={(e) => setAllocAllowCoTeaching(e.target.checked)}
                      className="rounded border-slate-300 text-[#0061F2]"
                    />
                    Allow co-teaching if another active faculty already teaches this subject &amp; batch
                  </label>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                  >
                    {actionBusy ? 'Saving...' : 'Save Allocation'}
                  </button>
                </div>
              </form>
            </Card>

            <Card
              title="Class In-charge"
              topAccent="cyan"
              subtitle="One active faculty member is in charge of each class / section."
              action={
                <input
                  id="cic-search"
                  aria-label="Search class in-charge batches"
                  value={cicSearch}
                  onChange={(e) => {
                    setCicSearch(e.target.value);
                    setCicPage(1);
                  }}
                  placeholder="Filter class, branch, or faculty..."
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs w-full sm:w-56"
                />
              }
            >
              <form onSubmit={handleSetClassInCharge} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Select
                  id="cic-batch-select"
                  aria-label="Class or batch"
                  value={cicBatchId}
                  onChange={(e) => {
                    const nextBatchId = e.target.value;
                    setCicBatchId(nextBatchId);
                    const batchObj = state.batches.find((b) => b.id === nextBatchId);
                    setCicFacultyId(batchObj?.classInCharge?.id ?? '');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="">Select class / batch...</option>
                  {state.batches.map((b) => {
                    const branch = state.branches.find((br) => br.id === b.branchId);
                    const sem = state.semesters.find((s) => s.id === b.semesterId);
                    return (
                      <option key={b.id} value={b.id}>
                        {b.name} · {branch?.code ?? 'Branch'} · {sem?.label ?? 'Semester'}{b.classInCharge ? ` — ${b.classInCharge.name}` : ''}
                      </option>
                    );
                  })}
                </Select>
                <Select
                  id="cic-faculty-select"
                  aria-label="Class in-charge faculty"
                  value={cicFacultyId}
                  onChange={(e) => setCicFacultyId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="">No class in-charge (clear)</option>
                  {activeFaculty.map((f) => (
                    <option key={f.id} value={f.id}>{f.name} ({f.facultyCode})</option>
                  ))}
                </Select>
                <button type="submit" disabled={cicSaving || !cicBatchId} className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                  {cicSaving ? 'Saving...' : 'Save Class In-charge'}
                </button>
              </form>
              <div className="mt-4 space-y-3">
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Class / Batch</th>
                      <th className="px-4 py-2.5">Class In-charge</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {paginatedCicBatches.map((b) => {
                      const branch = state.branches.find((br) => br.id === b.branchId);
                      const sem = state.semesters.find((s) => s.id === b.semesterId);
                      return (
                        <tr key={b.id}>
                          <td className="px-4 py-2.5 font-medium">{b.name} · {branch?.code ?? ''} · {sem?.label ?? ''}</td>
                          <td className="px-4 py-2.5">{b.classInCharge ? `${b.classInCharge.name} (${b.classInCharge.facultyCode})` : 'Not set'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </TableWrap>
                <PaginationBar
                  page={safeCicPage}
                  pageSize={cicPageSize}
                  total={filteredCicBatches.length}
                  itemLabel="batches"
                  onPageChange={setCicPage}
                  onPageSizeChange={(nextSize) => {
                    setCicPageSize(nextSize);
                    setCicPage(1);
                  }}
                />
              </div>
            </Card>

            <Card
              title="Teaching Allocations"
              subtitle={`${visibleAllocs.length} matching allocation(s) · ${activeAllocations.length} active`}
              topAccent="amber"
              action={
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Select
                    aria-label="Filter allocations by branch"
                    value={allocBranchFilter}
                    onChange={(e) => {
                      setAllocBranchFilter(e.target.value);
                      setAllocPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="">All Branches</option>
                    {state.branches.map((br) => (
                      <option key={br.id} value={br.id}>{br.code} - {br.name}</option>
                    ))}
                  </Select>
                  <Select
                    aria-label="Filter allocations by status"
                    value={allocStatusFilter}
                    onChange={(e) => {
                      setAllocStatusFilter(e.target.value as 'ALL' | 'Active' | 'Inactive');
                      setAllocPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="ALL">All Status</option>
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </Select>
                  <input
                    id="alloc-search"
                    name="allocSearch"
                    aria-label="Search teaching allocations"
                    value={allocSearch}
                    onChange={(e) => {
                      setAllocSearch(e.target.value);
                      setAllocPage(1);
                    }}
                    placeholder="Search faculty, subject, or batch..."
                    className="w-full sm:w-64 rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                </div>
              }
            >
              {visibleAllocs.length === 0 ? (
                <EmptyState title="No teaching allocations match" description="Allocate faculty above or clear active filters." />
              ) : (
                <div className="space-y-3">
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">Faculty</th>
                        <th className="px-3 py-2.5">Subject</th>
                        <th className="px-3 py-2.5">Class / Batch</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Effective From</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {paginatedAllocs.map((a) => {
                        const fac = state.faculty.find((f) => f.id === a.facultyId);
                        const sub = state.subjects.find((s) => s.id === a.subjectId);
                        const bat = state.batches.find((b) => b.id === a.batchId);
                        const br = state.branches.find((b) => b.id === (a.branchId || bat?.branchId));
                        const sem = state.semesters.find((sm) => sm.id === (a.semesterId || bat?.semesterId));
                        const isReassigning = editingAllocId === a.id;
                        const isConfirmingDeactivate = allocConfirmDeactivateId === a.id;
                        return (
                          <tr key={a.id}>
                            <td className="px-3 py-2.5">
                              {isReassigning ? (
                                <Select
                                  aria-label="Reassign faculty"
                                  value={editAllocFacultyId}
                                  onChange={(e) => setEditAllocFacultyId(e.target.value)}
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                >
                                  {activeFaculty.map((f) => (
                                    <option key={f.id} value={f.id}>{f.name} ({f.facultyCode})</option>
                                  ))}
                                </Select>
                              ) : (
                                <div className="font-medium text-slate-900">
                                  {fac?.name ?? a.facultyId}
                                  {fac && (
                                    <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500">
                                      ({fac.facultyCode})
                                    </span>
                                  )}
                                  {fac?.status === 'Inactive' && (
                                    <span className="ml-1.5 rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                      Inactive
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="font-mono font-semibold text-slate-800">{sub?.code ?? '-'}</span>
                              {sub?.name ? ` - ${sub.name}` : ''}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className="font-medium">{bat?.name ?? a.className}</span>
                              {(br || sem) && (
                                <span className="ml-1.5 text-[11px] text-slate-500">
                                  ({br?.code ?? '-'} · {sem?.label ?? '-'})
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                              {isReassigning ? (
                                <input
                                  aria-label="Effective from date"
                                  type="date"
                                  value={editAllocEffectiveFrom}
                                  onChange={(e) => setEditAllocEffectiveFrom(e.target.value)}
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                />
                              ) : (
                                a.effectiveFrom
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <Badge tone={a.status === 'Active' ? 'green' : 'slate'}>{a.status}</Badge>
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              {isReassigning ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={editAllocSubmitting}
                                    onClick={() => void handleSaveReassignAllocation(a.id)}
                                    className="rounded bg-[#0061F2] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                                  >
                                    {editAllocSubmitting ? 'Saving...' : 'Save'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={editAllocSubmitting}
                                    onClick={() => setEditingAllocId(null)}
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : isConfirmingDeactivate ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={editAllocSubmitting}
                                    onClick={() => void handleToggleAllocationStatus(a.id, 'Inactive')}
                                    className="rounded bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    disabled={editAllocSubmitting}
                                    onClick={() => setAllocConfirmDeactivateId(null)}
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : a.status === 'Active' ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAllocConfirmDeactivateId(null);
                                      setEditingAllocId(a.id);
                                      setEditAllocFacultyId(
                                        activeFaculty.some((f) => f.id === a.facultyId)
                                          ? a.facultyId
                                          : activeFaculty[0]?.id ?? '',
                                      );
                                      setEditAllocEffectiveFrom(a.effectiveFrom || new Date().toISOString().slice(0, 10));
                                    }}
                                    className="rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-100"
                                  >
                                    Reassign
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingAllocId(null);
                                      setAllocConfirmDeactivateId(a.id);
                                    }}
                                    className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                  >
                                    Deactivate
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={editAllocSubmitting}
                                  onClick={() => void handleToggleAllocationStatus(a.id, 'Active')}
                                  className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  Reactivate
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TableWrap>
                  <PaginationBar
                    page={safeAllocPage}
                    pageSize={allocPageSize}
                    total={visibleAllocs.length}
                    itemLabel="allocations"
                    onPageChange={setAllocPage}
                    onPageSizeChange={(nextSize) => {
                      setAllocPageSize(nextSize);
                      setAllocPage(1);
                    }}
                  />
                </div>
              )}
            </Card>
          </div>
        );
      })()}

      {/* ATTENDANCE MONITORING */}
      {tab === 'attendance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Threshold" label="Minimum Required" value={`${state.settings.minAttendancePct}%`} subtext={state.settings.roundingMethod} accent="blue" icon={<ClipboardCheck className="h-5 w-5" />} />
            <StatCard tag="Shortages" label="Flagged Subjects" value={shortageList.length} accent={shortageList.length > 0 ? 'coral' : 'green'} icon={<AlertTriangle className="h-5 w-5" />} />
            <StatCard tag="Corrections" label="Pending Faculty Requests" value={pendingCorrections.length} accent="amber" icon={<Inbox className="h-5 w-5" />} />
          </div>
          <SectionHeader
            title="Attendance Monitoring & Corrections"
            description="Filter by batch or subject, download institutional reports, lock sessions, and review escalated corrections."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Select value={attBatchFilter} onChange={(e) => setAttBatchFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                  <option value="all">All Batches</option>
                  {state.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
                <Select value={attSubFilter} onChange={(e) => setAttSubFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                  <option value="all">All Subjects</option>
                  {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}
                </Select>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'attendance_shortage_report.csv',
                      ['Roll Number', 'Student', 'Subject', 'Attended', 'Conducted', 'Percentage'],
                      shortageList
                        .filter((r) => (attBatchFilter === 'all' || r.student.batchId === attBatchFilter) && (attSubFilter === 'all' || r.subject?.id === attSubFilter))
                        .map((r) => [r.student.rollNumber, r.student.name, `${r.subject?.code ?? ''} ${r.subject?.name ?? ''}`, r.attended, r.conducted, `${r.pct}%`])
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Shortage CSV
                </button>
              </div>
            }
          />
          <Card title={`Attendance Shortage List (< ${state.settings.minAttendancePct}%)`} topAccent="coral">
            {shortageList.filter((r) => (attBatchFilter === 'all' || r.student.batchId === attBatchFilter) && (attSubFilter === 'all' || r.subject?.id === attSubFilter)).length === 0 ? (
              <EmptyState title="No shortages detected" description="All active students matching filters meet the configured attendance threshold." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5 text-right">Attended / Conducted</th>
                    <th className="px-4 py-2.5 text-right">Percentage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {shortageList
                    .filter((r) => (attBatchFilter === 'all' || r.student.batchId === attBatchFilter) && (attSubFilter === 'all' || r.subject?.id === attSubFilter))
                    .map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-2.5 font-medium">{row.student.rollNumber} - {row.student.name}</td>
                        <td className="px-4 py-2.5">{row.subject?.code} - {row.subject?.name}</td>
                        <td className="px-4 py-2.5 text-right">{row.attended} / {row.conducted}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-rose-700">{row.pct}%</td>
                      </tr>
                    ))}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card
            title="Examination Eligibility Impact (Attendance + Accounts Dues)"
            topAccent="blue"
            subtitle="Cross-dashboard view combining Faculty attendance and Accounts fee clearance."
          >
            {state.eligibilityRecords.length === 0 ? (
              <EmptyState title="No eligibility evaluations yet" description="Examination Controller has not evaluated any active exam." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5 text-right">Attendance</th>
                    <th className="px-4 py-2.5">Accounts Fee Due</th>
                    <th className="px-4 py-2.5">Exam Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {state.eligibilityRecords.map((el) => {
                    const st = state.students.find((s) => s.id === el.studentId);
                    const sub = state.subjects.find((s) => s.id === el.subjectId);
                    return (
                      <tr key={el.id}>
                        <td className="px-4 py-2.5 font-medium">{st?.rollNumber} - {st?.name}</td>
                        <td className="px-4 py-2.5">{sub?.code}</td>
                        <td className="px-4 py-2.5 text-right">{el.attendancePct}%</td>
                        <td className="px-4 py-2.5">{el.feeCleared ? 'Cleared (₹0)' : formatCurrency(el.outstandingFeeAmount ?? 0)}</td>
                        <td className="px-4 py-2.5">
                          <Badge tone={el.status === 'Eligible' || el.status === 'Approved Override' ? 'green' : 'red'}>{el.status}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card
            title="Attendance Session Lock Governance (DRAFT → SUBMITTED → LOCKED)"
            topAccent="blue"
            subtitle={`Submitted sessions remain editable by Faculty until manually locked or auto-locked (${autoLockOn ? `Auto-lock ON after ${autoLockHrs}h` : 'Auto-lock OFF'}).`}
            action={
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await autoLockAttendanceSessionsApi();
                    await reloadAdminData();
                    setToast(
                      res.message ??
                      (res.lockedCount > 0
                        ? `Auto-locked ${res.lockedCount} expired submitted session(s).`
                        : 'No submitted sessions exceeded the auto-lock deadline yet.')
                    );
                  } catch (err) {
                    setToast(err instanceof Error ? err.message : 'Auto-lock check failed.');
                  }
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
              >
                Run Auto-Lock Check
              </button>
            }
          >
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Date & Period</th>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5">Edits Tracked</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Lock Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {(() => {
                  const filteredSess = state.attendanceSessions.filter(
                    (s) => (attBatchFilter === 'all' || s.batchId === attBatchFilter) && (attSubFilter === 'all' || s.subjectId === attSubFilter),
                  );
                  if (filteredSess.length === 0) {
                    return (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                          No attendance sessions found for the selected batch/subject filter.
                        </td>
                      </tr>
                    );
                  }
                  const safeSessPage = Math.min(attSessPage, Math.max(1, Math.ceil(filteredSess.length / attSessPageSize)));
                  return filteredSess
                    .slice((safeSessPage - 1) * attSessPageSize, safeSessPage * attSessPageSize)
                    .map((sess) => {
                      const sub = state.subjects.find((x) => x.id === sess.subjectId);
                      return (
                        <tr key={sess.id}>
                          <td className="px-4 py-2.5">{sess.date} - {sess.period}</td>
                          <td className="px-4 py-2.5">{sub?.code} - {sub?.name}</td>
                          <td className="px-4 py-2.5">{sess.recordHistory?.length ?? 0} edit(s)</td>
                          <td className="px-4 py-2.5"><Badge tone={sess.status === 'Locked' ? 'red' : sess.status === 'Submitted' ? 'green' : 'amber'}>{sess.status}</Badge></td>
                          <td className="px-4 py-2.5 text-right">
                            {sess.status === 'Submitted' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await lockAttendanceSessionApi(sess.id, 'Locked after Admin review');
                                    await reloadAdminData();
                                    setToast(`Locked attendance session ${sess.date} (${sub?.code}). Direct Faculty edits disabled.`);
                                  } catch (err) {
                                    setToast(err instanceof Error ? err.message : 'Failed to lock session.');
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded bg-[#14233C] px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                              >
                                <Lock className="h-3 w-3" /> Lock Session
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    });
                })()}
              </tbody>
            </TableWrap>
            <PaginationBar
              page={attSessPage}
              pageSize={attSessPageSize}
              total={state.attendanceSessions.filter((s) => (attBatchFilter === 'all' || s.batchId === attBatchFilter) && (attSubFilter === 'all' || s.subjectId === attSubFilter)).length}
              itemLabel="session(s)"
              onPageChange={setAttSessPage}
              onPageSizeChange={setAttSessPageSize}
            />
          </Card>

          <Card title="Faculty Attendance Correction Queue" topAccent="amber">
            {state.attendanceCorrections.length === 0 ? (
              <EmptyState title="No attendance correction requests" description="Faculty post-submission correction requests will appear here for Admin review." />
            ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5">Change</th>
                  <th className="px-4 py-2.5">Reason</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.attendanceCorrections.map((c) => {
                  const st = state.students.find((s) => s.id === c.studentId);
                  const sub = state.subjects.find((s) => s.id === c.subjectId);
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-medium">{st?.rollNumber} - {st?.name}</td>
                      <td className="px-4 py-2.5">{sub?.code}</td>
                      <td className="px-4 py-2.5">{c.originalStatus} → <strong>{c.correctedStatus}</strong></td>
                      <td className="px-4 py-2.5 text-slate-600">{c.reason}</td>
                      <td className="px-4 py-2.5"><Badge>{c.status}</Badge></td>
                      <td className="px-4 py-2.5 text-right">
                        {c.status === 'Pending' && (
                          <div className="inline-flex gap-1.5">
                            <button type="button" onClick={() => handleReviewCorrection(c.id, 'Approved')} className="rounded bg-emerald-600 px-2.5 py-1 text-white font-semibold hover:bg-emerald-700">Approve</button>
                            <button type="button" onClick={() => handleReviewCorrection(c.id, 'Rejected')} className="rounded bg-rose-600 px-2.5 py-1 text-white font-semibold hover:bg-rose-700">Reject</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
            )}
          </Card>
        </div>
      )}

      {/* STUDENT REQUESTS, DOCUMENTS & ESCALATED QUERIES */}
      <KeepAliveTab active={tab === 'requests'}>
          <SectionHeader title="Student Requests, Documents & Escalations" description="Approve elective changes, fee extensions, condonation exceptions, student documents, and escalated queries." />
          <ExamAdminElectiveQueuePanel onToast={setToast} />
          <AdminFeeExtensionsPanel onToast={setToast} />
          {state.studentRequests.length === 0 ? (
            <EmptyState title="No student requests" description="Condonation and general exception requests appear here." />
          ) : (
            <div className="space-y-3">
              {state.studentRequests.map((r) => {
                const st = state.students.find((s) => s.id === r.studentId);
                const curSub = state.subjects.find((s) => s.id === r.currentSubjectId);
                const reqSub = state.subjects.find((s) => s.id === r.requestedSubjectId);
                return (
                  <Card
                    key={r.id}
                    title={`${r.type} - ${st?.rollNumber} (${st?.name})`}
                    topAccent="amber"
                    subtitle={curSub && reqSub ? `${curSub.code} → ${reqSub.code} - Submitted ${r.submittedAt}` : `Submitted ${r.submittedAt}`}
                    action={<Badge>{r.status}</Badge>}
                  >
                    <p className="text-xs text-slate-600 mb-3">{r.reason}</p>
                    {r.status === 'Pending' && (
                      <div className="flex flex-wrap gap-2">
                        <input
                          value={reqRemarks[r.id] ?? ''}
                          onChange={(e) => setReqRemarks((p) => ({ ...p, [r.id]: e.target.value }))}
                          placeholder="Review remarks..."
                          className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-w-0 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <button type="button" onClick={() => handleReviewStudentRequest(r.id, 'Approved')} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Approve</button>
                        <button type="button" onClick={() => handleReviewStudentRequest(r.id, 'Rejected')} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700">Reject</button>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}

          <Card title="Document Requests & Student Submissions Verification" topAccent="blue" subtitle={`${state.documentRequests.length} request(s) - ${state.documentSubmissions.length} submission(s)`}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!docReqTitle.trim() || !docReqDesc.trim()) {
                  setToast('Enter both title and instructions for the document request.');
                  return;
                }
                if (actionBusy) return;
                setActionBusy(true);
                try {
                  await createDocumentRequestApi({
                    title: docReqTitle.trim(),
                    description: docReqDesc.trim(),
                    category: docReqCat,
                    deadline: docReqDeadline,
                    allowedFormats: 'pdf,jpg,png',
                    maxSizeMb: 5,
                    ...(docReqBatchId ? { targetBatchId: docReqBatchId } : {}),
                  });
                  setDocReqTitle('');
                  setDocReqDesc('');
                  await reloadAdminData();
                  setToast('Document submission request published to students.');
                } catch (err) {
                  setToast(err instanceof Error ? err.message : 'Failed to create document request.');
                } finally {
                  setActionBusy(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end mb-4 text-xs"
            >
              <div className="lg:col-span-3 space-y-1">
                <label htmlFor="doc-req-title" className="block text-[11px] font-semibold text-slate-600">Request Title</label>
                <input id="doc-req-title" name="docReqTitle" required value={docReqTitle} onChange={(e) => setDocReqTitle(e.target.value)} placeholder="e.g. Scholarship Verification" className="w-full rounded-lg border border-slate-300 px-3 py-1.5" />
              </div>
              <div className="lg:col-span-2 space-y-1">
                <label htmlFor="doc-req-desc" className="block text-[11px] font-semibold text-slate-600">Instructions</label>
                <input id="doc-req-desc" name="docReqDesc" required value={docReqDesc} onChange={(e) => setDocReqDesc(e.target.value)} placeholder="Description / instructions" className="w-full rounded-lg border border-slate-300 px-3 py-1.5" />
              </div>
              <div className="lg:col-span-2 space-y-1">
                <label htmlFor="doc-req-cat" className="block text-[11px] font-semibold text-slate-600">Category</label>
                <Select id="doc-req-cat" value={docReqCat} onChange={(e) => setDocReqCat(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
                  <option value="Identity">Identity</option>
                  <option value="Academic">Academic</option>
                  <option value="Scholarship">Scholarship</option>
                  <option value="Medical">Medical</option>
                </Select>
              </div>
              <div className="lg:col-span-2 space-y-1">
                <label htmlFor="doc-req-batch" className="block text-[11px] font-semibold text-slate-600">Target Batch</label>
                <Select id="doc-req-batch" value={docReqBatchId} onChange={(e) => setDocReqBatchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
                  <option value="">All Batches</option>
                  {state.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </div>
              <div className="lg:col-span-3 flex items-end gap-2">
                <div className="flex-1 min-w-[140px] space-y-1">
                  <label htmlFor="doc-req-deadline" className="block text-[11px] font-semibold text-slate-600">Deadline</label>
                  <input id="doc-req-deadline" name="docReqDeadline" type="date" value={docReqDeadline} onChange={(e) => setDocReqDeadline(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
                </div>
                <button type="submit" disabled={actionBusy} className="shrink-0 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                  {actionBusy ? 'Saving...' : 'Publish'}
                </button>
              </div>
            </form>
            {state.documentRequests.length > 0 && (
              <div className="mb-4 space-y-2 text-xs">
                <p className="font-semibold text-slate-700">Published Document Requests ({state.documentRequests.length})</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {state.documentRequests.map((dr) => {
                    const batchName = dr.targetBatchId ? state.batches.find((b) => b.id === dr.targetBatchId)?.name : 'All Batches';
                    const subCount = state.documentSubmissions.filter((ds) => ds.requestId === dr.id).length;
                    return (
                      <div key={dr.id} className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900">{dr.title} <span className="font-normal text-slate-500">({dr.category})</span></p>
                          <p className="text-[11px] text-slate-600">{batchName || 'Scoped Batch'} · Deadline {dr.deadline} · {subCount} submission(s)</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteDocumentRequestAdminApi(dr.id);
                              await reloadAdminData();
                              setToast(`Deleted document request "${dr.title}".`);
                            } catch (err) {
                              setToast(err instanceof Error ? err.message : 'Cannot delete document request.');
                            }
                          }}
                          className="shrink-0 rounded border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          Delete
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {state.documentSubmissions.length > 0 && (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Student</th>
                    <th className="px-4 py-2">Document File</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2 text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {state.documentSubmissions.map((ds) => {
                    const st = state.students.find((s) => s.id === ds.studentId);
                    return (
                      <tr key={ds.id}>
                        <td className="px-4 py-2 font-medium">{st?.rollNumber ?? ds.studentId} - {st?.name ?? ''}</td>
                        <td className="px-4 py-2 font-mono">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>{ds.fileName}</span>
                            {ds.signedUrl && (
                              <button
                                type="button"
                                onClick={() => void openProtectedFile(ds.signedUrl, ds.fileName)}
                                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-100"
                              >
                                <Eye className="h-3 w-3" /> View
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2"><Badge tone={ds.status === 'Approved' ? 'green' : ds.status === 'Rejected' ? 'red' : 'amber'}>{ds.status}</Badge></td>
                        <td className="px-4 py-2 text-right">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <input
                            value={docReviewRemarks[ds.id] ?? ''}
                            onChange={(e) => setDocReviewRemarks((p) => ({ ...p, [ds.id]: e.target.value }))}
                            placeholder="Remarks..."
                            className="rounded border border-slate-300 px-2 py-1 text-[11px] min-w-[110px]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await reviewDocumentSubmissionApi(ds.id, { status: 'APPROVED', remarks: docReviewRemarks[ds.id] || 'Verified by Admin' });
                                await reloadAdminData();
                                setToast('Approved student document submission.');
                              } catch (err) {
                                setToast(err instanceof Error ? err.message : 'Failed to approve document.');
                              }
                            }}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await reviewDocumentSubmissionApi(ds.id, { status: 'REJECTED', remarks: docReviewRemarks[ds.id] || 'Rejected', allowResubmit: true });
                                await reloadAdminData();
                                setToast('Rejected document submission (resubmission allowed).');
                              } catch (err) {
                                setToast(err instanceof Error ? err.message : 'Failed to reject document.');
                              }
                            }}
                            className="rounded bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white"
                          >
                            Reject
                          </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card title="Escalated & Institutional Student Queries" topAccent="coral" subtitle={`${escalatedQueriesCount} escalated - ${adminQueries.length} total query thread(s)`}>
            {adminQueries.length === 0 ? (
              <EmptyState title="No student queries" description="Escalated faculty queries and direct student query threads appear here." />
            ) : (
              <div className="space-y-2 text-xs">
                {adminQueries.map((q) => (
                  <div key={q.id} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {q.title} <span className="font-normal text-slate-500">({q.student?.rollNumber} - {q.subject?.code ?? q.category})</span>
                        </p>
                        {q.escalatedNote && <p className="text-[11px] text-rose-700">Escalation Note: {q.escalatedNote}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={q.status === 'ESCALATED' ? 'red' : q.status === 'RESOLVED' ? 'green' : 'amber'}>{toUiStatus(q.status)}</Badge>
                        {q.status !== 'IN_PROGRESS' && q.status !== 'RESOLVED' && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateAdminQueryStatusApi(q.id, 'IN_PROGRESS');
                                await reloadAdminData();
                                setToast('Marked query as IN PROGRESS.');
                              } catch (err) {
                                setToast(err instanceof Error ? err.message : 'Failed to update query status.');
                              }
                            }}
                            className="rounded border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-800 hover:bg-amber-50"
                          >
                            In Progress
                          </button>
                        )}
                        {q.status !== 'RESOLVED' && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateAdminQueryStatusApi(q.id, 'RESOLVED', queryReplyText[q.id]?.trim() || 'Resolved by Administration');
                                await reloadAdminData();
                                setToast('Marked escalated query as RESOLVED.');
                              } catch (err) {
                                setToast(err instanceof Error ? err.message : 'Failed to resolve query.');
                              }
                            }}
                            className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                          >
                            Resolve
                          </button>
                        )}
                      </div>
                    </div>
                    {q.replies && q.replies.length > 0 && (
                      <div className="space-y-1 border-t border-slate-200 pt-2">
                        {q.replies.map((rep) => (
                          <div key={rep.id} className="rounded bg-white px-2.5 py-1.5 text-[11px] text-slate-700 border border-slate-100">
                            <span className="font-semibold text-slate-900">{rep.senderName} ({rep.senderRole.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w+/g, (c) => c.toLowerCase())}): </span>
                            <span>{rep.message}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {q.status !== 'RESOLVED' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          id={`query-reply-${q.id}`}
                          name={`queryReply_${q.id}`}
                          aria-label="Official reply to student query"
                          value={queryReplyText[q.id] ?? ''}
                          onChange={(e) => setQueryReplyText((p) => ({ ...p, [q.id]: e.target.value }))}
                          placeholder="Write an institutional reply..."
                          className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const msg = (queryReplyText[q.id] ?? '').trim();
                            if (!msg) return;
                            try {
                              await replyAdminQueryApi(q.id, msg);
                              setQueryReplyText((p) => ({ ...p, [q.id]: '' }));
                              await reloadAdminData();
                              setToast('Sent official reply to student query thread.');
                            } catch (err) {
                              setToast(err instanceof Error ? err.message : 'Failed to send reply.');
                            }
                          }}
                          className="rounded bg-[#0061F2] px-3 py-1 font-semibold text-white hover:bg-[#0052CC]"
                        >
                          Send Reply
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
      </KeepAliveTab>

      {/* FEE ADMINISTRATION & RECONCILIATION */}
      {tab === 'fees' && (
        <div className="space-y-6">
          <SectionHeader title="Accounts Oversight & Authorized Concessions" description="Monitor institutional fee structures, fee collection summaries, student dues, payment reconciliation status, and authorize audited fee adjustments. Fee structure configuration and gateway payment reconciliation are owned by Accounts." />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Assigned" label="Total Assigned" value={formatCurrency(totalAssignedFees)} accent="blue" icon={<CreditCard className="h-5 w-5" />} />
            <StatCard tag="Collected" label="Verified Collection" value={formatCurrency(totalCollectedFees)} icon={<CheckCircle2 className="h-5 w-5" />} accent="green" />
            <StatCard tag="Dues" label="Outstanding Dues" value={formatCurrency(totalOutstandingFees)} icon={<AlertTriangle className="h-5 w-5" />} accent="amber" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card title="Institutional Fee Structures (Read-Only Oversight)" topAccent="blue">
              <p className="mb-3 text-xs text-slate-500">Fee structures and student ledger assignments are configured in the Accounts portal.</p>
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Fee Name</th>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2">Due Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {state.feeStructures.length === 0 ? (
                    <tr><td colSpan={4} className="px-3 py-4 text-center text-slate-400">No fee structures configured yet.</td></tr>
                  ) : state.feeStructures.map((fs) => (
                    <tr key={fs.id}>
                      <td className="px-3 py-2 font-medium text-slate-900">{fs.name}</td>
                      <td className="px-3 py-2">{fs.category}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">{formatCurrency(fs.amount)}</td>
                      <td className="px-3 py-2 whitespace-nowrap font-mono">{fs.dueDate}</td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>

            <Card title="Authorize Fee Concession / Adjustment" topAccent="amber">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!adjustFeeId || !adjustFeeReason.trim()) {
                    setToast('Select a fee record and provide a mandatory concession/adjustment reason.');
                    return;
                  }
                  if (actionBusy) return;
                  setActionBusy(true);
                  try {
                    await adjustStudentFeeApi(adjustFeeId, {
                      assignedPaise: Math.round(Math.max(0, Number(adjustFeeAmt)) * 100),
                      reason: adjustFeeReason.trim(),
                    });
                    setAdjustFeeReason('');
                    await reloadAdminData();
                    setToast('Fee adjustment applied and audited in PostgreSQL.');
                  } catch (err) {
                    setToast(err instanceof Error ? err.message : 'Failed to adjust student fee.');
                  } finally {
                    setActionBusy(false);
                  }
                }}
                className="space-y-2 text-xs"
              >
                <div className="space-y-1">
                  <label htmlFor="fee-adjust-record" className="block text-[11px] font-semibold text-slate-600">Student Fee Record</label>
                  <Select
                    id="fee-adjust-record"
                    value={adjustFeeId}
                    onChange={(e) => {
                      const f = state.studentFeeRecords.find((x) => x.id === e.target.value);
                      setAdjustFeeId(e.target.value);
                      if (f) setAdjustFeeAmt(f.assignedAmount);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="">Select Student Fee Record...</option>
                    {state.studentFeeRecords.map((f) => {
                      const st = state.students.find((s) => s.id === f.studentId);
                      return <option key={f.id} value={f.id}>{st?.rollNumber} - {f.feeName} (Due: {formatCurrency(f.outstandingAmount)})</option>;
                    })}
                  </Select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="fee-adjust-amt" className="block text-[11px] font-semibold text-slate-600">Revised Assigned Amount (₹)</label>
                    <input id="fee-adjust-amt" name="adjustFeeAmt" type="number" min={0} value={adjustFeeAmt} onChange={(e) => setAdjustFeeAmt(Number(e.target.value))} placeholder="Revised amount (₹)" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="fee-adjust-reason" className="block text-[11px] font-semibold text-slate-600">Adjustment Reason</label>
                    <input id="fee-adjust-reason" name="adjustFeeReason" required value={adjustFeeReason} onChange={(e) => setAdjustFeeReason(e.target.value)} placeholder="Concession / adjustment reason" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                </div>
                <button type="submit" className="rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700">
                  Apply Authorized Adjustment
                </button>
              </form>
            </Card>
          </div>

          <Card title="Student Fee Summary" topAccent="blue">
            {state.studentFeeRecords.length === 0 ? (
              <EmptyState title="No student fee records" description="Assigned fee ledger entries from Accounts will appear here." />
            ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Fee Name</th>
                  <th className="px-4 py-2.5 text-right">Assigned</th>
                  <th className="px-4 py-2.5 text-right">Outstanding</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.studentFeeRecords.map((f) => {
                  const st = state.students.find((s) => s.id === f.studentId);
                  return (
                    <tr key={f.id}>
                      <td className="px-4 py-2.5 font-medium">{st?.rollNumber} - {st?.name}</td>
                      <td className="px-4 py-2.5">{f.feeName}</td>
                      <td className="px-4 py-2.5 text-right">{formatCurrency(f.assignedAmount)}</td>
                      <td className="px-4 py-2.5 text-right">{formatCurrency(f.outstandingAmount)}</td>
                      <td className="px-4 py-2.5"><Badge>{f.status}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
            )}
          </Card>

          {reconTxs.length > 0 && (
            <Card title="Payment Transactions & Reconciliation Status (Read-Only Oversight)" topAccent="cyan">
              <p className="mb-3 text-xs text-slate-500">Gateway verification and payment reconciliation are processed strictly in the Accounts portal.</p>
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Tx ID</th>
                    <th className="px-4 py-2">Student</th>
                    <th className="px-4 py-2 text-right">Amount</th>
                    <th className="px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {reconTxs
                    .slice(
                      (Math.min(reconTxPage, Math.max(1, Math.ceil(reconTxs.length / reconTxPageSize))) - 1) * reconTxPageSize,
                      Math.min(reconTxPage, Math.max(1, Math.ceil(reconTxs.length / reconTxPageSize))) * reconTxPageSize,
                    )
                    .map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-2 font-mono">{tx.gatewayTxId}</td>
                      <td className="px-4 py-2">{tx.student?.rollNumber} - {tx.student?.name}</td>
                      <td className="px-4 py-2 text-right">{formatCurrency(Math.round(tx.amountPaise / 100))}</td>
                      <td className="px-4 py-2"><Badge>{toUiStatus(tx.status)}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
              <PaginationBar
                page={reconTxPage}
                pageSize={reconTxPageSize}
                total={reconTxs.length}
                itemLabel="transaction(s)"
                onPageChange={setReconTxPage}
                onPageSizeChange={setReconTxPageSize}
              />
            </Card>
          )}
        </div>
      )}

      {/* ADMIN RESULT VERIFICATION, APPROVAL, PUBLICATION & FACULTY BRIDGE */}
      <KeepAliveTab active={tab === 'results'}>
          <AdminResultApprovalPanel onToast={setToast} />
          <AdminResultVerification onToast={setToast} />
          <ExamFacultyBridge onToast={setToast} showVerificationQueue={false} />
      </KeepAliveTab>

      {/* REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-6">
          <SectionHeader
            title="Institutional Reports"
            description="Cross-module operational summaries across Student, Faculty, Attendance, Examination, and Fee domains."
            actions={
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'institutional_attendance_summary.csv',
                    ['Roll No', 'Student', 'Subject', 'Attended', 'Conducted', 'Percentage'],
                    shortageList.map((r) => [
                      r.student.rollNumber,
                      r.student.name,
                      r.subject?.code ?? '',
                      r.attended,
                      r.conducted,
                      `${r.pct}%`,
                    ])
                  );
                  setToast('Institutional attendance shortage report downloaded.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
              >
                <Download className="h-3.5 w-3.5" /> Export Attendance CSV
              </button>
            }
          />
          <Card title="Institutional Metrics Snapshot" topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Domain</th>
                  <th className="px-4 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                <tr><td className="px-4 py-2.5 font-semibold">Students</td><td className="px-4 py-2.5">{state.students.length} total ({state.students.filter((s) => s.status === 'Active').length} Active)</td></tr>
                <tr><td className="px-4 py-2.5 font-semibold">Faculty & Allocations</td><td className="px-4 py-2.5">{state.faculty.length} faculty - {state.facultyAllocations.filter((a) => a.status === 'Active').length} active allocations</td></tr>
                <tr><td className="px-4 py-2.5 font-semibold">Attendance</td><td className="px-4 py-2.5">{state.attendanceSessions.length} sessions - {shortageList.length} shortage flags</td></tr>
                <tr><td className="px-4 py-2.5 font-semibold">Examinations</td><td className="px-4 py-2.5">{state.examinations.length} configured - {state.examRegistrations.length} {state.examRegistrations.length === 1 ? 'registration' : 'registrations'}</td></tr>
                <tr><td className="px-4 py-2.5 font-semibold">Accounts</td><td className="px-4 py-2.5">{formatCurrency(totalCollectedFees)} collected / {formatCurrency(totalAssignedFees)} assigned</td></tr>
              </tbody>
            </TableWrap>
          </Card>

          <Card title="Institutional Server Reports (Live PostgreSQL CSV Exports)" subtitle="Downloads authoritative backend datasets directly from /api/v1/reports/*" topAccent="amber">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 text-xs">
              {(
                [
                  { label: 'Students Directory', sub: `${stuTotal || state.students.length} total records`, path: '/reports/students', file: 'report_students.csv' },
                  { label: 'Faculty Workload', sub: `${state.faculty.length} faculty - allocations`, path: '/reports/faculty', file: 'report_faculty_workload.csv' },
                  { label: 'Courses', sub: `${state.courses.length} courses - branch counts`, path: '/reports/courses', file: 'report_courses.csv' },
                  { label: 'Branches', sub: `${state.branches.length} branches - enrolments`, path: '/reports/branches', file: 'report_branches.csv' },
                  { label: 'Batches', sub: `${state.batches.length} batches`, path: '/reports/batches', file: 'report_batches.csv' },
                  { label: 'Semesters', sub: `${state.semesters.length} semesters`, path: '/reports/semesters', file: 'report_semesters.csv' },
                  { label: 'Class Timetable', sub: `${state.classTimetableEntries.length} ${state.classTimetableEntries.length === 1 ? 'slot' : 'slots'}`, path: '/reports/class-timetable', file: 'report_class_timetable.csv' },
                  { label: 'Exam Rooms', sub: `${state.examRooms.length} ${state.examRooms.length === 1 ? 'room' : 'rooms'}`, path: '/reports/rooms', file: 'report_exam_rooms.csv' },
                  { label: 'Exam Registrations', sub: `${state.examRegistrations.length} ${state.examRegistrations.length === 1 ? 'registration' : 'registrations'}`, path: '/reports/exam-registrations', file: 'report_exam_registrations.csv' },
                  { label: 'Hall Ticket Eligibility', sub: `${state.eligibilityRecords.length} eligibility rows`, path: '/reports/hall-ticket-eligibility', file: 'report_eligibility.csv' },
                  { label: 'Seating Allocations', sub: `${state.seatingAllocations.length} seatings`, path: '/reports/seating-allocations', file: 'report_seating_allocations.csv' },
                  { label: 'Examination Results', sub: 'Marks & grades export', path: '/reports/results', file: 'report_results.csv' },
                  { label: 'Supplementary Exams', sub: (() => { const n = state.examinations.filter((e) => e.type === 'Supplementary').length; return `${n} ${n === 1 ? 'supplementary exam' : 'supplementary exams'}`; })(), path: '/reports/supplementary', file: 'report_supplementary_exams.csv' },
                  { label: 'Attendance Sessions', sub: `${state.attendanceSessions.length} ${state.attendanceSessions.length === 1 ? 'recorded session' : 'recorded sessions'}`, path: '/reports/attendance', file: 'report_attendance_sessions.csv' },
                  { label: 'Fee Collections', sub: `${state.studentFeeRecords.length} fee records`, path: '/reports/fee-collections', file: 'report_fee_collections.csv' },
                ] as const
              ).map((rep) => (
                <button
                  key={rep.path}
                  type="button"
                  onClick={async () => {
                    try {
                      await downloadAdminReportCsvApi(rep.path, rep.file);
                      setToast(`Downloaded ${rep.file} from backend.`);
                    } catch (err) {
                      setToast(err instanceof Error ? err.message : `Failed to export ${rep.label}.`);
                    }
                  }}
                  className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-[#0061F2] hover:shadow-sm"
                >
                  <p className="font-semibold text-slate-800">{rep.label}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{rep.sub}</p>
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* USER & ROLE MANAGEMENT */}
      {tab === 'users' && (
        <div className="space-y-6">
          <SectionHeader
            title="User & Role Management"
            description="Create user accounts, assign roles & granular permissions, and manage active status."
          />
          <Card title="Provision New User Account" topAccent="blue">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newUserName.trim() || !newUserEmail.trim() || !newUserPassword) {
                  setToast('Enter full name, email address, and initial password.');
                  return;
                }
                if (newUserPassword.trim().length < 6) {
                  setToast('Initial password must be at least 6 characters.');
                  return;
                }
                if (newUserRole === 'STUDENT' && !newUserRollNo.trim()) {
                  setToast('Roll number is required when creating a Student account.');
                  return;
                }
                if (actionBusy) return;
                setActionBusy(true);
                const cleanEmail = newUserEmail.trim().toLowerCase();
                try {
                  await createAdminUserApi({
                    name: newUserName.trim(),
                    email: cleanEmail,
                    password: newUserPassword.trim(),
                    role: newUserRole,
                    permissions: newUserPerms.split(',').map((p) => p.trim()).filter(Boolean),
                    ...(newUserRole === 'STUDENT'
                      ? {
                          rollNumber: newUserRollNo.trim(),
                          ...(newUserBranchId ? { branchId: newUserBranchId } : {}),
                          ...(newUserSemId ? { semesterId: newUserSemId } : {}),
                          ...(newUserBatchId ? { batchId: newUserBatchId } : {}),
                        }
                      : {}),
                  });
                  setNewUserName('');
                  setNewUserEmail('');
                  setNewUserPassword('');
                  setNewUserRollNo('');
                  setNewUserBranchId('');
                  setNewUserSemId('');
                  setNewUserBatchId('');
                  setNewUserPerms('');
                  await reloadAdminData();
                  setToast(`Created ${newUserRole} login & profile (${cleanEmail}) in PostgreSQL.`);
                } catch (err) {
                  setToast(err instanceof Error ? err.message : 'Failed to create user.');
                } finally {
                  setActionBusy(false);
                }
              }}
              className="space-y-3 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
                <div className="space-y-1">
                  <label htmlFor="prov-user-name" className="block text-[11px] font-semibold text-slate-600">Full Name</label>
                  <input id="prov-user-name" name="newUserName" required value={newUserName} onChange={(e) => setNewUserName(e.target.value)} placeholder="Full Name" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="prov-user-email" className="block text-[11px] font-semibold text-slate-600">Email</label>
                  <input id="prov-user-email" name="new-user-email" autoComplete="off" required type="email" value={newUserEmail} onChange={(e) => setNewUserEmail(e.target.value)} placeholder="Email" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="prov-user-password" className="block text-[11px] font-semibold text-slate-600">Initial Password (min 6)</label>
                  <input id="prov-user-password" name="new-user-password" autoComplete="new-password" required minLength={6} type="password" value={newUserPassword} onChange={(e) => setNewUserPassword(e.target.value)} placeholder="Initial Password (min 6)" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="prov-user-role" className="block text-[11px] font-semibold text-slate-600">Role</label>
                  <Select id="prov-user-role" value={newUserRole} onChange={(e) => setNewUserRole(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                    <option value="STUDENT">STUDENT</option>
                    <option value="FACULTY">FACULTY</option>
                    <option value="EXAMINATION">EXAMINATION</option>
                    <option value="ACCOUNTS">ACCOUNTS</option>
                    {(currentUser?.permissions?.includes('user.manage') || currentUser?.role === 'admin') && (
                      <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                    )}
                  </Select>
                </div>
                {newUserRole === 'STUDENT' ? (
                  <div className="space-y-1">
                    <label htmlFor="prov-user-roll" className="block text-[11px] font-semibold text-slate-600">Roll Number *</label>
                    <input
                      id="prov-user-roll"
                      name="newUserRollNo"
                      required
                      value={newUserRollNo}
                      onChange={(e) => setNewUserRollNo(e.target.value)}
                      placeholder="Roll Number *"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                    />
                  </div>
                ) : (
                  <button type="submit" disabled={actionBusy} className="min-h-[38px] rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                    {actionBusy ? 'Creating...' : '+ Create User'}
                  </button>
                )}
              </div>
              {newUserRole === 'STUDENT' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label htmlFor="prov-user-branch" className="block text-[11px] font-semibold text-slate-600">Branch</label>
                    <Select
                      id="prov-user-branch"
                      value={newUserBranchId}
                      onChange={(e) => {
                        setNewUserBranchId(e.target.value);
                        setNewUserBatchId('');
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">Default Branch (Auto)</option>
                      {state.branches.map((b) => (
                        <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="prov-user-sem" className="block text-[11px] font-semibold text-slate-600">Semester</label>
                    <Select
                      id="prov-user-sem"
                      value={newUserSemId}
                      onChange={(e) => {
                        setNewUserSemId(e.target.value);
                        setNewUserBatchId('');
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">Default Semester (Sem 1)</option>
                      {state.semesters.map((s) => (
                        <option key={s.id} value={s.id}>{s.label}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="prov-user-batch" className="block text-[11px] font-semibold text-slate-600">Batch</label>
                    <Select
                      id="prov-user-batch"
                      value={newUserBatchId}
                      onChange={(e) => setNewUserBatchId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">Default Batch (Auto Match)</option>
                      {state.batches
                        .filter((bt) => (!newUserBranchId || bt.branchId === newUserBranchId) && (!newUserSemId || bt.semesterId === newUserSemId))
                        .map((bt) => (
                          <option key={bt.id} value={bt.id}>{bt.name}</option>
                        ))}
                    </Select>
                  </div>
                </div>
              )}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Granular Permissions (Optional presets)</span>
                  {newUserRole === 'STUDENT' && (
                    <button type="submit" disabled={actionBusy} className="min-h-[36px] rounded-lg bg-[#0061F2] px-4 py-1.5 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                      {actionBusy ? 'Creating...' : '+ Create Student User'}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    'student.sensitive.read',
                    'attendance.mark',
                    'documents.review',
                    'exam.configure',
                    'marks.manage',
                    'fee.configure',
                    'payment.reconcile',
                    'user.manage',
                    'system.manage',
                    'results.approve',
                    'results.publish',
                  ].map((perm) => {
                    const current = newUserPerms.split(',').map((x) => x.trim()).filter(Boolean);
                    const checked = current.includes(perm);
                    return (
                      <label key={perm} className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...new Set([...current, perm])]
                              : current.filter((x) => x !== perm);
                            setNewUserPerms(next.join(', '));
                          }}
                        />
                        <span className="font-mono">{perm}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </form>
          </Card>

          <Card
            title="System User Accounts & Granular Permissions"
            topAccent="blue"
            action={
              <div className="flex flex-wrap gap-2">
                <Select
                  id="user-role-filter"
                  aria-label="Filter users by role"
                  value={userRoleFilter}
                  onChange={(e) => {
                    setUserRoleFilter(e.target.value);
                    setUserPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="ALL">All Roles</option>
                  <option value="STUDENT">STUDENT</option>
                  <option value="FACULTY">FACULTY</option>
                  <option value="EXAMINATION">EXAMINATION</option>
                  <option value="ACCOUNTS">ACCOUNTS</option>
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                </Select>
                <input
                  id="user-search-input"
                  name="userSearch"
                  aria-label="Search users by name or email"
                  value={userSearch}
                  onChange={(e) => {
                    setUserSearch(e.target.value);
                    setUserPage(1);
                  }}
                  placeholder="Search user name or email..."
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs w-full sm:w-56"
                />
              </div>
            }
          >
            {(() => {
              const filteredUsers = state.users.filter((u) => {
                const q = userSearch.trim().toLowerCase();
                const matchQ = !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
                const matchR = userRoleFilter === 'ALL' || u.password === userRoleFilter;
                return matchQ && matchR;
              });
              const totalUserPages = Math.max(1, Math.ceil(filteredUsers.length / userPageSize));
              const safeUserPage = Math.min(userPage, totalUserPages);
              const paginatedUsers = filteredUsers.slice((safeUserPage - 1) * userPageSize, safeUserPage * userPageSize);
              return (
                <div className="space-y-3">
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">User</th>
                        <th className="px-4 py-2.5">Email</th>
                        <th className="px-4 py-2.5">Role</th>
                        <th className="px-4 py-2.5">Permissions</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                            No user accounts match your search or role filter.
                          </td>
                        </tr>
                      ) : (
                      paginatedUsers.map((u) => {
                        const backendRole = u.password || toBackendRole(u.role);
                        const isEditing = editUserId === u.id;
                        return (
                          <tr key={u.id}>
                            <td className="px-4 py-2.5 font-medium text-slate-900">{u.name}</td>
                            <td className="px-4 py-2.5 font-mono">{u.email}</td>
                            <td className="px-4 py-2.5 uppercase font-semibold text-[#0052CC]">
                              {isEditing ? (
                                <Select id={`edit-user-role-${u.id}`} aria-label={`Role for ${u.name}`} value={editUserRole} onChange={(e) => setEditUserRole(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                                  <option value="STUDENT">STUDENT</option>
                                  <option value="FACULTY">FACULTY</option>
                                  <option value="EXAMINATION">EXAMINATION</option>
                                  <option value="ACCOUNTS">ACCOUNTS</option>
                                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                                </Select>
                              ) : (
                                backendRole
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-slate-500">
                              {isEditing ? (
                                <div className="space-y-1.5">
                                  <input id={`edit-user-perms-${u.id}`} name={`editUserPerms_${u.id}`} aria-label={`Permissions for ${u.name}`} value={editUserPerms} onChange={(e) => setEditUserPerms(e.target.value)} placeholder="student.sensitive.read, ..." className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-mono" />
                                  <div className="flex flex-wrap gap-1">
                                    {['user.manage', 'system.manage', 'results.approve', 'results.publish', 'exam.configure', 'fee.configure', 'student.sensitive.read'].map((perm) => {
                                      const cur = editUserPerms.split(',').map((x) => x.trim()).filter(Boolean);
                                      const has = cur.includes(perm);
                                      return (
                                        <button
                                          key={perm}
                                          type="button"
                                          onClick={() =>
                                            setEditUserPerms(
                                              (has ? cur.filter((x) => x !== perm) : [...cur, perm]).join(', '),
                                            )
                                          }
                                          className={`rounded px-1.5 py-0.5 text-[10px] font-mono border ${has ? 'border-[#0061F2] bg-blue-50 text-[#0052CC]' : 'border-slate-200 bg-white text-slate-500'}`}
                                        >
                                          {has ? '✓ ' : '+ '}
                                          {perm}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              ) : (
                                <>
                                  {u.permissions.slice(0, 3).join(', ')}
                                  {u.permissions.length > 3 ? ` +${u.permissions.length - 3}` : ''}
                                </>
                              )}
                            </td>
                            <td className="px-4 py-2.5"><Badge tone={u.active ? 'green' : 'red'}>{u.active ? 'Active' : 'Inactive'}</Badge></td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              {u.id !== currentUser?.id && (
                                <div className="inline-flex flex-wrap items-center justify-end gap-2">
                                  {isEditing ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            await updateAdminUserApi(u.id, {
                                              role: editUserRole,
                                              permissions: editUserPerms.split(',').map((p) => p.trim()).filter(Boolean),
                                            });
                                            setEditUserId(null);
                                            await reloadAdminData();
                                            setToast(`Updated role/permissions for ${u.email}.`);
                                          } catch (err) {
                                            setToast(err instanceof Error ? err.message : 'Failed to update user access.');
                                          }
                                        }}
                                        className="rounded bg-emerald-600 px-2 py-1 font-semibold text-white"
                                      >
                                        Save
                                      </button>
                                      <button type="button" onClick={() => setEditUserId(null)} className="text-slate-500 hover:underline">Cancel</button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditUserId(u.id);
                                        setEditUserRole(backendRole);
                                        setEditUserPerms(u.permissions.join(', '));
                                      }}
                                      className="text-slate-700 font-semibold hover:underline"
                                    >
                                      Edit Role/Perms
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResetPwdUser({ id: u.id, email: u.email, name: u.name });
                                      setResetPwdValue('');
                                    }}
                                    className="text-amber-700 font-semibold hover:underline"
                                  >
                                    Reset Password
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await updateAdminUserApi(u.id, { active: !u.active });
                                        await reloadAdminData();
                                        setToast(`Updated active status for ${u.email} in PostgreSQL.`);
                                      } catch (err) {
                                        setToast(err instanceof Error ? err.message : 'Failed to update user.');
                                      }
                                    }}
                                    className="text-[#0061F2] font-semibold hover:underline"
                                  >
                                    {u.active ? 'Deactivate' : 'Activate'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await deleteAdminUserApi(u.id);
                                        await reloadAdminData();
                                        setToast(`Deleted user account ${u.email}.`);
                                      } catch (err) {
                                        setToast(err instanceof Error ? err.message : 'Cannot delete user.');
                                      }
                                    }}
                                    className="text-rose-600 font-semibold hover:underline"
                                  >
                                    Delete
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                      )}
                    </tbody>
                  </TableWrap>
                  <PaginationBar
                    page={safeUserPage}
                    pageSize={userPageSize}
                    total={filteredUsers.length}
                    itemLabel="users"
                    onPageChange={setUserPage}
                    onPageSizeChange={(nextSize) => {
                      setUserPageSize(nextSize);
                      setUserPage(1);
                    }}
                  />
                </div>
              );
            })()}
          </Card>

          <Modal
            open={!!resetPwdUser}
            onClose={() => { if (!resetPwdBusy) setResetPwdUser(null); }}
            title={resetPwdUser ? `Reset Password — ${resetPwdUser.name}` : 'Reset Password'}
            maxWidth="max-w-md"
          >
            {resetPwdUser && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (resetPwdValue.trim().length < 6) {
                    setToast('New password must be at least 6 characters.');
                    return;
                  }
                  setResetPwdBusy(true);
                  try {
                    await resetAdminUserPasswordApi(resetPwdUser.id, resetPwdValue.trim());
                    setToast(`Reset password for ${resetPwdUser.email}. User must change password on next sign-in.`);
                    setResetPwdUser(null);
                    setResetPwdValue('');
                  } catch (err) {
                    setToast(err instanceof Error ? err.message : 'Failed to reset user password.');
                  } finally {
                    setResetPwdBusy(false);
                  }
                }}
                className="space-y-4 text-xs"
              >
                <p className="text-slate-600">
                  Set a temporary password for <strong className="font-mono text-slate-900">{resetPwdUser.email}</strong>. Existing sessions will be revoked.
                </p>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Temporary Password (min 6 chars) *</label>
                  <input
                    type="password"
                    minLength={6}
                    required
                    value={resetPwdValue}
                    onChange={(e) => setResetPwdValue(e.target.value)}
                    placeholder="Enter temporary password"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" disabled={resetPwdBusy} onClick={() => setResetPwdUser(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700">Cancel</button>
                  <button type="submit" disabled={resetPwdBusy} className="rounded-lg bg-amber-600 px-4 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-60">
                    {resetPwdBusy ? 'Resetting...' : 'Reset Password'}
                  </button>
                </div>
              </form>
            )}
          </Modal>
        </div>
      )}

      {/* SYSTEM SETTINGS */}
      <KeepAliveTab active={tab === 'settings'}>
          <SectionHeader
            title="System Settings & Audit Oversight"
            description="Configurable institutional policies (thresholds, rounding, correction rights) and audit logs."
          />
          <PendingPolicyConfigPanel onToast={setToast} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Configurable Policy Rules" topAccent="blue">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const minNum = Number(minAtt);
                  const condNum = Number(condPct);
                  if (!Number.isFinite(minNum) || minNum < 0 || minNum > 100 || !Number.isFinite(condNum) || condNum < 0 || condNum > 100) {
                    setToast('Min Attendance % and Condonation Min % must be between 0 and 100.');
                    return;
                  }
                  if (condNum > minNum) {
                    setToast('Condonation Min % cannot exceed Min Attendance %.');
                    return;
                  }
                  const computed = computeAttendancePct(3, 4, rounding);
                  let gradeBands: GradeBand[];
                  try {
                    const parsed = JSON.parse(bandsText) as GradeBand[];
                    if (
                      !Array.isArray(parsed) ||
                      parsed.length === 0 ||
                      parsed.some((b) => typeof b.minPct !== 'number' || !Number.isFinite(b.minPct) || !b.grade || typeof b.passed !== 'boolean')
                    ) {
                      throw new Error('shape');
                    }
                    gradeBands = parsed;
                  } catch {
                    setToast('Grade bands must be a valid JSON array of { minPct: number, grade: string, passed: boolean } objects.');
                    return;
                  }
                  if (actionBusy) return;
                  setActionBusy(true);
                  try {
                    await Promise.all([
                      putInstitutionSettingApi('institution.name', instName.trim() || state.settings.institutionName),
                      putInstitutionSettingApi('institutionName', instName.trim() || state.settings.institutionName),
                      putInstitutionSettingApi('attendance.minAttendancePct', Number(minAtt)),
                      putInstitutionSettingApi('minAttendancePct', Number(minAtt)),
                      putInstitutionSettingApi('attendance.condonationMinPct', Number(condPct)),
                      putInstitutionSettingApi('roundingMethod', rounding),
                      putInstitutionSettingApi('facultyDirectCorrection', directCorr),
                      putInstitutionSettingApi('editWindowHours', Number(editWinHours) || 48),
                      putInstitutionSettingApi('attendance.overallCalculationMethod', overallCalc),
                      putInstitutionSettingApi('attendance.practicalCountingMode', practicalMode),
                      putInstitutionSettingApi('attendance.autoLockEnabled', autoLockOn),
                      putInstitutionSettingApi('attendance.autoLockAfterHours', Number(autoLockHrs) || 72),
                      putInstitutionSettingApi('attendance.statusConfigs', statusConfigs),
                      putInstitutionSettingApi('fees.examFeePaise', Math.round((Number(examFeeAmt) || 0) * 100)),
                      putInstitutionSettingApi('fees.condonationFeePaise', Math.round((Number(condFeeAmt) || 0) * 100)),
                      putInstitutionSettingApi('fees.revaluationFeePaise', Math.round((Number(revalFeeAmt) || 0) * 100)),
                      putInstitutionSettingApi('exams.revaluationWindowDays', Number(revalWindowDays) || 7),
                      putInstitutionSettingApi('exams.revaluationDiffThreshold', Number(revalDiffThreshold) || 5),
                      putInstitutionSettingApi('exams.resultApprovalRequired', resultApprovalReq),
                      putInstitutionSettingApi('notifications.channels', channelCfg),
                      putInstitutionSettingApi('grading.gradeBands', gradeBands),
                    ]);
                    await reloadAdminData();
                    setToast(`Global policy persisted to PostgreSQL (e.g. 3/4 rounds to ${computed}%, Exam fee ₹${Number(examFeeAmt) || 0}, revaluation fee ₹${Number(revalFeeAmt) || 0}, top band ${gradeBands[0]?.grade ?? '-'}).`);
                  } catch (err) {
                    setToast(err instanceof Error ? err.message : 'Failed to save settings.');
                  } finally {
                    setActionBusy(false);
                  }
                }}
                className="space-y-3 text-xs"
              >
                <div>
                  <label htmlFor="set-inst-name" className="block font-semibold text-slate-600 mb-1">Institution Name</label>
                  <input id="set-inst-name" name="instName" value={instName} onChange={(e) => setInstName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="set-min-att" className="block font-semibold text-slate-600 mb-1">Min Attendance %</label>
                    <input id="set-min-att" name="minAtt" type="number" value={minAtt} onChange={(e) => setMinAtt(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label htmlFor="set-cond-pct" className="block font-semibold text-slate-600 mb-1">Condonation Min %</label>
                    <input id="set-cond-pct" name="condPct" type="number" value={condPct} onChange={(e) => setCondPct(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label htmlFor="set-edit-win" className="block font-semibold text-slate-600 mb-1">Correction Window (hrs)</label>
                    <input id="set-edit-win" name="editWinHours" type="number" min={1} max={720} value={editWinHours} onChange={(e) => setEditWinHours(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="set-rounding" className="block font-semibold text-slate-600 mb-1">Rounding Method</label>
                    <Select id="set-rounding" value={rounding} onChange={(e) => setRounding(e.target.value as InstitutionSettings['roundingMethod'])} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="Round Nearest">Round Nearest</option>
                      <option value="Floor">Floor</option>
                      <option value="Ceil">Ceil</option>
                    </Select>
                  </div>
                  <div>
                    <label htmlFor="set-overall-calc" className="block font-semibold text-slate-600 mb-1">Overall Calculation</label>
                    <Select id="set-overall-calc" value={overallCalc} onChange={(e) => setOverallCalc(e.target.value as 'WEIGHTED' | 'SIMPLE_AVERAGE')} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="WEIGHTED">Weighted (Recommended)</option>
                      <option value="SIMPLE_AVERAGE">Simple Subject Average</option>
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="set-practical-mode" className="block font-semibold text-slate-600 mb-1">Lab / Practical Counting</label>
                    <Select id="set-practical-mode" value={practicalMode} onChange={(e) => setPracticalMode(e.target.value as 'PERIOD_WISE' | 'SESSION_WISE')} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="PERIOD_WISE">Period-Wise Weight</option>
                      <option value="SESSION_WISE">1 Count Per Session</option>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <label htmlFor="set-auto-lock-on" className="flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
                    <input id="set-auto-lock-on" name="autoLockOn" type="checkbox" checked={autoLockOn} onChange={(e) => setAutoLockOn(e.target.checked)} />
                    Enable Auto-Lock After Deadline
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor="set-auto-lock-hrs" className="text-slate-600">Deadline (hrs):</label>
                    <input id="set-auto-lock-hrs" name="autoLockHrs" type="number" min={1} max={720} value={autoLockHrs} onChange={(e) => setAutoLockHrs(Number(e.target.value))} className="w-20 rounded border border-slate-300 px-2 py-1" />
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <p className="font-semibold text-slate-700">Attendance Status Counting Policy</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {statusConfigs.map((cfg) => (
                      <label key={cfg.code} htmlFor={`set-att-cfg-${cfg.code}`} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                        <span className="font-medium text-slate-700">{cfg.label}</span>
                        <span className="inline-flex items-center gap-2">
                          <input
                            id={`set-att-cfg-${cfg.code}`}
                            name={`attCfg_${cfg.code}`}
                            type="checkbox"
                            disabled={cfg.code === 'Present' || cfg.code === 'Absent'}
                            checked={cfg.countsAsAttended}
                            onChange={(e) =>
                              setStatusConfigs((prev) =>
                                prev.map((x) =>
                                  x.code === cfg.code ? { ...x, countsAsAttended: e.target.checked, weight: e.target.checked ? 1.0 : 0.0 } : x
                                )
                              )
                            }
                          />
                          <span className="text-[11px] text-slate-500">{cfg.countsAsAttended ? `Counts (${cfg.weight})` : '0 credit'}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <p className="font-semibold text-slate-700">Examination Fees &amp; Grade Bands</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="set-exam-fee" className="block font-semibold text-slate-600 mb-1">Exam Fee (₹)</label>
                      <input id="set-exam-fee" name="examFeeAmt" type="number" min={0} value={examFeeAmt} onChange={(e) => setExamFeeAmt(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                    <div>
                      <label htmlFor="set-cond-fee" className="block font-semibold text-slate-600 mb-1">Condonation Fee (₹)</label>
                      <input id="set-cond-fee" name="condFeeAmt" type="number" min={0} value={condFeeAmt} onChange={(e) => setCondFeeAmt(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                    <div>
                      <label htmlFor="set-reval-fee" className="block font-semibold text-slate-600 mb-1">Revaluation Fee (₹)</label>
                      <input id="set-reval-fee" name="revalFeeAmt" type="number" min={0} value={revalFeeAmt} onChange={(e) => setRevalFeeAmt(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                    <div>
                      <label htmlFor="set-reval-win" className="block font-semibold text-slate-600 mb-1">Revaluation Window (days)</label>
                      <input id="set-reval-win" name="revalWindowDays" type="number" min={1} value={revalWindowDays} onChange={(e) => setRevalWindowDays(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                    <div>
                      <label htmlFor="set-reval-diff" className="block font-semibold text-slate-600 mb-1">Revaluation Diff Alert Threshold (marks)</label>
                      <input id="set-reval-diff" name="revalDiffThreshold" type="number" min={1} value={revalDiffThreshold} onChange={(e) => setRevalDiffThreshold(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                  </div>
                  <label htmlFor="set-res-approval" className="flex items-center gap-2 pt-1 text-slate-700 font-medium cursor-pointer">
                    <input
                      id="set-res-approval"
                      name="resultApprovalReq"
                      type="checkbox"
                      checked={resultApprovalReq}
                      onChange={(e) => setResultApprovalReq(e.target.checked)}
                    />
                    Require Principal / Admin Result Approval Before Publication
                  </label>
                  <div>
                    <p className="block font-semibold text-slate-600 mb-1">Notification Channels (In-Portal Delivery)</p>
                    <div className="flex flex-wrap gap-3 pt-1">
                      {(['IN_APP', 'EMAIL', 'SMS', 'PUSH'] as const).map((ch) => {
                        const channelLabels = { IN_APP: 'In-App', EMAIL: 'Email', SMS: 'SMS', PUSH: 'Push' } as const;
                        return (
                          <label key={ch} htmlFor={`set-ch-${ch}`} className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                            <input
                              id={`set-ch-${ch}`}
                              name={`channel_${ch}`}
                              type="checkbox"
                              checked={channelCfg[ch]}
                              onChange={(e) => setChannelCfg({ ...channelCfg, [ch]: e.target.checked })}
                              className="h-3.5 w-3.5"
                            />
                            <span className="font-semibold">{channelLabels[ch]}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="set-bands-json" className="block font-semibold text-slate-600 mb-1">Grade Bands (JSON - minPct / grade / passed)</label>
                    <textarea
                      id="set-bands-json"
                      name="bandsText"
                      rows={6}
                      value={bandsText}
                      onChange={(e) => setBandsText(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-[11px]"
                    />
                  </div>
                </div>
                <label htmlFor="set-direct-corr" className="flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input id="set-direct-corr" name="directCorr" type="checkbox" checked={directCorr} onChange={(e) => setDirectCorr(e.target.checked)} />
                  Allow Faculty Direct Attendance Correction without Admin approval
                </label>
                <button type="submit" disabled={actionBusy} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                  {actionBusy ? 'Saving...' : 'Save Institution Settings'}
                </button>
              </form>
            </Card>

            <Card
              title="Recent Global Audit Log"
              topAccent="cyan"
              action={
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const fresh = await listAuditLogsApi({
                          module: auditModuleFilter,
                          search: auditSearch,
                          from: auditFromDate,
                          to: auditToDate,
                          limit: 300,
                        });
                        setBackendAuditLogs(fresh);
                        setToast(`Loaded ${fresh.length} filtered audit log entry(ies).`);
                      } catch (err) {
                        setToast(err instanceof Error ? err.message : 'Failed to query audit logs.');
                      }
                    }}
                    className="rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-100"
                  >
                    Query Server
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const qs = new URLSearchParams();
                        if (auditModuleFilter !== 'ALL') qs.set('module', auditModuleFilter);
                        if (auditSearch.trim()) qs.set('search', auditSearch.trim());
                        if (auditFromDate) qs.set('from', auditFromDate);
                        if (auditToDate) qs.set('to', auditToDate);
                        qs.set('limit', '500');
                        await downloadAdminReportCsvApi(`/admin/audit-logs?${qs.toString()}`, 'admin_audit_logs_filtered.csv');
                        setToast('Filtered Audit Logs CSV exported.');
                      } catch (err) {
                        setToast(err instanceof Error ? err.message : 'Failed to export filtered audit logs.');
                      }
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Export Filtered CSV
                  </button>
                </div>
              }
            >
              <div className="mb-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs items-end">
                <div className="space-y-1">
                  <label htmlFor="audit-module-filter" className="block text-[11px] font-semibold text-slate-600">Module</label>
                  <Select
                    id="audit-module-filter"
                    value={auditModuleFilter}
                    onChange={(e) => {
                      setAuditModuleFilter(e.target.value);
                      setAuditPage(1);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="ALL">All Modules</option>
                    {Array.from(new Set(backendAuditLogs.map((a) => a.module))).map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="audit-search-input" className="block text-[11px] font-semibold text-slate-600">Search</label>
                  <input
                    id="audit-search-input"
                    name="auditSearch"
                    value={auditSearch}
                    onChange={(e) => {
                      setAuditSearch(e.target.value);
                      setAuditPage(1);
                    }}
                    placeholder="Filter action or actor..."
                    className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="audit-from-date" className="block text-[11px] font-semibold text-slate-600">From</label>
                  <input
                    id="audit-from-date"
                    name="auditFromDate"
                    type="date"
                    value={auditFromDate}
                    onChange={(e) => {
                      setAuditFromDate(e.target.value);
                      setAuditPage(1);
                    }}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="audit-to-date" className="block text-[11px] font-semibold text-slate-600">To</label>
                  <input
                    id="audit-to-date"
                    name="auditToDate"
                    type="date"
                    value={auditToDate}
                    onChange={(e) => {
                      setAuditToDate(e.target.value);
                      setAuditPage(1);
                    }}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>
              {(() => {
                const visibleLogs = backendAuditLogs.filter((a) => {
                  const q = auditSearch.trim().toLowerCase();
                  const tsDay = String(a.timestamp).slice(0, 10);
                  const matchM = auditModuleFilter === 'ALL' || a.module === auditModuleFilter;
                  const matchQ = !q || a.action.toLowerCase().includes(q) || a.actorName.toLowerCase().includes(q) || a.details.toLowerCase().includes(q);
                  const matchFrom = !auditFromDate || tsDay >= auditFromDate;
                  const matchTo = !auditToDate || tsDay <= auditToDate;
                  return matchM && matchQ && matchFrom && matchTo;
                });
                const totalAuditPages = Math.max(1, Math.ceil(visibleLogs.length / auditPageSize));
                const safeAuditPage = Math.min(auditPage, totalAuditPages);
                const pagedLogs = visibleLogs.slice((safeAuditPage - 1) * auditPageSize, safeAuditPage * auditPageSize);
                if (visibleLogs.length === 0) {
                  return <EmptyState title="No matching audit entries" description="Adjust filters or click Query Server to search historical logs." />;
                }
                return (
                  <div className="space-y-3">
                    <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 text-xs pr-1">
                      {pagedLogs.map((a) => (
                        <div key={a.id} className="py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#0061F2]">{a.action}</span>
                            <span className="text-[11px] text-slate-400 font-mono">{String(a.timestamp).slice(0, 19).replace('T', ' ')}</span>
                          </div>
                          <p className="text-slate-700">{a.details}</p>
                          {(a.oldValue || a.newValue) && (
                            <p className="text-[11px] font-mono text-amber-700">
                              {a.oldValue ?? '-'} → {a.newValue ?? '-'}
                            </p>
                          )}
                          <p className="text-[11px] text-slate-400">{a.actorName} ({a.module}){a.ipAddress ? ` - IP ${a.ipAddress}` : ''}</p>
                        </div>
                      ))}
                    </div>
                    <PaginationBar
                      page={safeAuditPage}
                      pageSize={auditPageSize}
                      total={visibleLogs.length}
                      itemLabel="audit entries"
                      onPageChange={setAuditPage}
                      onPageSizeChange={(nextSize) => {
                        setAuditPageSize(nextSize);
                        setAuditPage(1);
                      }}
                    />
                  </div>
                );
              })()}
            </Card>
          </div>
      </KeepAliveTab>

      <Modal open={!!inspectStudentId} onClose={() => { if (!stuModalSubmitting) { setInspectStudentId(null); setEditStuError(null); setStuLifecycleConfirm(false); setStuResetPwdConfirm(false); } }} title="Student Permanent Profile & Lifecycle" maxWidth="max-w-2xl">
        {(() => {
          const stu: Student | undefined = state.students.find((s) => s.id === inspectStudentId);
          if (!stu) return null;
          const certs = state.certificates.filter((c) => c.studentId === stu.id);
          const docs = state.documentSubmissions.filter((d) => d.studentId === stu.id);
          return (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 border border-slate-200">
                <div><span className="text-slate-500">Name:</span> <strong>{stu.name}</strong></div>
                <div><span className="text-slate-500">Roll No:</span> <strong className="font-mono">{stu.rollNumber}</strong></div>
                <div><span className="text-slate-500">Email:</span> <strong>{stu.institutionalEmail}</strong></div>
                <div><span className="text-slate-500">Current Status:</span> <Badge>{stu.status}</Badge></div>
                <div><span className="text-slate-500">Guardian:</span> <strong>{stu.guardianName ?? stu.emergencyContactName}</strong></div>
                <div><span className="text-slate-500">Emergency:</span> <strong>{stu.emergencyContactName} ({stu.emergencyContactRelation}) - <span className="whitespace-nowrap">{stu.emergencyContactNumber}</span></strong></div>
                <div><span className="text-slate-500">Certificates / Docs:</span> <strong>{certs.length} certs - {docs.length} docs</strong></div>
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => setStuResetPwdConfirm((v) => !v)}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    Reset Password
                  </button>
                </div>
              </div>

              {stuResetPwdConfirm && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2">
                  <p className="font-semibold text-amber-900">
                    Confirm password reset for {stu.name} ({stu.rollNumber})?
                  </p>
                  <p className="text-amber-800">
                    This restores their password to <code className="font-mono font-semibold">{DEFAULT_INITIAL_PASSWORD}</code>, revokes active sessions, and forces a password change on next login.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={stuModalSubmitting}
                      onClick={async () => {
                        setStuModalSubmitting(true);
                        try {
                          const res = await resetStudentPasswordAdminApi(stu.id);
                          setStuResetPwdConfirm(false);
                          setToast(`Password reset for ${res.rollNumber} (${res.email}) to ${DEFAULT_INITIAL_PASSWORD}.`);
                        } catch (err) {
                          const msg = err instanceof Error ? err.message : 'Failed to reset student password.';
                          setEditStuError(msg);
                          setToast(msg);
                        } finally {
                          setStuModalSubmitting(false);
                        }
                      }}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {stuModalSubmitting ? 'Resetting...' : 'Confirm Reset Password'}
                    </button>
                    <button
                      type="button"
                      disabled={stuModalSubmitting}
                      onClick={() => setStuResetPwdConfirm(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {editStuError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{editStuError}</span>
                </div>
              )}

              <form noValidate onSubmit={handleAdminEditStudentDetails} className="space-y-2.5 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
                <p className="font-semibold text-slate-800">Admin Authority: Modify Student Details (Semester, Branch &amp; Profile)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="inspect-stu-name" className="block text-[11px] font-semibold text-slate-600">Full Name</label>
                    <input id="inspect-stu-name" name="inspectStuName" value={editStuName} onChange={(e) => { setEditStuName(e.target.value); setEditStuError(null); }} placeholder="Full Name" className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="inspect-stu-email" className="block text-[11px] font-semibold text-slate-600">Institutional Email</label>
                    <input id="inspect-stu-email" name="inspectStuEmail" type="email" value={editStuEmail} onChange={(e) => { setEditStuEmail(e.target.value); setEditStuError(null); }} placeholder="Institutional Email" className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="inspect-stu-mobile" className="block text-[11px] font-semibold text-slate-600">Mobile Number</label>
                    <input id="inspect-stu-mobile" name="inspectStuMobile" type="tel" value={editStuMobile} onChange={(e) => { setEditStuMobile(e.target.value); setEditStuError(null); }} placeholder="Mobile" className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="inspect-stu-guardian" className="block text-[11px] font-semibold text-slate-600">Guardian Name</label>
                    <input id="inspect-stu-guardian" name="inspectStuGuardian" value={editStuGuardian} onChange={(e) => { setEditStuGuardian(e.target.value); setEditStuError(null); }} placeholder="Guardian Name" className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="inspect-stu-branch" className="block text-[11px] font-semibold text-slate-600">Branch</label>
                    <Select
                      id="inspect-stu-branch"
                      value={editStuBranchId}
                      onChange={(e) => {
                        const nextBranchId = e.target.value;
                        setEditStuBranchId(nextBranchId);
                        const matched = state.batches.filter((bt) => bt.branchId === nextBranchId && bt.semesterId === editStuSemId);
                        if (matched.length > 0 && !matched.some((b) => b.id === editStuBatchId)) {
                          setEditStuBatchId(matched[0].id);
                        }
                      }}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      {state.branches.map((b) => <option key={b.id} value={b.id}>{b.code} - {b.name}</option>)}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="inspect-stu-sem" className="block text-[11px] font-semibold text-slate-600">Semester</label>
                    <Select
                      id="inspect-stu-sem"
                      value={editStuSemId}
                      onChange={(e) => {
                        const nextSemId = e.target.value;
                        setEditStuSemId(nextSemId);
                        const matched = state.batches.filter((bt) => bt.branchId === editStuBranchId && bt.semesterId === nextSemId);
                        if (matched.length > 0 && !matched.some((b) => b.id === editStuBatchId)) {
                          setEditStuBatchId(matched[0].id);
                        }
                      }}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      {state.semesters.map((sm) => <option key={sm.id} value={sm.id}>{sm.label}</option>)}
                    </Select>
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="inspect-stu-batch" className="block text-[11px] font-semibold text-slate-600">Batch / Section</label>
                    <Select id="inspect-stu-batch" value={editStuBatchId} onChange={(e) => setEditStuBatchId(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5">
                      {(() => {
                        const matchedBatches = state.batches.filter(
                          (bt) => (!editStuBranchId || bt.branchId === editStuBranchId) && (!editStuSemId || bt.semesterId === editStuSemId),
                        );
                        const list = matchedBatches.length > 0 ? matchedBatches : state.batches;
                        return list.map((bt) => <option key={bt.id} value={bt.id}>{bt.name}</option>);
                      })()}
                    </Select>
                  </div>
                  <div className="flex items-end">
                    <button type="submit" disabled={stuModalSubmitting} className="w-full rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                      {stuModalSubmitting ? 'Saving...' : 'Save Modifications'}
                    </button>
                  </div>
                </div>
              </form>

              <form noValidate onSubmit={handleTransitionStudentLifecycle} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <p className="font-semibold text-slate-800">Lifecycle Status Transition (Preserves Academic History)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Select
                    value={lifecycleNextStatus}
                    onChange={(e) => {
                      setLifecycleNextStatus(e.target.value as StudentLifecycleStatus);
                      setStuLifecycleConfirm(false);
                      setEditStuError(null);
                    }}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="Active">Active (Reactivate)</option>
                    <option value="Passed Out">Passed Out (Graduated)</option>
                    <option value="Discontinued">Discontinued</option>
                    <option value="Transferred">Transferred</option>
                    <option value="Suspended">Suspended</option>
                  </Select>
                  <input
                    value={lifecycleReason}
                    onChange={(e) => {
                      setLifecycleReason(e.target.value);
                      setEditStuError(null);
                    }}
                    placeholder="Mandatory transition reason..."
                    className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                {stuLifecycleConfirm ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
                    <span>
                      Confirm changing <strong>{stu.name}</strong> from <strong>{stu.status}</strong> to <strong>{lifecycleNextStatus}</strong>?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={stuModalSubmitting}
                        onClick={() => setStuLifecycleConfirm(false)}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={stuModalSubmitting}
                        className="rounded bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {stuModalSubmitting ? 'Applying...' : 'Confirm Transition'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="submit" disabled={stuModalSubmitting} className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                    Apply Lifecycle Transition
                  </button>
                )}
              </form>

              <div>
                <p className="font-semibold text-slate-700 mb-1">Profile & Status History ({stu.profileHistory.length + inspectStatusHistory.length})</p>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded border border-slate-200 px-3">
                  {inspectStatusHistory.map((sh) => (
                    <div key={sh.id} className="py-1.5">
                      <span className="font-semibold">{sh.previousStatus} → {sh.newStatus}</span> - {sh.reason} ({sh.changedBy}, {sh.changedAt})
                    </div>
                  ))}
                  {stu.profileHistory.map((ph) => (
                    <div key={ph.id} className="py-1.5">
                      <span className="font-semibold">{ph.field}:</span> {ph.previousValue} → {ph.newValue} ({ph.modifiedBy})
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* CERTIFICATE PREVIEW MODAL */}
      <Modal
        open={!!previewAdminCert}
        onClose={() => setPreviewAdminCert(null)}
        title={previewAdminCert ? `Certificate Preview - ${previewAdminCert.certificateNo}` : 'Certificate Preview'}
        maxWidth="max-w-3xl"
      >
        {previewAdminCert && (() => {
          const stu = state.students.find((s) => s.id === previewAdminCert.studentId);
          const crs = state.courses.find((c) => c.id === stu?.courseId);
          const br = state.branches.find((b) => b.id === stu?.branchId);
          const ay = state.academicYears.find((y) => y.id === stu?.academicYearId);
          const sem = state.semesters.find((x) => x.id === stu?.semesterId);
          return (
            <div className="space-y-4">
              <CertificatePreviewCard
                certificateNo={previewAdminCert.certificateNo}
                title={previewAdminCert.title}
                certificateType={previewAdminCert.type}
                issuedDate={previewAdminCert.issuedAt}
                studentName={stu?.name}
                rollNumber={stu?.rollNumber}
                registrationNumber={stu?.registrationNumber}
                courseName={crs?.name}
                branchName={br?.name}
                academicYearLabel={ay?.label}
                semesterLabel={sem?.label}
                studentStatus={stu?.status}
                authorizedBy={currentUser?.name ?? 'Academic Administrator'}
                mode={previewAdminCert.source}
                uploadedFileName={previewAdminCert.fileName}
                institutionName={state.settings.institutionName}
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewAdminCert(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                {previewAdminCert.signedUrl && (
                  <button
                    type="button"
                    onClick={() => void openProtectedFile(previewAdminCert.signedUrl, previewAdminCert.fileName)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                  >
                    <Download className="h-3.5 w-3.5" /> Open Stored File
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* REVOKE CERTIFICATE CONFIRMATION MODAL */}
      <Modal
        open={!!revokeCertTarget}
        onClose={() => {
          if (!revokingCert) setRevokeCertTarget(null);
        }}
        title={revokeCertTarget ? `Revoke Certificate — ${revokeCertTarget.certificateNo}` : 'Revoke Certificate'}
      >
        {revokeCertTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setRevokingCert(true);
              try {
                await revokeCertificateAdminApi(
                  revokeCertTarget.id,
                  revokeCertReason.trim() || 'Revoked by Administration',
                );
                await reloadAdminData();
                setToast(`Certificate ${revokeCertTarget.certificateNo} revoked.`);
                setRevokeCertTarget(null);
                setRevokeCertReason('');
              } catch (err) {
                setToast(err instanceof Error ? err.message : 'Failed to revoke certificate.');
              } finally {
                setRevokingCert(false);
              }
            }}
            className="space-y-4 text-xs"
          >
            <p className="text-slate-600">
              Revoke <span className="font-semibold text-slate-900">{revokeCertTarget.title}</span> ({revokeCertTarget.certificateNo})? This notifies the student and marks the certificate as Revoked.
            </p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Revocation Reason *</label>
              <input
                value={revokeCertReason}
                onChange={(e) => setRevokeCertReason(e.target.value)}
                required
                placeholder="e.g., Superseded by updated marks/details or clerical error"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={revokingCert}
                onClick={() => setRevokeCertTarget(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={revokingCert}
                className="rounded-lg bg-rose-600 px-4 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {revokingCert ? 'Revoking...' : 'Confirm Revoke'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </DashboardShell>
  );
}
