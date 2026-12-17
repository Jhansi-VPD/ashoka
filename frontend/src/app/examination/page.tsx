'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Archive,
  Award,
  Ban,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Printer,
  RefreshCw,
  Settings,
  ShieldCheck,
  Ticket,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
import {
  ActionTile,
  Badge,
  Card,
  EmptyState,
  KeepAliveTab,
  Modal,
  NotificationTimeline,
  SectionHeader,
  StatCard,
  TabPanelFallback,
  TableWrap,
  Toast,
  WelcomeBanner,
  Select,
} from '@/components/ui/SharedUI';
import { roleDashboardPath, useCms } from '@/context/CmsContext';
import { buildSeatingTemplate, parseSeatingWorkbook } from '@/lib/seatingExcel';
import {
  AcademicCalendarEventApi,
  BulkSeatingConfigApi,
  BulkSeatingPreviewApi,
  ExamSettingsApi,
  ExamShiftConfigApi,
  SeatingInfrastructureRow,
  approveExamCondonationApi,
  approveExamSeatingApi,
  approveStudentRequestAdminApi,
  bulkApproveSeatingApi,
  bulkGenerateSeatingApi,
  bulkImportExamMarksApi,
  completeRevaluationAdminApi,
  correctPublishedMarkApi,
  createCircularApi,
  createIaComponentApi,
  createPlannedExamApi,
  dedupePortalLoad,
  downloadBulkHallTicketsApi,
  downloadPrintableSeatingPdfApi,
  fetchBackendNotificationsApi,
  fetchMasterRefsApi,
  generateExamSeatingApi,
  generateHallTicketsLegacyApi,
  generateOneClickScheduleApi,
  getApprovedCalendarWindowsApi,
  getBulkSeatingConfigApi,
  getBulkSeatingPreviewApi,
  getExamSettingsApi,
  getSubjectIaComponentsApi,
  getSubjectIaResultsApi,
  importIaAssignmentMarkApi,
  importSeatingInfrastructureApi,
  listBackendExaminationsApi,
  listBatchesApi,
  listExamDayAttendanceApi,
  listExamEligibilityApi,
  listExamHallTicketsApi,
  listExamMarksApi,
  listExamRegistrationsApi,
  listExamRoomsApi,
  listExamSeatingApi,
  listExamShiftsApi,
  listExamTimetableSlotsApi,
  listRevaluationsAdminApi,
  listStudentRequestsAdminApi,
  listStudentsAdminApi,
  listSupplementaryExamsAdminApi,
  markBackendNotificationReadApi,
  publishExamNotificationApi,
  publishHallTicketsBatchApi,
  reassignExamSeatApi,
  recordExamDayAttendanceApi,
  rejectStudentRequestAdminApi,
  reviewExamMarksBatchApi,
  reviewRevaluationAdminApi,
  revokeHallTicketApi,
  runEligibilityCheckApi,
  submitExamMarksBatchApi,
  updateExamTimetableSlotApi,
  updatePlannedExamApi,
  upsertExamMarkApi,
  verifyHallTicketApi,
} from '@/lib/apiClient';
import {
  computeGradePoint,
  computeRoomGridSeat,
  computeWeightedSgpa,
  DEFAULT_ATTENDANCE_STATUS_CONFIGS,
  DEFAULT_GRADE_BANDS,
  formatCurrency,
  isEligibilityPassingStatus,
  downloadCsv,
} from '@/lib/cmsUtils';
import {
  CmsState,
  Examination,
  ExamStatus,
  HallTicket,
  MarksRecord,
  NotificationItem,
  ResultCase,
  SeatingPolicy,
  Student,
  StudentLifecycleStatus,
} from '@/types/cms';

const ExamPlanningTimetablePanel = dynamic(
  () => import('@/components/calendar/ExamPlanningTimetablePanel').then((m) => m.ExamPlanningTimetablePanel),
  { loading: () => <TabPanelFallback /> },
);
const PublishedScheduleAndCalendarPanel = dynamic(
  () => import('@/components/calendar/PublishedScheduleAndCalendarPanel').then((m) => m.PublishedScheduleAndCalendarPanel),
  { loading: () => <TabPanelFallback /> },
);
const ControllerStagesPanel = dynamic(
  () => import('@/components/exam/ControllerStagesPanel').then((m) => m.ControllerStagesPanel),
  { loading: () => <TabPanelFallback /> },
);
const BulkResultsProcessing = dynamic(
  () => import('@/components/exam/BulkResultsProcessing').then((m) => m.BulkResultsProcessing),
  { loading: () => <TabPanelFallback /> },
);
const ExamAdminElectiveQueuePanel = dynamic(
  () => import('@/components/exam/TechSpecV2Panels').then((m) => m.ExamAdminElectiveQueuePanel),
  { loading: () => <TabPanelFallback /> },
);
const ExamShiftAndDraftBatchPanel = dynamic(
  () => import('@/components/exam/TechSpecV2Panels').then((m) => m.ExamShiftAndDraftBatchPanel),
  { loading: () => <TabPanelFallback /> },
);
const PassedOutArchiveSearchPanel = dynamic(
  () => import('@/components/exam/TechSpecV2Panels').then((m) => m.PassedOutArchiveSearchPanel),
  { loading: () => <TabPanelFallback /> },
);
const ExamFacultyBridge = dynamic(
  () => import('@/components/admin/ExamFacultyBridge').then((m) => m.ExamFacultyBridge),
  { loading: () => <TabPanelFallback /> },
);
const ExamCompletionStatus = dynamic(
  () => import('@/components/faculty/ExamCompletionStatus').then((m) => m.ExamCompletionStatus),
  { loading: () => <TabPanelFallback /> },
);
const MalpracticeCasePanel = dynamic(
  () => import('@/components/faculty/MalpracticeCasePanel').then((m) => m.MalpracticeCasePanel),
  { loading: () => <TabPanelFallback /> },
);
const SessionManagement = dynamic(
  () => import('@/components/faculty/SessionManagement').then((m) => m.SessionManagement),
  { loading: () => <TabPanelFallback /> },
);
const QuestionPaperPanel = dynamic(
  () => import('@/components/faculty/QuestionPaperPanel').then((m) => m.QuestionPaperPanel),
  { loading: () => <TabPanelFallback /> },
);
const PracticalPanel = dynamic(
  () => import('@/components/faculty/PracticalPanel').then((m) => m.PracticalPanel),
  { loading: () => <TabPanelFallback /> },
);
const PhotocopyPanel = dynamic(
  () => import('@/components/faculty/PhotocopyPanel').then((m) => m.PhotocopyPanel),
  { loading: () => <TabPanelFallback /> },
);
const GraceMarkPanel = dynamic(
  () => import('@/components/faculty/GraceMarkPanel').then((m) => m.GraceMarkPanel),
  { loading: () => <TabPanelFallback /> },
);
const RemunerationPanel = dynamic(
  () => import('@/components/faculty/RemunerationPanel').then((m) => m.RemunerationPanel),
  { loading: () => <TabPanelFallback /> },
);
const HallTicketView = dynamic(
  () => import('@/components/ui/PrintableDocs').then((m) => m.HallTicketView),
);
const MarksMemoView = dynamic(
  () => import('@/components/ui/PrintableDocs').then((m) => m.MarksMemoView),
);
const ExaminerWorkspacePanel = dynamic(
  () => import('@/components/faculty/ExaminerWorkspacePanel').then((m) => m.ExaminerWorkspacePanel),
  { loading: () => <TabPanelFallback /> },
);
const ExaminerReportsPanel = dynamic(
  () => import('@/components/exam/ExaminerReportsPanel').then((m) => m.ExaminerReportsPanel),
  { loading: () => <TabPanelFallback /> },
);

const EXAM_STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Registration Open',
  REGISTRATION_OPEN: 'Registration Open',
  REGISTRATION_CLOSED: 'Registration Closed',
  ELIGIBILITY_EVALUATED: 'Eligibility Evaluated',
  TIMETABLE_SEATING_APPROVED: 'Timetable & Seating Approved',
  COMPLETED: 'Completed',
  RESULTS_PUBLISHED: 'Results Published',
  CONFIRMED: 'Confirmed',
  PENDING: 'Pending',
  PAID: 'Paid',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
  ELIGIBLE: 'Eligible',
  APPROVED_OVERRIDE: 'Approved Override',
  ATTENDANCE_SHORTAGE: 'Attendance Shortage',
  FEE_PENDING: 'Fee Due',
  ATTENDANCE_AND_FEE_BLOCK: 'Attendance & Fee Block',
  REVIEW_REQUIRED: 'Review Required',
  SUBMITTED: 'Submitted',
  REVIEWED: 'Reviewed',
  PRESENT: 'Present',
  ABSENT: 'Absent',
  MALPRACTICE: 'Malpractice',
  WITHHELD: 'Withheld',
  EXEMPTED: 'Exempted',
  ACTIVE: 'Active',
  PASSED_OUT: 'Passed Out',
  DISCONTINUED: 'Discontinued',
  SUSPENDED: 'Suspended',
  DETAINED: 'Detained',
  NONE: 'None',
  REQUESTED: 'Requested',
  APPROVED_AND_PAID: 'Approved & Paid',
  EXAM: 'Exam',
  GENERAL: 'General',
  FEE: 'Fee',
  ATTENDANCE: 'Attendance',
  DOCUMENT: 'Document',
  CERTIFICATE: 'Certificate',
};

const MARKS_STATUS_LABEL: Record<string, MarksRecord['status']> = {
  DRAFT: 'Draft',
  Draft: 'Draft',
  SUBMITTED: 'Submitted',
  Submitted: 'Submitted',
  REVIEWED: 'Reviewed',
  Reviewed: 'Reviewed',
  HOD_VERIFIED: 'Reviewed',
  APPROVED: 'Approved',
  Approved: 'Approved',
  PUBLISHED: 'Published',
  Published: 'Published',
};

const REG_STATUS_LABEL: Record<string, 'Pending Payment' | 'Confirmed' | 'Withdrawn' | 'Rejected' | 'Cancelled'> = {
  PENDING_PAYMENT: 'Pending Payment',
  'Pending Payment': 'Pending Payment',
  CONFIRMED: 'Confirmed',
  Confirmed: 'Confirmed',
  VERIFIED: 'Confirmed',
  Verified: 'Confirmed',
  WITHDRAWN: 'Withdrawn',
  Withdrawn: 'Withdrawn',
  REJECTED: 'Rejected',
  Rejected: 'Rejected',
  CANCELLED: 'Cancelled',
  Cancelled: 'Cancelled',
};

const HALL_TICKET_STATUS_LABEL: Record<string, HallTicket['status']> = {
  GENERATED: 'Generated',
  Generated: 'Generated',
  VERIFIED: 'Verified',
  Verified: 'Verified',
  PUBLISHED: 'Published',
  Published: 'Published',
  BLOCKED: 'Blocked',
  Blocked: 'Blocked',
  REVOKED: 'Revoked',
  Revoked: 'Revoked',
};

const ROOM_STATUS_LABEL: Record<string, 'Available' | 'Maintenance'> = {
  AVAILABLE: 'Available',
  Available: 'Available',
  MAINTENANCE: 'Maintenance',
  Maintenance: 'Maintenance',
};

const toExamUiStatus = (s?: string | null): string => {
  if (!s) return '';
  return EXAM_STATUS_LABEL[s] ?? s;
};

const toMarksUiStatus = (s?: string | null): MarksRecord['status'] => {
  if (!s) return 'Draft';
  return MARKS_STATUS_LABEL[s] ?? 'Draft';
};

const toRegistrationUiStatus = (s?: string | null): string => {
  if (!s) return 'Confirmed';
  return REG_STATUS_LABEL[s] ?? s;
};

const toHallTicketUiStatus = (s?: string | null): HallTicket['status'] => {
  if (!s) return 'Generated';
  return HALL_TICKET_STATUS_LABEL[s] ?? 'Generated';
};

const toRoomUiStatus = (s?: string | null): 'Available' | 'Maintenance' => {
  if (!s) return 'Available';
  return ROOM_STATUS_LABEL[s] ?? 'Available';
};

const toBackendExamStatus = (s: ExamStatus): string => {
  if (s === 'Draft') return 'DRAFT';
  if (s === 'Registration Open') return 'REGISTRATION_OPEN';
  if (s === 'Registration Closed') return 'REGISTRATION_CLOSED';
  if (s === 'Eligibility Evaluated') return 'ELIGIBILITY_EVALUATED';
  if (s === 'Timetable & Seating Approved') return 'TIMETABLE_SEATING_APPROVED';
  if (s === 'Results Published') return 'RESULTS_PUBLISHED';
  return 'COMPLETED';
};

const EMPTY_EXAM_STATE: CmsState = {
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

const LIFECYCLE_STEPS: ExamStatus[] = [
  'Draft',
  'Registration Open',
  'Registration Closed',
  'Eligibility Evaluated',
  'Timetable & Seating Approved',
  'Completed',
  'Results Published',
];

// Open the exam that carries real work (registration, timetable, seats), not a draft.
const pickPortalExamId = (
  exams: Array<{ id: string; status?: string }>,
  keepId?: string,
): string => {
  if (keepId && exams.some((e) => e.id === keepId)) return keepId;
  const usable = exams.find((e) => e.status && e.status !== 'DRAFT');
  return usable?.id ?? exams[0]?.id ?? '';
};

export default function ExaminationDashboardPage() {
  const { currentUser, hydrated } = useCms();
  const router = useRouter();
  const [liveState, setLiveState] = useState<CmsState>(EMPTY_EXAM_STATE);
  const state = liveState;
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);
  const [examPortalLoaded, setExamPortalLoaded] = useState(false);
  const [examLoadError, setExamLoadError] = useState<string | null>(null);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [eligFilter, setEligFilter] = useState<'ALL' | 'ELIGIBLE' | 'BLOCKED'>('ALL');
  const [seatingPolicy, setSeatingPolicy] = useState<SeatingPolicy>('CONSECUTIVE');
  const [seatingSlotScope, setSeatingSlotScope] = useState<string>('ALL');
  const [importRows, setImportRows] = useState<SeatingInfrastructureRow[]>([]);
  const [importIssues, setImportIssues] = useState<Array<{ sheet: string; row: number; message: string }>>([]);
  const [importSummary, setImportSummary] = useState<{ sheets: string; rooms: number; seats: number } | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [seatSearch, setSeatSearch] = useState('');
  const [seatSubjectFilter, setSeatSubjectFilter] = useState('ALL');
  const [seatRoomFilter, setSeatRoomFilter] = useState('ALL');
  const [gridViewSlotId, setGridViewSlotId] = useState<string>('');
  const [gridViewRoomId, setGridViewRoomId] = useState<string>('');
  const [bulkDownloadBusy, setBulkDownloadBusy] = useState<'pdf' | 'zip' | null>(null);
  const [bulkSeatingConfig, setBulkSeatingConfig] = useState<BulkSeatingConfigApi | null>(null);
  const [bulkSeatingPreview, setBulkSeatingPreview] = useState<BulkSeatingPreviewApi | null>(null);
  const [bulkSeatingPolicy, setBulkSeatingPolicy] = useState<'INTERLEAVED' | 'ALTERNATE' | 'CONSECUTIVE' | 'RANDOM' | 'SUBJECT_WISE_GROUPED' | 'MIXED_CHECKERBOARD_2D'>('INTERLEAVED');
  const [bulkSeatingAdjacency, setBulkSeatingAdjacency] = useState<'HORIZONTAL' | 'CHECKERBOARD_2D'>('HORIZONTAL');
  const [bulkSeatingCentreId, setBulkSeatingCentreId] = useState<string>('');
  const [bulkSeatingSlotIds, setBulkSeatingSlotIds] = useState<string[]>([]);
  const [bulkSeatingBusy, setBulkSeatingBusy] = useState<string>('');
  const [printableRoomId, setPrintableRoomId] = useState<string>('');

  // Revaluation review state
  const [revalCompleteId, setRevalCompleteId] = useState<string | null>(null);
  const [revalMarksInput, setRevalMarksInput] = useState('');

  // Exam-day operations state
  const [examDaySlotId, setExamDaySlotId] = useState('');
  const [examDayRoomId, setExamDayRoomId] = useState('');
  const [examDayDraft, setExamDayDraft] = useState<
    Record<string, { status: 'Present' | 'Absent' | 'Malpractice'; note: string }>
  >({});

  // Single-student hall ticket generation
  const [singleTicketStudentId, setSingleTicketStudentId] = useState('');
  const [singleTicketBusy, setSingleTicketBusy] = useState(false);

  // New exam form (Academic Calendar window integrated)
  const [newExamName, setNewExamName] = useState('');
  const [newExamAyId, setNewExamAyId] = useState('');
  const [newExamPattern, setNewExamPattern] = useState<'MID_1' | 'MID_2' | 'SEMESTER_EXAM' | 'PRACTICAL' | 'SUPPLEMENTARY'>('MID_1');
  const [newExamBranchId, setNewExamBranchId] = useState('');
  const [newExamSem, setNewExamSem] = useState('');
  const [newExamRegEnd, setNewExamRegEnd] = useState('');
  const [newExamStart, setNewExamStart] = useState('');
  const [newExamEnd, setNewExamEnd] = useState('');
  const [newExamFee, setNewExamFee] = useState<number | ''>('');
  const [newExamWindows, setNewExamWindows] = useState<AcademicCalendarEventApi[]>([]);
  const [newExamSelectedWindowId, setNewExamSelectedWindowId] = useState('');
  const [newExamOverride, setNewExamOverride] = useState(false);
  const [newExamOverrideReason, setNewExamOverrideReason] = useState('');

  // Notification form
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMsg, setNotifMsg] = useState('');
  const [notifBranchId, setNotifBranchId] = useState('all');
  const [notifSemId, setNotifSemId] = useState('all');
  const [notifIncludeFaculty, setNotifIncludeFaculty] = useState(true);

  // Individual marks form
  const [markStudentId, setMarkStudentId] = useState('');
  const [markSubjectId, setMarkSubjectId] = useState('');

  const lastExamLoadedUserRef = useRef<string | null>(null);
  const lastExamSecondaryUserRef = useRef<string | null>(null);
  const currentUserId = currentUser?.id ?? null;
  const currentUserRole = currentUser?.role ?? null;

  const fetchActiveExamSlices = useCallback(async (
    activeId: string,
    suppRaw: Awaited<ReturnType<typeof listSupplementaryExamsAdminApi>> = [],
  ) => {
    if (!activeId) return null;
    const [regsRes, eligRes, slotsRes, seatRes, examDayRes, ticketsRes, marksRes] = await Promise.allSettled([
      listExamRegistrationsApi(activeId),
      listExamEligibilityApi(activeId),
      listExamTimetableSlotsApi(activeId),
      listExamSeatingApi(activeId),
      listExamDayAttendanceApi(activeId),
      listExamHallTicketsApi(activeId),
      listExamMarksApi(activeId),
    ]);
    const regsRaw = regsRes.status === 'fulfilled' ? regsRes.value : [];
    const eligRaw = eligRes.status === 'fulfilled' ? eligRes.value : [];
    const slotsRaw = slotsRes.status === 'fulfilled' ? slotsRes.value : [];
    const seatRaw = seatRes.status === 'fulfilled' ? seatRes.value : [];
    const examDayRaw = examDayRes.status === 'fulfilled' ? examDayRes.value : [];
    const ticketsRaw = ticketsRes.status === 'fulfilled' ? ticketsRes.value : [];
    const marksRaw = marksRes.status === 'fulfilled' ? marksRes.value : [];

    return {
      examRegistrations: [
        ...regsRaw
          .filter((r) => toRegistrationUiStatus(r.status) !== 'Withdrawn')
          .map((r) => ({
            id: r.id,
            examId: activeId,
            studentId: r.studentId,
            applicationNo: r.applicationNo,
            registeredAt: r.registeredAt ? String(r.registeredAt).slice(0, 10) : '',
            subjectIds: Array.isArray(r.subjectIds) ? r.subjectIds : [],
            feePaid: r.feePaid,
            status: (toRegistrationUiStatus(r.status) === 'Pending Payment' ? 'Pending Payment' : 'Confirmed') as 'Pending Payment' | 'Confirmed',
          })),
        ...suppRaw.flatMap((se) =>
          (se.registrations ?? [])
            .filter((r) => !regsRaw.some((existing) => existing.id === r.id) && toRegistrationUiStatus(r.status) !== 'Withdrawn')
            .map((r) => ({
              id: r.id,
              examId: se.id,
              studentId: (r as { studentId?: string }).studentId ?? r.student.id,
              applicationNo: r.applicationNo ?? `SUP-${r.id.slice(0, 6).toUpperCase()}`,
              registeredAt: '',
              subjectIds: Array.isArray(r.subjectIds) ? r.subjectIds : [],
              feePaid: r.feePaid ?? toRegistrationUiStatus(r.status) === 'Confirmed',
              status: (toRegistrationUiStatus(r.status) === 'Pending Payment' ? 'Pending Payment' : 'Confirmed') as 'Pending Payment' | 'Confirmed',
            })),
        ),
      ],
      eligibilityRecords: eligRaw.map((el) => ({
        id: el.id,
        examId: activeId,
        studentId: el.studentId,
        subjectId: el.subjectId,
        attendedClasses: el.attendedClasses ?? 0,
        conductedClasses: el.conductedClasses ?? 0,
        attendancePct: el.attendancePct,
        requiredPct: el.requiredPct ?? 75,
        feeCleared: el.feeCleared,
        status: toExamUiStatus(el.status) as 'Eligible' | 'Attendance Shortage' | 'Fee Due' | 'Approved Override',
        condonationStatus: (toExamUiStatus(el.condonationStatus) as 'None' | 'Requested' | 'Approved & Paid' | 'Rejected') || 'None',
        outstandingFeeAmount: Math.round((el.outstandingFeePaise ?? 0) / 100),
        reasonCode: el.reasonCode ?? '',
        evaluatedAt: '',
      })),
      timetableSlots: slotsRaw.map((s) => ({
        id: s.id,
        examId: s.examId,
        subjectId: s.subjectId,
        date: s.date,
        shift: s.shift as 'Morning (09:30 - 12:30)' | 'Afternoon (14:00 - 17:00)',
        approved: s.approved,
      })),
      seatingAllocations: seatRaw.map((a) => ({
        id: a.id,
        examId: a.examId,
        slotId: a.slotId,
        roomId: a.roomId,
        studentId: a.studentId,
        seatNumber: a.seatNumber,
        rowLabel: a.rowLabel ?? undefined,
        colNumber: a.colNumber ?? undefined,
        approved: a.approved,
      })),
      examDayAttendance: examDayRaw.map((d) => ({
        id: d.id,
        examId: d.examId,
        slotId: d.slotId,
        roomId: d.roomId,
        studentId: d.studentId,
        status: (toExamUiStatus(d.status) as 'Present' | 'Absent' | 'Malpractice') || 'Present',
        incidentNote: d.incidentNote ?? undefined,
        recordedBy: d.recordedBy,
        recordedAt: d.recordedAt,
      })),
      hallTickets: ticketsRaw.map((t) => ({
        id: t.id,
        examId: t.examId,
        studentId: t.studentId,
        ticketNumber: t.ticketNumber,
        generatedAt: t.generatedAt.slice(0, 10),
        status: toHallTicketUiStatus(t.status),
        verifiedBy: t.verifiedBy ?? undefined,
        revokeReason: t.revokeReason ?? undefined,
        version: t.version ?? 1,
      })),
      marksRecords: marksRaw.map((m) => ({
        id: m.id,
        examId: m.examId,
        studentId: m.studentId,
        subjectId: m.subjectId,
        internalMarks: m.internalMarks ?? undefined,
        externalMarks: m.externalMarks ?? undefined,
        marksObtained: m.marksObtained,
        maxMarks: m.maxMarks,
        grade: m.grade,
        resultCase: (toExamUiStatus(m.resultCase) as ResultCase) || 'Present',
        status: toMarksUiStatus(m.status),
        originalMarks: m.originalMarks ?? undefined,
        correctionReason: m.correctionReason ?? undefined,
        memoVersion: m.memoVersion ?? 1,
        enteredBy: '',
        enteredAt: '',
      })),
    };
  }, []);

  const refreshIaSlices = useCallback(async (subjectId: string, semesterId: string) => {
    if (!subjectId) return;
    const [iaCompsRes, iaResultsRes] = await Promise.allSettled([
      getSubjectIaComponentsApi(subjectId, semesterId || undefined),
      getSubjectIaResultsApi(subjectId, semesterId || undefined),
    ]);
    const iaCompsRaw = iaCompsRes.status === 'fulfilled' ? iaCompsRes.value : [];
    const iaResultsRaw = iaResultsRes.status === 'fulfilled' ? iaResultsRes.value : [];
    setLiveState((prev) => ({
      ...prev,
      internalAssessmentComponents: iaCompsRaw.map((c) => ({
        id: c.id,
        subjectId: c.subjectId ?? subjectId,
        semesterId: c.semesterId ?? semesterId,
        name: c.name,
        componentType: c.componentType as 'ASSIGNMENT' | 'TEST' | 'PRACTICAL' | 'OTHER',
        maxMarks: c.maxMarks,
        weightagePct: c.weightagePct ?? 100,
        createdBy: 'Exam Controller',
      })),
      internalAssessmentResults: iaResultsRaw.map((r) => ({
        id: r.id,
        studentId: r.studentId,
        subjectId: r.subjectId,
        semesterId: r.semesterId,
        totalMarks: r.totalMarks,
        maxMarks: r.maxMarks,
        breakdown: (r.breakdown ?? []).map((b) => ({
          componentId: b.componentId ?? b.name,
          name: b.name,
          componentType: b.componentType ?? 'TEST',
          maxMarks: b.maxMarks,
          marksAwarded: b.marksAwarded,
        })),
        calculatedAt: r.calculatedAt.slice(0, 16).replace('T', ' '),
      })),
    }));
  }, []);

  const switchActiveExam = useCallback((nextExamId: string) => {
    setGridViewSlotId('');
    setBulkSeatingSlotIds([]);
    setPrintableRoomId('');
    setGridViewRoomId('');
    setExamDaySlotId('');
    setExamDayRoomId('');
    setExamDayDraft({});
    setMarkSubjectId('');
    setSelectedExamId(nextExamId);
    if (examPortalLoaded && nextExamId) {
      void fetchActiveExamSlices(nextExamId).then((slices) => {
        if (!slices) return;
        setLiveState((prev) => ({
          ...prev,
          ...slices,
          examRegistrations: [
            ...slices.examRegistrations,
            ...prev.examRegistrations.filter((r) => r.examId !== nextExamId),
          ],
        }));
      });
    }
  }, [examPortalLoaded, fetchActiveExamSlices]);
  const [markValue, setMarkValue] = useState('78');
  const [markResultCase, setMarkResultCase] = useState<ResultCase>('Present');

  // Bulk CSV import
  const [csvInput, setCsvInput] = useState(
    '24CSE003,CS301,82\n24CSE003,CS302,74\n24CSE003,CS303,91\n24CSE002,CS301,67'
  );
  const [importPreview, setImportPreview] = useState<
    { roll: string; code: string; marks: number; valid: boolean; reason: string; studentId?: string; subjectId?: string; maxMarks?: number }[] | null
  >(null);

  // Report selector
  const [reportType, setReportType] = useState<'registrations' | 'eligibility' | 'shortage' | 'halltickets' | 'marks' | 'results'>('registrations');

  // Modals
  const [ticketPreview, setTicketPreview] = useState<{ student: Student; ticket: HallTicket } | null>(null);
  const [memoPreviewStudent, setMemoPreviewStudent] = useState<Student | null>(null);
  const [revokeModal, setRevokeModal] = useState<{ ticket: HallTicket; reason: string } | null>(null);
  const [correctionModal, setCorrectionModal] = useState<{ mark: MarksRecord; newMarks: string; reason: string } | null>(null);

  // Single-action draft schedule capacity report (PRD §3.3)
  const [draftShortfalls, setDraftShortfalls] = useState<Record<string, Array<{ subjectId: string; shortfall: number }>>>({});
  const [examSettings, setExamSettings] = useState<ExamSettingsApi | null>(null);
  const [examShifts, setExamShifts] = useState<ExamShiftConfigApi[]>([]);

  // Internal Assessment state
  const [iaSubId, setIaSubId] = useState('');
  const [iaSemId, setIaSemId] = useState('');
  const [iaCompName, setIaCompName] = useState('');
  const [iaCompType, setIaCompType] = useState<'ASSIGNMENT' | 'TEST' | 'PRACTICAL' | 'OTHER'>('TEST');
  const [iaCompMax, setIaCompMax] = useState(30);
  const [iaStuId, setIaStuId] = useState('');
  const [iaEntryCompId, setIaEntryCompId] = useState('');
  const [iaEntryMarks, setIaEntryMarks] = useState('24');
  const [iaEntryRemarks, setIaEntryRemarks] = useState('Mid-Sem Internal Test');

  const loadExamCore = useCallback(async (overrideExamId?: string) => {
    if (!currentUserId || (currentUserRole !== 'exam' && currentUserRole !== 'admin')) return;
    return dedupePortalLoad(`exam-core:${currentUserId}`, async () => {
      try {
        const [masterRes, examsRes, revalsRes, notifsRes, settingsRes, shiftsRes] =
          await Promise.allSettled([
            fetchMasterRefsApi(),
            listBackendExaminationsApi(),
            listRevaluationsAdminApi(),
            fetchBackendNotificationsApi(),
            getExamSettingsApi(),
            listExamShiftsApi(),
          ]);

        const settingsRaw = settingsRes.status === 'fulfilled' ? settingsRes.value : null;
        const shiftsRaw = shiftsRes.status === 'fulfilled' ? shiftsRes.value : [];
        if (settingsRaw) setExamSettings(settingsRaw);
        setExamShifts(shiftsRaw);

        const master = masterRes.status === 'fulfilled' ? masterRes.value : null;
        const examsRaw = examsRes.status === 'fulfilled' ? examsRes.value : [];
        if (examsRes.status === 'rejected') {
          const msg =
            examsRes.reason instanceof Error
              ? examsRes.reason.message
              : 'Unable to load examinations from backend.';
          setExamLoadError(msg);
          setToast(`Could not load examinations: ${msg}`);
        } else {
          setExamLoadError(null);
        }
        const revalsRaw = revalsRes.status === 'fulfilled' ? revalsRes.value : [];
        const notifsRaw = notifsRes.status === 'fulfilled' ? notifsRes.value : [];

        const activeId = overrideExamId || pickPortalExamId(examsRaw, selectedExamId);

        if (activeId && activeId !== selectedExamId) {
          setSelectedExamId(activeId);
        }

        const [regsRes, eligRes, ticketsRes, marksRes] = activeId
          ? await Promise.allSettled([
            listExamRegistrationsApi(activeId),
            listExamEligibilityApi(activeId),
            listExamHallTicketsApi(activeId),
            listExamMarksApi(activeId),
          ])
          : (Array(4).fill({ status: 'fulfilled', value: [] }) as Array<PromiseSettledResult<never[]>>);

        const regsRaw = regsRes.status === 'fulfilled' ? regsRes.value : [];
        const eligRaw = eligRes.status === 'fulfilled' ? eligRes.value : [];
        const ticketsRaw = ticketsRes.status === 'fulfilled' ? ticketsRes.value : [];
        const marksRaw = marksRes.status === 'fulfilled' ? marksRes.value : [];

        const activeShiftLabels =
          shiftsRaw.filter((s) => s.isActive).length > 0
            ? shiftsRaw.filter((s) => s.isActive).map((s) => `${s.label} (${s.startTime} - ${s.endTime})`)
            : ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)'];

        setLiveState((prev) => ({
          ...prev,
          settings: settingsRaw
            ? {
              ...EMPTY_EXAM_STATE.settings,
              institutionName: settingsRaw.institutionName,
              minAttendancePct: settingsRaw.minAttendancePct,
              examFeeAmount: Math.round(settingsRaw.examFeePaise / 100),
              condonationFeeAmount: Math.round(settingsRaw.condonationFeePaise / 100),
              revaluationFeeAmount: Math.round(settingsRaw.revaluationFeePaise / 100),
              revaluationWindowDays: settingsRaw.revaluationWindowDays,
              notificationChannels: settingsRaw.notificationChannels,
              gradeBands: settingsRaw.gradeBands,
            }
            : prev.settings,
          academicYears: master?.academicYears ?? [],
          courses: master?.courses ?? [],
          branches: master?.branches ?? [],
          semesters: master?.semesters ?? [],
          subjects: master?.subjects ?? [],
          examinations: examsRaw.map((e) => ({
            id: e.id,
            name: e.name,
            type: (e.type === 'SUPPLEMENTARY' ? 'Supplementary' : e.type === 'INTERNAL' ? 'Internal' : 'Regular') as Examination['type'],
            academicYearId: e.academicYearId ?? '',
            semesterId: e.semesterId,
            courseId: e.courseId,
            branchId: e.branchId,
            subjectIds: (e.subjects ?? []).map((s) => s.subjectId),
            regStart: e.regStart,
            regEnd: e.regEnd,
            examStart: e.examStart,
            examEnd: e.examEnd,
            shifts: activeShiftLabels,
            minAttendancePct: e.minAttendancePct ?? (settingsRaw?.minAttendancePct ?? 75),
            condonationAllowed: e.condonationAllowed ?? true,
            condonationFeeAmount: Math.round((e.condonationFeePaise ?? 150000) / 100),
            examFeeAmount: Math.round((e.examFeePaise ?? 250000) / 100),
            status: toExamUiStatus(e.status) as ExamStatus,
          })),
          examRegistrations: regsRaw
            .filter((r) => toRegistrationUiStatus(r.status) !== 'Withdrawn')
            .map((r) => ({
              id: r.id,
              examId: activeId,
              studentId: r.studentId,
              applicationNo: r.applicationNo,
              registeredAt: r.registeredAt ? String(r.registeredAt).slice(0, 10) : '',
              subjectIds: Array.isArray(r.subjectIds) ? r.subjectIds : [],
              feePaid: r.feePaid,
              status: (toRegistrationUiStatus(r.status) === 'Pending Payment' ? 'Pending Payment' : 'Confirmed') as 'Pending Payment' | 'Confirmed',
            })),
          eligibilityRecords: eligRaw.map((el) => ({
            id: el.id,
            examId: activeId,
            studentId: el.studentId,
            subjectId: el.subjectId,
            attendedClasses: el.attendedClasses ?? 0,
            conductedClasses: el.conductedClasses ?? 0,
            attendancePct: el.attendancePct,
            requiredPct: el.requiredPct ?? 75,
            feeCleared: el.feeCleared,
            status: toExamUiStatus(el.status) as 'Eligible' | 'Attendance Shortage' | 'Fee Due' | 'Approved Override',
            condonationStatus: (toExamUiStatus(el.condonationStatus) as 'None' | 'Requested' | 'Approved & Paid' | 'Rejected') || 'None',
            outstandingFeeAmount: Math.round((el.outstandingFeePaise ?? 0) / 100),
            reasonCode: el.reasonCode ?? '',
            evaluatedAt: '',
          })),
          hallTickets: ticketsRaw.map((t) => ({
            id: t.id,
            examId: t.examId,
            studentId: t.studentId,
            ticketNumber: t.ticketNumber,
            generatedAt: t.generatedAt.slice(0, 10),
            status: toHallTicketUiStatus(t.status),
            verifiedBy: t.verifiedBy ?? undefined,
            revokeReason: t.revokeReason ?? undefined,
            version: t.version ?? 1,
          })),
          marksRecords: marksRaw.map((m) => ({
            id: m.id,
            examId: m.examId,
            studentId: m.studentId,
            subjectId: m.subjectId,
            internalMarks: m.internalMarks ?? undefined,
            externalMarks: m.externalMarks ?? undefined,
            marksObtained: m.marksObtained,
            maxMarks: m.maxMarks,
            grade: m.grade,
            resultCase: (toExamUiStatus(m.resultCase) as ResultCase) || 'Present',
            status: toMarksUiStatus(m.status),
            originalMarks: m.originalMarks ?? undefined,
            correctionReason: m.correctionReason ?? undefined,
            memoVersion: m.memoVersion ?? 1,
            enteredBy: '',
            enteredAt: '',
          })),
          revaluationRequests: revalsRaw.map((r) => ({
            id: r.id,
            studentId: r.studentId,
            examId: r.examId,
            subjectId: r.subjectId,
            marksRecordId: r.marksRecordId,
            type: r.type,
            originalMarks: r.originalMarks,
            revisedMarks: r.revisedMarks ?? undefined,
            revisedGrade: r.revisedGrade ?? undefined,
            feeAmount: Math.round((settingsRaw?.revaluationFeePaise ?? 150000) / 100),
            feePaid: r.feePaid,
            status: (toExamUiStatus(r.status) as 'Pending' | 'Paid' | 'Approved' | 'Rejected' | 'Completed') || 'Pending',
            reason: r.reason ?? '',
            reviewRemarks: r.reviewRemarks ?? undefined,
            requestedAt: r.requestedAt ? r.requestedAt.slice(0, 10) : '',
          })),
          notifications: notifsRaw.map((n): NotificationItem => ({
            id: n.id,
            title: n.title,
            message: n.message,
            type: (toExamUiStatus(n.type) as NotificationItem['type']) || 'Exam',
            targetRoles: ['exam'],
            targetExamId: n.targetExamId ?? undefined,
            targetCourseId: n.targetCourseId ?? undefined,
            targetBranchId: n.targetBranchId ?? undefined,
            targetSemesterId: n.targetSemesterId ?? undefined,
            createdBy: n.createdBy,
            createdAt: n.createdAt.slice(0, 16).replace('T', ' '),
            readBy: n.read && currentUserId ? [currentUserId] : [],
          })),
        }));
        setNewExamBranchId((p) => p || master?.branches[0]?.id || '');
        const curAyId = (master?.academicYears.find((y) => y.isCurrent) ?? master?.academicYears[0])?.id ?? '';
        setNewExamAyId((p) => p || curAyId);
        const sem3 = (master?.semesters.find((s) => s.number === 3) ?? master?.semesters[0])?.id ?? '';
        setNewExamSem((p) => p || sem3);
        setMarkSubjectId((p) => p || master?.subjects[0]?.id || '');
        setIaSubId((p) => p || master?.subjects[0]?.id || '');
        setIaSemId((p) => p || sem3);
        setExamPortalLoaded(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load examination portal data.';
        setExamLoadError(msg);
        setExamPortalLoaded(true);
        setToast(msg);
      }
    });
  }, [currentUserId, currentUserRole, selectedExamId]);

  const loadExamPortalData = useCallback(async (overrideExamId?: string) => {
    // Examination endpoints are EXAMINATION/SUPER_ADMIN-only on the backend;
    // don't fire them for other roles (would only 403 in the console).
    if (!currentUserId || (currentUserRole !== 'exam' && currentUserRole !== 'admin')) return;
    return dedupePortalLoad(`exam-workspace:${currentUserId}`, async () => {
      try {
        const [masterRes, batchesRes, studentsRes, examsRes, roomsRes, reqsRes, revalsRes, notifsRes, suppRes, settingsRes, shiftsRes] =
          await Promise.allSettled([
            fetchMasterRefsApi(),
            listBatchesApi(),
            listStudentsAdminApi(200),
            listBackendExaminationsApi(),
            listExamRoomsApi(),
            listStudentRequestsAdminApi('CONDONATION'),
            listRevaluationsAdminApi(),
            fetchBackendNotificationsApi(),
            listSupplementaryExamsAdminApi(),
            getExamSettingsApi(),
            listExamShiftsApi(),
          ]);

        const settingsRaw = settingsRes.status === 'fulfilled' ? settingsRes.value : null;
        const shiftsRaw = shiftsRes.status === 'fulfilled' ? shiftsRes.value : [];
        if (settingsRaw) setExamSettings(settingsRaw);
        setExamShifts(shiftsRaw);

        const master = masterRes.status === 'fulfilled' ? masterRes.value : null;
        const batches = batchesRes.status === 'fulfilled' ? batchesRes.value : [];
        const studentsRaw = studentsRes.status === 'fulfilled' ? studentsRes.value.data : [];
        const examsRaw = examsRes.status === 'fulfilled' ? examsRes.value : [];
        if (examsRes.status === 'rejected') {
          const msg =
            examsRes.reason instanceof Error
              ? examsRes.reason.message
              : 'Unable to load examinations from backend.';
          setExamLoadError(msg);
          setToast(`Could not load examinations: ${msg}`);
        } else {
          setExamLoadError(null);
        }
        const roomsRaw = roomsRes.status === 'fulfilled' ? roomsRes.value : [];
        const reqsRaw = reqsRes.status === 'fulfilled' ? reqsRes.value : [];
        const revalsRaw = revalsRes.status === 'fulfilled' ? revalsRes.value : [];
        const notifsRaw = notifsRes.status === 'fulfilled' ? notifsRes.value : [];
        const suppRaw = suppRes.status === 'fulfilled' ? suppRes.value : [];

        const activeId = overrideExamId || pickPortalExamId(examsRaw, selectedExamId);

        if (activeId && activeId !== selectedExamId) {
          setSelectedExamId(activeId);
        }

        const activeIaSub = iaSubId || master?.subjects[0]?.id || '';
        const activeIaSem = iaSemId || master?.semesters[0]?.id || '';

        const [examSlices, iaCompsRes, iaResultsRes] = await Promise.all([
          fetchActiveExamSlices(activeId, suppRaw),
          activeIaSub
            ? getSubjectIaComponentsApi(activeIaSub, activeIaSem || undefined).then(
              (v) => ({ status: 'fulfilled' as const, value: v }),
              (r) => ({ status: 'rejected' as const, reason: r }),
            )
            : Promise.resolve({ status: 'fulfilled' as const, value: [] }),
          activeIaSub
            ? getSubjectIaResultsApi(activeIaSub, activeIaSem || undefined).then(
              (v) => ({ status: 'fulfilled' as const, value: v }),
              (r) => ({ status: 'rejected' as const, reason: r }),
            )
            : Promise.resolve({ status: 'fulfilled' as const, value: [] }),
        ]);

        const iaCompsRaw = iaCompsRes.status === 'fulfilled' ? iaCompsRes.value : [];
        const iaResultsRaw = iaResultsRes.status === 'fulfilled' ? iaResultsRes.value : [];

        const allExamRows = [
          ...examsRaw,
          ...suppRaw.filter((se) => !examsRaw.some((e) => e.id === se.id)),
        ];

        const activeShiftLabels =
          shiftsRaw.filter((s) => s.isActive).length > 0
            ? shiftsRaw.filter((s) => s.isActive).map((s) => `${s.label} (${s.startTime} - ${s.endTime})`)
            : ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)'];

        setLiveState({
          ...EMPTY_EXAM_STATE,
          settings: settingsRaw
            ? {
              ...EMPTY_EXAM_STATE.settings,
              institutionName: settingsRaw.institutionName,
              minAttendancePct: settingsRaw.minAttendancePct,
              examFeeAmount: Math.round(settingsRaw.examFeePaise / 100),
              condonationFeeAmount: Math.round(settingsRaw.condonationFeePaise / 100),
              revaluationFeeAmount: Math.round(settingsRaw.revaluationFeePaise / 100),
              revaluationWindowDays: settingsRaw.revaluationWindowDays,
              notificationChannels: settingsRaw.notificationChannels,
              gradeBands: settingsRaw.gradeBands,
            }
            : EMPTY_EXAM_STATE.settings,
          academicYears: master?.academicYears ?? [],
          courses: master?.courses ?? [],
          branches: master?.branches ?? [],
          semesters: master?.semesters ?? [],
          batches,
          subjects: master?.subjects ?? [],
          students: studentsRaw.map((s) => ({
            id: s.id,
            rollNumber: s.rollNumber,
            registrationNumber: s.registrationNumber,
            admissionNumber: s.admissionNumber ?? undefined,
            name: s.name,
            institutionalEmail: s.institutionalEmail,
            personalEmail: s.personalEmail ?? '',
            mobile: s.mobile,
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
            status: toExamUiStatus(s.status) as StudentLifecycleStatus,
            enrolledSubjectIds: (s.subjectEnrolments ?? []).filter((e) => e.active).map((e) => e.subjectId),
            profileHistory: [],
          })),
          examinations: allExamRows.map((e) => ({
            id: e.id,
            name: e.name,
            type: (e.type === 'SUPPLEMENTARY' ? 'Supplementary' : e.type === 'INTERNAL' ? 'Internal' : 'Regular') as Examination['type'],
            academicYearId: e.academicYearId ?? '',
            semesterId: e.semesterId,
            courseId: e.courseId,
            branchId: e.branchId,
            subjectIds: (e.subjects ?? []).map((s) => s.subjectId),
            regStart: e.regStart,
            regEnd: e.regEnd,
            examStart: e.examStart,
            examEnd: e.examEnd,
            shifts: activeShiftLabels,
            minAttendancePct: e.minAttendancePct ?? (settingsRaw?.minAttendancePct ?? 75),
            condonationAllowed: e.condonationAllowed ?? true,
            condonationFeeAmount: Math.round((e.condonationFeePaise ?? 150000) / 100),
            examFeeAmount: Math.round((e.examFeePaise ?? 250000) / 100),
            status: toExamUiStatus(e.status) as ExamStatus,
          })),
          examRegistrations: examSlices?.examRegistrations ?? [],
          eligibilityRecords: examSlices?.eligibilityRecords ?? [],
          examRooms: roomsRaw.map((r) => ({
            id: r.id,
            roomNumber: r.roomNumber,
            building: r.building,
            floor: r.floor ?? 'Floor 1',
            blockCode: r.blockCode ?? null,
            benchCount: r.benchCount ?? null,
            seatsPerBench: r.seatsPerBench ?? null,
            plannedCapacity: r.plannedCapacity ?? null,
            rowsCount: r.rowsCount,
            columnsCount: r.columnsCount,
            capacity: r.capacity,
            unavailableSeats: r.unavailableSeats ?? [],
            accessible: true,
            status: toRoomUiStatus(r.status),
          })),
          timetableSlots: examSlices?.timetableSlots ?? [],
          seatingAllocations: examSlices?.seatingAllocations ?? [],
          examDayAttendance: examSlices?.examDayAttendance ?? [],
          hallTickets: examSlices?.hallTickets ?? [],
          marksRecords: examSlices?.marksRecords ?? [],
          revaluationRequests: revalsRaw.map((r) => ({
            id: r.id,
            studentId: r.studentId,
            examId: r.examId,
            subjectId: r.subjectId,
            marksRecordId: r.marksRecordId,
            type: r.type,
            originalMarks: r.originalMarks,
            revisedMarks: r.revisedMarks ?? undefined,
            revisedGrade: r.revisedGrade ?? undefined,
            feeAmount: Math.round((settingsRaw?.revaluationFeePaise ?? 150000) / 100),
            feePaid: r.feePaid,
            status: (toExamUiStatus(r.status) as 'Pending' | 'Paid' | 'Approved' | 'Rejected' | 'Completed') || 'Pending',
            reason: r.reason ?? '',
            reviewRemarks: r.reviewRemarks ?? undefined,
            requestedAt: r.requestedAt ? r.requestedAt.slice(0, 10) : '',
          })),
          studentRequests: reqsRaw.map((r) => ({
            id: r.id,
            studentId: r.studentId,
            type: 'Condonation',
            examId: r.examId ?? undefined,
            reason: r.reason,
            status: (toExamUiStatus(r.status) as 'Pending' | 'Approved' | 'Rejected') || 'Pending',
            submittedAt: r.submittedAt.slice(0, 10),
          })),
          internalAssessmentComponents: iaCompsRaw.map((c) => ({
            id: c.id,
            subjectId: c.subjectId ?? activeIaSub,
            semesterId: c.semesterId ?? activeIaSem,
            name: c.name,
            componentType: c.componentType as 'ASSIGNMENT' | 'TEST' | 'PRACTICAL' | 'OTHER',
            maxMarks: c.maxMarks,
            weightagePct: c.weightagePct ?? 100,
            createdBy: 'Exam Controller',
          })),
          internalAssessmentResults: iaResultsRaw.map((r) => ({
            id: r.id,
            studentId: r.studentId,
            subjectId: r.subjectId,
            semesterId: r.semesterId,
            totalMarks: r.totalMarks,
            maxMarks: r.maxMarks,
            breakdown: (r.breakdown ?? []).map((b) => ({
              componentId: b.componentId ?? b.name,
              name: b.name,
              componentType: b.componentType ?? 'TEST',
              maxMarks: b.maxMarks,
              marksAwarded: b.marksAwarded,
            })),
            calculatedAt: r.calculatedAt.slice(0, 16).replace('T', ' '),
          })),
          notifications: notifsRaw.map((n): NotificationItem => ({
            id: n.id,
            title: n.title,
            message: n.message,
            type: (toExamUiStatus(n.type) as NotificationItem['type']) || 'Exam',
            targetRoles: ['exam'],
            targetExamId: n.targetExamId ?? undefined,
            targetCourseId: n.targetCourseId ?? undefined,
            targetBranchId: n.targetBranchId ?? undefined,
            targetSemesterId: n.targetSemesterId ?? undefined,
            createdBy: n.createdBy,
            createdAt: n.createdAt.slice(0, 16).replace('T', ' '),
            readBy: n.read && currentUserId ? [currentUserId] : [],
          })),
        });
        setNewExamBranchId((p) => p || master?.branches[0]?.id || '');
        const curAyId = (master?.academicYears.find((y) => y.isCurrent) ?? master?.academicYears[0])?.id ?? '';
        setNewExamAyId((p) => p || curAyId);
        const sem3 = (master?.semesters.find((s) => s.number === 3) ?? master?.semesters[0])?.id ?? '';
        setNewExamSem((p) => p || sem3);
        setMarkStudentId((p) => p || studentsRaw[0]?.id || '');
        setMarkSubjectId((p) => p || master?.subjects[0]?.id || '');
        setIaSubId((p) => p || master?.subjects[0]?.id || '');
        setIaSemId((p) => p || sem3);
        setIaStuId((p) => p || studentsRaw[0]?.id || '');
        setExamPortalLoaded(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load examination portal data.';
        setExamLoadError(msg);
        setExamPortalLoaded(true);
        setToast(msg);
      }
    });
  }, [currentUserId, currentUserRole, selectedExamId, iaSubId, iaSemId, fetchActiveExamSlices]);

  useEffect(() => {
    if (hydrated && currentUser && currentUser.role !== 'exam' && currentUser.role !== 'admin') {
      router.replace(roleDashboardPath(currentUser.role));
    }
  }, [hydrated, currentUser, router]);

  useEffect(() => {
    if (!currentUserId || (currentUserRole !== 'exam' && currentUserRole !== 'admin')) return;
    if (lastExamLoadedUserRef.current === currentUserId) return;
    const id = window.setTimeout(() => {
      if (lastExamLoadedUserRef.current === currentUserId) return;
      lastExamLoadedUserRef.current = currentUserId;
      void loadExamCore();
    }, 0);
    return () => window.clearTimeout(id);
  }, [currentUserId, currentUserRole, loadExamCore]);

  useEffect(() => {
    if (!currentUserId || (currentUserRole !== 'exam' && currentUserRole !== 'admin') || tab === 'overview') return;
    if (lastExamSecondaryUserRef.current === currentUserId) return;
    const id = window.setTimeout(() => {
      if (lastExamSecondaryUserRef.current === currentUserId) return;
      lastExamSecondaryUserRef.current = currentUserId;
      void loadExamPortalData();
    }, 0);
    return () => window.clearTimeout(id);
  }, [currentUserId, currentUserRole, tab, loadExamPortalData]);

  const exam = state.examinations.find((e) => e.id === selectedExamId) ?? state.examinations[0];
  const examRegs = state.examRegistrations.filter((r) => r.examId === exam?.id);
  const examElig = state.eligibilityRecords.filter((e) => e.examId === exam?.id);
  const examSlots = state.timetableSlots.filter((t) => t.examId === exam?.id);
  const examSeating = state.seatingAllocations.filter((s) => s.examId === exam?.id);
  const seatQuery = seatSearch.trim().toLowerCase();
  const visibleSeating = examSeating.filter((a) => {
    const st = state.students.find((s) => s.id === a.studentId);
    const slot = state.timetableSlots.find((t) => t.id === a.slotId);
    const sub = slot ? state.subjects.find((s) => s.id === slot.subjectId) : undefined;
    const matchesSearch =
      !seatQuery || `${st?.rollNumber ?? ''} ${st?.name ?? ''}`.toLowerCase().includes(seatQuery);
    const matchesSubject = seatSubjectFilter === 'ALL' || (sub?.code ?? '') === seatSubjectFilter;
    const matchesRoom = seatRoomFilter === 'ALL' || a.roomId === seatRoomFilter;
    return matchesSearch && matchesSubject && matchesRoom;
  });
  const examTickets = state.hallTickets.filter((h) => h.examId === exam?.id);
  const examDayRows = (state.examDayAttendance ?? []).filter((d) => d.examId === exam?.id);
  const examMarks = state.marksRecords.filter((m) => m.examId === exam?.id);
  const blockedEligCount = examElig.filter((e) => !isEligibilityPassingStatus(e.status)).length;

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'calendar', label: 'Academic Calendar', icon: <Calendar className="h-4 w-4" /> },
    { id: 'planning', label: 'Examination Planning', icon: <Calendar className="h-4 w-4" /> },
    { id: 'timetable_versions', label: 'Timetable Management', icon: <ClipboardList className="h-4 w-4" /> },
    { id: 'config', label: 'Configuration', icon: <Settings className="h-4 w-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" /> },
    { id: 'registrations', label: 'Registrations', icon: <ClipboardList className="h-4 w-4" />, badge: examRegs.length },
    { id: 'eligibility', label: 'Eligibility Engine', icon: <ShieldCheck className="h-4 w-4" />, badge: blockedEligCount },
    { id: 'halltickets', label: 'Hall Tickets', icon: <Ticket className="h-4 w-4" /> },
    { id: 'timetable', label: 'Timetable & Shifts', icon: <Calendar className="h-4 w-4" /> },
    { id: 'elective_changes', label: 'Elective Changes (Dept Admin)', icon: <ClipboardList className="h-4 w-4" /> },
    { id: 'seating', label: 'Room & Seating', icon: <Building2 className="h-4 w-4" /> },
    { id: 'examday', label: 'Exam-Day Ops', icon: <UserCheck className="h-4 w-4" />, badge: examDayRows.filter((d) => d.status === 'Malpractice').length || undefined },
    { id: 'internal', label: 'Internal Assessment', icon: <ClipboardList className="h-4 w-4" /> },
    { id: 'marks', label: 'Marks Management', icon: <FileSpreadsheet className="h-4 w-4" /> },
    { id: 'results', label: 'Results & Approval', icon: <Award className="h-4 w-4" /> },
    { id: 'sessions', label: 'Sessions', icon: <Calendar className="h-4 w-4" /> },
    { id: 'malpractice', label: 'Malpractice / UFM', icon: <AlertTriangle className="h-4 w-4" /> },
    { id: 'question-papers', label: 'Question Papers', icon: <FileText className="h-4 w-4" /> },
    { id: 'practicals', label: 'Practicals & Labs', icon: <FlaskConical className="h-4 w-4" /> },
    { id: 'photocopies', label: 'Script Photocopies', icon: <Copy className="h-4 w-4" /> },
    { id: 'grace-marks', label: 'Grace Marks', icon: <Award className="h-4 w-4" /> },
    { id: 'remuneration', label: 'Examiner Remuneration', icon: <Wallet className="h-4 w-4" /> },
    { id: 'completion', label: 'Completion', icon: <CheckCircle2 className="h-4 w-4" /> },
    { id: 'revaluation', label: 'Revaluation & Recount', icon: <RefreshCw className="h-4 w-4" />, badge: (state.revaluationRequests ?? []).filter((r) => r.status === 'Pending' || r.status === 'Paid' || r.status === 'Approved').length || undefined },
    { id: 'supplementary', label: 'Supplementary', icon: <RefreshCw className="h-4 w-4" /> },
    { id: 'archives', label: 'Passed-Out Archives', icon: <Archive className="h-4 w-4" /> },
    { id: 'facultyops', label: 'Evaluator & Invigilation', icon: <Users className="h-4 w-4" /> },
    { id: 'reports', label: 'Exam Reports', icon: <BarChart3 className="h-4 w-4" /> },
  ];

  useEffect(() => {
    if (!currentUserId || (currentUserRole !== 'exam' && currentUserRole !== 'admin')) return;
    if (!newExamAyId || !newExamSem) return;
    let active = true;
    const mappedType =
      newExamPattern === 'MID_1' || newExamPattern === 'MID_2'
        ? 'INTERNAL'
        : newExamPattern === 'SUPPLEMENTARY'
          ? 'SUPPLEMENTARY'
          : 'REGULAR';
    void getApprovedCalendarWindowsApi({
      academicYearId: newExamAyId,
      semesterId: newExamSem,
      examType: mappedType,
      scheduleSlot: newExamPattern,
    })
      .then((windows) => {
        if (!active) return;
        setNewExamWindows(windows);
        if (windows.length > 0) {
          setNewExamSelectedWindowId((prev) => (windows.some((w) => w.id === prev) ? prev : windows[0].id));
          setNewExamStart((prev) => prev || windows[0].startDate);
          setNewExamEnd((prev) => prev || windows[0].endDate);
          setNewExamRegEnd((prev) => prev || windows[0].startDate);
        } else {
          setNewExamSelectedWindowId('');
        }
      })
      .catch(() => {
        if (active) setNewExamWindows([]);
      });
    return () => {
      active = false;
    };
  }, [currentUserId, currentUserRole, newExamAyId, newExamSem, newExamPattern]);

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExamName.trim()) {
      setToast('Enter an examination name.');
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    const branchObj = state.branches.find((b) => b.id === newExamBranchId) ?? state.branches[0];
    const resolvedBranchId = branchObj?.id ?? '';
    const resolvedCourseId = branchObj?.courseId ?? state.courses[0]?.id ?? '';
    const ayId = newExamAyId || (state.academicYears.find((y) => y.isCurrent) ?? state.academicYears[0])?.id || '';
    if (!resolvedBranchId || !resolvedCourseId || !ayId || !newExamSem) {
      setToast('Academic year, course, branch, and semester are required.');
      return;
    }
    if (!newExamStart || !newExamEnd || !newExamRegEnd) {
      setToast('Registration close date, exam start date, and exam end date are required.');
      return;
    }
    if (newExamEnd < newExamStart) {
      setToast('Exam end date cannot be before exam start date.');
      return;
    }

    const activeWindow =
      newExamWindows.find((w) => w.id === newExamSelectedWindowId) ?? newExamWindows[0] ?? null;
    const outsideWindow =
      !activeWindow || newExamStart < activeWindow.startDate || newExamEnd > activeWindow.endDate;
    if (outsideWindow && (!newExamOverride || !newExamOverrideReason.trim())) {
      setToast(
        activeWindow
          ? `Exam dates (${newExamStart} to ${newExamEnd}) fall outside approved calendar window (${activeWindow.startDate} to ${activeWindow.endDate}). Enable Exception Override with a reason to proceed.`
          : 'No approved Academic Calendar window covers this Academic Year/Semester/Exam Type. Enable Exception Override with a reason or publish/approve a calendar first.',
      );
      return;
    }

    const mappedBackendType =
      newExamPattern === 'MID_1' || newExamPattern === 'MID_2'
        ? 'INTERNAL'
        : newExamPattern === 'SUPPLEMENTARY'
          ? 'SUPPLEMENTARY'
          : 'REGULAR';
    const branchSubs = state.subjects.filter(
      (s) => s.semesterId === newExamSem && s.branchId === resolvedBranchId,
    );
    const semSubs = branchSubs.map((s) => s.id);
    const feeRupees = newExamFee === '' ? (state.settings.examFeeAmount ?? 2500) : Math.max(0, Number(newExamFee));
    try {
      const created = (await createPlannedExamApi({
        name: newExamName.trim(),
        type: mappedBackendType,
        scheduleSlot: newExamPattern,
        academicCalendarEventId: activeWindow?.id,
        academicYearId: ayId,
        semesterId: newExamSem,
        courseId: resolvedCourseId,
        branchId: resolvedBranchId,
        subjectIds: semSubs,
        regStart: todayIso <= newExamRegEnd ? todayIso : newExamRegEnd,
        regEnd: newExamRegEnd,
        examStart: newExamStart,
        examEnd: newExamEnd,
        minAttendancePct: newExamPattern === 'SUPPLEMENTARY' ? 0 : state.settings.minAttendancePct,
        condonationAllowed: newExamPattern === 'SEMESTER_EXAM',
        condonationFeePaise: (state.settings.condonationFeeAmount ?? 1500) * 100,
        examFeePaise: feeRupees * 100,
        outsideCalendarOverride: outsideWindow ? newExamOverride : false,
        overrideJustification: outsideWindow ? newExamOverrideReason.trim() : undefined,
      })) as { id: string; name: string };
      await updatePlannedExamApi(created.id, { status: 'REGISTRATION_OPEN' });
      await publishExamNotificationApi(
        created.id,
        `${created.name} — Registration Open`,
        `${newExamPattern} Examination registration is now open until ${newExamRegEnd}. Fee: ₹${feeRupees}.`,
      );
      setNewExamName('');
      setNewExamFee('');
      setNewExamOverride(false);
      setNewExamOverrideReason('');
      switchActiveExam(created.id);
      await loadExamPortalData(created.id);
      setToast(`Created & opened "${created.name}" in PostgreSQL and notified students & faculty.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to create examination.');
    }
  };

  const handleSetExamStatus = async (status: ExamStatus) => {
    if (!exam) return;
    try {
      await updatePlannedExamApi(exam.id, { status: toBackendExamStatus(status) });
      if (status === 'Registration Open' && exam.status !== 'Registration Open') {
        await publishExamNotificationApi(
          exam.id,
          `${exam.name} — Registration Open`,
          `Registration is now open (${exam.regStart} to ${exam.regEnd}).`,
        ).catch(() => undefined);
      }
      await loadExamPortalData();
      setToast(`Examination status updated to ${status} in PostgreSQL.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to update examination status.');
    }
  };

  const handlePublishExamNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifMsg.trim()) return;
    const targetBranch = notifBranchId === 'all' ? undefined : state.branches.find((b) => b.id === notifBranchId);
    try {
      await createCircularApi({
        title: notifTitle.trim(),
        message: notifMsg.trim(),
        type: 'EXAM',
        targetRoles: notifIncludeFaculty ? ['STUDENT', 'FACULTY', 'EXAMINATION'] : ['STUDENT', 'EXAMINATION'],
        ...(targetBranch ? { targetCourseId: targetBranch.courseId, targetBranchId: targetBranch.id } : {}),
        ...(notifSemId !== 'all' ? { targetSemesterId: notifSemId } : {}),
      });
      setNotifTitle('');
      setNotifMsg('');
      await loadExamPortalData();
      setToast(
        notifIncludeFaculty
          ? 'Examination notification published to respective Students & Faculty.'
          : 'Examination notification published to Student Dashboard.',
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to publish exam notification.');
    }
  };

  const handleApproveCondonation = async (eligId: string) => {
    if (!exam) return;
    try {
      await approveExamCondonationApi(exam.id, eligId);
      await loadExamPortalData();
      setToast('Condonation approved & Accounts fee synced in PostgreSQL.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to approve condonation.');
    }
  };

  const handleReviewCondonationRequest = async (reqId: string, decision: 'Approved' | 'Rejected') => {
    try {
      if (decision === 'Approved') {
        await approveStudentRequestAdminApi(reqId, 'Condonation approved by Examination Controller.');
      } else {
        await rejectStudentRequestAdminApi(reqId, 'Condonation rejected by Examination Controller.');
      }
      await loadExamPortalData();
      setToast(
        decision === 'Approved'
          ? 'Condonation request approved; eligibility records updated and fee assignment synced.'
          : 'Condonation request rejected; shortage records reverted.',
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to review condonation request.');
    }
  };

  const handleGenerateHallTickets = async () => {
    if (!exam) return;
    try {
      await runEligibilityCheckApi(exam.id);
      const res = await generateHallTicketsLegacyApi(exam.id);
      await loadExamPortalData();
      setToast(
        `Dual-condition revalidation complete: generated ${res.generated ?? 0} hall ticket(s); blocked ${res.blocked ?? 0} ineligible student(s).`,
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Hall ticket generation failed.');
    }
  };

  const singleTicketEnrolledFallback = exam
    ? state.students.filter(
      (s) =>
        s.branchId === exam.branchId &&
        s.semesterId === exam.semesterId &&
        (exam.type === 'Supplementary' ? s.status === 'Active' || s.status === 'Passed Out' : s.status === 'Active') &&
        !examRegs.some((r) => r.studentId === s.id),
    )
    : [];

  const handleGenerateSingleHallTicket = async (overrideStudentId?: string) => {
    if (!exam) return;
    const targetStudentId =
      overrideStudentId ||
      singleTicketStudentId ||
      examRegs.find((r) => r.status === 'Confirmed')?.studentId ||
      examRegs[0]?.studentId ||
      singleTicketEnrolledFallback[0]?.id;
    if (!targetStudentId) {
      setToast('Select a student from this exam batch first.');
      return;
    }
    const isRegistered = examRegs.some((r) => r.studentId === targetStudentId);
    const st = state.students.find((s) => s.id === targetStudentId);
    const label = st ? `${st.rollNumber} — ${st.name}` : targetStudentId;
    setSingleTicketBusy(true);
    try {
      const res = await generateHallTicketsLegacyApi(exam.id, {
        studentId: targetStudentId,
        ...(!isRegistered ? { registerIfMissing: true } : {}),
      });
      await loadExamPortalData();
      if ((res.generated ?? 0) > 0) {
        setToast(`Generated hall ticket ${res.ticketNumber ?? ''} for ${label}.`);
      } else if ((res.blocked ?? 0) > 0) {
        const reason = res.blockedReasons?.[0]?.summary ?? `Attendance below ${exam.minAttendancePct}% or pending Accounts fee`;
        setToast(`Hall ticket blocked for ${label}: ${reason}.`);
      } else if ((res.skippedExisting ?? 0) > 0) {
        setToast(`${label} already has an active hall ticket.`);
      } else {
        setToast(`No hall ticket generated for ${label}.`);
      }
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Single-student hall ticket generation failed.');
    } finally {
      setSingleTicketBusy(false);
    }
  };

  const handleVerifyHallTicket = async (ticketId: string) => {
    if (!exam) return;
    try {
      await verifyHallTicketApi(exam.id, ticketId);
      await loadExamPortalData();
      setToast('Hall ticket verified and ready for student publication.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to verify hall ticket.');
    }
  };

  const handleConfirmRevokeTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exam || !revokeModal || !revokeModal.reason.trim()) {
      setToast('Revocation reason is mandatory.');
      return;
    }
    const { ticket, reason } = revokeModal;
    try {
      await revokeHallTicketApi(exam.id, ticket.id, reason.trim());
      setRevokeModal(null);
      await loadExamPortalData();
      setToast(`Revoked hall ticket ${ticket.ticketNumber} and notified student.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to revoke hall ticket.');
    }
  };

  const handlePublishHallTickets = async () => {
    if (!exam) return;
    try {
      const res = await publishHallTicketsBatchApi(exam.id);
      await loadExamPortalData();
      setToast(`Published ${res.count ?? 0} hall ticket(s) to Student Dashboard!`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to publish hall tickets.');
    }
  };

  const handleDownloadBulkHallTickets = async (format: 'pdf' | 'zip') => {
    if (!exam) return;
    setBulkDownloadBusy(format);
    try {
      await downloadBulkHallTicketsApi(exam.id, format, 'all', currentUser?.email);
      setToast(
        format === 'zip'
          ? 'Downloaded ZIP archive of individual hall ticket PDFs.'
          : 'Downloaded combined hall tickets PDF bundle.',
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : `Failed to download ${format.toUpperCase()} hall tickets.`);
    } finally {
      setBulkDownloadBusy(null);
    }
  };

  const loadBulkSeatingState = useCallback(async (targetExamId?: string) => {
    const id = targetExamId || selectedExamId;
    if (!id) {
      setBulkSeatingConfig(null);
      setBulkSeatingPreview(null);
      return;
    }
    setBulkSeatingBusy('load');
    try {
      const [cfgRes, prevRes] = await Promise.allSettled([
        getBulkSeatingConfigApi(id),
        getBulkSeatingPreviewApi(id),
      ]);
      if (cfgRes.status === 'fulfilled') {
        setBulkSeatingConfig(cfgRes.value);
        if (cfgRes.value.defaultAdjacencyMode === 'CHECKERBOARD_2D' || cfgRes.value.defaultAdjacencyMode === 'HORIZONTAL') {
          setBulkSeatingAdjacency(cfgRes.value.defaultAdjacencyMode);
        }
      }
      if (prevRes.status === 'fulfilled') {
        setBulkSeatingPreview(prevRes.value);
      }
    } finally {
      setBulkSeatingBusy('');
    }
  }, [selectedExamId]);

  useEffect(() => {
    if (tab !== 'seating' || !selectedExamId) return;
    let cancelled = false;
    void Promise.allSettled([
      getBulkSeatingConfigApi(selectedExamId),
      getBulkSeatingPreviewApi(selectedExamId),
    ]).then(([cfgRes, prevRes]) => {
      if (cancelled) return;
      if (cfgRes.status === 'fulfilled') {
        setBulkSeatingConfig(cfgRes.value);
        if (cfgRes.value.defaultAdjacencyMode === 'CHECKERBOARD_2D' || cfgRes.value.defaultAdjacencyMode === 'HORIZONTAL') {
          setBulkSeatingAdjacency(cfgRes.value.defaultAdjacencyMode);
        }
      }
      if (prevRes.status === 'fulfilled') {
        setBulkSeatingPreview(prevRes.value);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [tab, selectedExamId]);

  const handleBulkGenerateSeating = async () => {
    if (!exam) return;
    setBulkSeatingBusy('generate');
    try {
      const res = await bulkGenerateSeatingApi(exam.id, {
        policy: bulkSeatingPolicy,
        adjacencyMode: bulkSeatingAdjacency,
        ...(bulkSeatingSlotIds.length > 0 ? { slotIds: bulkSeatingSlotIds } : {}),
        ...(bulkSeatingCentreId ? { centreId: bulkSeatingCentreId } : {}),
      });
      await Promise.all([loadExamPortalData(exam.id), loadBulkSeatingState(exam.id)]);
      setToast(
        `Bulk seating plan v${res.version} generated: ${res.seatedStudents} seated, ${res.unplacedStudents} unplaced (${res.allocationMethod}).`,
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Bulk seating generation failed.');
    } finally {
      setBulkSeatingBusy('');
    }
  };

  const handleBulkApproveSeating = async () => {
    if (!exam) return;
    setBulkSeatingBusy('approve');
    try {
      await bulkApproveSeatingApi(exam.id);
      await Promise.all([loadExamPortalData(exam.id), loadBulkSeatingState(exam.id)]);
      setToast('Bulk seating plan validated, approved, and published.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to approve bulk seating plan.');
    } finally {
      setBulkSeatingBusy('');
    }
  };

  const handleDownloadPrintableSeatingPdf = async (roomId?: string, roomLabel?: string) => {
    if (!exam) return;
    setBulkSeatingBusy(roomId ? 'pdf-room' : 'pdf-all');
    try {
      await downloadPrintableSeatingPdfApi(exam.id, {
        roomId: roomId || undefined,
        roomLabel,
        emailHint: currentUser?.email,
      });
      setToast(
        roomLabel
          ? `Downloaded printable seating chart PDF for Room ${roomLabel}.`
          : 'Downloaded consolidated room-wise seating chart PDF.',
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to export printable seating chart PDF.');
    } finally {
      setBulkSeatingBusy('');
    }
  };

  const detectTimetableClashes = () => {
    const clashes: string[] = [];
    for (let i = 0; i < examSlots.length; i++) {
      for (let j = i + 1; j < examSlots.length; j++) {
        const a = examSlots[i];
        const b = examSlots[j];
        if (a.date === b.date && a.shift === b.shift) {
          const shared = examRegs.filter(
            (r) => r.subjectIds.includes(a.subjectId) && r.subjectIds.includes(b.subjectId),
          );
          if (shared.length > 0) {
            clashes.push(`Clash on ${a.date} (${a.shift}) for ${shared.length} student(s).`);
          }
        }
      }
    }
    return clashes;
  };

  const handleGenerateDraftSchedule = async () => {
    if (!exam) return;
    try {
      const res = (await generateOneClickScheduleApi(exam.id, seatingPolicy)) as {
        capacityShortfalls?: Array<{ subjectId: string; shortfall: number }>;
        message?: string;
      };
      setDraftShortfalls((p) => ({ ...p, [exam.id]: res.capacityShortfalls ?? [] }));
      await loadExamPortalData();
      setToast(res.message ?? 'Draft timetable & seating plan generated in PostgreSQL.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to generate draft schedule.');
    }
  };

  const handleWorkbookFile = async (file: File | null) => {
    if (!file) return;
    setImportIssues([]);
    setImportSummary(null);
    setImportRows([]);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseSeatingWorkbook(buffer);
      setImportRows(parsed.rows);
      setImportIssues(parsed.problems);
      setImportSummary({
        sheets: [parsed.sheetNames.infrastructure, parsed.sheetNames.allocation].filter(Boolean).join(' + '),
        rooms: parsed.rooms,
        seats: parsed.totalSeats,
      });
      if (parsed.rows.length === 0) setToast('No room rows found in this workbook.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not read the workbook.');
    }
  };

  const handleImportInfrastructure = async () => {
    if (!exam?.id || importRows.length === 0) return;
    setImportBusy(true);
    try {
      const res = await importSeatingInfrastructureApi(exam.id, importRows);
      if (res.errors.length > 0) {
        setImportIssues(res.errors);
        setToast('The workbook has errors. Fix the rows and upload again.');
        return;
      }
      setToast(`Imported ${res.imported} room(s) into the examination infrastructure.`);
      setImportRows([]);
      setImportSummary(null);
      setImportIssues([]);
      await loadExamPortalData();
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImportBusy(false);
    }
  };

  const handleGenerateSeating = async () => {
    if (!exam) return;
    try {
      await generateExamSeatingApi(exam.id, {
        ...(seatingSlotScope !== 'ALL' ? { slotId: seatingSlotScope } : {}),
        policy: seatingPolicy,
      });
      await loadExamPortalData();
      setToast(`Generated Seating Plan using ${seatingPolicy} policy in PostgreSQL.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Seating generation blocked.');
    }
  };

  const handleManualReassignSeat = async (allocationId: string, nextRoomId: string, explicitSeatNumber?: string) => {
    if (!exam) return;
    const target = state.seatingAllocations.find((a) => a.id === allocationId);
    const room = state.examRooms.find((r) => r.id === nextRoomId);
    if (!target || !room || room.status !== 'Available') {
      setToast('Selected destination room is not available.');
      return;
    }
    const targetSlot = state.timetableSlots.find((s) => s.id === target.slotId);
    const sameSessionSlotIds = new Set(
      targetSlot
        ? state.timetableSlots
          .filter((s) => s.examId === exam.id && s.date === targetSlot.date && s.shift === targetSlot.shift)
          .map((s) => s.id)
        : [target.slotId],
    );
    const occupiedInRoom = state.seatingAllocations.filter(
      (a) => sameSessionSlotIds.has(a.slotId) && a.roomId === room.id && a.id !== target.id,
    );
    const cols = room.columnsCount ?? 6;
    const rows = room.rowsCount ?? 5;
    const unavailable = new Set((room.unavailableSeats ?? []).map((s) => s.toUpperCase()));
    const usableCap = Math.max(0, room.capacity - unavailable.size);
    if (!explicitSeatNumber && occupiedInRoom.length >= usableCap) {
      setToast(`Room ${room.roomNumber} is at full usable capacity (${usableCap}).`);
      return;
    }

    let chosenSeat = explicitSeatNumber;
    if (!chosenSeat) {
      const usedSeats = new Set(occupiedInRoom.map((a) => a.seatNumber));
      const totalDesks = Math.max(room.capacity, rows * cols);
      let firstFree: string | undefined;
      for (let i = 1; i <= totalDesks; i++) {
        const grid = computeRoomGridSeat(i, cols);
        const fullCode = `${room.roomNumber}-${grid.seatCode}`;
        if (usedSeats.has(fullCode)) continue;
        if (unavailable.has(fullCode.toUpperCase()) || unavailable.has(grid.seatCode.toUpperCase())) continue;
        if (!firstFree) firstFree = fullCode;
        const hasHorizontalSameSubject = occupiedInRoom.some((other) => {
          if (other.rowLabel !== grid.rowLabel) return false;
          if (Math.abs((other.colNumber ?? 0) - grid.colNumber) !== 1) return false;
          const otherSlot = state.timetableSlots.find((s) => s.id === other.slotId);
          return otherSlot?.subjectId === targetSlot?.subjectId;
        });
        if (!hasHorizontalSameSubject) {
          chosenSeat = fullCode;
          break;
        }
      }
      chosenSeat = chosenSeat ?? firstFree;
    }
    if (!chosenSeat) {
      setToast(`No available seat found in Room ${room.roomNumber}.`);
      return;
    }
    try {
      await reassignExamSeatApi(exam.id, allocationId, { roomId: room.id, seatNumber: chosenSeat });
      await loadExamPortalData();
      setToast(`Moved student to ${chosenSeat} (re-approval required before publishing).`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to reassign seat.');
    }
  };

  const handleApproveSeating = async () => {
    if (!exam) return;
    try {
      await approveExamSeatingApi(exam.id);
      await loadExamPortalData();
      setToast('Room & Seating allocations approved and synced to Hall Tickets.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Seating approval blocked.');
    }
  };

  const handleSaveExamDayAttendance = async () => {
    if (!exam) return;
    const activeSlotId = examDaySlotId || examSlots[0]?.id;
    const activeRoomId = examDayRoomId || state.examRooms[0]?.id;
    if (!activeSlotId || !activeRoomId) {
      setToast('Select a valid examination timetable slot and room.');
      return;
    }
    const roomAllocations = examSeating.filter((s) => s.slotId === activeSlotId && s.roomId === activeRoomId);
    const slotObj = examSlots.find((t) => t.id === activeSlotId);
    const candidateRows =
      roomAllocations.length > 0
        ? roomAllocations.map((a) => ({ studentId: a.studentId, seatNumber: a.seatNumber }))
        : examRegs
          .filter((r) => slotObj && r.subjectIds.includes(slotObj.subjectId))
          .map((r, idx) => ({ studentId: r.studentId, seatNumber: `UNASSIGNED-${idx + 1}` }));

    if (candidateRows.length === 0) {
      setToast('No candidates scheduled in this slot/room.');
      return;
    }

    try {
      await Promise.all(
        candidateRows.map((row) => {
          const draft = examDayDraft[row.studentId];
          const rawStatus = draft?.status ?? 'Present';
          const status =
            rawStatus === 'Malpractice' ? 'MALPRACTICE' : rawStatus === 'Absent' ? 'ABSENT' : 'PRESENT';
          return recordExamDayAttendanceApi(exam.id, {
            slotId: activeSlotId,
            roomId: activeRoomId,
            studentId: row.studentId,
            seatNumber: row.seatNumber,
            status,
            incidentNote: draft?.note?.trim() || undefined,
          });
        }),
      );
      await loadExamPortalData();
      setToast(`Saved exam-day attendance for ${candidateRows.length} candidate(s) in PostgreSQL.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to save exam-day attendance.');
    }
  };

  const handleSaveIndividualMark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exam || !markStudentId || !markSubjectId) return;
    const sub = state.subjects.find((s) => s.id === markSubjectId);
    const max = sub?.maxMarks ?? (exam as { defaultMaxMarks?: number })?.defaultMaxMarks ?? 100;
    const val = markResultCase === 'Present' ? Number(markValue) : 0;
    if (markResultCase === 'Present' && (Number.isNaN(val) || val < 0 || val > max)) {
      setToast(`Invalid marks: must be between 0 and ${max}.`);
      return;
    }
    const caseCode =
      markResultCase === 'Absent'
        ? 'ABSENT'
        : markResultCase === 'Withheld'
          ? 'WITHHELD'
          : markResultCase === 'Exempted'
            ? 'EXEMPTED'
            : 'PRESENT';
    try {
      await upsertExamMarkApi(exam.id, {
        studentId: markStudentId,
        subjectId: markSubjectId,
        marksObtained: val,
        maxMarks: max,
        resultCase: caseCode,
      });
      await loadExamPortalData();
      setToast(`Saved draft ${markResultCase} entry in PostgreSQL.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to save mark entry.');
    }
  };

  const handlePreviewCsv = () => {
    const lines = csvInput.split('\n').map((l) => l.trim()).filter(Boolean);
    const parsed = lines.map((line) => {
      const [roll, code, rawMarks] = line.split(',').map((p) => p.trim());
      const st = state.students.find((s) => s.rollNumber === roll);
      const sub = state.subjects.find((s) => s.code === code);
      const marks = Number(rawMarks);
      if (!st) return { roll, code, marks: 0, valid: false, reason: 'Unknown roll number' };
      if (!sub) return { roll, code, marks: 0, valid: false, reason: 'Unknown subject code' };
      if (Number.isNaN(marks) || marks < 0 || marks > sub.maxMarks) {
        return { roll, code, marks: 0, valid: false, reason: `Marks out of range (0-${sub.maxMarks})` };
      }
      return { roll, code, marks, valid: true, reason: 'Valid', studentId: st.id, subjectId: sub.id, maxMarks: sub.maxMarks };
    });
    setImportPreview(parsed);
  };

  const handleConfirmCsvImport = async () => {
    if (!exam || !importPreview) return;
    const validRows = importPreview
      .filter((r) => r.valid && r.studentId && r.subjectId)
      .map((r) => ({ rollNumber: r.roll, subjectCode: r.code, marksObtained: Math.round(r.marks) }));
    if (validRows.length === 0) {
      setToast('No valid rows to import.');
      return;
    }
    try {
      const res = await bulkImportExamMarksApi(exam.id, validRows);
      setImportPreview(null);
      await loadExamPortalData();
      setToast(`Imported ${res.imported} record(s) under ${res.batchId}.${res.errors.length > 0 ? ` ${res.errors.length} error(s).` : ''}`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Bulk CSV marks import failed.');
    }
  };

  const handleCorrectPublishedMark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exam || !correctionModal) return;
    const val = Math.round(Number(correctionModal.newMarks));
    const { mark, reason } = correctionModal;
    if (!reason.trim()) {
      setToast('Mandatory audit reason is required for post-publication correction.');
      return;
    }
    if (Number.isNaN(val) || val < 0 || val > mark.maxMarks) {
      setToast(`Marks must be between 0 and ${mark.maxMarks}.`);
      return;
    }
    try {
      await correctPublishedMarkApi(exam.id, {
        studentId: mark.studentId,
        subjectId: mark.subjectId,
        correctedMarks: val,
        reason: reason.trim(),
      });
      setCorrectionModal(null);
      await loadExamPortalData();
      setToast('Published marks corrected safely in PostgreSQL. Original preserved & Memo notified.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to correct published mark.');
    }
  };

  const handleMarksWorkflow = async (nextStatus: 'Submitted' | 'Reviewed') => {
    if (!exam) return;
    try {
      if (nextStatus === 'Submitted') {
        await submitExamMarksBatchApi(exam.id);
      } else if (nextStatus === 'Reviewed') {
        await reviewExamMarksBatchApi(exam.id);
      }
      await loadExamPortalData();
      setToast(`Result batch moved to ${nextStatus}. Final approval & publication is performed by College Admin.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Result workflow action failed.');
    }
  };

  const handleExportReport = () => {
    if (!exam) return;
    if (reportType === 'registrations') {
      downloadCsv(
        `${exam.id}_registrations.csv`,
        ['Application No', 'Roll No', 'Student', 'Subjects', 'Fee Paid', 'Status'],
        examRegs.map((r) => {
          const st = state.students.find((s) => s.id === r.studentId);
          return [r.applicationNo, st?.rollNumber ?? '', st?.name ?? '', r.subjectIds.length, r.feePaid ? 'Yes' : 'No', r.status];
        }),
      );
    } else if (reportType === 'eligibility') {
      downloadCsv(
        `${exam.id}_eligibility.csv`,
        ['Roll No', 'Student', 'Subject', 'Attendance %', 'Fee Cleared', 'Status', 'Condonation'],
        examElig.map((e) => {
          const st = state.students.find((s) => s.id === e.studentId);
          const sub = state.subjects.find((s) => s.id === e.subjectId);
          return [
            st?.rollNumber ?? '',
            st?.name ?? '',
            sub?.code ?? '',
            `${e.attendancePct}%`,
            e.feeCleared ? 'Yes' : 'No',
            e.status,
            e.condonationStatus,
          ];
        }),
      );
    } else if (reportType === 'shortage') {
      const blockedRows = examElig.filter((e) => !isEligibilityPassingStatus(e.status));
      downloadCsv(
        `${exam.id}_shortage_and_blocks.csv`,
        ['Roll No', 'Student', 'Subject', 'Attended', 'Conducted', 'Attendance %', 'Required %', 'Fee Cleared', 'Status', 'Reason'],
        blockedRows.map((e) => {
          const st = state.students.find((s) => s.id === e.studentId);
          const sub = state.subjects.find((s) => s.id === e.subjectId);
          return [
            st?.rollNumber ?? '',
            st?.name ?? '',
            sub?.code ?? '',
            e.attendedClasses,
            e.conductedClasses,
            `${e.attendancePct}%`,
            `${e.requiredPct}%`,
            e.feeCleared ? 'Yes' : 'No',
            e.status,
            e.reasonCode,
          ];
        }),
      );
    } else if (reportType === 'halltickets') {
      downloadCsv(
        `${exam.id}_hall_tickets.csv`,
        ['Ticket No', 'Roll No', 'Student', 'Generated Date', 'Version', 'Status', 'Revoke / Block Reason'],
        examTickets.map((t) => {
          const st = state.students.find((s) => s.id === t.studentId);
          return [
            t.ticketNumber,
            st?.rollNumber ?? '',
            st?.name ?? '',
            t.generatedAt,
            t.version ?? 1,
            t.status,
            t.revokeReason ?? '',
          ];
        }),
      );
    } else if (reportType === 'results') {
      const studentIds = Array.from(new Set(examMarks.map((m) => m.studentId)));
      downloadCsv(
        `${exam.id}_compiled_results.csv`,
        ['Roll No', 'Student', 'Subjects', 'Total Marks', 'Max Marks', 'Earned Credits', 'Total Credits', 'SGPA', 'Backlogs', 'Outcome', 'Workflow Status'],
        studentIds.map((sid) => {
          const st = state.students.find((s) => s.id === sid);
          const rows = examMarks.filter((m) => m.studentId === sid);
          const total = rows.reduce((a, b) => a + b.marksObtained, 0);
          const max = rows.reduce((a, b) => a + b.maxMarks, 0);
          const sgpaSummary = computeWeightedSgpa(
            rows.map((m) => {
              const sub = state.subjects.find((s) => s.id === m.subjectId);
              const rc = m.resultCase ?? 'Present';
              return {
                credits: sub?.credits ?? 3,
                grade: m.grade,
                gradePoints: computeGradePoint(m.grade),
                passed: rc === 'Exempted' || (rc === 'Present' && m.grade !== 'F'),
              };
            }),
          );
          return [
            st?.rollNumber ?? '',
            st?.name ?? '',
            rows.length,
            total,
            max,
            sgpaSummary.earnedCredits,
            sgpaSummary.totalCredits,
            sgpaSummary.sgpa.toFixed(2),
            sgpaSummary.backlogCount,
            sgpaSummary.overallPass ? 'PASS' : 'BACKLOG',
            rows[0]?.status ?? 'Draft',
          ];
        }),
      );
    } else {
      downloadCsv(
        `${exam.id}_marks.csv`,
        ['Roll No', 'Student', 'Subject', 'Marks', 'Max', 'Grade', 'Result Case', 'Workflow Status'],
        examMarks.map((m) => {
          const st = state.students.find((s) => s.id === m.studentId);
          const sub = state.subjects.find((s) => s.id === m.subjectId);
          return [st?.rollNumber ?? '', st?.name ?? '', sub?.code ?? '', m.marksObtained, m.maxMarks, m.grade, m.resultCase ?? 'Present', m.status];
        }),
      );
    }
    setToast(`Exported ${reportType} report as CSV.`);
  };

  const clashes = exam ? detectTimetableClashes() : [];

  return (
    <DashboardShell role="exam" navItems={navItems} activeTab={tab} onSelectTab={setTab}>
      <Toast message={toast} onClear={() => setToast(null)} />

      {/* Active Examination Selector Bar (shown on operational tabs; on overview KPIs come first) */}
      {exam && tab !== 'overview' && tab !== 'planning' && tab !== 'timetable_versions' && tab !== 'archives' && (
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2 text-xs min-w-0 max-w-full">
            <span className="font-semibold text-slate-600 uppercase tracking-wide">Active Examination:</span>
            <Select
              value={selectedExamId}
              onChange={(e) => switchActiveExam(e.target.value)}
              className="w-full sm:w-auto max-w-full min-w-0 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900"
            >
              {state.examinations.map((e) => (
                <option key={e.id} value={e.id}>
                  [{e.type}] {e.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Badge>{exam.type}</Badge>
            <Badge>{exam.status}</Badge>
          </div>
        </div>
      )}

      {/* ACADEMIC CALENDAR (READ-ONLY PUBLISHED VIEW & PRINT) */}
      <KeepAliveTab active={tab === 'calendar'}>
        <PublishedScheduleAndCalendarPanel persona="examination" />
      </KeepAliveTab>

      {/* EXAMINATION PLANNING & TIMETABLE VERSIONING */}
      <KeepAliveTab active={tab === 'planning'}>
        <ExamPlanningTimetablePanel
          mode="planning"
          onToast={setToast}
          onSwitchMode={(next) => setTab(next === 'timetable' ? 'timetable_versions' : 'planning')}
          onExamChanged={(id) => {
            setGridViewSlotId('');
    setBulkSeatingSlotIds([]);
    setPrintableRoomId('');
            setExamDaySlotId('');
            setMarkSubjectId('');
            loadExamPortalData(id);
          }}
        />
      </KeepAliveTab>
      <KeepAliveTab active={tab === 'timetable_versions'}>
        <ExamPlanningTimetablePanel
          mode="timetable"
          onToast={setToast}
          onSwitchMode={(next) => setTab(next === 'timetable' ? 'timetable_versions' : 'planning')}
          onExamChanged={(id) => {
            setGridViewSlotId('');
    setBulkSeatingSlotIds([]);
    setPrintableRoomId('');
            setExamDaySlotId('');
            setMarkSubjectId('');
            loadExamPortalData(id);
          }}
        />
      </KeepAliveTab>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* FIRST IMPACT: Interactive KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              tag="Registrations"
              label="Total Applications"
              loading={!examPortalLoaded}
              value={examRegs.length}
              subtext={`${examRegs.filter((r) => r.feePaid).length} fee verified`}
              progress={
                examRegs.length > 0
                  ? Math.round((examRegs.filter((r) => r.feePaid).length / examRegs.length) * 100)
                  : 0
              }
              icon={<Users className="h-5 w-5" />}
              accent="blue"
              onClick={() => setTab('registrations')}
            />
            <StatCard
              tag="Eligibility"
              label="Eligible Subject Records"
              loading={!examPortalLoaded}
              value={examElig.filter((e) => isEligibilityPassingStatus(e.status)).length}
              subtext={`${blockedEligCount} blocked (att / fee)`}
              progress={
                examElig.length > 0
                  ? Math.round((examElig.filter((e) => isEligibilityPassingStatus(e.status)).length / examElig.length) * 100)
                  : 0
              }
              icon={<ShieldCheck className="h-5 w-5" />}
              accent="amber"
              onClick={() => setTab('eligibility')}
            />
            <StatCard
              tag="Hall Tickets"
              label="Generated Tickets"
              loading={!examPortalLoaded}
              value={examTickets.length}
              subtext={`${examTickets.filter((t) => t.status === 'Published').length} published`}
              progress={
                examRegs.length > 0 ? Math.round((examTickets.length / examRegs.length) * 100) : 0
              }
              icon={<Ticket className="h-5 w-5" />}
              accent="coral"
              onClick={() => setTab('halltickets')}
            />
            <StatCard
              tag="Results"
              label="Marks Records"
              loading={!examPortalLoaded}
              value={examMarks.length}
              subtext={
                exam
                  ? `${examMarks.filter((m) => m.status === 'Published').length} published · ${exam.status}`
                  : !examPortalLoaded
                    ? 'Loading'
                    : examLoadError
                      ? 'Unavailable'
                      : 'No Active Exam'
              }
              progress={
                examMarks.length > 0
                  ? Math.round((examMarks.filter((m) => m.status === 'Published').length / examMarks.length) * 100)
                  : 0
              }
              icon={<Award className="h-5 w-5" />}
              accent="cyan"
              onClick={() => setTab('results')}
            />
          </div>

          <WelcomeBanner
            name={currentUser?.name ?? 'Examination Controller'}
            subtitle={
              exam
                ? `Active Examination: ${exam.name} (${exam.type})`
                : !examPortalLoaded
                  ? 'Loading examinations...'
                  : examLoadError
                    ? `Unable to load examinations (${examLoadError})`
                    : 'No examinations loaded yet'
            }
            meta={
              exam
                ? `Status: ${exam.status} · Reg Window: ${exam.regStart} to ${exam.regEnd} · Min Attendance: ${exam.minAttendancePct}%`
                : examLoadError
                  ? 'Check backend connection or sign in again, then click Reload'
                  : 'Create an examination under Examination Planning'
            }
            ctaLabel={exam ? 'Run Eligibility Check' : examLoadError ? 'Reload Exams' : 'Plan Examination'}
            onCtaClick={async () => {
              if (!exam) {
                if (examLoadError) {
                  await loadExamPortalData();
                } else {
                  setTab('planning');
                }
                return;
              }
              try {
                await runEligibilityCheckApi(exam.id);
                await loadExamPortalData();
                setToast('Evaluated subject eligibility from live attendance & fees.');
                setTab('eligibility');
              } catch (err) {
                setToast(err instanceof Error ? err.message : 'Eligibility check failed.');
              }
            }}
          />

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-2 text-xs min-w-0 max-w-full">
              <span className="font-bold text-slate-600 uppercase tracking-wide">Switch Active Exam:</span>
              <Select
                aria-label="Switch Active Exam"
                value={selectedExamId}
                disabled={state.examinations.length === 0}
                onChange={(e) => switchActiveExam(e.target.value)}
                className="w-full sm:w-auto max-w-full min-w-0 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900 disabled:text-slate-500"
              >
                {state.examinations.length === 0 ? (
                  <option value="">
                    {!examPortalLoaded
                      ? 'Loading examinations...'
                      : examLoadError
                        ? 'Failed to load examinations'
                        : 'No examinations created yet'}
                  </option>
                ) : (
                  state.examinations.map((e) => (
                    <option key={e.id} value={e.id}>
                      [{e.type}] {e.name}
                    </option>
                  ))
                )}
              </Select>
              {examLoadError && (
                <button
                  type="button"
                  onClick={() => void loadExamPortalData()}
                  className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-[#0052CC] hover:bg-blue-100"
                >
                  Retry
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge>{exam?.type ?? 'No Exam'}</Badge>
              <Badge>{exam?.status ?? (examLoadError ? 'Load Error' : 'Draft')}</Badge>
            </div>
          </div>

          <Card title="Examination Lifecycle Tracker" topAccent="blue" subtitle="Strict stage progression for the selected examination">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {LIFECYCLE_STEPS.map((step, idx) => {
                const currentIdx = exam ? LIFECYCLE_STEPS.indexOf(exam.status) : -1;
                const done = idx <= currentIdx;
                return (
                  <div
                    key={step}
                    className={`rounded-lg border p-2.5 text-xs ${done ? 'border-[#0061F2]/40 bg-blue-50 text-[#0052CC]' : 'border-slate-200 bg-slate-50 text-slate-400'
                      }`}
                  >
                    <p className="font-mono text-[10px] font-bold">STEP {idx + 1}</p>
                    <p className="mt-1 font-semibold leading-snug">{step}</p>
                  </div>
                );
              })}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card
              title="Registrations & Eligibility Queue"
              topAccent="coral"
              action={
                <button type="button" onClick={() => setTab('registrations')} className="text-xs font-semibold text-[#0061F2] hover:underline">
                  View All
                </button>
              }
            >
              <div className="space-y-2.5 text-xs">
                {examRegs.slice(0, 4).map((r) => {
                  const st = state.students.find((s) => s.id === r.studentId);
                  return (
                    <div key={r.id} className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2.5">
                      <div>
                        <p className="font-bold text-slate-900">{st?.rollNumber} — {st?.name}</p>
                        <p className="text-[11px] text-slate-500">{r.applicationNo} · {r.subjectIds.length} subjects</p>
                      </div>
                      <Badge>{r.status}</Badge>
                    </div>
                  );
                })}
              </div>
            </Card>

            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-bold text-slate-900">Operations Shortcuts</h3>
                <span className="text-[11px] text-slate-500">Exam workflow</span>
              </div>
              <ActionTile tone="blue" icon={<Calendar className="h-5 w-5" />} title="Timetable & Shifts" subtitle="Schedule dates & detect student clashes" onClick={() => setTab('timetable')} />
              <ActionTile tone="amber" icon={<Building2 className="h-5 w-5" />} title="Room & Seating Engine" subtitle={`${state.examRooms.length} rooms configured`} onClick={() => setTab('seating')} />
              <ActionTile tone="coral" icon={<FileSpreadsheet className="h-5 w-5" />} title="Marks Entry & CSV Import" subtitle="Individual or batch marks import" onClick={() => setTab('marks')} />
              <ActionTile tone="cyan" icon={<Award className="h-5 w-5" />} title="Result Review & Publication" subtitle="Approve batches & release memos" onClick={() => setTab('results')} />
            </div>

            <NotificationTimeline
              items={state.notifications}
              userId={currentUser?.id ?? ''}
              onMarkRead={async (notifId) => {
                try {
                  await markBackendNotificationReadApi(notifId);
                  await loadExamPortalData();
                } catch (err) {
                  setToast(err instanceof Error ? err.message : 'Unable to mark notification read.');
                }
              }}
              onViewAll={() => setTab('notifications')}
            />
          </div>
        </div>
      )}

      <KeepAliveTab active={tab === 'sessions'}>
        <SessionManagement onToast={setToast} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'malpractice'}>
        <MalpracticeCasePanel onToast={setToast} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'question-papers'}>
        <QuestionPaperPanel onToast={setToast} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'practicals'}>
        <PracticalPanel onToast={setToast} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'photocopies'}>
        <PhotocopyPanel onToast={setToast} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'grace-marks'}>
        <GraceMarkPanel onToast={setToast} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'remuneration'}>
        <RemunerationPanel onToast={setToast} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'completion'}>
        <ExamCompletionStatus onToast={setToast} />
      </KeepAliveTab>

      {/* CONFIGURATION */}
      {tab === 'config' && (
        <div className="space-y-6">
          <SectionHeader title="Examination Configuration" description="Configure examination types, dates, attendance thresholds, fees, and lifecycle status." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Create New Examination (Approved Calendar Integrated)" topAccent="blue">
              <form onSubmit={handleCreateExam} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Examination Name</label>
                  <input value={newExamName} onChange={(e) => setNewExamName(e.target.value)} placeholder="e.g. B.Tech CSE Sem 3 Mid-1 Examination" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Academic Year</label>
                    <Select value={newExamAyId} onChange={(e) => setNewExamAyId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                      {state.academicYears.map((ay) => <option key={ay.id} value={ay.id}>{ay.label}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Semester</label>
                    <Select value={newExamSem} onChange={(e) => setNewExamSem(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                      {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Examination Type</label>
                    <Select value={newExamPattern} onChange={(e) => setNewExamPattern(e.target.value as typeof newExamPattern)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                      <option value="MID_1">Mid-1 (Internal I)</option>
                      <option value="MID_2">Mid-2 (Internal II)</option>
                      <option value="SEMESTER_EXAM">Semester Examination</option>
                      <option value="PRACTICAL">Practical Examination</option>
                      <option value="SUPPLEMENTARY">Supplementary</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Branch</label>
                    <Select value={newExamBranchId} onChange={(e) => setNewExamBranchId(e.target.value)} aria-label="Branch" className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                      {state.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                    </Select>
                  </div>
                </div>

                {(() => {
                  const selectedWin = newExamWindows.find((w) => w.id === newExamSelectedWindowId) ?? newExamWindows[0] ?? null;
                  const datesOutside = Boolean(
                    newExamStart &&
                    newExamEnd &&
                    (!selectedWin || newExamStart < selectedWin.startDate || newExamEnd > selectedWin.endDate),
                  );
                  return (
                    <div className={`rounded-lg border p-3 text-xs space-y-2 ${selectedWin ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                      {selectedWin ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">
                              Approved Calendar Window: {selectedWin.startDate} → {selectedWin.endDate}
                            </span>
                            <Badge tone="green">{selectedWin.academicCalendar?.status ?? 'APPROVED'}</Badge>
                          </div>
                          {newExamWindows.length > 1 && (
                            <Select
                              value={newExamSelectedWindowId}
                              onChange={(e) => {
                                const w = newExamWindows.find((x) => x.id === e.target.value);
                                setNewExamSelectedWindowId(e.target.value);
                                if (w) {
                                  setNewExamStart(w.startDate);
                                  setNewExamEnd(w.endDate);
                                  setNewExamRegEnd(w.startDate);
                                }
                              }}
                              className="w-full rounded border border-emerald-300 bg-white px-2 py-1 text-xs"
                            >
                              {newExamWindows.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.title} ({w.startDate} → {w.endDate}) — {w.academicCalendar?.name ?? 'Approved Calendar'}
                                </option>
                              ))}
                            </Select>
                          )}
                        </>
                      ) : (
                        <p className="font-medium">
                          No Approved/Published Academic Calendar window found for this Academic Year, Semester, and Examination Type.
                        </p>
                      )}
                      {(datesOutside || !selectedWin) && (
                        <div className="space-y-1.5 border-t border-amber-200 pt-2">
                          <label className="flex items-center gap-2 font-semibold text-amber-950">
                            <input
                              type="checkbox"
                              checked={newExamOverride}
                              onChange={(e) => setNewExamOverride(e.target.checked)}
                            />
                            <span>Authorized Calendar Window Exception Override</span>
                          </label>
                          {newExamOverride && (
                            <input
                              value={newExamOverrideReason}
                              onChange={(e) => setNewExamOverrideReason(e.target.value)}
                              placeholder="Mandatory justification for creating outside approved calendar window..."
                              className="w-full rounded border border-amber-300 bg-white px-2.5 py-1.5 text-slate-900"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Reg Closes</label>
                    <input type="date" value={newExamRegEnd} onChange={(e) => setNewExamRegEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Exam Starts</label>
                    <input type="date" value={newExamStart} onChange={(e) => setNewExamStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Exam Ends</label>
                    <input type="date" value={newExamEnd} onChange={(e) => setNewExamEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Exam Fee (₹)</label>
                    <input
                      type="number"
                      placeholder={`Default ${state.settings.examFeeAmount ?? 2500}`}
                      value={newExamFee}
                      onChange={(e) => setNewExamFee(e.target.value === '' ? '' : Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs"
                    />
                  </div>
                </div>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Create &amp; Open Registration
                </button>
              </form>
            </Card>

            <Card title="Selected Examination Settings & Lifecycle Control" topAccent="amber">
              <dl className="space-y-2.5 text-xs mb-4">
                <div className="flex flex-wrap justify-between gap-1"><dt className="text-slate-500">Registration Window</dt><dd className="font-medium">{exam?.regStart ?? '—'} → {exam?.regEnd ?? '—'}</dd></div>
                <div className="flex flex-wrap justify-between gap-1"><dt className="text-slate-500">Examination Window</dt><dd className="font-medium">{exam?.examStart ?? '—'} → {exam?.examEnd ?? '—'}</dd></div>
                <div className="flex flex-wrap justify-between gap-1"><dt className="text-slate-500">Min Attendance Threshold</dt><dd className="font-semibold">{exam?.minAttendancePct ?? 75}%</dd></div>
                <div className="flex flex-wrap justify-between gap-1"><dt className="text-slate-500">Exam Fee / Condonation Fee</dt><dd className="font-semibold">{formatCurrency(exam?.examFeeAmount ?? 0)} / {formatCurrency(exam?.condonationFeeAmount ?? 0)}</dd></div>
              </dl>
              <p className="text-xs font-semibold text-slate-700 mb-2">Update Examination State</p>
              <div className="flex flex-wrap gap-2">
                {(['Draft', 'Registration Open', 'Registration Closed', 'Completed'] as ExamStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleSetExamStatus(st)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${exam?.status === st ? 'border-[#0061F2] bg-[#0061F2] text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </Card>
          </div>

          <Card
            title="Institution Policy & Fee Rules (Synchronized from Backend)"
            topAccent="cyan"
            subtitle="Live policy values returned by GET /examinations/settings (configured by College Admin)."
          >
            {(() => {
              const live = examSettings;
              return (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3 text-xs">
                  <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                    <p className="font-semibold text-slate-900">Eligibility & Fees</p>
                    <p className="text-slate-600">Min Attendance: <strong>{live?.minAttendancePct ?? state.settings.minAttendancePct}%</strong></p>
                    <p className="text-slate-600">Default Exam Fee: <strong>{formatCurrency(live ? Math.round(live.examFeePaise / 100) : (state.settings.examFeeAmount ?? 2500))}</strong></p>
                    <p className="text-slate-600">Condonation Fee: <strong>{formatCurrency(live ? Math.round(live.condonationFeePaise / 100) : (state.settings.condonationFeeAmount ?? 1500))}</strong></p>
                    <p className="text-slate-600">Revaluation Fee: <strong>{formatCurrency(live ? Math.round(live.revaluationFeePaise / 100) : (state.settings.revaluationFeeAmount ?? 1500))}</strong></p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                    <p className="font-semibold text-slate-900">Operational Rules</p>
                    <p className="text-slate-600">Hall Ticket Shortage Policy: <strong>{live?.hallTicketShortagePolicy ?? 'BLOCK_ALL'}</strong></p>
                    <p className="text-slate-600">Seating Adjacency Mode: <strong>{live?.seatingAdjacencyMode ?? 'HORIZONTAL'}</strong></p>
                    <p className="text-slate-600">Elective Attendance Rule: <strong>{live?.electiveTransitionPolicy ?? 'SEPARATE_HISTORY'}</strong></p>
                    <p className="text-slate-600">Reval Window / Diff Alert: <strong>{live?.revaluationWindowDays ?? state.settings.revaluationWindowDays ?? 7}d / ±{live?.revaluationDiffThreshold ?? 5} marks</strong></p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                    <p className="font-semibold text-slate-900">Grading Scale & Channels</p>
                    <div className="flex flex-wrap gap-1">
                      {(live?.gradeBands ?? state.settings.gradeBands ?? DEFAULT_GRADE_BANDS).map((gb) => (
                        <span key={gb.grade} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                          {gb.grade}: ≥{gb.minPct}%
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}
          </Card>
        </div>
      )}

      {/* NOTIFICATIONS */}
      {tab === 'notifications' && (
        <div className="space-y-6">
          <SectionHeader title="Examination Notifications" description="Publish official exam announcements to Student Dashboard without altering exam records." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Publish Circular / Alert" topAccent="blue">
              <form onSubmit={handlePublishExamNotification} className="space-y-3">
                <input value={notifTitle} onChange={(e) => setNotifTitle(e.target.value)} placeholder="Notification title" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <textarea rows={3} value={notifMsg} onChange={(e) => setNotifMsg(e.target.value)} placeholder="Circular details, dates, rules..." className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select value={notifBranchId} onChange={(e) => setNotifBranchId(e.target.value)} aria-label="Target Branch" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                    <option value="all">All Branches</option>
                    {state.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                  </Select>
                  <Select value={notifSemId} onChange={(e) => setNotifSemId(e.target.value)} aria-label="Target Semester" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                    <option value="all">All Semesters</option>
                    {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </Select>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={notifIncludeFaculty} onChange={(e) => setNotifIncludeFaculty(e.target.checked)} />
                  Also notify respective Faculty
                </label>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Publish Circular
                </button>
              </form>
            </Card>
            <Card title="Published Exam Circulars" topAccent="cyan">
              {(() => {
                const circulars = state.notifications.filter((n) => n.type === 'Exam' || (n.type as string) === 'EXAM');
                if (circulars.length === 0) {
                  return <EmptyState title="No exam circulars yet" description="Publish an examination circular or open exam registration to notify students and faculty." />;
                }
                return (
                  <div className="space-y-3 max-h-96 overflow-y-auto">
                    {circulars.slice(0, 15).map((n) => {
                      const semLabel = n.targetSemesterId ? state.semesters.find((s) => s.id === n.targetSemesterId)?.label : null;
                      const brCode = n.targetBranchId ? state.branches.find((b) => b.id === n.targetBranchId)?.code : null;
                      return (
                        <div key={n.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-slate-900">{n.title}</p>
                            <div className="flex items-center gap-1">
                              {brCode && <Badge tone="blue">{brCode}</Badge>}
                              {semLabel && <Badge tone="amber">{semLabel}</Badge>}
                            </div>
                          </div>
                          <p className="mt-1 text-slate-600">{n.message}</p>
                          <p className="mt-1 text-[10px] text-slate-400">{n.createdAt} · by {n.createdBy}</p>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </Card>
          </div>
        </div>
      )}

      {/* REGISTRATIONS */}
      <KeepAliveTab active={tab === 'registrations'}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard loading={!examPortalLoaded} tag="Total" label="Applications Submitted" value={examRegs.length} accent="blue" icon={<ClipboardList className="h-5 w-5" />} />
          <StatCard loading={!examPortalLoaded} tag="Confirmed" label="Fee Verified" value={examRegs.filter((r) => r.feePaid).length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
          <StatCard loading={!examPortalLoaded} tag="Pending" label="Awaiting Fee Payment" value={examRegs.filter((r) => !r.feePaid).length} accent="amber" icon={<Users className="h-5 w-5" />} />
        </div>
        <SectionHeader title="Examination Registrations" description="Tracks student registrations and verified fee status from Accounts." />
        <ControllerStagesPanel examId={exam?.id} stage="registrations" onToast={setToast} onUpdated={() => loadExamPortalData()} />
        <Card title={`Applications (${examRegs.length})`} topAccent="blue">
          <TableWrap>
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Application No</th>
                <th className="px-4 py-2.5">Student</th>
                <th className="px-4 py-2.5">Selected Subjects</th>
                <th className="px-4 py-2.5">Accounts Fee Status</th>
                <th className="px-4 py-2.5">Registration Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {examRegs.map((r) => {
                const st = state.students.find((s) => s.id === r.studentId);
                return (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold">{r.applicationNo}</td>
                    <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                    <td className="px-4 py-2.5">
                      {r.subjectIds
                        .map((sid) => state.subjects.find((s) => s.id === sid)?.code ?? sid)
                        .filter(Boolean)
                        .join(', ') || 'No subjects'}
                    </td>
                    <td className="px-4 py-2.5"><Badge tone={r.feePaid ? 'green' : 'red'}>{r.feePaid ? 'Verified Paid' : 'Pending Payment'}</Badge></td>
                    <td className="px-4 py-2.5"><Badge>{r.status}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Card>
      </KeepAliveTab>

      {/* ELIGIBILITY ENGINE */}
      {tab === 'eligibility' && (
        <div className="space-y-6">
          {!exam ? (
            <Card title="Dual-Condition Eligibility Engine" topAccent="amber">
              <EmptyState
                title="No active examination selected"
                description="Select an examination from the bar above or create one under Examination Planning to evaluate attendance and fee eligibility."
              />
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <StatCard loading={!examPortalLoaded} tag="Evaluated" label="Total Subject Records" value={examElig.length} accent="blue" icon={<ShieldCheck className="h-5 w-5" />} />
                <StatCard loading={!examPortalLoaded} tag="Cleared" label="Eligible / Override" value={examElig.filter((e) => isEligibilityPassingStatus(e.status)).length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
                <StatCard loading={!examPortalLoaded} tag="Flagged" label="Attendance or Fee Block" value={blockedEligCount} accent="coral" icon={<Users className="h-5 w-5" />} />
              </div>
              <SectionHeader
                title="Dual-Condition Eligibility Engine"
                description="Validates BOTH subject-wise approved Attendance (>= threshold) AND Accounts Fee Clearance (₹0 due). Pending payments stay blocked until verified."
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    {(['ALL', 'ELIGIBLE', 'BLOCKED'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setEligFilter(f)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${eligFilter === f
                            ? 'bg-[#14233C] text-white border-[#14233C]'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                          }`}
                      >
                        {f === 'ALL' ? 'All Records' : f === 'ELIGIBLE' ? 'Cleared Only' : 'Blocked Only'}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!exam) return;
                        try {
                          await runEligibilityCheckApi(exam.id);
                          await loadExamPortalData();
                          setToast('Dual-condition check evaluated from live Attendance & Accounts.');
                        } catch (err) {
                          setToast(err instanceof Error ? err.message : 'Eligibility check failed.');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Run Latest Eligibility Check
                    </button>
                  </div>
                }
              />
              <Card title={`Subject-wise & Fee Eligibility Evaluations (${examElig.length})`} topAccent="amber">
                {(() => {
                  const condRequests = state.studentRequests.filter(
                    (r) => r.type === 'Condonation' && r.examId === exam?.id && r.status === 'Pending'
                  );
                  if (condRequests.length === 0) return null;
                  return (
                    <div className="mb-4 space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                      <p className="text-xs font-semibold text-amber-900">
                        Student Condonation Requests ({condRequests.length}) — PRD §3.1.7 queue
                      </p>
                      {condRequests.map((r) => {
                        const st = state.students.find((s) => s.id === r.studentId);
                        const shortageSubjects = examElig.filter(
                          (e) =>
                            e.studentId === r.studentId &&
                            e.attendancePct < e.requiredPct &&
                            e.condonationStatus !== 'Approved & Paid'
                        );
                        return (
                          <div key={r.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-200 bg-white p-3 text-xs">
                            <div className="space-y-1">
                              <p className="font-semibold text-slate-900">{st?.rollNumber} — {st?.name}</p>
                              <p className="text-slate-600">
                                Flagged subjects:{' '}
                                {shortageSubjects.map((e) => state.subjects.find((s) => s.id === e.subjectId)?.code ?? e.subjectId).join(', ') || 'None open'}
                              </p>
                              <p className="text-slate-500">Reason: {r.reason}</p>
                              <p className="text-[11px] text-slate-400">Submitted: {r.submittedAt}</p>
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => handleReviewCondonationRequest(r.id, 'Approved')}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReviewCondonationRequest(r.id, 'Rejected')}
                                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
                {examElig.length === 0 ? (
                  <EmptyState title="No evaluations run yet" description="Click 'Run Latest Eligibility Check' to evaluate attendance and fee clearance." />
                ) : (
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Student</th>
                        <th className="px-4 py-2.5">Subject</th>
                        <th className="px-4 py-2.5 text-right">Attendance</th>
                        <th className="px-4 py-2.5">Accounts Fee Status</th>
                        <th className="px-4 py-2.5">Eligibility Decision</th>
                        <th className="px-4 py-2.5">Reason / Condonation</th>
                        <th className="px-4 py-2.5 text-right">Exception Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {examElig
                        .filter((e) =>
                          eligFilter === 'ALL'
                            ? true
                            : eligFilter === 'ELIGIBLE'
                              ? isEligibilityPassingStatus(e.status)
                              : !isEligibilityPassingStatus(e.status)
                        )
                        .map((e) => {
                          const st = state.students.find((s) => s.id === e.studentId);
                          const sub = state.subjects.find((s) => s.id === e.subjectId);
                          const liveFeeDue = e.outstandingFeeAmount ?? 0;
                          const feeCleared = e.feeCleared ?? liveFeeDue <= 0;
                          const attShort = e.attendancePct < e.requiredPct;
                          return (
                            <tr key={e.id}>
                              <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                              <td className="px-4 py-2.5">{sub?.code} — {sub?.name}</td>
                              <td className="px-4 py-2.5 text-right font-semibold">{e.attendancePct}% ({e.attendedClasses}/{e.conductedClasses})</td>
                              <td className="px-4 py-2.5">
                                <Badge tone={feeCleared ? 'green' : 'red'}>
                                  {feeCleared ? '₹0 Cleared' : `${formatCurrency(liveFeeDue)} Due`}
                                </Badge>
                              </td>
                              <td className="px-4 py-2.5">
                                <Badge tone={isEligibilityPassingStatus(e.status) ? 'green' : 'red'}>{e.status}</Badge>
                              </td>
                              <td className="px-4 py-2.5 text-slate-600">{e.reasonCode} · {e.condonationStatus}</td>
                              <td className="px-4 py-2.5 text-right">
                                {attShort && exam?.condonationAllowed && e.condonationStatus === 'None' && (
                                  <button
                                    type="button"
                                    onClick={() => handleApproveCondonation(e.id)}
                                    className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-600"
                                  >
                                    Approve Condonation
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </TableWrap>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* HALL TICKETS */}
      <KeepAliveTab active={tab === 'halltickets'}>
        {!exam ? (
          <Card title="Hall-Ticket Lifecycle & Revalidation" topAccent="blue">
            <EmptyState
              title="No active examination selected"
              description="Select an examination from the bar above or create one under Examination Planning to manage or generate hall tickets."
            />
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <StatCard loading={!examPortalLoaded} tag="Confirmed" label="Registered Candidates" value={examRegs.filter((r) => r.status === 'Confirmed').length} accent="blue" icon={<Users className="h-5 w-5" />} />
              <StatCard loading={!examPortalLoaded} tag="Generated" label="Issued Hall Tickets" value={examTickets.length} accent="amber" icon={<Ticket className="h-5 w-5" />} />
              <StatCard loading={!examPortalLoaded} tag="Published" label="Visible to Students" value={examTickets.filter((t) => t.status === 'Published').length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            </div>
            <SectionHeader
              title="Hall-Ticket Lifecycle & Revalidation"
              description="Revalidates latest Attendance & Accounts Fee Clearance before issuance. Lifecycle: Generated → Verified → Published (or Revoked/Blocked)."
              actions={
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleGenerateHallTickets()}
                    className="rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                  >
                    Revalidate & Generate Bulk Tickets
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadBulkHallTickets('pdf')}
                    disabled={bulkDownloadBusy !== null || examTickets.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {bulkDownloadBusy === 'pdf' ? 'Building PDF...' : 'Download Combined PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadBulkHallTickets('zip')}
                    disabled={bulkDownloadBusy !== null || examTickets.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    {bulkDownloadBusy === 'zip' ? 'Packaging ZIP...' : 'Download All (ZIP)'}
                  </button>
                  <button
                    type="button"
                    onClick={handlePublishHallTickets}
                    className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Publish to Student Dashboard
                  </button>
                </div>
              }
            />
            <ControllerStagesPanel examId={exam?.id} stage="halltickets" onToast={setToast} onUpdated={() => loadExamPortalData()} />
            <Card
              title="Generate Hall Ticket for Single Student"
              topAccent="cyan"
              subtitle={`Evaluates attendance (>= ${exam?.minAttendancePct ?? state.settings.minAttendancePct ?? 75}%) and Accounts fee clearance before issuing or re-issuing a single student's hall ticket.`}
            >
              {examRegs.length === 0 && singleTicketEnrolledFallback.length === 0 ? (
                <EmptyState title="No eligible students found" description="No registered or enrolled active students match this examination's branch and semester." />
              ) : (
                (() => {
                  const candidateIds = [
                    ...examRegs.map((r) => r.studentId),
                    ...singleTicketEnrolledFallback.map((s) => s.id),
                  ];
                  const activeTargetId =
                    singleTicketStudentId && candidateIds.includes(singleTicketStudentId)
                      ? singleTicketStudentId
                      : examRegs.find((r) => r.status === 'Confirmed')?.studentId ?? candidateIds[0] ?? '';
                  const selectedReg = examRegs.find((r) => r.studentId === activeTargetId);
                  const stuEligs = examElig.filter((e) => e.studentId === activeTargetId);
                  const minAtt = stuEligs.length > 0 ? Math.min(...stuEligs.map((e) => e.attendancePct)) : null;
                  const allPassed = stuEligs.length > 0 && stuEligs.every((e) => isEligibilityPassingStatus(e.status));
                  const existingTicket = examTickets.find((t) => t.studentId === activeTargetId);
                  return (
                    <div className="space-y-3">
                      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                        <div className="flex-1">
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Select Student</label>
                          <Select
                            aria-label="Select Student for Hall Ticket"
                            value={activeTargetId}
                            onChange={(e) => setSingleTicketStudentId(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                          >
                            {examRegs.map((r) => {
                              const st = state.students.find((s) => s.id === r.studentId);
                              const tk = examTickets.find((t) => t.studentId === r.studentId);
                              return (
                                <option key={r.id} value={r.studentId}>
                                  {st?.rollNumber ?? r.studentId} — {st?.name ?? 'Student'} ({r.status}{tk ? ` · Ticket: ${tk.status}` : ''})
                                </option>
                              );
                            })}
                            {singleTicketEnrolledFallback.map((s) => {
                              const tk = examTickets.find((t) => t.studentId === s.id);
                              return (
                                <option key={s.id} value={s.id}>
                                  {s.rollNumber} — {s.name} (Enrolled · Not Registered Yet{tk ? ` · Ticket: ${tk.status}` : ''})
                                </option>
                              );
                            })}
                          </Select>
                        </div>
                        <button
                          type="button"
                          disabled={singleTicketBusy || !activeTargetId}
                          onClick={() => void handleGenerateSingleHallTicket(activeTargetId)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                        >
                          <Ticket className="h-3.5 w-3.5" />
                          {singleTicketBusy
                            ? 'Generating...'
                            : existingTicket && (existingTicket.status === 'Revoked' || existingTicket.status === 'Blocked')
                              ? 'Revalidate & Re-issue Ticket'
                              : !selectedReg
                                ? 'Verify Eligibility & Generate Ticket'
                                : 'Generate Ticket for Student'}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span>
                          Registration:{' '}
                          <Badge tone={selectedReg?.status === 'Confirmed' ? 'green' : 'amber'}>
                            {selectedReg?.status ?? 'Will register on fee & attendance check'}
                          </Badge>
                        </span>
                        {minAtt !== null && (
                          <span>
                            Min Subject Attendance:{' '}
                            <Badge tone={minAtt >= (exam?.minAttendancePct ?? state.settings.minAttendancePct ?? 75) ? 'green' : 'red'}>
                              {minAtt}% (Req {exam?.minAttendancePct ?? state.settings.minAttendancePct ?? 75}%)
                            </Badge>
                          </span>
                        )}
                        {stuEligs.length > 0 && (
                          <span>
                            Eligibility: <Badge tone={allPassed ? 'green' : 'red'}>{allPassed ? 'Cleared' : 'Blocked'}</Badge>
                          </span>
                        )}
                        {existingTicket && (
                          <span>
                            Current Ticket: <Badge tone={existingTicket.status === 'Revoked' || existingTicket.status === 'Blocked' ? 'red' : 'blue'}>{existingTicket.ticketNumber} ({existingTicket.status})</Badge>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })()
              )}
            </Card>
            <Card title={`Hall Tickets (${examTickets.length})`} topAccent="blue">
              {examTickets.length === 0 ? (
                <EmptyState title="No hall tickets generated yet" description="Ensure students meet BOTH attendance and fee clearance, then click Revalidate & Generate Bulk Tickets." />
              ) : (
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Ticket No</th>
                      <th className="px-4 py-2.5">Student</th>
                      <th className="px-4 py-2.5">Generated Date</th>
                      <th className="px-4 py-2.5">Status / Version</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {examTickets.map((t) => {
                      const st = state.students.find((s) => s.id === t.studentId);
                      return (
                        <tr key={t.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold">{t.ticketNumber}</td>
                          <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                          <td className="px-4 py-2.5">{t.generatedAt}</td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <Badge tone={t.status === 'Published' || t.status === 'Verified' ? 'green' : t.status === 'Revoked' || t.status === 'Blocked' ? 'red' : 'amber'}>
                                {t.status} (v{t.version ?? 1})
                              </Badge>
                              {t.revokeReason && <span className="text-[11px] text-rose-700">{t.revokeReason}</span>}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-2">
                              {t.status === 'Generated' && (
                                <button
                                  type="button"
                                  onClick={() => handleVerifyHallTicket(t.id)}
                                  className="rounded bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                                >
                                  Verify
                                </button>
                              )}
                              {(t.status === 'Revoked' || t.status === 'Blocked') && (
                                <button
                                  type="button"
                                  disabled={singleTicketBusy}
                                  onClick={() => void handleGenerateSingleHallTicket(t.studentId)}
                                  className="rounded bg-blue-50 px-2 py-1 text-[11px] font-semibold text-[#0061F2] hover:bg-blue-100 disabled:opacity-50"
                                >
                                  Re-issue
                                </button>
                              )}
                              {t.status !== 'Revoked' && (
                                <button
                                  type="button"
                                  onClick={() => setRevokeModal({ ticket: t, reason: '' })}
                                  className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  <Ban className="h-3 w-3" /> Revoke
                                </button>
                              )}
                              {st && (
                                <button
                                  type="button"
                                  onClick={() => setTicketPreview({ student: st, ticket: t })}
                                  className="text-[#0061F2] font-semibold hover:underline"
                                >
                                  Preview / Print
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
          </>
        )}
      </KeepAliveTab>

      {/* TIMETABLE & SHIFTS */}
      <KeepAliveTab active={tab === 'timetable'}>
        <ExamShiftAndDraftBatchPanel examId={exam?.id} onToast={setToast} />
        <SectionHeader
          title="Timetable & Shift Management"
          description="Generate draft slots using active institutional shifts or manage official timetables through Admin-reviewed versioning in Timetable Management."
          actions={
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleGenerateDraftSchedule} className="rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                Generate Draft Schedule (Timetable + Shifts + Seating)
              </button>
              <button type="button" onClick={() => setTab('exam-planning')} className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                Submit for Admin Approval & Publish (Exam Planning)
              </button>
              <button
                type="button"
                onClick={() => setTab('timetable_versions')}
                className="rounded-lg border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Open Versioned Approval Workflow →
              </button>
            </div>
          }
        />
        {clashes.length > 0 && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {clashes.join(' ')}
          </div>
        )}
        {exam && (draftShortfalls[exam.id] ?? []).length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            <p className="font-semibold">Capacity shortfall(s) — these slots were generated without seating:</p>
            <p>
              {(draftShortfalls[exam.id] ?? [])
                .map((f) => `${state.subjects.find((s) => s.id === f.subjectId)?.code ?? f.subjectId} (+${f.shortfall} over capacity)`)
                .join(' · ')}
              . Add examination rooms or switch the seating policy in Room & Seating, then regenerate the draft.
            </p>
          </div>
        )}
        <Card title="Examination Schedule Slots" topAccent="blue">
          <TableWrap>
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Subject</th>
                <th className="px-4 py-2.5">Exam Date</th>
                <th className="px-4 py-2.5">Shift</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {examSlots.map((slot) => {
                const sub = state.subjects.find((s) => s.id === slot.subjectId);
                return (
                  <tr key={slot.id}>
                    <td className="px-4 py-2.5 font-medium">{sub?.code} — {sub?.name}</td>
                    <td className="px-4 py-2.5">
                      <input
                        type="date"
                        value={slot.date}
                        onChange={async (e) => {
                          if (!exam) return;
                          try {
                            await updateExamTimetableSlotApi(exam.id, slot.id, { date: e.target.value });
                            await loadExamPortalData();
                          } catch (err) {
                            setToast(err instanceof Error ? err.message : 'Failed to update slot date.');
                          }
                        }}
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <Select
                        value={slot.shift}
                        onChange={async (e) => {
                          if (!exam) return;
                          try {
                            await updateExamTimetableSlotApi(exam.id, slot.id, { shift: e.target.value });
                            await loadExamPortalData();
                          } catch (err) {
                            setToast(err instanceof Error ? err.message : 'Failed to update slot shift.');
                          }
                        }}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {(() => {
                          const dynamicOptions =
                            examShifts.filter((s) => s.isActive).length > 0
                              ? examShifts.filter((s) => s.isActive).map((s) => `${s.label} (${s.startTime} - ${s.endTime})`)
                              : ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)'];
                          const allOpts = dynamicOptions.includes(slot.shift)
                            ? dynamicOptions
                            : [slot.shift, ...dynamicOptions];
                          return allOpts.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ));
                        })()}
                      </Select>
                    </td>
                    <td className="px-4 py-2.5"><Badge tone={slot.approved ? 'green' : 'amber'}>{slot.approved ? 'Approved' : 'Draft'}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Card>
      </KeepAliveTab>

      {/* ELECTIVE CHANGES (EXAM DEPT ADMIN) */}
      <KeepAliveTab active={tab === 'elective_changes'}>
        <SectionHeader
          title="Elective Subject Change Requests (Examination Dept Admin)"
          description="Review student elective changes alongside current subject attendance, exam registration status, and full transition trail."
        />
        <ExamAdminElectiveQueuePanel onToast={setToast} />
      </KeepAliveTab>

      {/* ROOM & SEATING */}
      <KeepAliveTab active={tab === 'seating'}>
        <ControllerStagesPanel examId={exam?.id} stage="seating" onToast={setToast} onUpdated={() => loadExamPortalData()} />

        <Card
          title="Bulk Multi-Room Seating & Printable Charts"
          subtitle="Generate seating across multiple available rooms using non-adjacent distribution rules, review room-wise counts, approve, and export printable PDF charts."
          topAccent="blue"
          action={
            <button
              type="button"
              onClick={() => void loadBulkSeatingState()}
              disabled={bulkSeatingBusy !== '' || !exam}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh Config
            </button>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Confirmed Candidates</p>
                <p className="mt-0.5 text-base font-bold text-slate-900">{bulkSeatingConfig?.registeredStudents ?? examRegs.length}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Available Rooms</p>
                <p className="mt-0.5 text-base font-bold text-slate-900">{bulkSeatingConfig?.availableRooms.length ?? state.examRooms.filter((r) => r.status === 'Available').length}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Seated Count</p>
                <p className="mt-0.5 text-base font-bold text-emerald-700">{bulkSeatingPreview?.summary?.seatedCount ?? examSeating.length}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Unseated Candidates</p>
                <p className={`mt-0.5 text-base font-bold ${(bulkSeatingPreview?.summary?.unseatedCount ?? 0) > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                  {bulkSeatingPreview?.summary?.unseatedCount ?? 0}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Active Plan Status</p>
                <p className="mt-0.5 text-sm font-bold text-[#0061F2]">
                  {bulkSeatingPreview?.plan ? `v${bulkSeatingPreview.plan.version} · ${bulkSeatingPreview.plan.status}` : 'Not Generated'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Exam Centre</label>
                <Select
                  value={bulkSeatingCentreId}
                  onChange={(e) => setBulkSeatingCentreId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold text-slate-700"
                >
                  <option value="">All Centres / All Rooms</option>
                  {(bulkSeatingConfig?.centres ?? []).map((centre) => (
                    <option key={centre.id} value={centre.id}>
                      {centre.name ?? centre.code ?? centre.id} ({centre.roomCount} rooms · {centre.netCapacity} seats)
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Seating Distribution Policy</label>
                <Select
                  value={bulkSeatingPolicy}
                  onChange={(e) => setBulkSeatingPolicy(e.target.value as typeof bulkSeatingPolicy)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold text-slate-700"
                >
                  <option value="INTERLEAVED">Interleaved Subject / Branch</option>
                  <option value="SUBJECT_WISE_GROUPED">Subject-Wise Grouped (by Subject)</option>
                  <option value="MIXED_CHECKERBOARD_2D">Mixed 2D Checkerboard</option>
                  <option value="ALTERNATE">Alternate Seat (1-Seat Gap)</option>
                  <option value="CONSECUTIVE">Consecutive Roll Order</option>
                  <option value="RANDOM">Randomized Distribution</option>
                </Select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Adjacency Rule</label>
                <Select
                  value={bulkSeatingAdjacency}
                  onChange={(e) => setBulkSeatingAdjacency(e.target.value as 'HORIZONTAL' | 'CHECKERBOARD_2D')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold text-slate-700"
                >
                  <option value="HORIZONTAL">Horizontal Non-Adjacent</option>
                  <option value="CHECKERBOARD_2D">2D Checkerboard Grid</option>
                </Select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Room Filter for Single-Room PDF</label>
                <Select
                  value={printableRoomId}
                  onChange={(e) => setPrintableRoomId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-semibold text-slate-700"
                >
                  <option value="">All Rooms (Consolidated)</option>
                  {(bulkSeatingConfig?.availableRooms ?? state.examRooms).map((rm) => (
                    <option key={rm.id} value={rm.id}>
                      Room {rm.roomNumber} ({rm.building})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleBulkGenerateSeating()}
                  disabled={bulkSeatingBusy !== '' || !exam}
                  className="rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                >
                  {bulkSeatingBusy === 'generate' ? 'Generating...' : 'Generate Multi-Room Plan'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkApproveSeating()}
                  disabled={bulkSeatingBusy !== '' || !exam || bulkSeatingPreview?.plan?.status !== 'GENERATED'}
                  className="rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {bulkSeatingBusy === 'approve' ? 'Approving...' : 'Approve Plan'}
                </button>
              </div>
            </div>

            {bulkSeatingConfig && bulkSeatingConfig.timetableSlots.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <span className="font-semibold text-slate-600">
                  Target Timetable Slots ({bulkSeatingSlotIds.length === 0 ? 'All Slots Selected' : `${bulkSeatingSlotIds.length} Selected`}):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBulkSeatingSlotIds([])}
                    className={`rounded-full border px-2.5 py-1 font-semibold ${bulkSeatingSlotIds.length === 0 ? 'border-[#0061F2] bg-[#0061F2] text-white' : 'border-slate-300 bg-white text-slate-600'}`}
                  >
                    All Exam Slots ({bulkSeatingConfig.timetableSlots.length})
                  </button>
                  {bulkSeatingConfig.timetableSlots.map((slot) => {
                    const subj = bulkSeatingConfig.subjects.find((s) => s.id === slot.subjectId);
                    const checked = bulkSeatingSlotIds.includes(slot.id);
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() =>
                          setBulkSeatingSlotIds((prev) =>
                            prev.includes(slot.id) ? prev.filter((id) => id !== slot.id) : [...prev, slot.id],
                          )
                        }
                        className={`rounded-full border px-2.5 py-1 font-medium ${checked ? 'border-[#0061F2] bg-blue-50 text-[#0061F2]' : 'border-slate-300 bg-white text-slate-600'}`}
                      >
                        {subj?.code ?? slot.subjectId} · {slot.date} ({slot.shift})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(bulkSeatingPreview?.summary?.byRoom ?? {}).map(([roomNo, count]) => (
                  <Badge key={roomNo} tone="blue">Room {roomNo}: {count} seated</Badge>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadPrintableSeatingPdf()}
                  disabled={bulkSeatingBusy !== '' || !exam || examSeating.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {bulkSeatingBusy === 'pdf-all' ? 'Building PDF...' : 'Consolidated Seating PDF'}
                </button>
                {printableRoomId && (
                  <button
                    type="button"
                    onClick={() => {
                      const rm = (bulkSeatingConfig?.availableRooms ?? state.examRooms).find((r) => r.id === printableRoomId);
                      void handleDownloadPrintableSeatingPdf(printableRoomId, rm?.roomNumber);
                    }}
                    disabled={bulkSeatingBusy !== '' || !exam || examSeating.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 font-semibold text-[#0061F2] hover:bg-blue-100 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {bulkSeatingBusy === 'pdf-room' ? 'Exporting Room...' : 'Selected Room Chart PDF'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={examSeating.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Printer className="h-3.5 w-3.5" /> Print Room Chart
                </button>
              </div>
            </div>
          </div>
        </Card>

        <Card title="Room Infrastructure from Excel" topAccent="cyan">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white hover:bg-[#0052CC]">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Upload .xlsx
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => void handleWorkbookFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  const url = URL.createObjectURL(buildSeatingTemplate());
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = 'seating-infrastructure-template.xlsx';
                  link.click();
                  URL.revokeObjectURL(url);
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                Download template
              </button>
              <button
                type="button"
                disabled={importRows.length === 0 || importBusy || importIssues.length > 0}
                onClick={() => void handleImportInfrastructure()}
                className="rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {importBusy ? 'Importing...' : 'Import rooms'}
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Sheet 1 “Room Infrastructure”: Block, Floor, Room Number, Benches, Seats per Bench. Sheet 2 “Room Allocation”:
              Block, Floor, Room Number, Planned Allocation.
            </p>
            {importSummary && (
              <p className="text-xs text-slate-700">
                Read <strong>{importSummary.rooms}</strong> room(s) from <strong>{importSummary.sheets}</strong> · physical seats{' '}
                <strong>{importSummary.seats}</strong>
              </p>
            )}
            {importRows.length > 0 && (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Block</th>
                    <th className="px-4 py-2">Floor</th>
                    <th className="px-4 py-2">Room</th>
                    <th className="px-4 py-2 text-right">Benches</th>
                    <th className="px-4 py-2 text-right">Seats / Bench</th>
                    <th className="px-4 py-2 text-right">Physical Seats</th>
                    <th className="px-4 py-2 text-right">Planned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {importRows.slice(0, 25).map((r) => (
                    <tr key={`${r.sheet}-${r.row}`}>
                      <td className="px-4 py-2">{r.block || '—'}</td>
                      <td className="px-4 py-2">{r.floor || '—'}</td>
                      <td className="px-4 py-2 font-medium">{r.roomNumber || '—'}</td>
                      <td className="px-4 py-2 text-right">{Number.isFinite(r.benches) ? r.benches : '—'}</td>
                      <td className="px-4 py-2 text-right">{Number.isFinite(r.seatsPerBench) ? r.seatsPerBench : '—'}</td>
                      <td className="px-4 py-2 text-right">
                        {Number.isFinite(r.benches) && Number.isFinite(r.seatsPerBench) ? r.benches * r.seatsPerBench : '—'}
                      </td>
                      <td className="px-4 py-2 text-right">{r.plannedCapacity ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
            {importIssues.length > 0 && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <p className="font-semibold">Fix these rows before import:</p>
                <ul className="mt-1 space-y-1">
                  {importIssues.map((issue, index) => (
                    <li key={`${issue.sheet}-${issue.row}-${index}`}>
                      {issue.sheet} · row {issue.row}: {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>

        <SectionHeader
          title="Room & Seating Allocation (Rows × Columns Grid)"
          description="Admin maintains rooms; Examination allocates eligible candidates per session or full exam batch with visual grid and manual adjustments."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={seatingSlotScope}
                onChange={(e) => setSeatingSlotScope(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700"
              >
                <option value="ALL">Scope: All Exam Slots (Batch)</option>
                {examSlots.map((slot) => {
                  const sub = state.subjects.find((s) => s.id === slot.subjectId);
                  return <option key={slot.id} value={slot.id}>Slot: {sub?.code} ({slot.date})</option>;
                })}
              </Select>
              <Select
                value={seatingPolicy}
                onChange={(e) => setSeatingPolicy(e.target.value as SeatingPolicy)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700"
              >
                <option value="CONSECUTIVE">Sequential Roll Order</option>
                <option value="RANDOM">Random Distribution</option>
                <option value="ALTERNATE">Alternate Bench (1-Gap)</option>
                <option value="INTERLEAVED">Mixed / Interleaved Branch</option>
              </Select>
              <button type="button" onClick={handleGenerateSeating} className="rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                Run Seating Engine
              </button>
              <button type="button" onClick={handleApproveSeating} className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                Approve & Publish Seating
              </button>
            </div>
          }
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {state.examRooms.map((r) => (
            <Card key={r.id} title={`Room ${r.roomNumber}`} topAccent="cyan" subtitle={`${r.blockCode && r.blockCode !== r.building ? `${r.blockCode} · ` : ''}${r.building} · ${r.floor ?? 'Floor 1'}`} action={<Badge tone={r.status === 'Available' ? 'green' : 'red'}>{r.status}</Badge>}>
              <p className="text-xs text-slate-600">
                Grid: <strong>{r.rowsCount ?? 5}×{r.columnsCount ?? 6}</strong> ({r.capacity} seats)
                {r.benchCount ? ` · ${r.benchCount} benches × ${r.seatsPerBench ?? '?'} seats` : ''}
                {r.plannedCapacity ? ` · planned ${r.plannedCapacity}` : ''} · Accessible: {r.accessible ? 'Yes' : 'No'}
                {(r.unavailableSeats ?? []).length > 0 ? ` · Blocked: ${(r.unavailableSeats ?? []).length}` : ''}
              </p>
            </Card>
          ))}
        </div>

        {examSeating.length > 0 && examSlots.length > 0 && (
          <Card title="Visual Room Seating Chart (Rows × Columns)" topAccent="blue">
            {(() => {
              const activeSlot = examSlots.find((s) => s.id === gridViewSlotId) ?? examSlots[0];
              const activeRoom = state.examRooms.find((r) => r.id === gridViewRoomId) ?? state.examRooms[0];
              if (!activeSlot || !activeRoom) return null;
              const cols = activeRoom.columnsCount ?? 6;
              const rows = activeRoom.rowsCount ?? 5;
              const unavailableSet = new Set((activeRoom.unavailableSeats ?? []).map((s) => s.toUpperCase()));
              const roomAllocs = examSeating.filter((a) => a.slotId === activeSlot.id && a.roomId === activeRoom.id);
              const bySeat = new Map(roomAllocs.map((a) => [a.seatNumber, a]));
              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2 text-xs">
                    <Select value={activeSlot.id} onChange={(e) => setGridViewSlotId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold">
                      {examSlots.map((slot) => {
                        const sub = state.subjects.find((s) => s.id === slot.subjectId);
                        return <option key={slot.id} value={slot.id}>{sub?.code} — {slot.date}</option>;
                      })}
                    </Select>
                    <Select value={activeRoom.id} onChange={(e) => setGridViewRoomId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold">
                      {state.examRooms.map((r) => <option key={r.id} value={r.id}>{r.roomNumber} ({r.building})</option>)}
                    </Select>
                    <button
                      type="button"
                      onClick={() => void handleDownloadPrintableSeatingPdf(activeRoom.id, activeRoom.roomNumber)}
                      disabled={bulkSeatingBusy !== ''}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" /> Room {activeRoom.roomNumber} PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Printer className="h-3.5 w-3.5" /> Print Grid
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <div className="grid gap-1.5 min-w-[480px]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                      {Array.from({ length: rows * cols }).map((_, i) => {
                        const seatNum = i + 1;
                        const grid = computeRoomGridSeat(seatNum, cols);
                        const fullCode = `${activeRoom.roomNumber}-${grid.seatCode}`;
                        const isBlocked =
                          unavailableSet.has(fullCode.toUpperCase()) ||
                          unavailableSet.has(grid.seatCode.toUpperCase());
                        const alloc = bySeat.get(fullCode);
                        const st = alloc ? state.students.find((x) => x.id === alloc.studentId) : undefined;
                        return (
                          <div
                            key={fullCode}
                            className={`rounded border p-1.5 text-center text-[11px] ${isBlocked
                                ? 'border-rose-200 bg-rose-50 text-rose-500'
                                : alloc
                                  ? 'border-blue-300 bg-blue-50 text-slate-900 font-semibold'
                                  : 'border-slate-200 bg-slate-50 text-slate-400'
                              }`}
                          >
                            <div className="font-mono text-[10px]">{grid.seatCode}</div>
                            <div className="truncate">{isBlocked ? 'Blocked' : st ? st.rollNumber : 'Empty'}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })()}
          </Card>
        )}

        <Card title={`Seating Allocations (${visibleSeating.length} of ${examSeating.length})`} topAccent="amber">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={seatSearch}
              onChange={(e) => setSeatSearch(e.target.value)}
              placeholder="Search roll number or name"
              className="w-56 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700"
            />
            <Select
              value={seatSubjectFilter}
              onChange={(e) => setSeatSubjectFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="ALL">All subjects</option>
              {Array.from(new Set(examSeating.map((a) => {
                const slot = state.timetableSlots.find((t) => t.id === a.slotId);
                return slot ? state.subjects.find((s) => s.id === slot.subjectId)?.code : undefined;
              }).filter(Boolean))) .map((code) => (
                <option key={code as string} value={code as string}>{code}</option>
              ))}
            </Select>
            <Select
              value={seatRoomFilter}
              onChange={(e) => setSeatRoomFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="ALL">All rooms</option>
              {state.examRooms.map((r) => (
                <option key={r.id} value={r.id}>{r.blockCode ? `${r.blockCode} · ` : ''}{r.roomNumber}</option>
              ))}
            </Select>
          </div>
          {examSeating.length === 0 ? (
            <EmptyState title="No seats allocated yet" description="Choose scope & allocation method above and click 'Run Seating Engine' to assign rooms and unique grid seats." />
          ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5">Block / Floor</th>
                  <th className="px-4 py-2.5">Room</th>
                  <th className="px-4 py-2.5">Bench</th>
                  <th className="px-4 py-2.5">Seat Grid</th>
                  <th className="px-4 py-2.5">Plan / Policy</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Manual Room / Seat Reassign</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleSeating.map((a) => {
                  const st = state.students.find((s) => s.id === a.studentId);
                  const slot = state.timetableSlots.find((t) => t.id === a.slotId);
                  const sub = slot ? state.subjects.find((s) => s.id === slot.subjectId) : undefined;
                  const room = state.examRooms.find((r) => r.id === a.roomId);
                  const roomCols = room?.columnsCount ?? 6;
                  const roomRows = room?.rowsCount ?? 5;
                  const roomUnavailable = new Set((room?.unavailableSeats ?? []).map((s) => s.toUpperCase()));
                  const occupiedSeatsInRoom = new Set(
                    examSeating
                      .filter((x) => x.slotId === a.slotId && x.roomId === a.roomId && x.id !== a.id)
                      .map((x) => x.seatNumber),
                  );
                  const seatOptions = room
                    ? Array.from({ length: Math.max(room.capacity, roomRows * roomCols) })
                      .map((_, idx) => `${room.roomNumber}-${computeRoomGridSeat(idx + 1, roomCols).seatCode}`)
                      .filter(
                        (code) =>
                          code === a.seatNumber ||
                          (!occupiedSeatsInRoom.has(code) &&
                            !roomUnavailable.has(code.toUpperCase()) &&
                            !roomUnavailable.has(code.split('-').slice(1).join('-').toUpperCase())),
                      )
                    : [a.seatNumber];
                  return (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                      <td className="px-4 py-2.5">{sub?.code}</td>
                      <td className="px-4 py-2.5">{room?.blockCode ?? room?.building ?? '—'} · {room?.floor ?? '—'}</td>
                      <td className="px-4 py-2.5">
                        {room?.roomNumber}
                        {room?.building && room.building !== room.blockCode ? ` (${room.building})` : ''}
                      </td>
                      <td className="px-4 py-2.5">{a.benchNumber ?? `Bench ${a.rowLabel ?? '—'}`}</td>
                      <td className="px-4 py-2.5 font-mono font-semibold">{a.seatNumber}</td>
                      <td className="px-4 py-2.5 text-slate-600">v{a.planVersion ?? 1} · {a.policy ?? 'CONSECUTIVE'}</td>
                      <td className="px-4 py-2.5"><Badge tone={a.approved ? 'green' : 'amber'}>{a.approved ? 'Approved' : 'Draft'}</Badge></td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Select
                            value={a.roomId}
                            onChange={(e) => void handleManualReassignSeat(a.id, e.target.value)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                          >
                            {state.examRooms.filter((rm) => rm.status === 'Available').map((rm) => (
                              <option key={rm.id} value={rm.id}>Room {rm.roomNumber}</option>
                            ))}
                          </Select>
                          <Select
                            value={a.seatNumber}
                            onChange={(e) => void handleManualReassignSeat(a.id, a.roomId, e.target.value)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-mono"
                          >
                            {seatOptions.map((code) => (
                              <option key={code} value={code}>{code}</option>
                            ))}
                          </Select>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </KeepAliveTab>

      {/* EXAM-DAY OPERATIONS */}
      {tab === 'examday' && (
        <div className="space-y-6">
          <SectionHeader
            title="Examination-Day Room Attendance & Invigilation"
            description="Marks candidate presence, absence, or malpractice per room session. Completely isolated from Faculty classroom 75% attendance."
          />
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              <strong>Domain Separation Rule:</strong> Exam-day invigilation logs track room presence and malpractice incidents for Result Processing (`Present`, `Absent`, `Malpractice`) and never alter classroom attendance percentages.
            </span>
          </div>
          <Card title="Room Verification Sheet" topAccent="blue">
            {examSlots.length === 0 ? (
              <EmptyState title="No exam timetable slots" description="Create and approve timetable slots before recording exam-day attendance." />
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Exam Session Slot</label>
                    <Select
                      value={examDaySlotId || examSlots[0]?.id}
                      onChange={(e) => setExamDaySlotId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {examSlots.map((slot) => {
                        const sub = state.subjects.find((s) => s.id === slot.subjectId);
                        return (
                          <option key={slot.id} value={slot.id}>
                            {sub?.code} — {slot.date} ({slot.shift})
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Examination Room</label>
                    <Select
                      value={examDayRoomId || state.examRooms[0]?.id}
                      onChange={(e) => setExamDayRoomId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {state.examRooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.roomNumber} — {r.building}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={handleSaveExamDayAttendance}
                      className="w-full rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                    >
                      Save Room Attendance Log
                    </button>
                  </div>
                </div>
                {(() => {
                  const activeSlotId = examDaySlotId || examSlots[0]?.id;
                  const activeRoomId = examDayRoomId || state.examRooms[0]?.id;
                  const slotObj = examSlots.find((t) => t.id === activeSlotId);
                  const roomAlloc = examSeating.filter((s) => s.slotId === activeSlotId && s.roomId === activeRoomId);
                  const rows =
                    roomAlloc.length > 0
                      ? roomAlloc.map((a) => ({ studentId: a.studentId, seat: a.seatNumber }))
                      : examRegs
                        .filter((r) => slotObj && r.subjectIds.includes(slotObj.subjectId))
                        .map((r) => ({ studentId: r.studentId, seat: 'Unassigned Seat' }));
                  return rows.length === 0 ? (
                    <EmptyState title="No candidates in this room/slot" description="Run Seating Engine or select a slot with registered candidates." />
                  ) : (
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Student</th>
                          <th className="px-4 py-2.5">Seat / Hall Ticket</th>
                          <th className="px-4 py-2.5">Exam-Day Status</th>
                          <th className="px-4 py-2.5">Invigilator Note</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {rows.map(({ studentId, seat }) => {
                          const st = state.students.find((s) => s.id === studentId);
                          const ticket = examTickets.find((t) => t.studentId === studentId);
                          const saved = examDayRows.find(
                            (d) => d.slotId === activeSlotId && d.roomId === activeRoomId && d.studentId === studentId
                          );
                          const currentStatus = examDayDraft[studentId]?.status ?? saved?.status ?? 'Present';
                          const currentNote = examDayDraft[studentId]?.note ?? saved?.incidentNote ?? '';
                          return (
                            <tr key={studentId}>
                              <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                              <td className="px-4 py-2.5 font-mono">{seat} · {ticket?.ticketNumber ?? 'No Ticket'}</td>
                              <td className="px-4 py-2.5">
                                <Select
                                  value={currentStatus}
                                  onChange={(e) =>
                                    setExamDayDraft((prev) => ({
                                      ...prev,
                                      [studentId]: { status: e.target.value as 'Present' | 'Absent' | 'Malpractice', note: currentNote },
                                    }))
                                  }
                                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                                >
                                  <option value="Present">Present</option>
                                  <option value="Absent">Absent</option>
                                  <option value="Malpractice">Malpractice</option>
                                </Select>
                              </td>
                              <td className="px-4 py-2.5">
                                <input
                                  type="text"
                                  placeholder="Optional incident / book no note..."
                                  value={currentNote}
                                  onChange={(e) =>
                                    setExamDayDraft((prev) => ({
                                      ...prev,
                                      [studentId]: { status: currentStatus, note: e.target.value },
                                    }))
                                  }
                                  className="w-full rounded border border-slate-300 px-2.5 py-1 text-xs"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                  );
                })()}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* MARKS MANAGEMENT */}
      {tab === 'marks' && (
        <div className="space-y-6">
          <SectionHeader
            title="Marks Entry & Bulk Import"
            description="Enter individual marks or bulk import CSV with row-level validation preview."
          />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Individual Marks Entry" topAccent="blue">
              <form onSubmit={handleSaveIndividualMark} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Student</label>
                  <Select value={markStudentId} onChange={(e) => setMarkStudentId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                    {state.students.map((s) => <option key={s.id} value={s.id}>{s.rollNumber} — {s.name}</option>)}
                  </Select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Subject</label>
                    <Select value={markSubjectId} onChange={(e) => setMarkSubjectId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                      {(exam?.subjectIds ?? []).map((sid) => {
                        const sub = state.subjects.find((s) => s.id === sid);
                        return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                      })}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Result Case</label>
                    <Select value={markResultCase} onChange={(e) => setMarkResultCase(e.target.value as ResultCase)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                      <option value="Present">Present</option>
                      <option value="Absent">Absent (AB)</option>
                      <option value="Withheld">Withheld (WH)</option>
                      <option value="Exempted">Exempted (EX)</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Marks (Max {state.subjects.find((s) => s.id === markSubjectId)?.maxMarks ?? (exam as { defaultMaxMarks?: number } | undefined)?.defaultMaxMarks ?? 100})
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={state.subjects.find((s) => s.id === markSubjectId)?.maxMarks ?? (exam as { defaultMaxMarks?: number } | undefined)?.defaultMaxMarks ?? 100}
                      disabled={markResultCase !== 'Present'}
                      value={markResultCase === 'Present' ? markValue : '0'}
                      onChange={(e) => setMarkValue(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-100"
                    />
                  </div>
                </div>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Save Draft Mark
                </button>
              </form>
            </Card>

            <Card title="Bulk CSV Import (RollNumber,SubjectCode,Marks)" topAccent="amber">
              <div className="space-y-3">
                <textarea rows={4} value={csvInput} onChange={(e) => setCsvInput(e.target.value)} className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={handlePreviewCsv} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">
                    Validate & Preview Rows
                  </button>
                  {importPreview && importPreview.some((r) => r.valid) && (
                    <button type="button" onClick={handleConfirmCsvImport} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                      Confirm Import ({importPreview.filter((r) => r.valid).length} valid)
                    </button>
                  )}
                </div>
                {importPreview && (
                  <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                    {importPreview.map((r, i) => (
                      <div key={i} className="flex items-center justify-between px-3 py-1.5">
                        <span className="font-mono">{r.roll} · {r.code} · {r.marks}</span>
                        <Badge tone={r.valid ? 'green' : 'red'}>{r.reason}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          </div>

          <Card
            title={`Marks Ledger (${examMarks.length})`}
            topAccent="cyan"
            action={
              examMarks.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleMarksWorkflow('Submitted')}
                  className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                >
                  Submit All for Result Review
                </button>
              )
            }
          >
            {examMarks.length === 0 ? (
              <EmptyState title="No marks entered yet" description="Use individual entry or bulk CSV import above." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5 text-right">Marks</th>
                    <th className="px-4 py-2.5 text-center">Grade / Case</th>
                    <th className="px-4 py-2.5">Workflow Status</th>
                    <th className="px-4 py-2.5 text-right">Post-Pub Correction</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {examMarks.map((m) => {
                    const st = state.students.find((s) => s.id === m.studentId);
                    const sub = state.subjects.find((s) => s.id === m.subjectId);
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                        <td className="px-4 py-2.5">
                          {sub?.code} — {sub?.name}
                          {m.correctionReason && (
                            <p className="text-[11px] text-amber-700 mt-0.5">
                              Revised from {m.originalMarks}: {m.correctionReason}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold">{m.marksObtained} / {m.maxMarks}</td>
                        <td className="px-4 py-2.5 text-center font-semibold">{m.grade} ({m.resultCase ?? 'Present'})</td>
                        <td className="px-4 py-2.5"><Badge>{m.status} · v{m.memoVersion ?? 1}</Badge></td>
                        <td className="px-4 py-2.5 text-right">
                          {m.status === 'Published' && (
                            <button
                              type="button"
                              onClick={() => setCorrectionModal({ mark: m, newMarks: String(m.marksObtained), reason: '' })}
                              className="inline-flex items-center gap-1 rounded bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              <Edit3 className="h-3 w-3" /> Correct Published
                            </button>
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

      {/* RESULTS & APPROVAL */}
      <KeepAliveTab active={tab === 'results'}>
        <SectionHeader
          title="Results Review, Approval & Official Publication"
          description="Examination Controller verifies completeness and submits results; Admin holds final approval and publication authority."
        />
        <ControllerStagesPanel examId={exam?.id} stage="results" onToast={setToast} onUpdated={() => loadExamPortalData()} />
        <BulkResultsProcessing examId={exam?.id} emailHint={currentUser?.email} onToast={setToast} onUpdated={() => loadExamPortalData()} />
        <Card
          title="Controller Verification Controls (Separation of Duties)"
          topAccent="amber"
          subtitle="Draft → Submitted → Reviewed (Controller) → Verify & Submit → Approved & Published (College Admin)"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge tone="slate">Draft: {examMarks.filter((m) => m.status === 'Draft').length}</Badge>
              <Badge tone="blue">Submitted: {examMarks.filter((m) => m.status === 'Submitted').length}</Badge>
              <Badge tone="amber">Reviewed: {examMarks.filter((m) => m.status === 'Reviewed').length}</Badge>
              <Badge tone="cyan">Approved: {examMarks.filter((m) => m.status === 'Approved').length}</Badge>
              <Badge tone="green">Published: {examMarks.filter((m) => m.status === 'Published').length}</Badge>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => handleMarksWorkflow('Submitted')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Submit Draft Marks
              </button>
              <button type="button" onClick={() => handleMarksWorkflow('Reviewed')} className="rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                Mark Reviewed & Verified
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Per institutional separation of duties (Tech Spec §13): (1) Click <strong>Mark Reviewed &amp; Verified</strong> then <strong>Verify Completeness &amp; Submit to Admin</strong> above, and (2) Sign in to the <strong>Admin</strong> portal (<strong>Exam Oversight</strong>) to click <strong>Admin Approve Results</strong> followed by <strong>Official Publish Results &amp; SGPA Memos</strong>.
            </p>
          </div>
        </Card>

        <Card title="Student Result Summary (with SGPA & Credits)" topAccent="green">
          {examMarks.length === 0 ? (
            <EmptyState title="No marks records for this exam" description="Enter or import marks in Marks Management first." />
          ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5 text-right">Subjects</th>
                  <th className="px-4 py-2.5 text-right">Total Marks</th>
                  <th className="px-4 py-2.5 text-right">Credits</th>
                  <th className="px-4 py-2.5 text-right">SGPA</th>
                  <th className="px-4 py-2.5 text-center">Outcome</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Marks Memo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {Array.from(new Set(examMarks.map((m) => m.studentId))).map((sid) => {
                  const st = state.students.find((s) => s.id === sid);
                  const rows = examMarks.filter((m) => m.studentId === sid);
                  const total = rows.reduce((a, b) => a + b.marksObtained, 0);
                  const max = rows.reduce((a, b) => a + b.maxMarks, 0);
                  const status = rows[0]?.status ?? 'Draft';
                  const sgpaSummary = computeWeightedSgpa(
                    rows.map((m) => {
                      const sub = state.subjects.find((s) => s.id === m.subjectId);
                      const rc = m.resultCase ?? 'Present';
                      return {
                        credits: sub?.credits ?? 3,
                        grade: m.grade,
                        gradePoints: computeGradePoint(m.grade),
                        passed: rc === 'Exempted' || (rc === 'Present' && m.grade !== 'F'),
                      };
                    }),
                  );
                  return (
                    <tr key={sid}>
                      <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                      <td className="px-4 py-2.5 text-right">{rows.length}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{total} / {max}</td>
                      <td className="px-4 py-2.5 text-right">{sgpaSummary.earnedCredits} / {sgpaSummary.totalCredits}</td>
                      <td className="px-4 py-2.5 text-right font-bold text-[#0052CC]">{sgpaSummary.sgpa.toFixed(2)}</td>
                      <td className="px-4 py-2.5 text-center">
                        <Badge tone={sgpaSummary.overallPass ? 'green' : 'red'}>
                          {sgpaSummary.overallPass ? 'PASS' : `BACKLOG (${sgpaSummary.backlogCount})`}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5"><Badge>{status}</Badge></td>
                      <td className="px-4 py-2.5 text-right">
                        {status === 'Published' && st ? (
                          <button type="button" onClick={() => setMemoPreviewStudent(st)} className="text-[#0061F2] font-semibold hover:underline">
                            View Memo
                          </button>
                        ) : (
                          <span className="text-slate-400">Hidden until published</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </KeepAliveTab>

      {/* REVALUATION & RECOUNT */}
      {tab === 'revaluation' && (
        <div className="space-y-6">
          <SectionHeader
            title="Revaluation & Recount Requests"
            description="Student requests flow: Submitted → Fee Paid → Exam Cell Review → Marks Revision & Memo Regeneration."
          />
          <Card
            title="All Revaluation / Recount Requests"
            topAccent="amber"
            subtitle={`${(state.revaluationRequests ?? []).length} request(s) · Fee approval requires verified payment`}
          >
            {(state.revaluationRequests ?? []).length === 0 ? (
              <EmptyState title="No revaluation requests yet" description="Student-submitted requests (with fee records) will appear here." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Exam</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5 text-center">Type</th>
                    <th className="px-4 py-2.5 text-center">Original</th>
                    <th className="px-4 py-2.5 text-center">Fee</th>
                    <th className="px-4 py-2.5 text-center">Status</th>
                    <th className="px-4 py-2.5">Reason / Remarks</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {(state.revaluationRequests ?? []).map((r) => {
                    const st = state.students.find((s) => s.id === r.studentId);
                    const exam = state.examinations.find((e) => e.id === r.examId);
                    const sub = state.subjects.find((s) => s.id === r.subjectId);
                    const tone = r.status === 'Completed' ? 'green' : r.status === 'Rejected' ? 'red' : r.status === 'Approved' ? 'blue' : 'amber';
                    return (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                        <td className="px-4 py-2.5">{exam?.name ?? '-'}</td>
                        <td className="px-4 py-2.5">{sub?.code ?? '-'}</td>
                        <td className="px-4 py-2.5 text-center">{r.type === 'RECOUNT' ? 'Recount' : 'Revaluation'}</td>
                        <td className="px-4 py-2.5 text-center">
                          {r.originalMarks}
                          {r.revisedMarks !== undefined ? ` → ${r.revisedMarks} (${r.revisedGrade ?? ''})` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {r.feePaid ? <Badge tone="green">Paid</Badge> : <Badge tone="amber">Unpaid</Badge>}
                        </td>
                        <td className="px-4 py-2.5 text-center"><Badge tone={tone}>{r.status}</Badge></td>
                        <td className="px-4 py-2.5 text-slate-500">{r.reviewRemarks ?? r.reason ?? '—'}</td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {(r.status === 'Pending' || r.status === 'Paid') && (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await reviewRevaluationAdminApi(r.id, 'Approved');
                                      await loadExamPortalData();
                                      setToast('Revaluation approved.');
                                    } catch (err) {
                                      setToast(err instanceof Error ? err.message : 'Failed to approve revaluation.');
                                    }
                                  }}
                                  className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await reviewRevaluationAdminApi(r.id, 'Rejected', 'Rejected by Exam Cell');
                                      await loadExamPortalData();
                                      setToast('Revaluation rejected.');
                                    } catch (err) {
                                      setToast(err instanceof Error ? err.message : 'Failed to reject revaluation.');
                                    }
                                  }}
                                  className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {r.status === 'Approved' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRevalCompleteId(r.id);
                                  setRevalMarksInput(String(r.originalMarks));
                                }}
                                className="rounded-md bg-[#0061F2] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#0052CC]"
                              >
                                Complete Revision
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
          <p className="text-[11px] text-slate-500">
            Completing a revision updates the published marks record (original marks preserved), recomputes the grade from institutional
            bands, increments the Marks Memo version, and notifies the student.
          </p>
        </div>
      )}

      {/* SUPPLEMENTARY */}
      {tab === 'supplementary' && (
        <div className="space-y-6">
          <SectionHeader
            title="Supplementary Examinations"
            description="Supports backlog and passed-out students using their permanent student_id without duplicating identity."
          />
          <div className="space-y-4">
            {state.examinations
              .filter((e) => e.type === 'Supplementary')
              .map((supp) => {
                const regs = state.examRegistrations.filter((r) => r.examId === supp.id);
                return (
                  <Card
                    key={supp.id}
                    title={supp.name}
                    topAccent="coral"
                    subtitle={`Window: ${supp.regStart} to ${supp.regEnd} · Fee: ${formatCurrency(supp.examFeeAmount)}`}
                    action={
                      <button
                        type="button"
                        onClick={() => {
                          switchActiveExam(supp.id);
                          setTab('marks');
                        }}
                        className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                      >
                        Manage in Active View
                      </button>
                    }
                  >
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2">Application No</th>
                          <th className="px-4 py-2">Candidate (Permanent ID)</th>
                          <th className="px-4 py-2">Lifecycle Status</th>
                          <th className="px-4 py-2">Subjects</th>
                          <th className="px-4 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {regs.map((r) => {
                          const st = state.students.find((s) => s.id === r.studentId);
                          return (
                            <tr key={r.id}>
                              <td className="px-4 py-2 font-mono">{r.applicationNo}</td>
                              <td className="px-4 py-2 font-medium">{st?.rollNumber} — {st?.name}</td>
                              <td className="px-4 py-2"><Badge>{st?.status}</Badge></td>
                              <td className="px-4 py-2">{r.subjectIds.map((sid) => state.subjects.find((s) => s.id === sid)?.code).join(', ')}</td>
                              <td className="px-4 py-2"><Badge>{r.status}</Badge></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                  </Card>
                );
              })}
          </div>
        </div>
      )}

      {/* PASSED-OUT ARCHIVES */}
      <KeepAliveTab active={tab === 'archives'}>
        <SectionHeader
          title="Passed-Out Student Archives"
          description="Verify graduated student transcripts, historical marks memos, certificates, and supplementary exam eligibility."
        />
        <PassedOutArchiveSearchPanel onToast={setToast} />
      </KeepAliveTab>

      {/* REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-6">
          <ExaminerReportsPanel onToast={setToast} />
          <SectionHeader
            title="Examination Reports & Analytics"
            description="Operational reports across registrations, eligibility, shortages, hall tickets, marks, and results."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Report Type"
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as typeof reportType)}
                  className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="registrations">Registration Report</option>
                  <option value="eligibility">Eligibility Report</option>
                  <option value="shortage">Attendance Shortage Report</option>
                  <option value="halltickets">Hall Tickets Report</option>
                  <option value="marks">Marks Report</option>
                  <option value="results">Results Report</option>
                </Select>
                <button
                  type="button"
                  onClick={handleExportReport}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </button>
              </div>
            }
          />
          <Card title={`Report Preview: ${reportType.toUpperCase()}`} topAccent="blue">
            <p className="text-xs text-slate-600 mb-3">
              Active exam: <strong>{exam?.name ?? 'None'}</strong> · Registrations: {examRegs.length} · Eligibility rows: {examElig.length} · Hall tickets: {examTickets.length} · Marks rows: {examMarks.length}.
            </p>
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Metric</th>
                  <th className="px-4 py-2.5 text-right">Count</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                <tr><td className="px-4 py-2">Confirmed Registrations</td><td className="px-4 py-2 text-right font-semibold">{examRegs.filter((r) => r.status === 'Confirmed').length}</td></tr>
                <tr><td className="px-4 py-2">Eligible Subject Evaluations</td><td className="px-4 py-2 text-right font-semibold text-emerald-700">{examElig.filter((e) => isEligibilityPassingStatus(e.status)).length}</td></tr>
                <tr><td className="px-4 py-2">Blocked (Attendance Shortage / Fee Due)</td><td className="px-4 py-2 text-right font-semibold text-rose-700">{blockedEligCount}</td></tr>
                <tr><td className="px-4 py-2">Published Hall Tickets</td><td className="px-4 py-2 text-right font-semibold">{examTickets.filter((t) => t.status === 'Published').length}</td></tr>
                <tr><td className="px-4 py-2">Published Marks Records</td><td className="px-4 py-2 text-right font-semibold">{examMarks.filter((m) => m.status === 'Published').length}</td></tr>
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* INTERNAL ASSESSMENT INTEGRATION */}
      {tab === 'internal' && (() => {
        const comps = state.internalAssessmentComponents ?? [];
        const results = state.internalAssessmentResults ?? [];
        const subComps = comps.filter((c) => c.subjectId === iaSubId && c.semesterId === iaSemId);
        return (
          <div className="space-y-6">
            <SectionHeader
              title="Internal Assessment Components & Results Ledger"
              description="Configure official subject internal components, enter test/practical marks, and receive published Assignment marks automatically."
            />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card title="Configure Assessment Component" topAccent="blue">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!iaCompName.trim() || iaCompMax <= 0) {
                      setToast('Enter a component name and positive maximum marks.');
                      return;
                    }
                    const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
                    if (!ay || !iaSubId || !iaSemId) {
                      setToast('Select subject and semester first.');
                      return;
                    }
                    try {
                      await createIaComponentApi({
                        subjectId: iaSubId,
                        semesterId: iaSemId,
                        academicYearId: ay.id,
                        name: iaCompName.trim(),
                        componentType: iaCompType,
                        maxMarks: Number(iaCompMax),
                        weightagePct: 100,
                      });
                      setIaCompName('');
                      await loadExamPortalData();
                      setToast(`Saved component (${iaCompType}, max ${iaCompMax} marks) to PostgreSQL.`);
                    } catch (err) {
                      setToast(err instanceof Error ? err.message : 'Failed to create IA component.');
                    }
                  }}
                  className="space-y-3 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Select
                      aria-label="IA Subject"
                      value={iaSubId}
                      onChange={(e) => {
                        const nextSub = e.target.value;
                        setIaSubId(nextSub);
                        void refreshIaSlices(nextSub, iaSemId);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                    </Select>
                    <Select
                      aria-label="IA Semester"
                      value={iaSemId}
                      onChange={(e) => {
                        const nextSem = e.target.value;
                        setIaSemId(nextSem);
                        void refreshIaSlices(iaSubId, nextSem);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      {state.semesters.map((sm) => <option key={sm.id} value={sm.id}>{sm.label}</option>)}
                    </Select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input aria-label="Component Name" value={iaCompName} onChange={(e) => setIaCompName(e.target.value)} placeholder="Component Name (e.g. Lab Assessment)" className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2" />
                    <input aria-label="Component Max Marks" type="number" min={1} max={100} value={iaCompMax} onChange={(e) => setIaCompMax(Number(e.target.value))} placeholder="Max Marks" className="rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Select aria-label="Component Type" value={iaCompType} onChange={(e) => setIaCompType(e.target.value as 'ASSIGNMENT' | 'TEST' | 'PRACTICAL' | 'OTHER')} className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="ASSIGNMENT">Assignment Component</option>
                      <option value="TEST">Internal Test</option>
                      <option value="PRACTICAL">Practical / Lab</option>
                      <option value="OTHER">Other</option>
                    </Select>
                    <button type="submit" className="w-full sm:w-auto sm:flex-1 rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                      Save Assessment Component
                    </button>
                  </div>
                </form>
              </Card>

              <Card title="Enter Internal Test / Practical Marks" topAccent="amber">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const comp = comps.find((c) => c.id === (iaEntryCompId || subComps[0]?.id));
                    if (!comp) {
                      setToast('Configure or select an assessment component first.');
                      return;
                    }
                    const marks = Number(iaEntryMarks);
                    if (!Number.isFinite(marks) || marks < 0 || marks > comp.maxMarks) {
                      setToast(`Marks must be between 0 and ${comp.maxMarks}.`);
                      return;
                    }
                    try {
                      await importIaAssignmentMarkApi({
                        componentId: comp.id,
                        studentId: iaStuId,
                        subjectId: comp.subjectId,
                        semesterId: comp.semesterId,
                        maxMarks: comp.maxMarks,
                        marksAwarded: marks,
                        remarks: iaEntryRemarks.trim() || comp.name,
                      });
                      await loadExamPortalData();
                      setToast(`Updated ${comp.name} marks (${marks}/${comp.maxMarks}) & recalculated internal total in PostgreSQL.`);
                    } catch (err) {
                      setToast(err instanceof Error ? err.message : 'Failed to sync IA marks.');
                    }
                  }}
                  className="space-y-3 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Select aria-label="Student for IA Marks" value={iaStuId} onChange={(e) => setIaStuId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {state.students.filter((s) => s.status === 'Active').map((s) => (
                        <option key={s.id} value={s.id}>{s.rollNumber} — {s.name}</option>
                      ))}
                    </Select>
                    <Select aria-label="Assessment Component for IA Marks" value={iaEntryCompId || subComps[0]?.id || ''} onChange={(e) => setIaEntryCompId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {comps.map((c) => {
                        const sb = state.subjects.find((x) => x.id === c.subjectId);
                        return <option key={c.id} value={c.id}>{sb?.code} · {c.name} (Max {c.maxMarks})</option>;
                      })}
                    </Select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input aria-label="IA Marks Awarded" type="number" min={0} step="0.5" value={iaEntryMarks} onChange={(e) => setIaEntryMarks(e.target.value)} placeholder="Marks" className="rounded-lg border border-slate-300 px-3 py-2" />
                    <input aria-label="IA Remarks" value={iaEntryRemarks} onChange={(e) => setIaEntryRemarks(e.target.value)} placeholder="Remarks" className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <button type="submit" className="w-full rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700">
                    Save Component Marks & Recalculate Total
                  </button>
                </form>
              </Card>
            </div>

            <Card title="Official Internal Assessment Marks (Including Synced Assignment Marks)" topAccent="cyan">
              {results.length === 0 ? (
                <EmptyState title="No internal assessment totals yet" description="Publish assignment evaluations in Faculty Dashboard or enter test marks above." />
              ) : (
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Student</th>
                      <th className="px-4 py-2.5">Subject</th>
                      <th className="px-4 py-2.5">Component Breakdown</th>
                      <th className="px-4 py-2.5 text-right">Official Internal Total</th>
                      <th className="px-4 py-2.5">Last Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {results.map((r) => {
                      const st = state.students.find((s) => s.id === r.studentId);
                      const sb = state.subjects.find((s) => s.id === r.subjectId);
                      return (
                        <tr key={r.id}>
                          <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                          <td className="px-4 py-2.5">{sb?.code} — {sb?.name}</td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {r.breakdown.map((b) => `${b.name}: ${b.marksAwarded}/${b.maxMarks}`).join(' · ')}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-[#0052CC]">{r.totalMarks} / {r.maxMarks}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-500">{r.calculatedAt}</td>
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

      {/* EVALUATOR & INVIGILATION BRIDGE */}
      <KeepAliveTab active={tab === 'facultyops'} className="space-y-4">
        <ExaminerWorkspacePanel onToast={setToast} />
        <ExamFacultyBridge onToast={setToast} />
      </KeepAliveTab>

  {/* PREVIEW MODALS */ }
      <Modal open={!!ticketPreview} onClose={() => setTicketPreview(null)} title="Hall Ticket Preview" maxWidth="max-w-2xl">
        {ticketPreview && exam && <HallTicketView state={state} student={ticketPreview.student} exam={exam} ticket={ticketPreview.ticket} />}
      </Modal>
      <Modal open={!!memoPreviewStudent} onClose={() => setMemoPreviewStudent(null)} title="Marks Memo Preview" maxWidth="max-w-2xl">
        {memoPreviewStudent && exam && <MarksMemoView state={state} student={memoPreviewStudent} exam={exam} />}
      </Modal>
      <Modal open={!!revokeModal} onClose={() => setRevokeModal(null)} title="Revoke Hall Ticket (Mandatory Audit Reason)">
        {revokeModal && (
          <form onSubmit={handleConfirmRevokeTicket} className="space-y-4">
            <p className="text-xs text-slate-600">
              Revoking hall ticket <strong className="font-mono">{revokeModal.ticket.ticketNumber}</strong> immediately invalidates admission to the exam hall and notifies the student.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Revocation Reason</label>
              <input
                type="text"
                required
                placeholder="e.g. Post-registration attendance shortage or pending fee holdback"
                value={revokeModal.reason}
                onChange={(e) => setRevokeModal({ ...revokeModal, reason: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRevokeModal(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700">
                Confirm Revocation
              </button>
            </div>
          </form>
        )}
      </Modal>
      <Modal open={!!correctionModal} onClose={() => setCorrectionModal(null)} title="Controlled Post-Publication Result Correction">
        {correctionModal && (
          <form onSubmit={handleCorrectPublishedMark} className="space-y-4">
            <p className="text-xs text-slate-600">
              Preserves original marks (<strong>{correctionModal.mark.originalMarks ?? correctionModal.mark.marksObtained}</strong>), increments Marks Memo version, logs an audit entry, and alerts the student.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Corrected Marks (Max {correctionModal.mark.maxMarks})</label>
              <input
                type="number"
                required
                min={0}
                max={correctionModal.mark.maxMarks}
                value={correctionModal.newMarks}
                onChange={(e) => setCorrectionModal({ ...correctionModal, newMarks: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Mandatory Correction Reason</label>
              <input
                type="text"
                required
                placeholder="e.g. Re-totalling script variance approved by Controller"
                value={correctionModal.reason}
                onChange={(e) => setCorrectionModal({ ...correctionModal, reason: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCorrectionModal(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]">
                Apply Revision & Bump Memo
              </button>
            </div>
          </form>
        )}
      </Modal>
      <Modal
        open={!!revalCompleteId}
        onClose={() => setRevalCompleteId(null)}
        title="Complete Revaluation / Recount Revision"
        maxWidth="max-w-md"
      >
        {(() => {
          const req = (state.revaluationRequests ?? []).find((r) => r.id === revalCompleteId);
          if (!req) return <p className="text-xs text-slate-500">Revaluation request not found.</p>;
          const mark =
            (req.marksRecordId ? state.marksRecords.find((m) => m.id === req.marksRecordId) : undefined) ??
            state.marksRecords.find(
              (m) => m.examId === req.examId && m.studentId === req.studentId && m.subjectId === req.subjectId,
            );
          const sub = state.subjects.find((s) => s.id === req.subjectId);
          const maxMarks = mark?.maxMarks ?? sub?.maxMarks ?? 100;
          const origMarks = mark?.originalMarks ?? mark?.marksObtained ?? req.originalMarks;
          return (
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await completeRevaluationAdminApi(req.id, Number(revalMarksInput));
                  setRevalCompleteId(null);
                  setRevalMarksInput('');
                  await loadExamPortalData();
                  setToast('Completed revaluation & bumped Marks Memo in PostgreSQL.');
                } catch (err) {
                  setToast(err instanceof Error ? err.message : 'Failed to complete revaluation.');
                }
              }}
            >
              <p className="text-xs text-slate-600">
                Preserves original marks (<strong>{origMarks}</strong>), recomputes the grade from
                institutional bands, increments the Marks Memo version, and notifies the student.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Revised Marks (Max {maxMarks})</label>
                <input
                  type="number"
                  required
                  min={0}
                  max={maxMarks}
                  value={revalMarksInput}
                  onChange={(e) => setRevalMarksInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setRevalCompleteId(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold">
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Apply Revision & Bump Memo
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>
    </DashboardShell >
  );
}
