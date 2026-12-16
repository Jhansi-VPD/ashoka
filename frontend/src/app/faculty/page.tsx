'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  Download,
  FileEdit,
  FileSpreadsheet,
  FileText,
  History,
  LayoutDashboard,
  Lock,
  ShieldCheck,
  User,
  Users,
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
  PaginationBar,
  SectionHeader,
  StatCard,
  SubTabs,
  DashboardSkeleton,
  TabPanelFallback,
  TableWrap,
  Toast,
  WelcomeBanner,
  Select,
} from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  addProjectMilestoneApi,
  addProjectReviewApi,
  apiRequest,
  createAssignmentApi,
  createAttendanceCorrectionApi,
  createAttendanceSessionApi,
  createDocumentRequestApi,
  createTimetableChangeRequestApi,
  dedupePortalLoad,
  editAttendanceRecordBeforeLockApi,
  evaluateAssignmentApi,
  evaluateInternshipApi,
  evaluateMajorProjectApi,
  fetchBackendNotificationsApi,
  fetchMasterRefsApi,
  finalizeAssignmentEvaluationApi,
  getAssignmentSubmissionsApi,
  getAttendanceRuleApi,
  getFacultySubjectStudentsApi,
  getMyFacultyAllocationsApi,
  getMyFacultyProfileApi,
  getMyFacultyTimetableApi,
  getStoredApiToken,
  getSubjectIaComponentsApi,
  grantAssignmentExtensionApi,
  listAttendanceCorrectionsApi,
  listAttendanceSessionsApi,
  listDocumentRequestsApi,
  listDocumentSubmissionsApi,
  listFacultyAssignmentsApi,
  listInternshipsAdminApi,
  listMajorProjectsAdminApi,
  listTimetableChangeRequestsApi,
  listTimetablePeriodsApi,
  markBackendNotificationReadApi,
  openProtectedFile,
  publishAssignmentApi,
  publishAssignmentEvaluationApi,
  reviewAttendanceCorrectionApi,
  reviewDocumentSubmissionApi,
  updateMyFacultyMobileApi,
} from '@/lib/apiClient';
import {
  ASSIGNMENT_ALLOWED_FORMATS,
  downloadCsv,
  fileToBase64,
  normalizeAttendanceStatusLabel,
  parseAttendanceSpreadsheetFile,
  validateMobileValue,
} from '@/lib/cmsUtils';
import type { AttendanceRecordStatus } from '@/types/cms';

const AcademicAnalytics = dynamic(
  () => import('@/components/faculty/AcademicAnalytics').then((m) => m.AcademicAnalytics),
  { loading: () => <TabPanelFallback /> },
);
const AssessmentManagement = dynamic(
  () => import('@/components/faculty/AssessmentManagement').then((m) => m.AssessmentManagement),
  { loading: () => <TabPanelFallback /> },
);
const ExaminationEvaluation = dynamic(
  () => import('@/components/faculty/ExaminationEvaluation').then((m) => m.ExaminationEvaluation),
  { loading: () => <TabPanelFallback /> },
);
const FacultySettings = dynamic(
  () => import('@/components/faculty/FacultySettings').then((m) => m.FacultySettings),
  { loading: () => <TabPanelFallback /> },
);
const InvigilationDuties = dynamic(
  () => import('@/components/faculty/InvigilationDuties').then((m) => m.InvigilationDuties),
  { loading: () => <TabPanelFallback /> },
);
const FacultyRemuneration = dynamic(
  () => import('@/components/faculty/FacultyRemuneration').then((m) => m.FacultyRemuneration),
  { loading: () => <TabPanelFallback /> },
);
const MarksEntryGradebook = dynamic(
  () => import('@/components/faculty/MarksEntryGradebook').then((m) => m.MarksEntryGradebook),
  { loading: () => <TabPanelFallback /> },
);
const ReportsDownloads = dynamic(
  () => import('@/components/faculty/ReportsDownloads').then((m) => m.ReportsDownloads),
  { loading: () => <TabPanelFallback /> },
);
const RevaluationRequests = dynamic(
  () => import('@/components/faculty/RevaluationRequests').then((m) => m.RevaluationRequests),
  { loading: () => <TabPanelFallback /> },
);
const RoomSeatingDetails = dynamic(
  () => import('@/components/faculty/RoomSeatingDetails').then((m) => m.RoomSeatingDetails),
  { loading: () => <TabPanelFallback /> },
);
const StudentQueries = dynamic(
  () => import('@/components/faculty/StudentQueries').then((m) => m.StudentQueries),
  { loading: () => <TabPanelFallback /> },
);
const SubjectSyllabusTab = dynamic(
  () => import('@/components/faculty/SubjectSyllabusTab').then((m) => m.SubjectSyllabusTab),
  { loading: () => <TabPanelFallback /> },
);
const PublishedScheduleAndCalendarPanel = dynamic(
  () => import('@/components/calendar/PublishedScheduleAndCalendarPanel').then((m) => m.PublishedScheduleAndCalendarPanel),
  { loading: () => <TabPanelFallback /> },
);
const FacultyExternalMarksPanel = dynamic(
  () => import('@/components/exam/FacultyExternalMarksPanel').then((m) => m.FacultyExternalMarksPanel),
  { loading: () => <TabPanelFallback /> },
);
const ExaminerWorkspacePanel = dynamic(
  () => import('@/components/faculty/ExaminerWorkspacePanel').then((m) => m.ExaminerWorkspacePanel),
  { loading: () => <TabPanelFallback /> },
);

const PERIODS = [
  'Period 1 (09:00 - 10:00)',
  'Period 2 (10:00 - 11:00)',
  'Period 3 (11:15 - 12:15)',
  'Period 4 (13:15 - 14:15)',
  'Period 5 (14:15 - 15:15)',
];

function datePlusDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function toAttendanceStatusCode(status: AttendanceRecordStatus): string {
  if (status === 'Absent') return 'ABSENT';
  if (status === 'Late') return 'LATE';
  if (status === 'On Duty') return 'ON_DUTY';
  if (status === 'Medical Leave') return 'MEDICAL_LEAVE';
  if (status === 'Unmarked') return 'UNMARKED';
  return 'PRESENT';
}

function toUiAttendanceLabel(code: string): AttendanceRecordStatus {
  const upper = code.toUpperCase();
  if (upper === 'ABSENT') return 'Absent';
  if (upper === 'LATE') return 'Late';
  if (upper === 'ON_DUTY') return 'On Duty';
  if (upper === 'MEDICAL_LEAVE') return 'Medical Leave';
  if (upper === 'UNMARKED') return 'Unmarked';
  return 'Present';
}

function toUiSessionStatus(code: string): 'Draft' | 'Submitted' | 'Locked' {
  const upper = code.toUpperCase();
  if (upper === 'LOCKED') return 'Locked';
  if (upper === 'SUBMITTED') return 'Submitted';
  return 'Draft';
}

export default function FacultyDashboardPage() {
  const { currentUser } = useCms();
  const [tab, setRawTab] = useState('overview');
  const [subjectsSub, setSubjectsSub] = useState<'subjects' | 'syllabus' | 'classes'>('subjects');
  const [attendanceSub, setAttendanceSub] = useState<'register' | 'history' | 'corrections'>('register');
  const [assessmentsSub, setAssessmentsSub] = useState<'manage' | 'assignments' | 'documents' | 'sem8'>('manage');
  const [marksSub, setMarksSub] = useState<'entry' | 'evaluation' | 'revaluation' | 'external' | 'workspace'>('entry');
  const [dutiesSub, setDutiesSub] = useState<'duties' | 'seating' | 'exam_schedule' | 'remuneration'>('duties');
  const [analyticsSub, setAnalyticsSub] = useState<'analytics' | 'reports'>('analytics');
  const [notificationsSub, setNotificationsSub] = useState<'alerts' | 'queries'>('alerts');
  const [profileSub, setProfileSub] = useState<'profile' | 'settings'>('profile');

  const [marksTargetAssessmentId, setMarksTargetAssessmentId] = useState<string | undefined>(undefined);
  const [seatingDutyId, setSeatingDutyId] = useState<string | undefined>(undefined);

  interface OverviewSummary {
    isDepartmentHead: boolean;
    badges: {
      pendingMarksEntry: number;
      pendingScripts: number;
      dutiesAwaitingResponse: number;
      pendingRevaluations: number;
      pendingHodVerifications: number;
      openQueries: number;
    };
    kpis: {
      pendingEvaluations: number;
      pendingScripts: number;
      upcomingInvigilation: number;
    };
    upcomingDuties: Array<{
      id: string;
      date: string;
      shift: string;
      status: string;
      exam: { name: string };
      room: { roomNumber: string };
      subject?: { code: string; name: string } | null;
    }>;
    notifications: Array<{
      id: string;
      title: string;
      message: string;
      type: string;
      createdBy: string;
      createdAt: string;
      readStates?: Array<{ userId: string }>;
    }>;
  }

  type FacultyProfileApi = Awaited<ReturnType<typeof getMyFacultyProfileApi>>;
  type FacultyAllocationApi = Awaited<ReturnType<typeof getMyFacultyAllocationsApi>>[number];
  type ScopedStudentApi = Awaited<ReturnType<typeof getFacultySubjectStudentsApi>>[number];
  type AttendanceSessionApi = Awaited<ReturnType<typeof listAttendanceSessionsApi>>[number];
  type AttendanceCorrectionApi = Awaited<ReturnType<typeof listAttendanceCorrectionsApi>>[number];
  type FacultyAssignmentApi = Awaited<ReturnType<typeof listFacultyAssignmentsApi>>[number];
  type AssignmentSubRowApi = Awaited<ReturnType<typeof getAssignmentSubmissionsApi>>[number];
  type IaComponentApi = Awaited<ReturnType<typeof getSubjectIaComponentsApi>>[number];
  type DocRequestApi = Awaited<ReturnType<typeof listDocumentRequestsApi>>[number];
  type DocSubmissionApi = Awaited<ReturnType<typeof listDocumentSubmissionsApi>>[number];
  type TimetableEntryApi = Awaited<ReturnType<typeof getMyFacultyTimetableApi>>[number];
  type TimetableChangeReqApi = Awaited<ReturnType<typeof listTimetableChangeRequestsApi>>[number];
  type Sem8ProjectApi = Awaited<ReturnType<typeof listMajorProjectsAdminApi>>[number];
  type Sem8InternshipApi = Awaited<ReturnType<typeof listInternshipsAdminApi>>[number];
  type BackendNotifApi = Awaited<ReturnType<typeof fetchBackendNotificationsApi>>[number];

  const [overviewSummary, setOverviewSummary] = useState<OverviewSummary | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [faculty, setFaculty] = useState<FacultyProfileApi | null>(null);
  const [myAllocations, setMyAllocations] = useState<FacultyAllocationApi[]>([]);
  const [studentsByAllocKey, setStudentsByAllocKey] = useState<Record<string, ScopedStudentApi[]>>({});
  const [rosterLoading, setRosterLoading] = useState(false);
  const rosterRequestsRef = useRef<Set<string>>(new Set());
  const defaultPickDoneRef = useRef(false);
  const [attendanceSessions, setAttendanceSessions] = useState<AttendanceSessionApi[]>([]);
  const [attendanceCorrections, setAttendanceCorrections] = useState<AttendanceCorrectionApi[]>([]);
  const [editWindowHours, setEditWindowHours] = useState(48);
  const [timetableEntries, setTimetableEntries] = useState<TimetableEntryApi[]>([]);
  const [timetableChangeReqs, setTimetableChangeReqs] = useState<TimetableChangeReqApi[]>([]);
  const [assignments, setAssignments] = useState<FacultyAssignmentApi[]>([]);
  const [activeAsgnSubmissions, setActiveAsgnSubmissions] = useState<AssignmentSubRowApi[]>([]);
  const [subjectIaComponents, setSubjectIaComponents] = useState<IaComponentApi[]>([]);
  const [docRequests, setDocRequests] = useState<DocRequestApi[]>([]);
  const [docSubmissions, setDocSubmissions] = useState<DocSubmissionApi[]>([]);
  const [sem8Projects, setSem8Projects] = useState<Sem8ProjectApi[]>([]);
  const [sem8Internships, setSem8Internships] = useState<Sem8InternshipApi[]>([]);
  const [backendNotifs, setBackendNotifs] = useState<BackendNotifApi[]>([]);
  const [periodOptions, setPeriodOptions] = useState<string[]>(PERIODS);
  const [currentAcademicYearLabel, setCurrentAcademicYearLabel] = useState<string>('');
  const urlHasTabRef = useRef(false);
  const userNavigatedRef = useRef(false);

  const setTab = useCallback((next: string, markNav = true) => {
    if (markNav) userNavigatedRef.current = true;
    if (next === 'register' || next === 'history' || next === 'corrections') {
      setRawTab('attendance');
      setAttendanceSub(next);
    } else if (next === 'classes') {
      setRawTab('subjects');
      setSubjectsSub('classes');
    } else if (next === 'syllabus') {
      setRawTab('subjects');
      setSubjectsSub('syllabus');
    } else if (next === 'assignments' || next === 'documents' || next === 'sem8') {
      setRawTab('assessments');
      setAssessmentsSub(next);
    } else if (next === 'evaluation' || next === 'revaluation' || next === 'workspace' || next === 'external') {
      setRawTab('marks');
      setMarksSub(next);
    } else if (next === 'external_marks') {
      setRawTab('marks');
      setMarksSub('external');
    } else if (next === 'seating' || next === 'exam_schedule' || next === 'remuneration') {
      setRawTab('duties');
      setDutiesSub(next);
    } else if (next === 'reports') {
      setRawTab('analytics');
      setAnalyticsSub('reports');
    } else if (next === 'queries') {
      setRawTab('notifications');
      setNotificationsSub('queries');
    } else if (next === 'settings') {
      setRawTab('profile');
      setProfileSub('settings');
    } else {
      setRawTab(next);
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', next);
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const [toast, setToast] = useState<string | null>(null);
  const [renderNow, setRenderNow] = useState(0);
  React.useEffect(() => {
    const id = window.setTimeout(() => setRenderNow(Date.now()), 0);
    return () => window.clearTimeout(id);
  }, []);

  // Register & form states
  const [regSubjectId, setRegSubjectId] = useState('');
  const [regBatchId, setRegBatchId] = useState('');
  const [regTimetableEntryId, setRegTimetableEntryId] = useState('');
  const [regDate, setRegDate] = useState('');
  const [regPeriod, setRegPeriod] = useState(PERIODS[0]);
  const [regPeriodCount, setRegPeriodCount] = useState(1);
  const [marksMap, setMarksMap] = useState<Record<string, AttendanceRecordStatus>>({});
  const [attSubmitting, setAttSubmitting] = useState(false);
  const [rosterEditBusyId, setRosterEditBusyId] = useState<string | null>(null);
  const [acceptingDutyId, setAcceptingDutyId] = useState<string | null>(null);

  // History filter & detail modal
  const [histSubjectFilter, setHistSubjectFilter] = useState('all');
  const [histDateFilter, setHistDateFilter] = useState('');
  const [histPage, setHistPage] = useState(1);
  const [histPageSize, setHistPageSize] = useState(10);
  const [detailSessionId, setDetailSessionId] = useState<string | null>(null);

  // Correction modal state
  const [corrSessionId, setCorrSessionId] = useState('');
  const [corrStudentId, setCorrStudentId] = useState('');
  const [corrNewStatus, setCorrNewStatus] = useState<Exclude<AttendanceRecordStatus, 'Unmarked'>>('Present');

  // Semester 8 Major Project & Internship supervision state
  const [milestoneTitleByProj, setMilestoneTitleByProj] = useState<Record<string, string>>({});
  const [reviewFeedbackByProj, setReviewFeedbackByProj] = useState<Record<string, string>>({});
  const [reviewPctByProj, setReviewPctByProj] = useState<Record<string, number>>({});
  const [projEvalMarks, setProjEvalMarks] = useState<Record<string, number>>({});
  const [internEvalMap, setInternEvalMap] = useState<Record<string, { sup: number; viva: number; rep: number }>>({});
  const [corrReason, setCorrReason] = useState('');

  // Document request creation state
  const [docTitle, setDocTitle] = useState('');
  const [docDesc, setDocDesc] = useState('');
  const [docSubjectId, setDocSubjectId] = useState('');
  const [docDeadline, setDocDeadline] = useState(() => datePlusDays(7));
  const [docFormats, setDocFormats] = useState('PDF');
  const [docShowAll, setDocShowAll] = useState(false);
  const [docSubStatusFilter, setDocSubStatusFilter] = useState<'ALL' | 'SUBMITTED' | 'APPROVED' | 'REJECTED'>('ALL');
  const [reviewRemarks, setReviewRemarks] = useState<Record<string, string>>({});

  // Profile mobile edit
  const [facMobile, setFacMobile] = useState('');
  const [savingMobile, setSavingMobile] = useState(false);

  // Notifications filter
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');
  const [markingAllRead, setMarkingAllRead] = useState(false);

  // Bulk attendance CSV/XLSX import
  const [attCsvInput, setAttCsvInput] = useState('Roll Number,Status\n');
  const [attImportPreview, setAttImportPreview] = useState<
    Array<{ row: number; roll: string; status?: Exclude<AttendanceRecordStatus, 'Unmarked'>; studentId?: string; valid: boolean; reason: string }> | null
  >(null);

  // Schedule change request state
  const [ttReqEntryId, setTtReqEntryId] = useState('');
  const [ttReqDay, setTtReqDay] = useState<'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday'>('Friday');
  const [ttReqPeriod, setTtReqPeriod] = useState(2);
  const [ttReqRoom, setTtReqRoom] = useState('');
  const [ttReqReason, setTtReqReason] = useState('');

  // Classes filter & pagination
  const [classSubFilter, setClassSubFilter] = useState('all');
  const [classSearch, setClassSearch] = useState('');
  const [classPage, setClassPage] = useState(1);
  const [classPageSize, setClassPageSize] = useState(10);

  // Assignment Management state
  const [asgnTitle, setAsgnTitle] = useState('');
  const [asgnDesc, setAsgnDesc] = useState('');
  const [asgnSubjectId, setAsgnSubjectId] = useState('');
  const [asgnBatchId, setAsgnBatchId] = useState('');
  const [asgnIaComponentId, setAsgnIaComponentId] = useState('');
  const [asgnMaxMarks, setAsgnMaxMarks] = useState(20);
  const [asgnDueDate, setAsgnDueDate] = useState(() => datePlusDays(7));
  const [asgnMaxMb, setAsgnMaxMb] = useState(10);
  const [asgnAllowResubmit, setAsgnAllowResubmit] = useState(true);
  const [asgnAllowLate, setAsgnAllowLate] = useState(true);
  const [asgnAttachment, setAsgnAttachment] = useState<File | null>(null);
  const [asgnAssignAll, setAsgnAssignAll] = useState(true);
  const [asgnSelectedStudents, setAsgnSelectedStudents] = useState<string[]>([]);
  const [activeAsgnId, setActiveAsgnId] = useState<string>('');
  const [extStudentId, setExtStudentId] = useState('');
  const [extDate, setExtDate] = useState(() => datePlusDays(10));
  const [extReason, setExtReason] = useState('');
  const [gradeInputs, setGradeInputs] = useState<Record<string, { marks: string; feedback: string }>>({});

  const lastFacultyLoadedUserIdRef = useRef<string | null>(null);
  const lastFacultySecondaryUserIdRef = useRef<string | null>(null);
  const currentUserId = currentUser?.id ?? null;
  const currentUserEmail = currentUser?.email ?? null;
  const currentUserRole = currentUser?.role ?? null;

  const loadFacultyCore = useCallback(async () => {
    if (!currentUserEmail || currentUserRole !== 'faculty' || !getStoredApiToken()) {
      setProfileLoading(false);
      return;
    }
    lastFacultyLoadedUserIdRef.current = currentUserId;
    return dedupePortalLoad(`faculty-core:${currentUserId ?? currentUserEmail}`, async () => {
    try {
      const [
        profile,
        allocs,
        sessions,
        corrections,
        dSubs,
        notifs,
        summary,
        pref,
        masterRefs,
      ] = await Promise.all([
        getMyFacultyProfileApi(),
        getMyFacultyAllocationsApi().catch(() => [] as FacultyAllocationApi[]),
        listAttendanceSessionsApi().catch(() => [] as AttendanceSessionApi[]),
        listAttendanceCorrectionsApi().catch(() => [] as AttendanceCorrectionApi[]),
        listDocumentSubmissionsApi().catch(() => [] as DocSubmissionApi[]),
        fetchBackendNotificationsApi().catch(() => [] as BackendNotifApi[]),
        apiRequest<OverviewSummary>('/faculty/overview-summary', { emailHint: currentUserEmail }).catch(() => null),
        apiRequest<{ defaultLandingView?: string }>('/faculty/preferences', { emailHint: currentUserEmail }).catch(() => null),
        fetchMasterRefsApi().catch(() => null),
      ]);

      setFaculty(profile);
      setFacMobile((prev) => prev || profile.mobile || '');
      setMyAllocations(allocs);
      setAttendanceSessions(sessions);
      setAttendanceCorrections(corrections);
      setDocSubmissions(dSubs);
      setBackendNotifs(notifs);
      if (summary) setOverviewSummary(summary);
      if (masterRefs?.academicYears?.length) {
        const curAy = masterRefs.academicYears.find((y) => y.isCurrent) ?? masterRefs.academicYears[0];
        if (curAy?.label) setCurrentAcademicYearLabel(curAy.label);
      }
      if (pref?.defaultLandingView && pref.defaultLandingView !== 'overview' && !urlHasTabRef.current && !userNavigatedRef.current) {
        setTab(pref.defaultLandingView, false);
      }

      if (allocs[0]) {
        setRegSubjectId((p) => p || allocs[0].subjectId);
        setRegBatchId((p) => p || allocs[0].batchId);
        setAsgnSubjectId((p) => p || allocs[0].subjectId);
        setAsgnBatchId((p) => p || allocs[0].batchId);
        setDocSubjectId((p) => p || allocs[0].subjectId);
      }
      const firstSubmitted = sessions.find((s) => toUiSessionStatus(s.status) === 'Submitted');
      if (firstSubmitted) {
        setCorrSessionId((p) => p || firstSubmitted.id);
        if (firstSubmitted.records[0]) {
          setCorrStudentId((p) => p || firstSubmitted.records[0].studentId);
        }
      }
    } catch {
      lastFacultyLoadedUserIdRef.current = null;
      setFaculty(null);
    } finally {
      setProfileLoading(false);
    }
    });
  }, [currentUserId, currentUserEmail, currentUserRole, setTab]);

  const loadFacultySecondary = useCallback(async () => {
    if (!currentUserEmail || currentUserRole !== 'faculty' || !getStoredApiToken()) return;
    lastFacultySecondaryUserIdRef.current = currentUserId;
    return dedupePortalLoad(`faculty-secondary:${currentUserId ?? currentUserEmail}`, async () => {
    try {
      const [
        allocs,
        rule,
        timetable,
        ttReqs,
        facAssignments,
        dReqs,
        projects,
        internships,
        periodsList,
      ] = await Promise.all([
        getMyFacultyAllocationsApi().catch(() => [] as FacultyAllocationApi[]),
        getAttendanceRuleApi().catch(() => null),
        getMyFacultyTimetableApi().catch(() => [] as TimetableEntryApi[]),
        listTimetableChangeRequestsApi().catch(() => [] as TimetableChangeReqApi[]),
        listFacultyAssignmentsApi().catch(() => [] as FacultyAssignmentApi[]),
        listDocumentRequestsApi().catch(() => [] as DocRequestApi[]),
        listMajorProjectsAdminApi().catch(() => [] as Sem8ProjectApi[]),
        listInternshipsAdminApi().catch(() => [] as Sem8InternshipApi[]),
        listTimetablePeriodsApi().catch(() => []),
      ]);

      if (rule?.correctionWindowHours) setEditWindowHours(rule.correctionWindowHours);
      const ttList = Array.isArray(timetable) ? timetable : [];
      setTimetableEntries(ttList);
      if (ttList[0]) {
        setTtReqEntryId((p) => p || ttList[0].id);
        setTtReqRoom((p) => p || ttList[0].roomLabel || 'Room A-101');
      }
      if (Array.isArray(periodsList) && periodsList.length > 0) {
        const classPeriods = periodsList
          .filter((p) => !p.periodType || p.periodType === 'CLASS' || p.periodType === 'LAB')
          .map((p) => `Period ${p.periodNumber} (${p.startTime} - ${p.endTime})`);
        if (classPeriods.length > 0) {
          setPeriodOptions(classPeriods);
          setRegPeriod((prev) => (classPeriods.includes(prev) ? prev : classPeriods[0]));
        }
      }
      setTimetableChangeReqs(ttReqs);
      setAssignments(facAssignments);
      setDocRequests(dReqs);
      setSem8Projects(projects);
      setSem8Internships(internships);
      if (facAssignments[0]) {
        setActiveAsgnId((p) => (p && facAssignments.some((a) => a.id === p) ? p : facAssignments[0].id));
      }

      // Keep only pairs that really loaded. A failed pair stays out of the cache,
      // so the attendance register can fetch it again when it opens.
      const rosterPairs = await Promise.all(
        allocs.map(async (a) => {
          try {
            const list = await getFacultySubjectStudentsApi(a.subjectId, a.batchId);
            return { key: `${a.subjectId}:${a.batchId}`, list, ok: true };
          } catch {
            return { key: `${a.subjectId}:${a.batchId}`, list: [] as ScopedStudentApi[], ok: false };
          }
        })
      );
      const loadedPairs = rosterPairs.filter((p) => p.ok);
      loadedPairs.forEach((p) => rosterRequestsRef.current.add(p.key));
      setStudentsByAllocKey(Object.fromEntries(loadedPairs.map((p) => [p.key, p.list])));
    } catch {
      // Non-fatal secondary hydration
    }
    });
  }, [currentUserId, currentUserEmail, currentUserRole]);

  const loadFacultyWorkspace = useCallback(async () => {
    await Promise.all([loadFacultyCore(), loadFacultySecondary()]);
  }, [loadFacultyCore, loadFacultySecondary]);

  const loadOverviewSummary = loadFacultyCore;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const param = new URLSearchParams(window.location.search).get('tab');
    if (!param) return;
    urlHasTabRef.current = true;
    const id = window.setTimeout(() => setTab(param, false), 0);
    return () => window.clearTimeout(id);
  }, [setTab]);

  useEffect(() => {
    const id = window.setTimeout(() => setRegDate(new Date().toISOString().slice(0, 10)), 0);
    return () => window.clearTimeout(id);
  }, []);

  // A different user must not inherit the previous user's subject, batch or roster.
  // Run this only on a real change, so it cannot wipe the first load.
  const prevUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    const previous = prevUserIdRef.current;
    prevUserIdRef.current = currentUserId;
    if (!previous || previous === currentUserId) return;
    setStudentsByAllocKey({});
    rosterRequestsRef.current = new Set();
    defaultPickDoneRef.current = false;
    setMarksMap({});
    setRegSubjectId('');
    setRegBatchId('');
  }, [currentUserId]);

  // Pick the first real allocation for this faculty, and prefer one that has
  // enrolled students, so the register opens with students on the first try.
  useEffect(() => {
    if (myAllocations.length === 0) return;
    if (defaultPickDoneRef.current) return;
    const rosterOf = (a: { subjectId: string; batchId: string }) =>
      studentsByAllocKey[`${a.subjectId}:${a.batchId}`];
    const valid = myAllocations.some((a) => a.subjectId === regSubjectId && a.batchId === regBatchId);
    const currentRoster = rosterOf({ subjectId: regSubjectId, batchId: regBatchId });
    const withStudents = myAllocations.find((a) => (rosterOf(a) ?? []).length > 0);
    if (valid && currentRoster && currentRoster.length > 0) {
      defaultPickDoneRef.current = true;
      return;
    }
    const allLoaded = myAllocations.every((a) => rosterOf(a) !== undefined);
    if (valid && allLoaded && !withStudents) {
      defaultPickDoneRef.current = true;
      return;
    }
    const pick =
      withStudents ?? myAllocations.find((a) => a.subjectId === regSubjectId) ?? myAllocations[0];
    if (rosterOf(pick)) defaultPickDoneRef.current = true;
    if (pick.subjectId !== regSubjectId || pick.batchId !== regBatchId) {
      const id = window.setTimeout(() => {
        setRegSubjectId(pick.subjectId);
        setRegBatchId(pick.batchId);
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [myAllocations, studentsByAllocKey, regSubjectId, regBatchId]);

  useEffect(() => {
    if (!currentUserId || currentUserRole !== 'faculty') return;
    if (!getStoredApiToken()) return;
    if (lastFacultyLoadedUserIdRef.current !== currentUserId) {
      const id = window.setTimeout(() => {
        if (lastFacultyLoadedUserIdRef.current === currentUserId) return;
        void loadFacultyCore();
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [currentUserId, currentUserRole, loadFacultyCore]);

  useEffect(() => {
    if (!currentUserId || currentUserRole !== 'faculty' || tab === 'overview') return;
    if (!getStoredApiToken()) return;
    if (lastFacultySecondaryUserIdRef.current === currentUserId) return;
    const id = window.setTimeout(() => {
      if (lastFacultySecondaryUserIdRef.current === currentUserId) return;
      void loadFacultySecondary();
    }, 0);
    return () => window.clearTimeout(id);
  }, [currentUserId, currentUserRole, tab, loadFacultySecondary]);

  useEffect(() => {
    const onAuthReady = () => {
      if (currentUserId && currentUserRole === 'faculty' && lastFacultyLoadedUserIdRef.current !== currentUserId) {
        void loadFacultyCore();
      }
      if (currentUserId && currentUserRole === 'faculty' && tab !== 'overview' && lastFacultySecondaryUserIdRef.current !== currentUserId) {
        void loadFacultySecondary();
      }
    };
    window.addEventListener('ashoka-auth-ready', onAuthReady);
    return () => {
      window.removeEventListener('ashoka-auth-ready', onAuthReady);
    };
  }, [currentUserId, currentUserRole, tab, loadFacultyCore, loadFacultySecondary]);

  const effectiveAsgnSubjectId = asgnSubjectId || myAllocations[0]?.subjectId || '';
  useEffect(() => {
    if (!effectiveAsgnSubjectId || !getStoredApiToken()) return;
    const semId = myAllocations.find((a) => a.subjectId === effectiveAsgnSubjectId)?.semesterId;
    let cancelled = false;
    const id = window.setTimeout(() => {
      void getSubjectIaComponentsApi(effectiveAsgnSubjectId, semId)
        .then((comps) => {
          if (!cancelled) setSubjectIaComponents(comps);
        })
        .catch(() => {
          if (!cancelled) setSubjectIaComponents([]);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [effectiveAsgnSubjectId, myAllocations]);

  const effectiveActiveAsgnId = activeAsgnId || assignments[0]?.id || '';
  const refreshActiveAsgnSubmissions = useCallback(async (asgnId: string) => {
    if (!asgnId || !getStoredApiToken()) return;
    try {
      const rows = await getAssignmentSubmissionsApi(asgnId);
      setActiveAsgnSubmissions(rows);
    } catch {
      setActiveAsgnSubmissions([]);
    }
  }, []);

  useEffect(() => {
    if (!effectiveActiveAsgnId) return;
    const id = window.setTimeout(() => {
      void refreshActiveAsgnSubmissions(effectiveActiveAsgnId);
    }, 0);
    return () => window.clearTimeout(id);
  }, [effectiveActiveAsgnId, refreshActiveAsgnSubmissions]);

  const mySubjectIds = useMemo(
    () => Array.from(new Set(myAllocations.map((a) => a.subjectId))),
    [myAllocations]
  );

  const registerStudents = useMemo(
    () => studentsByAllocKey[`${regSubjectId}:${regBatchId}`] ?? [],
    [studentsByAllocKey, regSubjectId, regBatchId]
  );
  const registerKey = `${regSubjectId}:${regBatchId}`;
  const registerRosterKnown = Object.prototype.hasOwnProperty.call(studentsByAllocKey, registerKey);

  // Load the enrolled students for one subject/batch pair. The register calls this
  // on open so a late or failed first load does not leave the list empty.
  const fetchRosterFor = useCallback(async (subjectId: string, batchId: string) => {
    if (!subjectId || !batchId) return;
    const key = `${subjectId}:${batchId}`;
    if (rosterRequestsRef.current.has(key)) return;
    rosterRequestsRef.current.add(key);
    setRosterLoading(true);
    try {
      const list = await getFacultySubjectStudentsApi(subjectId, batchId);
      setStudentsByAllocKey((prev) => ({ ...prev, [key]: Array.isArray(list) ? list : [] }));
    } catch {
      // Let the next attempt retry this pair.
      rosterRequestsRef.current.delete(key);
    } finally {
      setRosterLoading(false);
    }
  }, []);

  // Opening the register fills any missing roster, so the student list never
  // depends on the earlier background load.
  useEffect(() => {
    if (tab !== 'attendance') return;
    if (myAllocations.length === 0) return;
    const id = window.setTimeout(() => {
      for (const a of myAllocations) {
        if (studentsByAllocKey[`${a.subjectId}:${a.batchId}`] === undefined) {
          void fetchRosterFor(a.subjectId, a.batchId);
        }
      }
      if (regSubjectId && regBatchId && !registerRosterKnown) {
        void fetchRosterFor(regSubjectId, regBatchId);
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [tab, myAllocations, studentsByAllocKey, regSubjectId, regBatchId, registerRosterKnown, fetchRosterFor]);

  // Students that arrive after the register is drawn still need a starting status.
  useEffect(() => {
    if (registerStudents.length === 0) return;
    const id = window.setTimeout(() => {
      setMarksMap((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const st of registerStudents) {
          if (!next[st.id]) {
            next[st.id] = 'Present';
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [registerStudents]);

  const mergedNotifs = useMemo(() => {
    return backendNotifs.map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      type: (n.type === 'EXAM' ? 'Exam' : n.type === 'ATTENDANCE' ? 'Attendance' : n.type === 'FEE' ? 'Fee' : n.type === 'DOCUMENT' ? 'Document' : 'General') as 'Exam' | 'Fee' | 'Attendance' | 'Document' | 'General',
      targetRoles: ['faculty'] as const,
      createdBy: n.createdBy,
      createdAt: String(n.createdAt).slice(0, 16).replace('T', ' '),
      readBy: n.read ? [currentUser?.id ?? ''] : [],
    }));
  }, [backendNotifs, currentUser?.id]);

  if (profileLoading) {
    return (
      <DashboardShell role="faculty" navItems={[]} activeTab={tab} onSelectTab={setTab}>
        <DashboardSkeleton cardCount={6} />
        <p className="-mt-4 text-center text-xs text-slate-500">Loading Faculty portal from the database…</p>
      </DashboardShell>
    );
  }

  if (!faculty) {
    return (
      <DashboardShell role="faculty" navItems={[]} activeTab={tab} onSelectTab={setTab}>
        <EmptyState
          title="No faculty profile linked"
          description="Your login is not linked to an active faculty record. Please sign out and contact Admin."
        />
      </DashboardShell>
    );
  }

  const pendingSubs = docSubmissions.filter((sub) => sub.status === 'SUBMITTED');
  const unreadCount = backendNotifs.filter((n) => !n.read).length;

  const totalNotifBadge = unreadCount + (overviewSummary?.badges.openQueries ?? 0);
  const totalMarksBadge =
    (overviewSummary?.badges.pendingMarksEntry ?? 0) +
    (overviewSummary?.badges.pendingScripts ?? 0) +
    (overviewSummary?.badges.pendingRevaluations ?? 0);

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'schedule', label: 'My Teaching Timetable', icon: <Calendar className="h-4 w-4" /> },
    { id: 'subjects', label: 'Subjects & Syllabus', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="h-4 w-4" />, badge: attendanceCorrections.filter((c) => c.status === 'PENDING').length },
    { id: 'assessments', label: 'Assessments', icon: <FileText className="h-4 w-4" />, badge: pendingSubs.length + sem8Projects.length + sem8Internships.length },
    { id: 'marks', label: 'Marks & Examiner Submission', icon: <FileSpreadsheet className="h-4 w-4" />, badge: totalMarksBadge },
    { id: 'duties', label: 'Exam Duties & Seating', icon: <ShieldCheck className="h-4 w-4" />, badge: overviewSummary?.badges.dutiesAwaitingResponse ?? 0 },
    { id: 'analytics', label: 'Analytics & Reports', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" />, badge: totalNotifBadge },
    { id: 'profile', label: 'Profile & Settings', icon: <User className="h-4 w-4" /> },
  ];

  const handleLoadOrResetRegister = (subjectId: string, batchId: string) => {
    const cached = studentsByAllocKey[`${subjectId}:${batchId}`];
    const enrolled = cached ?? [];
    const initial: Record<string, AttendanceRecordStatus> = {};
    enrolled.forEach((s) => {
      initial[s.id] = 'Present';
    });
    setMarksMap(initial);
    // A pair that is not in the cache yet gets fetched now, so the register is
    // never left empty when the earlier background load missed it.
    if (cached === undefined) void fetchRosterFor(subjectId, batchId);
  };

  const handleSubmitAttendance = async (mode: 'Draft' | 'Submitted') => {
    const authorized = myAllocations.some(
      (a) => a.subjectId === regSubjectId && a.batchId === regBatchId
    );
    if (!authorized) {
      setToast('Authorization error: You are not assigned to this subject and batch.');
      return;
    }
    if (registerStudents.length === 0) {
      setToast('No enrolled students found for the selected subject and batch.');
      return;
    }

    const existingSession = attendanceSessions.find(
      (s) =>
        s.subjectId === regSubjectId &&
        s.batchId === regBatchId &&
        s.date.slice(0, 10) === regDate &&
        s.period === regPeriod
    );
    if (existingSession && toUiSessionStatus(existingSession.status) === 'Locked') {
      setToast('Locked by Admin: This session is locked and cannot be edited directly. Submit a Correction Request.');
      return;
    }

    const finalRecords: Record<string, AttendanceRecordStatus> = {};
    registerStudents.forEach((s) => {
      finalRecords[s.id] = marksMap[s.id] ?? 'Unmarked';
    });

    if (mode === 'Submitted') {
      const unmarked = Object.values(finalRecords).filter((v) => v === 'Unmarked').length;
      if (unmarked > 0) {
        setToast(`Incomplete register: ${unmarked} student(s) remain unmarked.`);
        return;
      }
    }

    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    if (attSubmitting) return;
    setAttSubmitting(true);
    try {
      await createAttendanceSessionApi({
        subjectId: regSubjectId,
        batchId: regBatchId,
        timetableEntryId: regTimetableEntryId || undefined,
        date: regDate,
        period: regPeriod,
        periodCount: Math.max(1, Number(regPeriodCount) || 1),
        status: mode === 'Submitted' ? 'SUBMITTED' : 'DRAFT',
        records: Object.entries(finalRecords).map(([studentId, status]) => ({
          studentId,
          status: toAttendanceStatusCode(status),
        })),
      });
      await loadFacultyWorkspace();
      setToast(
        mode === 'Submitted'
          ? 'Attendance submitted! Editable until Admin locks the session. Synced to Student & Eligibility.'
          : 'Attendance saved as draft.'
      );
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to save attendance to the backend.');
    } finally {
      setAttSubmitting(false);
    }
  };

  const validateImportRows = (rawRows: Array<{ rollNumber: string; status: string }>) => {
    const seen = new Set<string>();
    const preview = rawRows.map((row, i) => {
      const roll = (row.rollNumber ?? '').trim().toUpperCase();
      const stu = registerStudents.find((s) => s.rollNumber.toUpperCase() === roll);
      const status = normalizeAttendanceStatusLabel(row.status);
      if (!stu) return { row: i + 1, roll, valid: false, reason: 'Student not enrolled in this subject/batch' };
      if (seen.has(roll)) return { row: i + 1, roll, valid: false, reason: 'Duplicate roll number in file' };
      if (!status) return { row: i + 1, roll, valid: false, reason: `Invalid status "${row.status}"` };
      seen.add(roll);
      return { row: i + 1, roll, status, studentId: stu.id, valid: true, reason: 'Valid' };
    });
    setAttImportPreview(preview);
  };

  const handleValidateAttendanceCsv = () => {
    const lines = attCsvInput.split('\n').map((l) => l.trim()).filter(Boolean);
    const dataLines = lines[0]?.toLowerCase().includes('roll') ? lines.slice(1) : lines;
    if (dataLines.length === 0) {
      setToast('Paste or upload at least one student attendance row below the header.');
      setAttImportPreview(null);
      return;
    }
    validateImportRows(
      dataLines.map((line) => {
        const [rollNumber = '', status = ''] = line.split(',').map((c) => c.trim());
        return { rollNumber, status };
      })
    );
  };

  const handleUploadSpreadsheetFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx')) {
      setToast('Only .xlsx and .csv files are supported for bulk attendance import.');
      return;
    }
    try {
      const parsed = await parseAttendanceSpreadsheetFile(file);
      setAttCsvInput(parsed.map((r) => `${r.rollNumber},${r.status}`).join('\n'));
      validateImportRows(parsed);
      setToast(`Parsed ${parsed.length} rows from ${file.name}. Review validation preview below.`);
    } catch {
      setToast(`Failed to read ${file.name}. Ensure standard CSV or XLSX sheet format.`);
    }
  };

  const handleConfirmAttendanceCsv = () => {
    if (!attImportPreview) return;
    const valid = attImportPreview.filter((r) => r.valid && r.studentId && r.status);
    if (valid.length === 0) {
      setToast('No valid attendance rows to import.');
      return;
    }
    const existingSession = attendanceSessions.find(
      (s) => s.subjectId === regSubjectId && s.batchId === regBatchId && s.date.slice(0, 10) === regDate && s.period === regPeriod
    );
    if (existingSession && toUiSessionStatus(existingSession.status) === 'Locked') {
      setToast('Import blocked: Session is locked by Admin.');
      return;
    }
    const nextRecords: Record<string, AttendanceRecordStatus> = {};
    registerStudents.forEach((s) => {
      const imported = valid.find((v) => v.studentId === s.id);
      nextRecords[s.id] = imported?.status ?? marksMap[s.id] ?? 'Present';
    });
    setMarksMap(nextRecords);
    setAttImportPreview(null);
    setToast(`Loaded ${valid.length} valid attendance row(s) into register. Review & click Submit Attendance.`);
  };

  const handleEditRecordInRoster = async (sessionId: string, recordId: string, newStatus: Exclude<AttendanceRecordStatus, 'Unmarked'>) => {
    const sess = attendanceSessions.find((x) => x.id === sessionId);
    if (!sess) return;
    if (toUiSessionStatus(sess.status) === 'Locked') {
      setToast('Locked by Admin: Cannot edit directly.');
      return;
    }
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    setRosterEditBusyId(recordId);
    try {
      await editAttendanceRecordBeforeLockApi(
        sessionId,
        recordId,
        toAttendanceStatusCode(newStatus),
        'Direct edit before Admin lock',
      );
      await loadFacultyWorkspace();
      setToast(`Updated status to ${newStatus} in PostgreSQL.`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to update attendance in the backend.');
    } finally {
      setRosterEditBusyId(null);
    }
  };

  const handleFacultyReviewCorrection = async (corrId: string, decision: 'Approved' | 'Rejected') => {
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    try {
      await reviewAttendanceCorrectionApi(corrId, decision === 'Approved' ? 'APPROVED' : 'REJECTED');
      await loadFacultyWorkspace();
      setToast(`Faculty correction ${decision.toLowerCase()} in PostgreSQL.`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to review correction in the backend.');
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = attendanceSessions.find((s) => s.id === corrSessionId);
    if (!session) {
      setToast('Select a valid submitted session.');
      return;
    }
    const rec = session.records.find((r) => r.studentId === corrStudentId);
    if (!rec) {
      setToast('Selected student has no submitted record in this session.');
      return;
    }
    const orig = toUiAttendanceLabel(rec.status);
    if (orig === corrNewStatus) {
      setToast('New status matches existing status.');
      return;
    }
    if (!corrReason.trim()) {
      setToast('Please enter a reason for this attendance correction.');
      return;
    }
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    try {
      await createAttendanceCorrectionApi({
        sessionId: session.id,
        studentId: corrStudentId,
        correctedStatus: toAttendanceStatusCode(corrNewStatus),
        reason: corrReason.trim(),
      });
      setCorrReason('');
      await loadFacultyWorkspace();
      setToast('Correction request submitted and synced to PostgreSQL.');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to submit correction to the backend.');
    }
  };

  const handleCreateDocRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) {
      setToast('Enter a title for the document request.');
      return;
    }
    const alloc = myAllocations.find((a) => a.subjectId === docSubjectId) ?? myAllocations[0];
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    try {
      await createDocumentRequestApi({
        title: docTitle.trim(),
        description: docDesc.trim() || 'Academic submission requested by faculty.',
        category: 'Academic Assignment',
        subjectId: docSubjectId || undefined,
        targetBatchId: alloc?.batchId,
        deadline: docDeadline,
        allowedFormats: docFormats,
        maxSizeMb: 5,
      });
      setDocTitle('');
      setDocDesc('');
      await loadFacultyWorkspace();
      setToast('Document request published to Student Dashboard.');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to create document request in the backend.');
    }
  };

  const handleReviewSubmission = async (subId: string, decision: 'Approved' | 'Rejected') => {
    const remarks = reviewRemarks[subId] ?? '';
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    try {
      await reviewDocumentSubmissionApi(subId, {
        status: decision === 'Approved' ? 'APPROVED' : 'REJECTED',
        remarks: remarks || (decision === 'Approved' ? 'Verified' : 'Please resubmit'),
        allowResubmit: decision === 'Rejected',
      });
      await loadFacultyWorkspace();
      setToast(`Submission marked as ${decision}.`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to review submission in the backend.');
    }
  };

  const handleCreateAssignment = async (publishNow: boolean) => {
    if (!asgnTitle.trim() || !asgnSubjectId || !asgnBatchId) {
      setToast('Enter assignment title, subject, and batch.');
      return;
    }
    const authorized = myAllocations.find((a) => a.subjectId === asgnSubjectId && a.batchId === asgnBatchId);
    if (!authorized) {
      setToast('You can only create assignments for your allocated subjects and batches.');
      return;
    }
    const compId = asgnIaComponentId || subjectIaComponents[0]?.id || '';
    const comp = subjectIaComponents.find((c) => c.id === compId);
    if (comp && asgnMaxMarks > comp.maxMarks) {
      setToast(`Assignment max marks (${asgnMaxMarks}) cannot exceed component allocation (${comp.maxMarks}).`);
      return;
    }
    const eligibleBatchStudents = studentsByAllocKey[`${asgnSubjectId}:${asgnBatchId}`] ?? [];
    const chosenRecipients = asgnAssignAll
      ? eligibleBatchStudents
      : eligibleBatchStudents.filter((s) => asgnSelectedStudents.includes(s.id));
    if (chosenRecipients.length === 0) {
      setToast('Select at least one enrolled student recipient.');
      return;
    }
    const assignedDate = new Date().toISOString().slice(0, 10);
    const createdTitle = asgnTitle.trim();
    try {
      const attachmentContentBase64 = asgnAttachment ? await fileToBase64(asgnAttachment) : undefined;
      const created = await createAssignmentApi({
        title: createdTitle,
        description: asgnDesc.trim() || 'Complete the task and upload before deadline.',
        subjectId: asgnSubjectId,
        batchId: asgnBatchId,
        academicYearId: authorized.academicYearId,
        semesterId: authorized.semesterId,
        internalAssessmentComponentId: compId || undefined,
        maxMarks: Math.max(1, Number(asgnMaxMarks) || 20),
        assignedDate,
        dueDate: asgnDueDate,
        selectedStudentIds: asgnAssignAll ? undefined : chosenRecipients.map((student) => student.id),
        allowedFileTypes: [...ASSIGNMENT_ALLOWED_FORMATS],
        maxFileSizeMb: Math.max(1, Number(asgnMaxMb) || 10),
        allowResubmission: asgnAllowResubmit,
        allowLateSubmission: asgnAllowLate,
        publishNow,
        ...(asgnAttachment && attachmentContentBase64
          ? {
              attachmentFileName: asgnAttachment.name,
              attachmentFileType: asgnAttachment.type || undefined,
              attachmentContentBase64,
            }
          : {}),
      });
      setActiveAsgnId(created.id);
      setAsgnTitle('');
      setAsgnDesc('');
      setAsgnAttachment(null);
      await loadFacultyWorkspace();
      await refreshActiveAsgnSubmissions(created.id);
      setToast(
        publishNow
          ? `Published "${createdTitle}" to ${chosenRecipients.length} student(s).`
          : `Saved draft assignment "${createdTitle}".`
      );
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to save assignment to the backend.');
    }
  };

  const handleGrantExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetAsgn = assignments.find((a) => a.id === activeAsgnId) ?? assignments[0];
    if (!targetAsgn || !extStudentId || !extReason.trim()) {
      setToast('Select student, extended date, and reason.');
      return;
    }
    try {
      await grantAssignmentExtensionApi(targetAsgn.id, {
        studentId: extStudentId,
        extendedDeadline: extDate,
        extensionReason: extReason.trim(),
      });
      setExtReason('');
      await refreshActiveAsgnSubmissions(targetAsgn.id);
      setToast(`Granted individual deadline extension until ${extDate}.`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to save extension to the backend.');
    }
  };

  const handleSaveEvaluation = async (studentId: string, rawMarks: string, feedback: string, action: 'Draft' | 'Finalized') => {
    const targetAsgn = assignments.find((a) => a.id === activeAsgnId) ?? assignments[0];
    if (!targetAsgn) return;
    if (rawMarks.trim() === '' || Number.isNaN(Number(rawMarks))) {
      setToast('Enter numeric marks before finalizing.');
      return;
    }
    const marksVal = Number(rawMarks);
    if (marksVal < 0 || marksVal > targetAsgn.maxMarks) {
      setToast(`Marks must be between 0 and ${targetAsgn.maxMarks}.`);
      return;
    }
    try {
      const subRow = activeAsgnSubmissions.find((item) => item.recipient.studentId === studentId);
      const evaluation = await evaluateAssignmentApi(targetAsgn.id, {
        studentId,
        marksAwarded: marksVal,
        feedback,
        submissionId: subRow?.latestSubmission?.id,
      });
      if (action === 'Finalized' || subRow?.evaluation?.evaluationStatus === 'PUBLISHED') {
        await finalizeAssignmentEvaluationApi(evaluation.id);
      }
      if (subRow?.evaluation?.evaluationStatus === 'PUBLISHED') {
        await publishAssignmentEvaluationApi(evaluation.id);
      }
      await refreshActiveAsgnSubmissions(targetAsgn.id);
      setToast(`Saved ${action} evaluation (${marksVal}/${targetAsgn.maxMarks}) in PostgreSQL.`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to save evaluation to the backend.');
    }
  };

  const handlePublishActiveAssignment = async (asgnId: string, title: string) => {
    try {
      await publishAssignmentApi(asgnId);
      await loadFacultyWorkspace();
      await refreshActiveAsgnSubmissions(asgnId);
      setToast(`Published ${title} in PostgreSQL.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to publish assignment in backend.');
    }
  };

  const myAssignments = assignments;
  const allocMatch =
    myAllocations.find((a) => a.subjectId === asgnSubjectId && a.batchId === asgnBatchId) ??
    myAllocations.find((a) => a.subjectId === asgnSubjectId) ??
    myAllocations[0];
  const batchesForAsgnSubject = Array.from(
    new Map(
      myAllocations
        .filter((a) => !asgnSubjectId || a.subjectId === asgnSubjectId)
        .map((a) => [a.batchId, a.batch])
    ).values()
  );
  const subjectComponents = subjectIaComponents;
  const eligibleBatchStudents = studentsByAllocKey[`${asgnSubjectId}:${asgnBatchId}`] ?? [];
  const activeAsgn = myAssignments.find((a) => a.id === activeAsgnId) ?? myAssignments[0];

  return (
    <DashboardShell
      role="faculty"
      navItems={navItems}
      activeTab={tab}
      onSelectTab={(next) => setTab(next)}
      academicYear={currentAcademicYearLabel || undefined}
    >
      <Toast message={toast} onClear={() => setToast(null)} />

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* FIRST IMPACT: Interactive KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard
              tag="Teaching"
              label="Assigned Subjects"
              loading={profileLoading || !overviewSummary}
              value={mySubjectIds.length}
              subtext={`${myAllocations.length} active batch allocations`}
              progress={100}
              icon={<BookOpen className="h-5 w-5" />}
              accent="blue"
              onClick={() => setTab('subjects')}
            />
            <StatCard
              tag="Attendance"
              label="Submitted Sessions"
              loading={profileLoading || !overviewSummary}
              value={attendanceSessions.filter((s) => toUiSessionStatus(s.status) !== 'Draft').length}
              subtext="Synced to Student & Eligibility"
              progress={
                attendanceSessions.length > 0
                  ? Math.round((attendanceSessions.filter((s) => toUiSessionStatus(s.status) !== 'Draft').length / attendanceSessions.length) * 100)
                  : 100
              }
              icon={<ClipboardCheck className="h-5 w-5" />}
              accent="amber"
              onClick={() => setTab('history')}
            />
            <StatCard
              tag="Corrections"
              label="Pending Correction Requests"
              loading={profileLoading || !overviewSummary}
              value={attendanceCorrections.filter((c) => c.status === 'PENDING').length}
              subtext={`${attendanceCorrections.length} total correction logs`}
              progress={
                attendanceCorrections.length > 0
                  ? Math.round((attendanceCorrections.filter((c) => c.status !== 'PENDING').length / attendanceCorrections.length) * 100)
                  : 100
              }
              icon={<FileEdit className="h-5 w-5" />}
              accent="coral"
              onClick={() => setTab('corrections')}
            />
            <StatCard
              tag="Documents"
              label="Pending Student Reviews"
              loading={profileLoading || !overviewSummary}
              value={pendingSubs.length}
              subtext="Submissions awaiting approval"
              progress={pendingSubs.length === 0 ? 100 : 40}
              icon={<FileText className="h-5 w-5" />}
              accent="cyan"
              onClick={() => setTab('documents')}
            />
            <StatCard
              tag="Evaluation"
              label="Pending Evaluations"
              loading={!overviewSummary}
              value={overviewSummary?.kpis.pendingEvaluations ?? 0}
              subtext={`${overviewSummary?.kpis.pendingScripts ?? 0} blinded scripts pending`}
              progress={overviewSummary?.kpis.pendingEvaluations ? 50 : 100}
              icon={<Award className="h-5 w-5" />}
              accent="blue"
              onClick={() => setTab('evaluation')}
            />
            <StatCard
              tag="Exam Duties"
              label="Upcoming Invigilation"
              loading={!overviewSummary}
              value={overviewSummary?.kpis.upcomingInvigilation ?? 0}
              subtext={`${overviewSummary?.badges.dutiesAwaitingResponse ?? 0} awaiting response`}
              progress={100}
              icon={<ShieldCheck className="h-5 w-5" />}
              accent="green"
              onClick={() => setTab('duties')}
            />
          </div>

          <WelcomeBanner
            name={faculty.name}
            subtitle={`${faculty.department?.name ?? 'Department'} · ${faculty.designation}`}
            meta={`Faculty ID: ${faculty.facultyCode} · ${faculty.institutionalEmail}`}
            ctaLabel="Open Attendance Register"
            onCtaClick={() => setTab('register')}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card
              title="Active Teaching Allocations"
              subtitle="Click to jump to Attendance Register"
              topAccent="amber"
              action={
                <button
                  type="button"
                  onClick={() => setTab('subjects')}
                  className="text-xs font-semibold text-[#0061F2] hover:underline"
                >
                  View All
                </button>
              }
            >
              <div className="space-y-3">
                {myAllocations.length === 0 ? (
                  <EmptyState
                    title="No teaching allocations yet"
                    description="Subjects and batches allocated to you by Admin appear here."
                  />
                ) : (
                  myAllocations.map((a) => {
                  const count = attendanceSessions.filter(
                    (s) => s.subjectId === a.subjectId && s.batchId === a.batchId && toUiSessionStatus(s.status) !== 'Draft'
                  ).length;
                  return (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 p-3 hover:border-[#0061F2]/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {a.subject.code} — {a.subject.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {a.className} ({a.batch.name}) · {count} submitted
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRegSubjectId(a.subjectId);
                          setRegBatchId(a.batchId);
                          handleLoadOrResetRegister(a.subjectId, a.batchId);
                          setTab('register');
                        }}
                        className="shrink-0 rounded-lg bg-[#14233C] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0061F2]"
                      >
                        Mark +
                      </button>
                    </div>
                  );
                }))}
              </div>
            </Card>

            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-bold text-slate-900">Faculty Shortcuts</h3>
                <span className="text-[11px] text-slate-500">Workspace actions</span>
              </div>
              <ActionTile
                tone="blue"
                icon={<ClipboardCheck className="h-5 w-5" />}
                title="Attendance Register"
                subtitle="Mark Present / Absent for scheduled session"
                onClick={() => setTab('register')}
              />
              <ActionTile
                tone="amber"
                icon={<History className="h-5 w-5" />}
                title="Attendance History"
                subtitle={`${attendanceSessions.length} recorded sessions`}
                onClick={() => setTab('history')}
              />
              <ActionTile
                tone="coral"
                icon={<FileEdit className="h-5 w-5" />}
                title="Correction Requests"
                subtitle="Request or track attendance edits"
                onClick={() => setTab('corrections')}
              />
              <ActionTile
                tone="cyan"
                icon={<FileText className="h-5 w-5" />}
                title="Document Requests"
                subtitle="Create assignments & review uploads"
                onClick={() => setTab('documents')}
              />
              <ActionTile
                tone="blue"
                icon={<FileSpreadsheet className="h-5 w-5" />}
                title="Marks Entry"
                subtitle="Enter assessment & exam marks"
                onClick={() => setTab('marks')}
              />
              <ActionTile
                tone="green"
                icon={<Award className="h-5 w-5" />}
                title="Examination Evaluation"
                subtitle="Grade blinded answer scripts"
                onClick={() => setTab('evaluation')}
              />
              <ActionTile
                tone="amber"
                icon={<ShieldCheck className="h-5 w-5" />}
                title="Invigilation Duties"
                subtitle="View exam hall duties & seating"
                onClick={() => setTab('duties')}
              />
            </div>

            <div className="space-y-5">
              <Card
                title="Upcoming Examination Duties"
                subtitle="Next 3 assigned invigilation slots"
                topAccent="blue"
                action={
                  <button
                    type="button"
                    onClick={() => setTab('duties')}
                    className="text-xs font-semibold text-[#0061F2] hover:underline"
                  >
                    View All
                  </button>
                }
              >
                {!overviewSummary?.upcomingDuties?.length ? (
                  <p className="text-xs text-slate-500">No upcoming invigilation duties scheduled.</p>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {overviewSummary.upcomingDuties.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">
                            {d.subject ? `${d.subject.code} — ` : ''}{d.exam.name}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {d.date} · Room {d.room.roomNumber} · {d.status}
                          </p>
                        </div>
                        {d.status === 'ASSIGNED' ? (
                          <button
                            type="button"
                            disabled={acceptingDutyId === d.id}
                            onClick={() => {
                              setAcceptingDutyId(d.id);
                              void apiRequest(`/invigilation/duties/${d.id}/respond`, {
                                method: 'POST',
                                emailHint: currentUser?.email,
                                body: JSON.stringify({ decision: 'ACCEPTED' }),
                              })
                                .then(() => {
                                  setToast(`Accepted duty in Room ${d.room.roomNumber}.`);
                                  void loadOverviewSummary();
                                })
                                .catch((err) => {
                                  setToast(err instanceof Error ? err.message : 'Unable to accept duty');
                                })
                                .finally(() => setAcceptingDutyId(null));
                            }}
                            className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {acceptingDutyId === d.id ? 'Saving...' : 'Accept'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSeatingDutyId(d.id);
                              setTab('seating');
                            }}
                            className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            View
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <NotificationTimeline
                items={mergedNotifs as never}
                userId={currentUser?.id ?? ''}
                onMarkRead={(id) => {
                  void markBackendNotificationReadApi(id)
                    .then(() =>
                      setBackendNotifs((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n))),
                    )
                    .catch(() => {});
                }}
                onViewAll={() => setTab('notifications')}
              />
            </div>
          </div>
        </div>
      )}

      {/* MY TEACHING SCHEDULE (Published Source of Truth + Attendance Linkage + Change Requests) */}
      {tab === 'schedule' && (
        <div className="space-y-6">
          <SectionHeader
            title="My Published Teaching Timetable"
            description="Reads directly from Admin-published schedules in PostgreSQL. Launch Attendance directly from any scheduled class or request an approved schedule change."
          />
          <Card title={`Weekly Schedule (${timetableEntries.length} Published Classes)`} topAccent="blue">
            {timetableEntries.length === 0 ? (
              <EmptyState title="No published teaching entries" description="Once Admin publishes your batch timetable, scheduled classes appear here." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Day</th>
                    <th className="px-4 py-2.5">Time & Periods</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Batch</th>
                    <th className="px-4 py-2.5">Room / Type</th>
                    <th className="px-4 py-2.5 text-right">Attendance Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {timetableEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-4 py-2.5 font-semibold">{entry.dayOfWeek}</td>
                      <td className="px-4 py-2.5 font-mono">
                        {entry.startTime && entry.endTime ? `${entry.startTime}-${entry.endTime} ` : ''}(P{entry.periodNumbers.join('+')})
                      </td>
                      <td className="px-4 py-2.5 font-medium">{entry.subject.code} — {entry.subject.name}</td>
                      <td className="px-4 py-2.5">{entry.batch.name}</td>
                      <td className="px-4 py-2.5">{entry.roomLabel} · <Badge>{entry.classType}</Badge></td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setRegSubjectId(entry.subject.id);
                            setRegBatchId(entry.batch.id);
                            setRegTimetableEntryId(entry.id);
                            setRegPeriodCount(Math.max(1, entry.periodNumbers.length));
                            const pMatch = periodOptions.find((p) => p.includes(`Period ${entry.periodNumbers[0]}`));
                            if (pMatch) setRegPeriod(pMatch);
                            handleLoadOrResetRegister(entry.subject.id, entry.batch.id);
                            setTab('register');
                          }}
                          className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                        >
                          Mark Attendance
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Request Timetable Change (Requires Admin Approval)" topAccent="amber">
              {timetableEntries.length === 0 ? (
                <EmptyState
                  title="No classes available to reschedule"
                  description="Once Admin publishes your teaching timetable, you can request a slot or room change here."
                />
              ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const targetEntryId = ttReqEntryId || timetableEntries[0]?.id;
                  if (!targetEntryId || !ttReqReason.trim()) {
                    setToast('Select a class and provide a reason.');
                    return;
                  }
                  if (!getStoredApiToken()) {
                    setToast('Backend session required. Please sign in again.');
                    return;
                  }
                  try {
                    await createTimetableChangeRequestApi({
                      entryId: targetEntryId,
                      proposedDay: ttReqDay,
                      proposedPeriods: [Number(ttReqPeriod)],
                      proposedRoom: ttReqRoom.trim() || 'Room A-101',
                      reason: ttReqReason.trim(),
                    });
                    setTtReqReason('');
                    await loadFacultyWorkspace();
                    setToast('Timetable change request sent to Admin for review & conflict validation.');
                  } catch (error) {
                    setToast(error instanceof Error ? error.message : 'Unable to submit timetable change request.');
                  }
                }}
                className="space-y-3 text-xs"
              >
                <div>
                  <label htmlFor="tt-req-entry" className="block font-semibold text-slate-600 mb-1">Scheduled Class</label>
                  <Select
                    id="tt-req-entry"
                    aria-label="Scheduled Timetable Entry"
                    value={ttReqEntryId || timetableEntries[0]?.id || ''}
                    onChange={(e) => {
                      const entryId = e.target.value;
                      setTtReqEntryId(entryId);
                      const hit = timetableEntries.find((x) => x.id === entryId);
                      if (hit?.roomLabel) setTtReqRoom(hit.roomLabel);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                  >
                    {timetableEntries.map((e) => (
                      <option key={e.id} value={e.id}>{e.dayOfWeek} P{e.periodNumbers.join('+')} — {e.subject.code}</option>
                    ))}
                  </Select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="tt-req-day" className="block font-semibold text-slate-600 mb-1">Proposed Day</label>
                    <Select id="tt-req-day" aria-label="Proposed Day" value={ttReqDay} onChange={(e) => setTtReqDay(e.target.value as typeof ttReqDay)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => <option key={d}>{d}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label htmlFor="tt-req-period" className="block font-semibold text-slate-600 mb-1">Period #</label>
                    <input id="tt-req-period" aria-label="Proposed Period" type="number" min={1} max={Math.max(8, periodOptions.length)} value={ttReqPeriod} onChange={(e) => setTtReqPeriod(Number(e.target.value))} placeholder="Period" className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label htmlFor="tt-req-room" className="block font-semibold text-slate-600 mb-1">Room</label>
                    <input id="tt-req-room" aria-label="Proposed Room" value={ttReqRoom} onChange={(e) => setTtReqRoom(e.target.value)} placeholder="Proposed Room" className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                </div>
                <div>
                  <label htmlFor="tt-req-reason" className="block font-semibold text-slate-600 mb-1">Reason</label>
                  <input id="tt-req-reason" aria-label="Reason for Schedule Change" value={ttReqReason} onChange={(e) => setTtReqReason(e.target.value)} placeholder="Reason for schedule change..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                  Submit Change Request
                </button>
              </form>
              )}
            </Card>

            <Card title="My Timetable Change Requests" topAccent="cyan">
              {timetableChangeReqs.length === 0 ? (
                <EmptyState title="No schedule change requests" description="Requests submitted to Admin appear here." />
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {timetableChangeReqs.map((r) => (
                    <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold">{r.proposedDay} P{r.proposedPeriods.join('+')} · {r.proposedRoom}</p>
                        <p className="text-slate-500">{r.reason}</p>
                      </div>
                      <Badge tone={r.status === 'APPROVED' ? 'green' : r.status === 'REJECTED' ? 'red' : 'amber'}>{r.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* SUBJECTS, SYLLABUS & CLASSES */}
      {tab === 'subjects' && (
        <div className="space-y-6">
          <SubTabs
            active={subjectsSub}
            onChange={(id) => setSubjectsSub(id as typeof subjectsSub)}
            tabs={[
              { id: 'subjects', label: 'My Subjects' },
              { id: 'syllabus', label: 'Syllabus Tracker' },
              { id: 'classes', label: 'My Classes & Batches' },
            ]}
          />
          {subjectsSub === 'syllabus' && <SubjectSyllabusTab onToast={setToast} />}
          {subjectsSub === 'subjects' && (
            <div className="space-y-6">
              <SectionHeader title="My Assigned Subjects" description="Official allocations are managed by Admin; faculty cannot self-assign subjects." />
          {myAllocations.length === 0 ? (
            <EmptyState title="No assigned subjects" description="Active subject and batch allocations assigned by Admin appear here." />
          ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {myAllocations.map((a) => {
              const subSessions = attendanceSessions.filter((s) => s.subjectId === a.subjectId && s.batchId === a.batchId);
              return (
                <Card
                  key={a.id}
                  title={`${a.subject.code} — ${a.subject.name}`}
                  topAccent="blue"
                  subtitle={`${a.branch.name} · ${a.semester.label} · ${a.batch.name}`}
                  action={<Badge>Active</Badge>}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>Submitted Sessions: <strong>{subSessions.filter((s) => toUiSessionStatus(s.status) !== 'Draft').length}</strong></span>
                    <button
                      type="button"
                      onClick={() => {
                        setRegSubjectId(a.subjectId);
                        setRegBatchId(a.batchId);
                        handleLoadOrResetRegister(a.subjectId, a.batchId);
                        setTab('register');
                      }}
                      className="rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]"
                    >
                      Go to Register
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
          )}
            </div>
          )}

          {subjectsSub === 'classes' && (() => {
            const byStu = new Map<string, { student: ScopedStudentApi; batchName: string; subjects: Set<string> }>();
            myAllocations
              .filter((a) => classSubFilter === 'all' || a.subjectId === classSubFilter)
              .forEach((a) => {
                (studentsByAllocKey[`${a.subjectId}:${a.batchId}`] ?? []).forEach((st) => {
                  const existing = byStu.get(st.id) ?? { student: st, batchName: a.batch.name, subjects: new Set<string>() };
                  existing.subjects.add(a.subject.code);
                  byStu.set(st.id, existing);
                });
              });
            const cq = classSearch.trim().toLowerCase();
            const filteredRoster = Array.from(byStu.values()).filter(({ student: st, batchName }) =>
              !cq ||
              st.rollNumber.toLowerCase().includes(cq) ||
              st.name.toLowerCase().includes(cq) ||
              batchName.toLowerCase().includes(cq)
            );
            const safeClassPage = Math.min(Math.max(1, classPage), Math.max(1, Math.ceil(filteredRoster.length / classPageSize)));
            const pagedRoster = filteredRoster.slice((safeClassPage - 1) * classPageSize, safeClassPage * classPageSize);
            return (
            <div className="space-y-6">
              <SectionHeader
                title="My Classes & Batches"
                description="Scoped student lists from PostgreSQL: you only see students enrolled in your assigned teaching groups."
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      aria-label="Search enrolled students"
                      value={classSearch}
                      onChange={(e) => {
                        setClassSearch(e.target.value);
                        setClassPage(1);
                      }}
                      placeholder="Search roll no or name..."
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                    <Select
                      aria-label="Filter classes by subject"
                      value={classSubFilter}
                      onChange={(e) => {
                        setClassSubFilter(e.target.value);
                        setClassPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value="all">All Assigned Subjects</option>
                      {mySubjectIds.map((sid) => {
                        const sub = myAllocations.find((a) => a.subjectId === sid)?.subject;
                        return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                      })}
                    </Select>
                  </div>
                }
              />
              <Card title={`Authorized Enrolled Students (${filteredRoster.length})`} topAccent="cyan">
                {filteredRoster.length === 0 ? (
                  <EmptyState
                    title="No enrolled students found"
                    description="Students enrolled in your assigned subjects and batches will appear here."
                  />
                ) : (
                  <>
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Roll Number</th>
                          <th className="px-4 py-2.5">Student Name</th>
                          <th className="px-4 py-2.5">Batch</th>
                          <th className="px-4 py-2.5">Assigned Subjects Enrolled</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {pagedRoster.map(({ student: st, batchName, subjects }) => (
                          <tr key={st.id}>
                            <td className="px-4 py-2.5 font-mono font-semibold">{st.rollNumber}</td>
                            <td className="px-4 py-2.5 font-medium text-slate-900">{st.name}</td>
                            <td className="px-4 py-2.5">{batchName}</td>
                            <td className="px-4 py-2.5 text-slate-600">{Array.from(subjects).join(', ')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </TableWrap>
                    <PaginationBar
                      page={safeClassPage}
                      pageSize={classPageSize}
                      total={filteredRoster.length}
                      itemLabel="student(s)"
                      onPageChange={setClassPage}
                      onPageSizeChange={setClassPageSize}
                    />
                  </>
                )}
              </Card>
            </div>
            );
          })()}
        </div>
      )}

      {/* ASSESSMENTS (Management, Assignments, Documents, Sem 8 Projects) */}
      {tab === 'assessments' && (
        <div className="space-y-6">
          <SubTabs
            active={assessmentsSub}
            onChange={(id) => setAssessmentsSub(id as typeof assessmentsSub)}
            tabs={[
              { id: 'manage', label: 'Assessment Management' },
              { id: 'assignments', label: 'Assignments & Grading', badge: assignments.length },
              { id: 'documents', label: 'Document Requests', badge: pendingSubs.length },
              { id: 'sem8', label: 'Projects & Internships', badge: sem8Projects.length + sem8Internships.length },
            ]}
          />
          {assessmentsSub === 'manage' && (
            <AssessmentManagement
              onToast={setToast}
              onOpenMarks={(assessmentId) => {
                setMarksTargetAssessmentId(assessmentId);
                setRawTab('marks');
                setMarksSub('entry');
              }}
            />
          )}
          {assessmentsSub === 'sem8' && (
            <div className="space-y-6">
              <SectionHeader
                title="Semester 8 — Major Project & Internship Supervision"
                description="Manage project milestones, progress reviews, deliverables, and finalized Internal Assessment marks."
              />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card title={`Supervised Major Projects (${sem8Projects.length})`} topAccent="blue">
              {sem8Projects.length === 0 ? (
                <EmptyState title="No assigned Major Projects" description="Admin assigns Semester 8 Major Project supervision under Academic Configuration." />
              ) : (
                <div className="space-y-4 text-xs">
                  {sem8Projects.map((proj) => {
                    const milestones = proj.milestones ?? [];
                    const reviews = proj.reviews ?? [];
                    const subs = proj.submissions ?? [];
                    const maxMarks = proj.maxMarks ?? 100;
                    const marksVal = projEvalMarks[proj.id] ?? proj.marksAwarded ?? 85;
                    return (
                      <div key={proj.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-900">{proj.title}</p>
                            <p className="text-slate-600">{proj.student.rollNumber} — {proj.student.name} · Domain: {proj.domain ?? 'General'}</p>
                          </div>
                          <Badge tone={proj.status === 'EVALUATED' ? 'green' : 'blue'}>{proj.status}</Badge>
                        </div>

                        <div className="space-y-1">
                          <p className="font-semibold text-slate-700">Milestones ({milestones.length}) &amp; Submissions ({subs.length})</p>
                          {milestones.map((m) => (
                            <p key={m.id} className="text-[11px] text-slate-600">• {m.sortOrder}. {m.title} ({m.status})</p>
                          ))}
                          {subs.map((s) => (
                            <p key={s.id} className="text-[11px] text-blue-700">• [{s.submissionType}] <span className="font-mono">{s.fileName}</span></p>
                          ))}
                          <div className="flex flex-wrap gap-2 pt-1">
                            <input
                              aria-label="New milestone title"
                              value={milestoneTitleByProj[proj.id] ?? ''}
                              onChange={(e) => setMilestoneTitleByProj((p) => ({ ...p, [proj.id]: e.target.value }))}
                              placeholder="New milestone title..."
                              className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2.5 py-1"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const title = (milestoneTitleByProj[proj.id] ?? '').trim();
                                if (!title) {
                                  setToast('Enter a milestone title first.');
                                  return;
                                }
                                try {
                                  await addProjectMilestoneApi(proj.id, { title, sortOrder: milestones.length + 1 });
                                  setMilestoneTitleByProj((p) => ({ ...p, [proj.id]: '' }));
                                  await loadFacultyWorkspace();
                                  setToast('Milestone saved to PostgreSQL.');
                                } catch (err) {
                                  setToast(err instanceof Error ? err.message : 'Unable to save milestone to backend.');
                                }
                              }}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold hover:bg-slate-100"
                            >
                              Add Milestone
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5 border-t border-slate-200 pt-2">
                          <p className="font-semibold text-slate-700">Record Progress Review ({reviews.length} logged)</p>
                          <div className="flex flex-wrap gap-2">
                            <input
                              value={reviewFeedbackByProj[proj.id] ?? ''}
                              onChange={(e) => setReviewFeedbackByProj((p) => ({ ...p, [proj.id]: e.target.value }))}
                              placeholder="Review feedback..."
                              className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1"
                            />
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={reviewPctByProj[proj.id] ?? 60}
                              onChange={(e) => setReviewPctByProj((p) => ({ ...p, [proj.id]: Number(e.target.value) }))}
                              className="w-16 rounded border border-slate-300 bg-white px-2 py-1"
                              title="Progress %"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const fb = (reviewFeedbackByProj[proj.id] ?? '').trim();
                                if (!fb) {
                                  setToast('Enter progress review feedback first.');
                                  return;
                                }
                                const reviewDate = new Date().toISOString().slice(0, 10);
                                const progressPct = reviewPctByProj[proj.id] ?? 60;
                                try {
                                  await addProjectReviewApi(proj.id, {
                                    reviewDate,
                                    feedback: fb,
                                    progressPct,
                                    status: 'SATISFACTORY',
                                  });
                                  setReviewFeedbackByProj((p) => ({ ...p, [proj.id]: '' }));
                                  await loadFacultyWorkspace();
                                  setToast('Progress review saved to PostgreSQL.');
                                } catch (err) {
                                  setToast(err instanceof Error ? err.message : 'Unable to save review to backend.');
                                }
                              }}
                              className="rounded bg-[#0061F2] px-3 py-1 font-semibold text-white"
                            >
                              Save Review
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
                          <span className="font-semibold text-slate-800">Final Evaluation Marks (/ {maxMarks}):</span>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              max={maxMarks}
                              value={marksVal}
                              onChange={(e) => setProjEvalMarks((p) => ({ ...p, [proj.id]: Number(e.target.value) }))}
                              className="w-20 rounded border border-slate-300 bg-white px-2 py-1"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await evaluateMajorProjectApi(proj.id, {
                                    marksAwarded: marksVal,
                                    maxMarks,
                                  });
                                  await loadFacultyWorkspace();
                                  setToast(`Major project evaluated (${marksVal}/${maxMarks}) and synced to IA.`);
                                } catch (err) {
                                  setToast(err instanceof Error ? err.message : 'Unable to evaluate major project in backend.');
                                }
                              }}
                              className="rounded bg-emerald-600 px-3 py-1 font-semibold text-white"
                            >
                              Finalize &amp; Sync IA
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card title={`Supervised Internships (${sem8Internships.length})`} topAccent="amber">
              {sem8Internships.length === 0 ? (
                <EmptyState title="No assigned Internships" description="Verified Semester 8 internships assigned to you appear here." />
              ) : (
                <div className="space-y-4 text-xs">
                  {sem8Internships.map((rec) => {
                    const docs = rec.submissions ?? [];
                    const savedEval = (rec as { evaluations?: Array<{ supervisorMarks?: number; vivaMarks?: number; reportMarks?: number }> }).evaluations?.[0];
                    const vals = internEvalMap[rec.id] ?? (savedEval
                      ? {
                          sup: savedEval.supervisorMarks ?? 35,
                          viva: savedEval.vivaMarks ?? 25,
                          rep: savedEval.reportMarks ?? 25,
                        }
                      : { sup: 35, viva: 25, rep: 25 });
                    return (
                      <div key={rec.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-900">{rec.organizationName} — {rec.roleTitle}</p>
                            <p className="text-slate-600">{rec.student.rollNumber} ({rec.student.name}) · {rec.durationWeeks} weeks</p>
                          </div>
                          <Badge tone={rec.status === 'EVALUATED' ? 'green' : 'amber'}>{rec.status}</Badge>
                        </div>
                        <div className="space-y-1">
                          <p className="font-semibold text-slate-700">Uploaded Documents ({docs.length})</p>
                          {docs.map((d) => (
                            <p key={d.id} className="text-[11px] text-blue-700">• [{d.documentType}] <span className="font-mono">{d.fileName}</span></p>
                          ))}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 border-t border-slate-200 pt-2 items-end">
                          <div>
                            <label className="block text-[10px] text-slate-500">Supervisor (40)</label>
                            <input type="number" min={0} max={40} value={vals.sup} onChange={(e) => setInternEvalMap((p) => ({ ...p, [rec.id]: { ...vals, sup: Number(e.target.value) } }))} className="w-full rounded border border-slate-300 bg-white px-2 py-1" />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500">Viva (30)</label>
                            <input type="number" min={0} max={30} value={vals.viva} onChange={(e) => setInternEvalMap((p) => ({ ...p, [rec.id]: { ...vals, viva: Number(e.target.value) } }))} className="w-full rounded border border-slate-300 bg-white px-2 py-1" />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500">Report (30)</label>
                            <input type="number" min={0} max={30} value={vals.rep} onChange={(e) => setInternEvalMap((p) => ({ ...p, [rec.id]: { ...vals, rep: Number(e.target.value) } }))} className="w-full rounded border border-slate-300 bg-white px-2 py-1" />
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await evaluateInternshipApi(rec.id, {
                                  supervisorMarks: vals.sup,
                                  vivaMarks: vals.viva,
                                  reportMarks: vals.rep,
                                  maxMarks: rec.maxMarks ?? 100,
                                  finalized: true,
                                });
                                await loadFacultyWorkspace();
                                setToast('Internship evaluated and finalized in PostgreSQL.');
                              } catch (err) {
                                setToast(err instanceof Error ? err.message : 'Unable to evaluate internship in backend.');
                              }
                            }}
                            className="rounded bg-emerald-600 px-2.5 py-1.5 font-semibold text-white"
                          >
                            Finalize
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </div>
          )}
        </div>
      )}

      {/* ATTENDANCE (Register, History, Corrections) */}
      {tab === 'attendance' && (
        <div className="space-y-6">
          <SubTabs
            active={attendanceSub}
            onChange={(id) => setAttendanceSub(id as typeof attendanceSub)}
            tabs={[
              { id: 'register', label: 'Attendance Register' },
              { id: 'history', label: 'Attendance History' },
              { id: 'corrections', label: 'Correction Requests', badge: attendanceCorrections.filter((c) => c.status === 'PENDING').length },
            ]}
          />

          {attendanceSub === 'register' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Scope" label="Enrolled Students" value={registerStudents.length} subtext="Matched to subject & batch" accent="blue" icon={<Users className="h-5 w-5" />} />
            <StatCard tag="Marked" label="Present Count" value={registerStudents.filter((s) => marksMap[s.id] === 'Present').length} subtext="Live register tally" accent="green" icon={<CheckSquare className="h-5 w-5" />} />
            <StatCard tag="Marked" label="Absent / Unmarked" value={registerStudents.filter((s) => marksMap[s.id] !== 'Present').length} subtext="All students must be marked" accent="amber" icon={<ClipboardCheck className="h-5 w-5" />} />
          </div>
          <SectionHeader
            title="Attendance Register"
            description="Validates faculty allocation, session date/period, duplicate submission prevention, and unmarked students."
          />
          <Card title="Session Parameters" topAccent="blue">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Assigned Subject</label>
                <Select
                  value={regSubjectId}
                  onChange={(e) => {
                    const nextSubject = e.target.value;
                    // Keep a batch only when this subject is taught to it.
                    const nextBatch = myAllocations.some((a) => a.subjectId === nextSubject && a.batchId === regBatchId)
                      ? regBatchId
                      : (myAllocations.find((a) => a.subjectId === nextSubject)?.batchId ?? '');
                    setRegSubjectId(nextSubject);
                    setRegBatchId(nextBatch);
                    handleLoadOrResetRegister(nextSubject, nextBatch);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {mySubjectIds.map((sid) => {
                    const sub = myAllocations.find((a) => a.subjectId === sid)?.subject;
                    return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                  })}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Assigned Batch</label>
                <Select
                  value={regBatchId}
                  onChange={(e) => {
                    setRegBatchId(e.target.value);
                    handleLoadOrResetRegister(regSubjectId, e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {Array.from(
                    new Set(
                      (myAllocations.some((a) => a.subjectId === regSubjectId)
                        ? myAllocations.filter((a) => a.subjectId === regSubjectId)
                        : myAllocations
                      ).map((a) => a.batchId),
                    ),
                  ).map((bid) => {
                    const alloc = myAllocations.find((a) => a.batchId === bid);
                    const batchName = alloc?.batch?.name ?? 'Batch';
                    const semester = alloc?.batch?.semester?.label ? ` · ${alloc.batch.semester.label}` : '';
                    const branch = alloc?.batch?.branch?.code ? ` · ${alloc.batch.branch.code}` : '';
                    return <option key={bid} value={bid}>{`${batchName}${branch}${semester}`}</option>;
                  })}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Session Date</label>
                <input
                  type="date"
                  value={regDate}
                  onChange={(e) => setRegDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Period ({regPeriodCount} period credit{regPeriodCount > 1 ? 's' : ''})</label>
                <div className="flex flex-wrap gap-2">
                  <Select
                    aria-label="Attendance Period"
                    value={regPeriod}
                    onChange={(e) => setRegPeriod(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    {periodOptions.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </Select>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    title="Period weight (e.g., 2 or 3 for Labs)"
                    value={regPeriodCount}
                    onChange={(e) => setRegPeriodCount(Math.max(1, Number(e.target.value) || 1))}
                    className="w-16 rounded-lg border border-slate-300 px-2 py-2 text-xs text-center font-semibold"
                  />
                </div>
              </div>
            </div>
          </Card>

          <Card
            title={`Enrolled Student Register (${registerStudents.length} Students)`}
            topAccent="amber"
            action={
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const all: Record<string, 'Present'> = {};
                    registerStudents.forEach((s) => { all[s.id] = 'Present'; });
                    setMarksMap(all);
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50"
                >
                  Mark All Present
                </button>
                <button
                  type="button"
                  disabled={attSubmitting}
                  onClick={() => handleSubmitAttendance('Draft')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={attSubmitting}
                  onClick={() => handleSubmitAttendance('Submitted')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                >
                  <CheckSquare className="h-3.5 w-3.5" /> {attSubmitting ? 'Submitting...' : 'Submit Attendance'}
                </button>
              </div>
            }
          >
            {registerStudents.length === 0 ? (
              rosterLoading || !registerRosterKnown ? (
                <p className="py-6 text-center text-xs text-slate-500">Loading enrolled students…</p>
              ) : (
                <EmptyState title="No enrolled students" description="Verify your subject and batch selection matches an active allocation." />
              )
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Roll Number</th>
                    <th className="px-4 py-2.5">Student Name</th>
                    <th className="px-4 py-2.5">Attendance Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {registerStudents.map((st) => {
                    const val = marksMap[st.id] ?? 'Unmarked';
                    return (
                      <tr key={st.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold">{st.rollNumber}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{st.name}</td>
                        <td className="px-4 py-2.5">
                          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 p-0.5 bg-slate-50 gap-0.5">
                            {(['Present', 'Absent', 'Late', 'Medical Leave'] as const).map((status) => (
                              <button
                                key={status}
                                type="button"
                                onClick={() => setMarksMap((p) => ({ ...p, [st.id]: status }))}
                                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                  val === status
                                    ? status === 'Present'
                                      ? 'bg-emerald-600 text-white'
                                      : status === 'Late'
                                      ? 'bg-amber-600 text-white'
                                      : status === 'Medical Leave'
                                      ? 'bg-sky-600 text-white'
                                      : 'bg-rose-600 text-white'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {status}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card
            title="Bulk Attendance CSV Import (Excel/CSV Template)"
            topAccent="cyan"
            subtitle="Validates enrolled Roll Numbers & attendance statuses before populating register. Cannot overwrite Admin-locked sessions."
            action={
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'attendance_template.csv',
                    ['Roll Number', 'Attendance Status'],
                    registerStudents.map((s) => [s.rollNumber, 'Present'])
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Download CSV Template
              </button>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[#0061F2] bg-blue-50/50 px-3 py-1.5 font-semibold text-[#0061F2] hover:bg-blue-50">
                  Upload .xlsx / .csv File
                  <input type="file" accept=".csv,.xlsx" onChange={handleUploadSpreadsheetFile} className="hidden" />
                </label>
                <span className="text-slate-500">Supports Present (P), Absent (A), Late (L), Medical Leave (ML)</span>
              </div>
              <textarea
                rows={4}
                value={attCsvInput}
                onChange={(e) => setAttCsvInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={handleValidateAttendanceCsv} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold hover:bg-slate-50">
                  Validate & Preview Attendance CSV
                </button>
                {attImportPreview && attImportPreview.some((r) => r.valid) && (
                  <button type="button" onClick={handleConfirmAttendanceCsv} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700">
                    Load Valid Rows ({attImportPreview.filter((r) => r.valid).length}/{attImportPreview.length})
                  </button>
                )}
              </div>
              {attImportPreview && (
                <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                  {attImportPreview.map((r, i) => (
                    <div key={i} className="flex items-center justify-between px-3 py-1.5">
                      <span className="font-mono">Row {r.row}: {r.roll} → {r.status ?? '-'}</span>
                      <Badge tone={r.valid ? 'green' : 'red'}>{r.reason}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* ATTENDANCE HISTORY */}
      {attendanceSub === 'history' && (() => {
        const filteredHist = attendanceSessions.filter(
          (s) =>
            (histSubjectFilter === 'all' || s.subjectId === histSubjectFilter) &&
            (!histDateFilter || s.date.slice(0, 10) === histDateFilter)
        );
        const safeHistPage = Math.min(Math.max(1, histPage), Math.max(1, Math.ceil(filteredHist.length / histPageSize)));
        const pagedHist = filteredHist.slice((safeHistPage - 1) * histPageSize, safeHistPage * histPageSize);
        return (
        <div className="space-y-6">
          <SectionHeader
            title="Attendance History"
            description="Review submitted and draft attendance sessions inside your assigned scope."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  aria-label="Filter history by date"
                  value={histDateFilter}
                  onChange={(e) => {
                    setHistDateFilter(e.target.value);
                    setHistPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                {histDateFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistDateFilter('');
                      setHistPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Clear Date
                  </button>
                )}
                <Select
                  aria-label="Filter history by subject"
                  value={histSubjectFilter}
                  onChange={(e) => {
                    setHistSubjectFilter(e.target.value);
                    setHistPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="all">All Subjects</option>
                  {mySubjectIds.map((sid) => {
                    const sub = myAllocations.find((a) => a.subjectId === sid)?.subject;
                    return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                  })}
                </Select>
              </div>
            }
          />
          <Card title={`Recorded Sessions (${filteredHist.length})`} topAccent="blue">
            {filteredHist.length === 0 ? (
              <EmptyState
                title="No attendance sessions found"
                description="Mark attendance in the Register tab or adjust your subject/date filters."
              />
            ) : (
              <>
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Date & Period</th>
                      <th className="px-4 py-2.5">Subject</th>
                      <th className="px-4 py-2.5 text-right">Present</th>
                      <th className="px-4 py-2.5 text-right">Absent</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {pagedHist.map((s) => {
                      const uiStatus = toUiSessionStatus(s.status);
                      const present = s.records.filter((r) => toUiAttendanceLabel(r.status) === 'Present').length;
                      const absent = s.records.filter((r) => toUiAttendanceLabel(r.status) === 'Absent').length;
                      return (
                        <tr key={s.id}>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-900">{s.date.slice(0, 10)}</div>
                            <div className="text-[11px] text-slate-500">{s.period}</div>
                          </td>
                          <td className="px-4 py-2.5">{s.subject.code} — {s.subject.name}</td>
                          <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">{present}</td>
                          <td className="px-4 py-2.5 text-right font-semibold text-rose-700">{absent}</td>
                          <td className="px-4 py-2.5"><Badge>{uiStatus}</Badge></td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => setDetailSessionId(s.id)}
                              className="text-[#0061F2] font-semibold hover:underline"
                            >
                              View Roster
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </TableWrap>
                <PaginationBar
                  page={safeHistPage}
                  pageSize={histPageSize}
                  total={filteredHist.length}
                  itemLabel="session(s)"
                  onPageChange={setHistPage}
                  onPageSizeChange={setHistPageSize}
                />
              </>
            )}
          </Card>
        </div>
        );
      })()}

      {/* CORRECTION REQUESTS */}
      {attendanceSub === 'corrections' && (
        <div className="space-y-6">
          <SectionHeader
            title="Attendance Correction Requests"
            description={`Configured Faculty Correction Window: ${editWindowHours}h before escalation to Super Admin.`}
          />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Request Correction" topAccent="coral" className="lg:col-span-1">
              <form onSubmit={handleSubmitCorrection} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Submitted Session</label>
                  <Select
                    value={corrSessionId}
                    onChange={(e) => {
                      setCorrSessionId(e.target.value);
                      const targetSess = attendanceSessions.find((x) => x.id === e.target.value);
                      if (targetSess?.records[0]) setCorrStudentId(targetSess.records[0].studentId);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {attendanceSessions
                      .filter((s) => toUiSessionStatus(s.status) !== 'Draft')
                      .map((s) => (
                        <option key={s.id} value={s.id}>{s.date.slice(0, 10)} · {s.subject.code} · {s.period}</option>
                      ))}
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Student</label>
                  <Select
                    value={corrStudentId}
                    onChange={(e) => setCorrStudentId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">Select student...</option>
                    {(attendanceSessions.find((s) => s.id === corrSessionId)?.records ?? []).map((r) => (
                      <option key={r.studentId} value={r.studentId}>{r.student.rollNumber} — {r.student.name}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Corrected Status</label>
                  <Select
                    value={corrNewStatus}
                    onChange={(e) => setCorrNewStatus(e.target.value as Exclude<AttendanceRecordStatus, 'Unmarked'>)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="Present">Present</option>
                    <option value="Absent">Absent</option>
                    <option value="Late">Late</option>
                    <option value="Medical Leave">Medical Leave</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Reason</label>
                  <textarea
                    rows={2}
                    value={corrReason}
                    onChange={(e) => setCorrReason(e.target.value)}
                    placeholder="Reason for correction..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <button type="submit" className="w-full rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Submit Correction
                </button>
              </form>
            </Card>

            <Card title="Correction Audit Trail" topAccent="blue" className="lg:col-span-2">
              {attendanceCorrections.length === 0 ? (
                <EmptyState
                  title="No correction requests yet"
                  description="Submitted attendance correction requests and their review status appear here."
                />
              ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Student</th>
                    <th className="px-3 py-2">Subject</th>
                    <th className="px-3 py-2">Change</th>
                    <th className="px-3 py-2">Reason</th>
                    <th className="px-3 py-2">Status / Window</th>
                    <th className="px-3 py-2 text-right">Faculty Window Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {attendanceCorrections.map((c) => {
                    const sess = attendanceSessions.find((x) => x.id === c.sessionId);
                    const isLocked = sess ? toUiSessionStatus(sess.status) === 'Locked' : false;
                    const submittedMs = sess?.submittedAt ? Date.parse(sess.submittedAt) : NaN;
                    const windowExpired = renderNow > 0 && Number.isFinite(submittedMs) && renderNow - submittedMs > editWindowHours * 3600 * 1000;
                    const escalated = isLocked || windowExpired || c.reviewLevel === 'ADMIN';
                    return (
                      <tr key={c.id}>
                        <td className="px-3 py-2 font-medium">{c.student.rollNumber} — {c.student.name}</td>
                        <td className="px-3 py-2">{c.subject.code}</td>
                        <td className="px-3 py-2">{toUiAttendanceLabel(c.originalStatus)} → <strong>{toUiAttendanceLabel(c.correctedStatus)}</strong></td>
                        <td className="px-3 py-2 text-slate-600">{c.reason}</td>
                        <td className="px-3 py-2">
                          <Badge>{c.status}</Badge>
                          <span className="ml-1 text-[10px] text-slate-500">
                            ({isLocked ? 'Locked → Admin' : windowExpired ? `${editWindowHours}h Expired → Admin` : `Within ${editWindowHours}h Faculty Window`})
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {c.status === 'PENDING' && !escalated && (
                            <div className="inline-flex gap-1">
                              <button type="button" onClick={() => handleFacultyReviewCorrection(c.id, 'Approved')} className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white">Approve</button>
                              <button type="button" onClick={() => handleFacultyReviewCorrection(c.id, 'Rejected')} className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white">Reject</button>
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
        </div>
          )}
        </div>
      )}

      {/* ASSIGNMENTS & GRADING (mounted inside Assessments tab) */}
      {tab === 'assessments' && assessmentsSub === 'assignments' && (
          <div className="space-y-6">
            <SectionHeader
              title="Assignment Management & Internal Assessment Grading"
              description="Create individual assignments mapped to Internal Assessment components, grant individual extensions, evaluate submissions, and publish marks to Examination."
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <Card title="Create & Assign Work" topAccent="blue" className="lg:col-span-1">
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Assignment Title *</label>
                    <input value={asgnTitle} onChange={(e) => setAsgnTitle(e.target.value)} placeholder="e.g. DBMS Normalization Task 2" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Subject</label>
                      <Select
                        value={asgnSubjectId}
                        onChange={(e) => {
                          const nextSid = e.target.value;
                          setAsgnSubjectId(nextSid);
                          const validBatches = myAllocations.filter((a) => a.subjectId === nextSid);
                          if (validBatches.length > 0 && !validBatches.some((a) => a.batchId === asgnBatchId)) {
                            setAsgnBatchId(validBatches[0].batchId);
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                      >
                        {mySubjectIds.map((sid) => {
                          const sub = myAllocations.find((a) => a.subjectId === sid)?.subject;
                          return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                        })}
                      </Select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Batch</label>
                      <Select value={asgnBatchId} onChange={(e) => setAsgnBatchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                        {batchesForAsgnSubject.map((bat) => (
                          <option key={bat.id} value={bat.id}>{bat.name}</option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Internal Assessment Component ({allocMatch?.semester.label ?? 'Exam Module'})</label>
                    <Select value={asgnIaComponentId || subjectComponents[0]?.id || ''} onChange={(e) => setAsgnIaComponentId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {subjectComponents.length === 0 ? (
                        <option value="">No component configured by Examination</option>
                      ) : (
                        subjectComponents.map((c) => (
                          <option key={c.id} value={c.id}>{c.name} ({c.componentType} · Max {c.maxMarks})</option>
                        ))
                      )}
                    </Select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Max Marks</label>
                      <input type="number" min={1} max={100} value={asgnMaxMarks} onChange={(e) => setAsgnMaxMarks(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Due Date</label>
                      <input type="date" value={asgnDueDate} onChange={(e) => setAsgnDueDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Max MB</label>
                      <input type="number" min={1} max={50} value={asgnMaxMb} onChange={(e) => setAsgnMaxMb(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] font-medium text-slate-700">
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" checked={asgnAllowResubmit} onChange={(e) => setAsgnAllowResubmit(e.target.checked)} />
                      Allow Resubmission
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" checked={asgnAllowLate} onChange={(e) => setAsgnAllowLate(e.target.checked)} />
                      Allow Late Turn-In
                    </label>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Reference Attachment (Optional)</label>
                    <input type="file" onChange={(e) => setAsgnAttachment(e.target.files?.[0] ?? null)} className="w-full text-[11px] text-slate-600" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Instructions</label>
                    <textarea rows={2} value={asgnDesc} onChange={(e) => setAsgnDesc(e.target.value)} placeholder="Requirements & deliverables..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                    <label className="flex items-center gap-2 font-semibold text-slate-700">
                      <input type="checkbox" checked={asgnAssignAll} onChange={(e) => setAsgnAssignAll(e.target.checked)} />
                      Assign to all {eligibleBatchStudents.length} enrolled students in batch
                    </label>
                    {!asgnAssignAll && (
                      <div className="max-h-24 overflow-y-auto space-y-1 pl-1">
                        {eligibleBatchStudents.map((st) => (
                          <label key={st.id} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={asgnSelectedStudents.includes(st.id)}
                              onChange={(e) =>
                                setAsgnSelectedStudents((prev) =>
                                  e.target.checked ? [...prev, st.id] : prev.filter((x) => x !== st.id)
                                )
                              }
                            />
                            <span>{st.rollNumber} — {st.name}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => handleCreateAssignment(false)} className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50">
                      Save Draft
                    </button>
                    <button type="button" onClick={() => handleCreateAssignment(true)} className="flex-1 rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white hover:bg-[#0052CC]">
                      Publish
                    </button>
                  </div>
                </div>
              </Card>

              <div className="lg:col-span-2 space-y-6">
                <Card
                  title="Submissions Overview, Individual Extensions & Grading"
                  topAccent="amber"
                  action={
                    <Select
                      value={activeAsgn?.id ?? ''}
                      onChange={(e) => setActiveAsgnId(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
                    >
                      {myAssignments.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title} [{a.status} · {a.maxMarks} marks]
                        </option>
                      ))}
                    </Select>
                  }
                >
                  {!activeAsgn ? (
                    <EmptyState title="No assignments yet" description="Create and publish an assignment to collect submissions and grade." />
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs border border-slate-200">
                        <span>
                          Due: <strong>{activeAsgn.dueDate}</strong> · Max Marks: <strong>{activeAsgn.maxMarks}</strong> · Component:{' '}
                          <strong>{activeAsgn.internalComponent?.name ?? 'Unmapped'}</strong> · Late:{' '}
                          <strong>{activeAsgn.allowLateSubmission ? 'Allowed' : 'Blocked'}</strong>
                        </span>
                        {activeAsgn.status === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => void handlePublishActiveAssignment(activeAsgn.id, activeAsgn.title)}
                            className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                          >
                            Publish Now
                          </button>
                        )}
                      </div>

                      <TableWrap>
                        <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2">Student</th>
                            <th className="px-3 py-2">Submission & Files</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2">Marks & Feedback</th>
                            <th className="px-3 py-2 text-right">Evaluate</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {activeAsgnSubmissions.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                                No enrolled student recipients mapped to this assignment yet.
                              </td>
                            </tr>
                          ) : (
                          activeAsgnSubmissions.map((row) => {
                            const r = row.recipient;
                            const latest = row.latestSubmission;
                            const ev = row.evaluation;
                            const draftInput = gradeInputs[r.studentId] ?? {
                              marks: ev ? String(ev.marksAwarded) : '',
                              feedback: ev?.feedback ?? '',
                            };
                            const effDeadline = r.individualDeadline ?? activeAsgn.dueDate;
                            const isMissing = !latest && renderNow > 0 && Date.parse(`${effDeadline}T23:59:59Z`) < renderNow;
                            const displayStatus = isMissing ? 'Missing' : ev?.evaluationStatus === 'PUBLISHED' ? 'Evaluated' : r.submissionStatus;
                            return (
                              <tr key={r.id}>
                                <td className="px-3 py-2">
                                  <p className="font-medium text-slate-900">{r.student.rollNumber} — {r.student.name}</p>
                                  {r.individualDeadline && <p className="text-[10px] text-amber-700">Extended: {r.individualDeadline}</p>}
                                </td>
                                <td className="px-3 py-2">
                                  {latest ? (
                                    <div className="space-y-1">
                                      <p className="text-[10px] text-slate-500">v{latest.versionNumber} · {String(latest.submittedAt).slice(0, 16).replace('T', ' ')}</p>
                                      {latest.files.map((f) => (
                                        <button
                                          key={f.id}
                                          type="button"
                                          onClick={() =>
                                            void openProtectedFile(f.signedUrl, f.fileName).catch((err) =>
                                              setToast(err instanceof Error ? err.message : 'Download failed')
                                            )
                                          }
                                          className="block font-mono text-[#0052CC] hover:underline text-left"
                                        >
                                          Download: {f.fileName}
                                        </button>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">No upload</span>
                                  )}
                                </td>
                                <td className="px-3 py-2">
                                  <Badge tone={displayStatus === 'Evaluated' ? 'green' : displayStatus === 'Missing' ? 'red' : displayStatus === 'LATE_SUBMITTED' ? 'amber' : 'blue'}>
                                    {displayStatus}
                                  </Badge>
                                  {ev && <p className="text-[10px] text-slate-500 mt-0.5">{ev.evaluationStatus}</p>}
                                </td>
                                <td className="px-3 py-2 space-y-1">
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="number"
                                      min={0}
                                      max={activeAsgn.maxMarks}
                                      placeholder={`/${activeAsgn.maxMarks}`}
                                      value={draftInput.marks}
                                      onChange={(e) =>
                                        setGradeInputs((prev) => ({
                                          ...prev,
                                          [r.studentId]: { ...draftInput, marks: e.target.value },
                                        }))
                                      }
                                      className="w-16 rounded border border-slate-300 px-2 py-1"
                                    />
                                    <input
                                      placeholder="Feedback..."
                                      value={draftInput.feedback}
                                      onChange={(e) =>
                                        setGradeInputs((prev) => ({
                                          ...prev,
                                          [r.studentId]: { ...draftInput, feedback: e.target.value },
                                        }))
                                      }
                                      className="w-32 rounded border border-slate-300 px-2 py-1"
                                    />
                                  </div>
                                </td>
                                <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleSaveEvaluation(r.studentId, draftInput.marks, draftInput.feedback, 'Finalized')}
                                    className="rounded border border-slate-300 px-2 py-1 font-semibold hover:bg-slate-50"
                                  >
                                    Finalize
                                  </button>
                                  {ev && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          if (ev.evaluationStatus === 'DRAFT') {
                                            await finalizeAssignmentEvaluationApi(ev.id);
                                          }
                                          await publishAssignmentEvaluationApi(ev.id);
                                          await refreshActiveAsgnSubmissions(activeAsgn.id);
                                          setToast(`Published & synced ${r.student.rollNumber} marks to Internal Assessment.`);
                                        } catch (err) {
                                          setToast(err instanceof Error ? err.message : 'Unable to publish evaluation to backend.');
                                        }
                                      }}
                                      className="rounded bg-emerald-600 px-2 py-1 font-semibold text-white hover:bg-emerald-700"
                                    >
                                      {ev.evaluationStatus === 'PUBLISHED' ? 'Re-Sync IA' : 'Publish & Sync'}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                          )}
                        </tbody>
                      </TableWrap>

                      <form onSubmit={handleGrantExtension} className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-lg border border-amber-200 bg-amber-50/40 p-3 text-xs">
                        <Select value={extStudentId} onChange={(e) => setExtStudentId(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5">
                          <option value="">Extend Deadline For...</option>
                          {activeAsgnSubmissions.map((row) => (
                            <option key={row.recipient.studentId} value={row.recipient.studentId}>
                              {row.recipient.student.rollNumber} — {row.recipient.student.name}
                            </option>
                          ))}
                        </Select>
                        <input type="date" value={extDate} onChange={(e) => setExtDate(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                        <input value={extReason} onChange={(e) => setExtReason(e.target.value)} placeholder="Extension reason..." className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                        <button type="submit" className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700">
                          Grant Extension
                        </button>
                      </form>
                    </div>
                  )}
                </Card>
              </div>
            </div>
          </div>
      )}

      {/* DOCUMENT REQUESTS & REVIEWS (mounted inside Assessments tab) */}
      {tab === 'assessments' && assessmentsSub === 'documents' && (
        <div className="space-y-6">
          <SectionHeader title="Academic Document Requests & Reviews" description="Request lab reports or assignments from assigned students and review uploaded files." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Create Document Request" topAccent="blue" className="lg:col-span-1">
              <form onSubmit={handleCreateDocRequest} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Title</label>
                  <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="e.g. OS Scheduling Lab" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Assigned Subject</label>
                  <Select value={docSubjectId} onChange={(e) => setDocSubjectId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                    {mySubjectIds.map((sid) => {
                      const sub = myAllocations.find((a) => a.subjectId === sid)?.subject;
                      return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                    })}
                  </Select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Deadline</label>
                    <input type="date" value={docDeadline} onChange={(e) => setDocDeadline(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Formats</label>
                    <input value={docFormats} onChange={(e) => setDocFormats(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Instructions</label>
                  <textarea rows={2} value={docDesc} onChange={(e) => setDocDesc(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                </div>
                <button type="submit" className="w-full rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Publish Document Request
                </button>
              </form>
              {docRequests.length > 0 && (
                <div className="mt-4 border-t border-slate-200 pt-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-slate-700">Published Requests ({docRequests.length})</p>
                    {docRequests.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setDocShowAll((p) => !p)}
                        className="font-semibold text-[#0061F2] hover:underline"
                      >
                        {docShowAll ? 'Show less' : `Show all (${docRequests.length})`}
                      </button>
                    )}
                  </div>
                  {(docShowAll ? docRequests : docRequests.slice(0, 5)).map((r) => (
                    <div key={r.id} className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                      <p className="font-medium text-slate-900">{r.title}</p>
                      <p className="text-[11px] text-slate-500">Due {r.deadline} · {r.allowedFormats}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card
              title="Student Submissions Review Queue"
              topAccent="amber"
              className="lg:col-span-2"
              action={
                <div className="flex flex-wrap gap-1">
                  {(['ALL', 'SUBMITTED', 'APPROVED', 'REJECTED'] as const).map((statusOpt) => (
                    <button
                      key={statusOpt}
                      type="button"
                      onClick={() => setDocSubStatusFilter(statusOpt)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        docSubStatusFilter === statusOpt
                          ? 'bg-[#0061F2] text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {statusOpt === 'ALL' ? 'All' : statusOpt === 'SUBMITTED' ? 'Pending' : statusOpt === 'APPROVED' ? 'Approved' : 'Rejected'}
                    </button>
                  ))}
                </div>
              }
            >
              {(() => {
                const filteredDocSubs = docSubmissions.filter(
                  (sub) => docSubStatusFilter === 'ALL' || sub.status === docSubStatusFilter
                );
                if (filteredDocSubs.length === 0) {
                  return (
                    <EmptyState
                      title={docSubmissions.length === 0 ? 'No submissions yet' : 'No matching submissions'}
                      description={
                        docSubmissions.length === 0
                          ? 'Uploaded student documents appear here for approval or rejection.'
                          : `No document submissions with status "${docSubStatusFilter.toLowerCase()}".`
                      }
                    />
                  );
                }
                return (
                <div className="space-y-3">
                  {filteredDocSubs.map((sub) => {
                    const req = sub.request ?? docRequests.find((r) => r.id === sub.requestId);
                    return (
                      <div key={sub.id} className="rounded-lg border border-slate-200 p-3.5 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900">{req?.title ?? 'Document Request'}</p>
                            <p className="text-slate-500">
                              {sub.student?.rollNumber} — {sub.student?.name} · File: <span className="font-mono">{sub.fileName}</span> ({sub.fileSizeKb} KB)
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {sub.signedUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  void openProtectedFile(sub.signedUrl, sub.fileName).catch((err) =>
                                    setToast(err instanceof Error ? err.message : 'Unable to open file')
                                  )
                                }
                                className="rounded border border-[#0061F2] px-2.5 py-1 font-semibold text-[#0061F2] hover:bg-blue-50"
                              >
                                View / Download File
                              </button>
                            )}
                            <Badge tone={sub.status === 'APPROVED' ? 'green' : sub.status === 'REJECTED' ? 'red' : 'amber'}>{sub.status}</Badge>
                          </div>
                        </div>
                        {sub.status === 'SUBMITTED' && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                              value={reviewRemarks[sub.id] ?? ''}
                              onChange={(e) => setReviewRemarks((p) => ({ ...p, [sub.id]: e.target.value }))}
                              placeholder="Optional review remarks..."
                              className="w-full sm:w-auto sm:flex-1 sm:min-w-[180px] min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => handleReviewSubmission(sub.id, 'Approved')}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewSubmission(sub.id, 'Rejected')}
                              className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
                            >
                              Reject
                            </button>
                          </div>
                        )}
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

      {/* MARKS, EVALUATION & EXAMINER SUBMISSION */}
      <KeepAliveTab active={tab === 'marks'}>
          <SubTabs
            active={marksSub}
            onChange={(id) => setMarksSub(id as typeof marksSub)}
            tabs={[
              { id: 'workspace', label: 'Examiner Workspace' },
              { id: 'entry', label: 'Marks Entry & Gradebook', badge: overviewSummary?.badges.pendingMarksEntry ?? 0 },
              { id: 'evaluation', label: 'Script Evaluation', badge: overviewSummary?.badges.pendingScripts ?? 0 },
              { id: 'revaluation', label: 'Revaluation Requests', badge: overviewSummary?.badges.pendingRevaluations ?? 0 },
              { id: 'external', label: 'External Examiner Marks' },
            ]}
          />
          <KeepAliveTab active={marksSub === 'workspace'}>
            <ExaminerWorkspacePanel onToast={setToast} onNavigate={setTab} />
          </KeepAliveTab>
          <KeepAliveTab active={marksSub === 'entry'}>
            <MarksEntryGradebook initialAssessmentId={marksTargetAssessmentId} onToast={setToast} />
          </KeepAliveTab>
          <KeepAliveTab active={marksSub === 'evaluation'}>
            <ExaminationEvaluation onToast={setToast} />
          </KeepAliveTab>
          <KeepAliveTab active={marksSub === 'revaluation'}>
            <RevaluationRequests onToast={setToast} />
          </KeepAliveTab>
          <KeepAliveTab active={marksSub === 'external'}>
            <FacultyExternalMarksPanel onToast={setToast} />
          </KeepAliveTab>
        </KeepAliveTab>
      {/* EXAM DUTIES & SEATING */}
      <KeepAliveTab active={tab === 'duties'}>
          <SubTabs
            active={dutiesSub}
            onChange={(id) => setDutiesSub(id as 'duties' | 'seating' | 'exam_schedule' | 'remuneration')}
            tabs={[
              { id: 'duties', label: 'Invigilation Duties', badge: overviewSummary?.badges.dutiesAwaitingResponse ?? 0 },
              { id: 'seating', label: 'Room & Seating Details' },
              { id: 'exam_schedule', label: 'Exam Schedule & Calendar' },
              { id: 'remuneration', label: 'Examiner Remuneration' },
            ]}
          />
          <KeepAliveTab active={dutiesSub === 'duties'}>
            <InvigilationDuties
              onToast={setToast}
              onOpenSeating={(dutyId) => {
                setSeatingDutyId(dutyId);
                setDutiesSub('seating');
              }}
            />
          </KeepAliveTab>
          <KeepAliveTab active={dutiesSub === 'seating'}>
            <RoomSeatingDetails initialDutyId={seatingDutyId} onToast={setToast} />
          </KeepAliveTab>
          <KeepAliveTab active={dutiesSub === 'exam_schedule'}>
            <PublishedScheduleAndCalendarPanel persona="faculty" />
          </KeepAliveTab>
          <KeepAliveTab active={dutiesSub === 'remuneration'}>
            <FacultyRemuneration onToast={setToast} />
          </KeepAliveTab>
      </KeepAliveTab>

      {/* ANALYTICS & REPORTS */}
      <KeepAliveTab active={tab === 'analytics'}>
          <SubTabs
            active={analyticsSub}
            onChange={(id) => setAnalyticsSub(id as typeof analyticsSub)}
            tabs={[
              { id: 'analytics', label: 'Academic Analytics' },
              { id: 'reports', label: 'Reports & Downloads' },
            ]}
          />
          <KeepAliveTab active={analyticsSub === 'analytics'}>
            <AcademicAnalytics />
          </KeepAliveTab>
          <KeepAliveTab active={analyticsSub === 'reports'}>
            <ReportsDownloads onToast={setToast} />
          </KeepAliveTab>
      </KeepAliveTab>

      {/* NOTIFICATIONS & STUDENT QUERIES */}
      {tab === 'notifications' && (
        <div className="space-y-6">
          <SubTabs
            active={notificationsSub}
            onChange={(id) => setNotificationsSub(id as typeof notificationsSub)}
            tabs={[
              { id: 'alerts', label: 'Alerts & Circulars', badge: unreadCount },
              { id: 'queries', label: 'Student Queries', badge: overviewSummary?.badges.openQueries ?? 0 },
            ]}
          />
          {notificationsSub === 'alerts' && (() => {
            const visibleNotifs = mergedNotifs.filter((n) => {
              if (notifFilter === 'unread') {
                return !(n.readBy ?? []).includes(currentUser?.id ?? '');
              }
              return true;
            });
            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <SectionHeader title="Faculty Notifications" description="Duty assignments, evaluation reminders, revaluation alerts, correction updates, and circulars." />
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setNotifFilter('all')}
                        className={`rounded-md px-2.5 py-1 font-semibold ${notifFilter === 'all' ? 'bg-[#0061F2] text-white' : 'text-slate-600 hover:bg-slate-50'}`}
                      >
                        All ({mergedNotifs.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setNotifFilter('unread')}
                        className={`rounded-md px-2.5 py-1 font-semibold ${notifFilter === 'unread' ? 'bg-[#0061F2] text-white' : 'text-slate-600 hover:bg-slate-50'}`}
                      >
                        Unread ({unreadCount})
                      </button>
                    </div>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        disabled={markingAllRead}
                        onClick={() => {
                          const unreadIds = mergedNotifs
                            .filter((n) => !(n.readBy ?? []).includes(currentUser?.id ?? ''))
                            .map((n) => n.id);
                          if (unreadIds.length === 0) return;
                          setMarkingAllRead(true);
                          void Promise.allSettled(unreadIds.map((id) => markBackendNotificationReadApi(id)))
                            .then(() => {
                              setBackendNotifs((prev) =>
                                prev.map((x) => (unreadIds.includes(x.id) ? { ...x, read: true } : x))
                              );
                              setToast('All notifications marked as read.');
                            })
                            .finally(() => setMarkingAllRead(false));
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {markingAllRead ? 'Marking...' : 'Mark All Read'}
                      </button>
                    )}
                  </div>
                </div>
                {visibleNotifs.length === 0 ? (
                  <EmptyState
                    title={notifFilter === 'unread' ? 'All caught up' : 'No notifications'}
                    description={notifFilter === 'unread' ? 'You have no unread alerts or circulars.' : 'Alerts, duty notices, and academic circulars will appear here.'}
                  />
                ) : (
                  visibleNotifs.map((n) => {
                    const unread = !(n.readBy ?? []).includes(currentUser?.id ?? '');
                    return (
                      <div key={n.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-slate-900">{n.title}</span>
                          <Badge>{n.type}</Badge>
                        </div>
                        <p className="mt-1.5 text-slate-600">{n.message}</p>
                        {unread && (
                          <button
                            type="button"
                            onClick={() => {
                              void markBackendNotificationReadApi(n.id)
                                .then(() =>
                                  setBackendNotifs((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x))),
                                )
                                .catch(() => {});
                            }}
                            className="mt-2 font-semibold text-[#0061F2] hover:underline"
                          >
                            Mark as read
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            );
          })()}
          {notificationsSub === 'queries' && <StudentQueries onToast={setToast} />}
        </div>
      )}

      {/* PROFILE & SETTINGS */}
      {tab === 'profile' && (
        <div className="space-y-6">
          <SubTabs
            active={profileSub}
            onChange={(id) => setProfileSub(id as typeof profileSub)}
            tabs={[
              { id: 'profile', label: 'My Profile' },
              { id: 'settings', label: 'Settings & Security' },
            ]}
          />
          {profileSub === 'profile' && (
        <div className="space-y-6">
          <SectionHeader title="Faculty Profile" description="Official department and allocation records are Admin-controlled." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Official Institutional Record" topAccent="blue">
              <dl className="space-y-3 text-xs">
                <div><dt className="text-slate-500">Faculty Code</dt><dd className="font-mono font-semibold">{faculty.facultyCode}</dd></div>
                <div><dt className="text-slate-500">Name</dt><dd className="font-semibold">{faculty.name}</dd></div>
                <div><dt className="text-slate-500">Department</dt><dd>{faculty.department?.name ?? 'Department'}</dd></div>
                <div><dt className="text-slate-500">Designation</dt><dd>{faculty.designation}</dd></div>
                <div><dt className="text-slate-500">Institutional Email</dt><dd>{faculty.institutionalEmail}</dd></div>
              </dl>
            </Card>
            <Card title="Update Permitted Contact Number" topAccent="amber">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const mobileErr = validateMobileValue(facMobile, 'Mobile number');
                  if (mobileErr) {
                    setToast(mobileErr);
                    return;
                  }
                  setSavingMobile(true);
                  try {
                    await updateMyFacultyMobileApi(facMobile.trim());
                    await loadFacultyWorkspace();
                    setToast('Faculty contact number updated in PostgreSQL.');
                  } catch (error) {
                    setToast(error instanceof Error ? error.message : 'Unable to update faculty contact number.');
                  } finally {
                    setSavingMobile(false);
                  }
                }}
                className="space-y-3"
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Mobile Number</label>
                  <input value={facMobile} onChange={(e) => setFacMobile(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <button type="submit" disabled={savingMobile} className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                  {savingMobile ? 'Saving...' : 'Save Mobile'}
                </button>
              </form>
            </Card>
          </div>
        </div>
          )}
          {profileSub === 'settings' && <FacultySettings onToast={setToast} />}
        </div>
      )}

      {/* SESSION ROSTER MODAL (Direct Edit Allowed Before Admin Lock) */}
      <Modal open={!!detailSessionId} onClose={() => setDetailSessionId(null)} title="Session Attendance Roster & Direct Edit">
        {(() => {
          const s = attendanceSessions.find((x) => x.id === detailSessionId);
          if (!s) return null;
          const uiStatus = toUiSessionStatus(s.status);
          const isLocked = uiStatus === 'Locked';
          return (
            <div className="space-y-3">
              <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${isLocked ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  {isLocked ? <><Lock className="h-3.5 w-3.5" /> Locked by Admin ({s.lockedBy ?? 'Admin'}) — Direct Edits Blocked</> : `Session Status: ${uiStatus} — Assigned Faculty may edit directly until Admin locks`}
                </span>
              </div>
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Roll No</th>
                    <th className="px-3 py-2">Student Name</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Edit (Pre-Lock)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {s.records.map((rec) => {
                    const uiLabel = toUiAttendanceLabel(rec.status);
                    return (
                      <tr key={rec.id}>
                        <td className="px-3 py-2 font-mono">{rec.student.rollNumber}</td>
                        <td className="px-3 py-2">{rec.student.name}</td>
                        <td className="px-3 py-2">
                          <Badge tone={uiLabel === 'Present' ? 'green' : uiLabel === 'Late' ? 'amber' : uiLabel === 'Medical Leave' ? 'blue' : 'red'}>
                            {uiLabel}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {!isLocked && (
                            <div className="inline-flex flex-wrap gap-1 justify-end">
                              {(['Present', 'Absent', 'Late', 'Medical Leave'] as const).map((nextSt) => (
                                <button
                                  key={nextSt}
                                  type="button"
                                  disabled={uiLabel === nextSt || rosterEditBusyId === rec.id}
                                  onClick={() => handleEditRecordInRoster(s.id, rec.id, nextSt)}
                                  className="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-semibold disabled:opacity-40 hover:bg-slate-100"
                                >
                                  {nextSt}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            </div>
          );
        })()}
      </Modal>
    </DashboardShell>
  );
}
