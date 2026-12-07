'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { AcademicAnalytics } from '@/components/faculty/AcademicAnalytics';
import { AssessmentManagement } from '@/components/faculty/AssessmentManagement';
import { ExaminationEvaluation } from '@/components/faculty/ExaminationEvaluation';
import { FacultySettings } from '@/components/faculty/FacultySettings';
import { InvigilationDuties } from '@/components/faculty/InvigilationDuties';
import { MarksEntryGradebook } from '@/components/faculty/MarksEntryGradebook';
import { ReportsDownloads } from '@/components/faculty/ReportsDownloads';
import { RevaluationRequests } from '@/components/faculty/RevaluationRequests';
import { RoomSeatingDetails } from '@/components/faculty/RoomSeatingDetails';
import { StudentQueries } from '@/components/faculty/StudentQueries';
import { SubjectSyllabusTab } from '@/components/faculty/SubjectSyllabusTab';
import { PublishedScheduleAndCalendarPanel } from '@/components/calendar/PublishedScheduleAndCalendarPanel';
import { FacultyExternalMarksPanel } from '@/components/exam/FacultyExternalMarksPanel';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
import {
  ActionTile,
  Badge,
  Card,
  EmptyState,
  Modal,
  NotificationTimeline,
  SectionHeader,
  StatCard,
  SubTabs,
  TableWrap,
  Toast,
  WelcomeBanner,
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
  evaluateAssignmentApi,
  evaluateInternshipApi,
  evaluateMajorProjectApi,
  finalizeAssignmentEvaluationApi,
  getStoredApiToken,
  getAssignmentSubmissionsApi,
  getMyFacultyTimetableApi,
  grantAssignmentExtensionApi,
  listAttendanceCorrectionsApi,
  listAttendanceSessionsApi,
  listDocumentRequestsApi,
  listDocumentSubmissionsApi,
  listFacultyAssignmentsApi,
  listInternshipsAdminApi,
  listMajorProjectsAdminApi,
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
  isNotificationVisibleToUser,
  normalizeAttendanceStatusLabel,
  parseAttendanceSpreadsheetFile,
  uid,
} from '@/lib/cmsUtils';
import type { AssignmentItem, AttendanceRecordStatus } from '@/types/cms';

const PERIODS = [
  'Period 1 (09:00 - 10:00)',
  'Period 2 (10:00 - 11:00)',
  'Period 3 (11:15 - 12:15)',
  'Period 4 (13:15 - 14:15)',
  'Period 5 (14:15 - 15:15)',
];

function toAttendanceStatusCode(status: AttendanceRecordStatus): string {
  if (status === 'Absent') return 'ABSENT';
  if (status === 'Late') return 'LATE';
  if (status === 'On Duty') return 'ON_DUTY';
  if (status === 'Medical Leave') return 'MEDICAL_LEAVE';
  if (status === 'Unmarked') return 'UNMARKED';
  return 'PRESENT';
}

export default function FacultyDashboardPage() {
  const {
    state,
    currentUser,
    updateState,
    markNotificationRead,
    publishAssignmentEvaluation,
    addProjectMilestone,
    addProjectReview,
    evaluateMajorProject,
    evaluateInternshipRecord,
  } = useCms();
  const [tab, setRawTab] = useState('overview');
  const [subjectsSub, setSubjectsSub] = useState<'subjects' | 'syllabus' | 'classes'>('subjects');
  const [attendanceSub, setAttendanceSub] = useState<'register' | 'history' | 'corrections'>('register');
  const [assessmentsSub, setAssessmentsSub] = useState<'manage' | 'assignments' | 'documents' | 'sem8'>('manage');
  const [marksSub, setMarksSub] = useState<'entry' | 'evaluation' | 'revaluation' | 'external'>('entry');
  const [dutiesSub, setDutiesSub] = useState<'duties' | 'seating' | 'exam_schedule'>('duties');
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
  const [overviewSummary, setOverviewSummary] = useState<OverviewSummary | null>(null);

  const setTab = useCallback((next: string) => {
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
    } else if (next === 'evaluation') {
      setRawTab('marks');
      setMarksSub('evaluation');
    } else if (next === 'revaluation') {
      setRawTab('marks');
      setMarksSub('revaluation');
    } else if (next === 'seating') {
      setRawTab('duties');
      setDutiesSub('seating');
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

  const loadOverviewSummary = useCallback(async () => {
    if (!currentUser?.email) return;
    try {
      const data = await apiRequest<OverviewSummary>('/faculty/overview-summary', { emailHint: currentUser.email });
      setOverviewSummary(data);
    } catch {
      // Ignore if backend unavailable
    }
  }, [currentUser]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const param = new URLSearchParams(window.location.search).get('tab');
    if (!param) return;
    const id = window.setTimeout(() => setTab(param), 0);
    return () => window.clearTimeout(id);
  }, [setTab]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadOverviewSummary();
    }, 0);
    const onAuthReady = () => void loadOverviewSummary();
    window.addEventListener('ashoka-auth-ready', onAuthReady);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('ashoka-auth-ready', onAuthReady);
    };
  }, [loadOverviewSummary]);

  const [toast, setToast] = useState<string | null>(null);
  const [renderNow, setRenderNow] = useState(0);
  React.useEffect(() => {
    const id = window.setTimeout(() => setRenderNow(Date.now()), 0);
    return () => window.clearTimeout(id);
  }, []);

  const [backendFaculty, setBackendFaculty] = useState<(typeof state.faculty)[number] | null>(null);

  const stateFaculty = state.faculty.find(
    (f) =>
      f.id === currentUser?.refId ||
      (currentUser?.email ? f.institutionalEmail.toLowerCase() === currentUser.email.toLowerCase() : false) ||
      (currentUser?.name ? f.name.toLowerCase() === currentUser.name.toLowerCase() : false),
  );
  const faculty = stateFaculty ?? backendFaculty ?? undefined;

  useEffect(() => {
    if (stateFaculty || !currentUser || currentUser.role !== 'faculty') return;
    let cancelled = false;
    void apiRequest<{
      id: string;
      facultyCode: string;
      name: string;
      institutionalEmail: string;
      mobile: string;
      departmentId: string;
      designation: string;
      status: string;
    }>('/faculty/me', { emailHint: currentUser.email })
      .then((res) => {
        if (!cancelled && res?.id) {
          setBackendFaculty({
            id: res.id,
            facultyCode: res.facultyCode,
            name: res.name,
            institutionalEmail: res.institutionalEmail,
            mobile: res.mobile,
            departmentId: res.departmentId,
            designation: res.designation,
            status: res.status === 'Inactive' ? 'Inactive' : 'Active',
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [stateFaculty, currentUser]);
  const myAllocations = state.facultyAllocations.filter(
    (a) => a.facultyId === faculty?.id && a.status === 'Active'
  );
  const mySubjectIds = Array.from(new Set(myAllocations.map((a) => a.subjectId)));

  // Attendance Register state
  const [regSubjectId, setRegSubjectId] = useState(myAllocations[0]?.subjectId ?? '');
  const [regBatchId, setRegBatchId] = useState(myAllocations[0]?.batchId ?? '');
  const [regTimetableEntryId, setRegTimetableEntryId] = useState('');
  const [regDate, setRegDate] = useState('2026-11-30');
  const [regPeriod, setRegPeriod] = useState(PERIODS[0]);
  const [regPeriodCount, setRegPeriodCount] = useState(1);
  const [marksMap, setMarksMap] = useState<Record<string, AttendanceRecordStatus>>({});

  // History filter & detail modal
  const [histSubjectFilter, setHistSubjectFilter] = useState('all');
  const [detailSessionId, setDetailSessionId] = useState<string | null>(null);

  // Correction modal state
  const [corrSessionId, setCorrSessionId] = useState(
    state.attendanceSessions.find((s) => s.facultyId === faculty?.id)?.id ?? ''
  );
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
  const [docSubjectId, setDocSubjectId] = useState(myAllocations[0]?.subjectId ?? '');
  const [docDeadline, setDocDeadline] = useState('2026-12-12');
  const [docFormats, setDocFormats] = useState('PDF');
  const [reviewRemarks, setReviewRemarks] = useState<Record<string, string>>({});

  // Profile mobile edit
  const [facMobile, setFacMobile] = useState(faculty?.mobile ?? '');

  // Bulk attendance CSV/XLSX import
  const [attCsvInput, setAttCsvInput] = useState('24CSE001,Present\n24CSE002,Absent\n24CSE003,On Duty\n24CSE004,Late');
  const [attImportPreview, setAttImportPreview] = useState<
    Array<{ row: number; roll: string; status?: Exclude<AttendanceRecordStatus, 'Unmarked'>; studentId?: string; valid: boolean; reason: string }> | null
  >(null);

  // Schedule change request state
  const [ttReqEntryId, setTtReqEntryId] = useState('');
  const [ttReqDay, setTtReqDay] = useState<'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday'>('Friday');
  const [ttReqPeriod, setTtReqPeriod] = useState(2);
  const [ttReqRoom, setTtReqRoom] = useState('Room A-102');
  const [ttReqReason, setTtReqReason] = useState('');

  // Classes filter
  const [classSubFilter, setClassSubFilter] = useState('all');

  // Assignment Management state
  const [asgnTitle, setAsgnTitle] = useState('');
  const [asgnDesc, setAsgnDesc] = useState('');
  const [asgnSubjectId, setAsgnSubjectId] = useState(myAllocations[0]?.subjectId ?? '');
  const [asgnBatchId, setAsgnBatchId] = useState(myAllocations[0]?.batchId ?? '');
  const [asgnIaComponentId, setAsgnIaComponentId] = useState('');
  const [asgnMaxMarks, setAsgnMaxMarks] = useState(20);
  const [asgnDueDate, setAsgnDueDate] = useState('2026-12-10');
  const [asgnMaxMb, setAsgnMaxMb] = useState(10);
  const [asgnAttachment, setAsgnAttachment] = useState<File | null>(null);
  const [asgnAssignAll, setAsgnAssignAll] = useState(true);
  const [asgnSelectedStudents, setAsgnSelectedStudents] = useState<string[]>([]);
  const [activeAsgnId, setActiveAsgnId] = useState<string>((state.assignments ?? [])[0]?.id ?? '');
  const [extStudentId, setExtStudentId] = useState('');
  const [extDate, setExtDate] = useState('2026-12-14');
  const [extReason, setExtReason] = useState('');
  const [gradeInputs, setGradeInputs] = useState<Record<string, { marks: string; feedback: string }>>({});

  const registerStudents = useMemo(
    () =>
      state.students.filter(
        (s) =>
          s.status === 'Active' &&
          s.batchId === regBatchId &&
          s.enrolledSubjectIds.includes(regSubjectId)
      ),
    [state.students, regBatchId, regSubjectId]
  );

  const myNotifs = useMemo(
    () =>
      faculty
        ? state.notifications.filter((n) =>
            isNotificationVisibleToUser(n, {
              role: 'faculty',
              currentUserRefId: currentUser?.refId,
              faculty,
              facultyAllocations: state.facultyAllocations,
              branches: state.branches,
            }),
          )
        : [],
    [state.notifications, currentUser?.refId, faculty, state.facultyAllocations, state.branches],
  );
  const mergedNotifs = useMemo(() => {
    const backendItems = (overviewSummary?.notifications ?? []).map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      type: (n.type === 'EXAM' ? 'Exam' : n.type === 'ATTENDANCE' ? 'Attendance' : 'General') as 'Exam' | 'Fee' | 'Attendance' | 'Document' | 'General',
      targetRoles: ['faculty'] as const,
      createdBy: n.createdBy,
      createdAt: n.createdAt,
      readBy: n.readStates?.length ? [currentUser?.id ?? ''] : [],
    }));
    const seenIds = new Set(backendItems.map((x) => x.id));
    return [...backendItems, ...myNotifs.filter((m) => !seenIds.has(m.id))];
  }, [overviewSummary?.notifications, myNotifs, currentUser?.id]);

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

  const mySessions = state.attendanceSessions.filter((s) => s.facultyId === faculty.id);
  const myCorrections = state.attendanceCorrections.filter(
    (c) => mySubjectIds.includes(c.subjectId) || c.requestedBy === faculty.name
  );
  const pendingSubs = state.documentSubmissions.filter((sub) => {
    const req = state.documentRequests.find((r) => r.id === sub.requestId);
    return req && (!req.subjectId || mySubjectIds.includes(req.subjectId)) && sub.status === 'Submitted';
  });
  const unreadCount = myNotifs.filter((n) => !(n.readBy ?? []).includes(currentUser?.id ?? '')).length;

  const mySupervisedProjects = (state.majorProjects ?? []).filter((p) =>
    (state.projectSupervisors ?? []).some((ps) => ps.majorProjectId === p.id && ps.facultyId === faculty.id && ps.isActive)
  );
  const mySupervisedInternships = (state.internshipRecords ?? []).filter((r) =>
    (state.internshipSupervisors ?? []).some((isup) => isup.internshipRecordId === r.id && isup.facultyId === faculty.id && isup.isActive)
  );
  const myElectiveOptions = (state.electiveOptions ?? []).filter((o) => o.facultyId === faculty.id && o.isActive);

  const totalNotifBadge = unreadCount + (overviewSummary?.badges.openQueries ?? 0);
  const totalMarksBadge =
    (overviewSummary?.badges.pendingMarksEntry ?? 0) +
    (overviewSummary?.badges.pendingScripts ?? 0) +
    (overviewSummary?.badges.pendingRevaluations ?? 0);

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'schedule', label: 'My Teaching Timetable', icon: <Calendar className="h-4 w-4" /> },
    { id: 'subjects', label: 'Subjects & Syllabus', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="h-4 w-4" />, badge: myCorrections.filter((c) => c.status === 'Pending').length },
    { id: 'assessments', label: 'Assessments', icon: <FileText className="h-4 w-4" />, badge: pendingSubs.length + mySupervisedProjects.length + mySupervisedInternships.length },
    { id: 'marks', label: 'Marks & Examiner Submission', icon: <FileSpreadsheet className="h-4 w-4" />, badge: totalMarksBadge },
    { id: 'duties', label: 'Exam Duties & Seating', icon: <ShieldCheck className="h-4 w-4" />, badge: overviewSummary?.badges.dutiesAwaitingResponse ?? 0 },
    { id: 'analytics', label: 'Analytics & Reports', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" />, badge: totalNotifBadge },
    { id: 'profile', label: 'Profile & Settings', icon: <User className="h-4 w-4" /> },
  ];

  const handleLoadOrResetRegister = (subjectId: string, batchId: string) => {
    const enrolled = state.students.filter(
      (s) => s.status === 'Active' && s.batchId === batchId && s.enrolledSubjectIds.includes(subjectId)
    );
    const initial: Record<string, AttendanceRecordStatus> = {};
    enrolled.forEach((s) => {
      initial[s.id] = 'Present';
    });
    setMarksMap(initial);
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

    const existingSession = state.attendanceSessions.find(
      (s) =>
        s.subjectId === regSubjectId &&
        s.batchId === regBatchId &&
        s.date === regDate &&
        s.period === regPeriod
    );
    if (existingSession?.status === 'Locked') {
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

    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const subName = state.subjects.find((s) => s.id === regSubjectId)?.code ?? regSubjectId;
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    let persistedSessionId: string | undefined;
    try {
      const saved = await createAttendanceSessionApi({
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
      persistedSessionId = saved.id;
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to save attendance to the backend.');
      return;
    }

    const directEditDiffs =
      existingSession?.status === 'Submitted'
        ? Object.entries(finalRecords)
            .filter(([sid, st]) => existingSession.records[sid] && existingSession.records[sid] !== st)
            .map(([sid, st]) => ({
              studentId: sid,
              oldStatus: existingSession.records[sid],
              newStatus: st,
              changedBy: faculty.name,
              changedAt: ts,
              reason: 'Direct edit before Admin lock',
            }))
        : [];

    updateState((prev) => ({
      ...prev,
      attendanceSessions: [
        {
          id: persistedSessionId ?? existingSession?.id ?? uid('att'),
          facultyId: faculty.id,
          subjectId: regSubjectId,
          batchId: regBatchId,
          timetableEntryId: regTimetableEntryId || existingSession?.timetableEntryId,
          date: regDate,
          period: regPeriod,
          periodCount: Math.max(1, Number(regPeriodCount) || 1),
          status: mode,
          submittedAt: mode === 'Submitted' ? existingSession?.submittedAt ?? ts : undefined,
          records: finalRecords,
          recordHistory: [...(existingSession?.recordHistory ?? []), ...directEditDiffs],
        },
        ...prev.attendanceSessions.filter((s) => s.id !== existingSession?.id),
      ],
      auditLogs: [
        {
          id: uid('aud'),
          actor: faculty.name,
          role: 'faculty',
          action: existingSession?.status === 'Submitted' ? 'EDIT_SUBMITTED_BEFORE_LOCK' : mode === 'Submitted' ? 'SUBMIT_ATTENDANCE' : 'SAVE_ATTENDANCE_DRAFT',
          module: 'Attendance',
          details: `${subName} · ${regDate} · ${regPeriod} (${regPeriodCount} period(s), ${registerStudents.length} students)`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));

    setToast(
      mode === 'Submitted'
        ? 'Attendance submitted! Editable until Admin locks the session. Synced to Student & Eligibility.'
        : 'Attendance saved as draft.'
    );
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
    const existingSession = state.attendanceSessions.find(
      (s) => s.subjectId === regSubjectId && s.batchId === regBatchId && s.date === regDate && s.period === regPeriod
    );
    if (existingSession?.status === 'Locked') {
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

  const handleEditRecordInRoster = async (sessionId: string, studentId: string, newStatus: Exclude<AttendanceRecordStatus, 'Unmarked'>) => {
    const sess = state.attendanceSessions.find((x) => x.id === sessionId);
    if (!sess) return;
    if (sess.status === 'Locked') {
      setToast('Locked by Admin: Cannot edit directly.');
      return;
    }
    const oldStatus = sess.records[studentId];
    if (oldStatus === newStatus) return;
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    try {
      await createAttendanceSessionApi({
        subjectId: sess.subjectId,
        batchId: sess.batchId,
        timetableEntryId: sess.timetableEntryId,
        date: sess.date,
        period: sess.period,
        periodCount: sess.periodCount,
        status: sess.status === 'Submitted' ? 'SUBMITTED' : 'DRAFT',
        records: Object.entries({ ...sess.records, [studentId]: newStatus }).map(([recordStudentId, status]) => ({
          studentId: recordStudentId,
          status: toAttendanceStatusCode(status),
        })),
      });
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to update attendance in the backend.');
      return;
    }
    updateState((prev) => ({
      ...prev,
      attendanceSessions: prev.attendanceSessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              records: { ...s.records, [studentId]: newStatus },
              recordHistory: [
                ...(s.recordHistory ?? []),
                {
                  studentId,
                  oldStatus,
                  newStatus,
                  changedBy: faculty.name,
                  changedAt: ts,
                  reason: 'Direct edit before Admin lock',
                },
              ],
            }
          : s
      ),
      auditLogs: [
        {
          id: uid('aud'),
          actor: faculty.name,
          role: 'faculty',
          action: 'EDIT_ATTENDANCE_BEFORE_LOCK',
          module: 'Attendance',
          details: `Session ${sess.date} (${sess.period}): ${oldStatus} -> ${newStatus}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    setToast(`Updated status (${oldStatus} → ${newStatus}) and recorded audit history.`);
  };

  const handleFacultyReviewCorrection = async (corrId: string, decision: 'Approved' | 'Rejected') => {
    const corr = state.attendanceCorrections.find((c) => c.id === corrId);
    if (!corr) return;
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    try {
      const backendCorrections = await listAttendanceCorrectionsApi();
      let backendCorrection = backendCorrections.find((item) => item.id === corrId);
      if (!backendCorrection) {
        const localSession = state.attendanceSessions.find((session) => session.id === corr.sessionId);
        if (localSession) {
          const backendSessions = await listAttendanceSessionsApi(localSession.subjectId, localSession.batchId);
          const backendSession = backendSessions.find(
            (session) => session.date.slice(0, 10) === localSession.date.slice(0, 10) && session.period === localSession.period,
          );
          backendCorrection = backendCorrections.find(
            (item) =>
              item.sessionId === backendSession?.id &&
              item.studentId === corr.studentId &&
              item.correctedStatus === toAttendanceStatusCode(corr.correctedStatus) &&
              item.reason === corr.reason,
          );
        }
      }
      if (!backendCorrection) throw new Error('Correction request is not available in the backend.');
      await reviewAttendanceCorrectionApi(backendCorrection.id, decision === 'Approved' ? 'APPROVED' : 'REJECTED');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to review correction in the backend.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => ({
      ...prev,
      attendanceCorrections: prev.attendanceCorrections.map((c) =>
        c.id === corrId ? { ...c, status: decision, reviewedBy: faculty.name, reviewedAt: ts } : c
      ),
      attendanceSessions:
        decision === 'Approved'
          ? prev.attendanceSessions.map((s) =>
              s.id === corr.sessionId ? { ...s, records: { ...s.records, [corr.studentId]: corr.correctedStatus } } : s
            )
          : prev.attendanceSessions,
    }));
    setToast(`Faculty correction ${decision.toLowerCase()} within edit window.`);
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    const session = state.attendanceSessions.find((s) => s.id === corrSessionId);
    if (!session) {
      setToast('Select a valid submitted session.');
      return;
    }
    const orig = session.records[corrStudentId];
    if (!orig || orig === 'Unmarked') {
      setToast('Selected student has no submitted record in this session.');
      return;
    }
    if (orig === corrNewStatus) {
      setToast('New status matches existing status.');
      return;
    }
    if (!corrReason.trim()) {
      setToast('Please enter a reason for this attendance correction.');
      return;
    }

    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const direct = state.settings.facultyDirectCorrection;
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    let correctionId = uid('corr');
    try {
      const backendSessions = await listAttendanceSessionsApi(session.subjectId, session.batchId);
      const backendSession = backendSessions.find(
        (item) => item.date.slice(0, 10) === session.date.slice(0, 10) && item.period === session.period,
      );
      if (!backendSession) throw new Error('Attendance session is not available in the backend.');
      const created = await createAttendanceCorrectionApi({
        sessionId: backendSession.id,
        studentId: corrStudentId,
        correctedStatus: toAttendanceStatusCode(corrNewStatus),
        reason: corrReason.trim(),
      });
      correctionId = created.id;
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to submit correction to the backend.');
      return;
    }

    updateState((prev) => ({
      ...prev,
      attendanceSessions: direct
        ? prev.attendanceSessions.map((s) =>
            s.id === session.id
              ? { ...s, records: { ...s.records, [corrStudentId]: corrNewStatus } }
              : s
          )
        : prev.attendanceSessions,
      attendanceCorrections: [
        {
          id: correctionId,
          sessionId: session.id,
          studentId: corrStudentId,
          subjectId: session.subjectId,
          originalStatus: orig,
          correctedStatus: corrNewStatus,
          reason: corrReason.trim(),
          requestedBy: faculty.name,
          requestedAt: ts,
          status: direct ? 'Approved' : 'Pending',
          reviewedBy: direct ? faculty.name : undefined,
          reviewedAt: direct ? ts : undefined,
        },
        ...prev.attendanceCorrections,
      ],
      notifications: [
        {
          id: uid('notif'),
          title: direct ? 'Attendance Correction Applied' : 'New Attendance Correction Request',
          message: `${faculty.name} requested ${orig} → ${corrNewStatus} for session ${session.date}.`,
          type: 'Attendance',
          targetRoles: ['admin', 'faculty'],
          createdBy: faculty.name,
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));

    setCorrReason('');
    setToast(
      direct
        ? 'Direct correction applied per institutional policy.'
        : 'Correction request sent to Admin Attendance Monitoring for approval.'
    );
  };

  const handleCreateDocRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) {
      setToast('Enter a title for the document request.');
      return;
    }
    const alloc = myAllocations.find((a) => a.subjectId === docSubjectId);
    const ts = new Date().toISOString().slice(0, 10);
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    let requestId = uid('dreq');
    try {
      const created = await createDocumentRequestApi({
        title: docTitle.trim(),
        description: docDesc.trim() || 'Academic submission requested by faculty.',
        category: 'Academic Assignment',
        subjectId: docSubjectId || undefined,
        targetBatchId: alloc?.batchId,
        deadline: docDeadline,
        allowedFormats: docFormats,
        maxSizeMb: 5,
      });
      requestId = created.id;
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to create document request in the backend.');
      return;
    }
    updateState((prev) => ({
      ...prev,
      documentRequests: [
        {
          id: requestId,
          title: docTitle.trim(),
          description: docDesc.trim() || 'Academic submission requested by faculty.',
          category: 'Academic Assignment',
          subjectId: docSubjectId,
          targetBatchId: alloc?.batchId,
          deadline: docDeadline,
          allowedFormats: docFormats,
          maxSizeMb: 5,
          createdBy: faculty.name,
          createdAt: ts,
        },
        ...prev.documentRequests,
      ],
      notifications: [
        {
          id: uid('notif'),
          title: `New Document Request: ${docTitle.trim()}`,
          message: `${faculty.name} requested submission by ${docDeadline}.`,
          type: 'Document',
          targetRoles: ['student'],
          createdBy: faculty.name,
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));
    setDocTitle('');
    setDocDesc('');
    setToast('Document request published to Student Dashboard.');
  };

  const handleReviewSubmission = async (subId: string, decision: 'Approved' | 'Rejected') => {
    const remarks = reviewRemarks[subId] ?? '';
    if (!getStoredApiToken()) {
      setToast('Backend session required. Please sign in again.');
      return;
    }
    try {
      const submission = state.documentSubmissions.find((item) => item.id === subId);
      const localRequest = state.documentRequests.find((item) => item.id === submission?.requestId);
      if (!submission || !localRequest) throw new Error('Document submission is no longer available.');
      const [backendRequests, backendSubmissions] = await Promise.all([
        listDocumentRequestsApi(),
        listDocumentSubmissionsApi(),
      ]);
      const backendRequest = backendRequests.find(
        (item) =>
          item.id === localRequest.id ||
          (item.title === localRequest.title &&
          item.category === localRequest.category &&
            item.subjectId === localRequest.subjectId &&
          item.targetBatchId === localRequest.targetBatchId &&
          item.deadline.slice(0, 10) === localRequest.deadline.slice(0, 10)),
      );
      const backendSubmission = backendSubmissions.find(
        (item) =>
          (item.id === subId ||
            (backendRequest?.id === item.requestId && item.fileName === submission.fileName)) &&
          item.studentId === submission.studentId,
      );
      if (!backendSubmission) throw new Error('Document submission is not available in the backend.');
      await reviewDocumentSubmissionApi(backendSubmission.id, {
        status: decision === 'Approved' ? 'APPROVED' : 'REJECTED',
        remarks: remarks || (decision === 'Approved' ? 'Verified' : 'Please resubmit'),
        allowResubmit: decision === 'Rejected',
      });
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to review submission in the backend.');
      return;
    }
    updateState((prev) => ({
      ...prev,
      documentSubmissions: prev.documentSubmissions.map((s) =>
        s.id === subId ? { ...s, status: decision, remarks: remarks || (decision === 'Approved' ? 'Verified' : 'Please resubmit') } : s
      ),
    }));
    setToast(`Submission marked as ${decision}.`);
  };

  const resolveBackendAssignmentId = async (assignment: AssignmentItem): Promise<string> => {
    const assignments = await listFacultyAssignmentsApi();
    const backendAssignment = assignments.find(
      (item) =>
        item.id === assignment.id ||
        (item.title === assignment.title &&
          item.subjectId === assignment.subjectId &&
          item.batchId === assignment.batchId &&
          item.dueDate.slice(0, 10) === assignment.dueDate.slice(0, 10)),
    );
    if (!backendAssignment) throw new Error('Assignment is not available in the backend.');
    return backendAssignment.id;
  };

  const dept = state.departments.find((d) => d.id === faculty.departmentId);

  return (
    <DashboardShell role="faculty" navItems={navItems} activeTab={tab} onSelectTab={setTab}>
      <Toast message={toast} onClear={() => setToast(null)} />

      {/* PUBLISHED EXAMINATION SCHEDULE & ACADEMIC CALENDAR */}
      {tab === 'exam_schedule' && <PublishedScheduleAndCalendarPanel persona="faculty" />}
      {tab === 'external_marks' && <FacultyExternalMarksPanel onToast={setToast} />}

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* FIRST IMPACT: Interactive KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard
              tag="Teaching"
              label="Assigned Subjects"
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
              value={mySessions.filter((s) => s.status === 'Submitted').length}
              subtext="Synced to Student & Eligibility"
              progress={
                mySessions.length > 0
                  ? Math.round((mySessions.filter((s) => s.status === 'Submitted').length / mySessions.length) * 100)
                  : 100
              }
              icon={<ClipboardCheck className="h-5 w-5" />}
              accent="amber"
              onClick={() => setTab('history')}
            />
            <StatCard
              tag="Corrections"
              label="Pending Correction Requests"
              value={myCorrections.filter((c) => c.status === 'Pending').length}
              subtext={`${myCorrections.length} total correction logs`}
              progress={
                myCorrections.length > 0
                  ? Math.round((myCorrections.filter((c) => c.status !== 'Pending').length / myCorrections.length) * 100)
                  : 100
              }
              icon={<FileEdit className="h-5 w-5" />}
              accent="coral"
              onClick={() => setTab('corrections')}
            />
            <StatCard
              tag="Documents"
              label="Pending Student Reviews"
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
            subtitle={`${dept?.name} · ${faculty.designation}`}
            meta={`Faculty ID: ${faculty.facultyCode} · Status: ${faculty.status}`}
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
                {myAllocations.map((a) => {
                  const sub = state.subjects.find((s) => s.id === a.subjectId);
                  const bat = state.batches.find((b) => b.id === a.batchId);
                  const count = mySessions.filter(
                    (s) => s.subjectId === a.subjectId && s.batchId === a.batchId && s.status === 'Submitted'
                  ).length;
                  return (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 p-3 hover:border-[#0061F2]/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {sub?.code} — {sub?.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {a.className} ({bat?.name}) · {count} submitted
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
                })}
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
                subtitle={`${mySessions.length} recorded sessions`}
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
                            onClick={() => {
                              void apiRequest(`/invigilation/duties/${d.id}/respond`, {
                                method: 'POST',
                                emailHint: currentUser?.email,
                                body: JSON.stringify({ decision: 'ACCEPTED' }),
                              })
                                .then(() => {
                                  setToast(`Accepted duty in Room ${d.room.roomNumber}.`);
                                  void loadOverviewSummary();
                                })
                                .catch(() => setTab('duties'));
                            }}
                            className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            Accept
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
                items={mergedNotifs as unknown as typeof myNotifs}
                userId={currentUser?.id ?? ''}
                onMarkRead={(id) => {
                  markNotificationRead(id);
                  void apiRequest(`/notifications/${id}/read`, { method: 'POST', emailHint: currentUser?.email }).catch(() => {});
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
            description="Reads from Admin-published schedules. Launch Attendance directly from any scheduled class or request an approved schedule change."
          />
          {(() => {
            const publishedVerIds = new Set(
              (state.classTimetableVersions ?? []).filter((v) => v.status === 'Published').map((v) => v.id)
            );
            const myEntries = (state.classTimetableEntries ?? []).filter(
              (e) => e.facultyId === faculty.id && publishedVerIds.has(e.versionId)
            );
            const myChangeReqs = (state.timetableChangeRequests ?? []).filter((r) =>
              myEntries.some((e) => e.id === r.entryId)
            );
            return (
              <>
                <Card title={`Weekly Schedule (${myEntries.length} Published Classes)`} topAccent="blue">
                  {myEntries.length === 0 ? (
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
                        {myEntries.map((entry) => {
                          const sub = state.subjects.find((s) => s.id === entry.subjectId);
                          const bat = state.batches.find((b) => b.id === entry.batchId);
                          return (
                            <tr key={entry.id}>
                              <td className="px-4 py-2.5 font-semibold">{entry.dayOfWeek}</td>
                              <td className="px-4 py-2.5 font-mono">{entry.startTime}-{entry.endTime} (P{entry.periodNumbers.join('+')})</td>
                              <td className="px-4 py-2.5 font-medium">{sub?.code} — {sub?.name}</td>
                              <td className="px-4 py-2.5">{bat?.name}</td>
                              <td className="px-4 py-2.5">{entry.roomLabel} · <Badge>{entry.classType}</Badge></td>
                              <td className="px-4 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRegSubjectId(entry.subjectId);
                                    setRegBatchId(entry.batchId);
                                    setRegTimetableEntryId(entry.id);
                                    setRegPeriodCount(Math.max(1, entry.periodNumbers.length));
                                    const pMatch = PERIODS.find((p) => p.includes(`Period ${entry.periodNumbers[0]}`));
                                    if (pMatch) setRegPeriod(pMatch);
                                    handleLoadOrResetRegister(entry.subjectId, entry.batchId);
                                    setTab('register');
                                  }}
                                  className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                                >
                                  Mark Attendance
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                  )}
                </Card>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <Card title="Request Timetable Change (Requires Admin Approval)" topAccent="amber">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const targetEntryId = ttReqEntryId || myEntries[0]?.id;
                        if (!targetEntryId || !ttReqReason.trim()) {
                          setToast('Select a class and provide a reason.');
                          return;
                        }
                        if (!getStoredApiToken()) {
                          setToast('Backend session required. Please sign in again.');
                          return;
                        }
                        let timetableRequestId = uid('ttcr');
                        try {
                          const selectedEntry = myEntries.find((entry) => entry.id === targetEntryId);
                          const timetable = await getMyFacultyTimetableApi();
                          const backendEntry = timetable.entries.find(
                            (entry) =>
                              entry.id === targetEntryId ||
                              (selectedEntry &&
                                entry.subject.id === selectedEntry.subjectId &&
                                entry.dayOfWeek === selectedEntry.dayOfWeek &&
                                entry.periodNumbers.join(',') === selectedEntry.periodNumbers.join(',')),
                          );
                          if (!backendEntry) throw new Error('Selected timetable entry is not available in the backend.');
                          const created = await createTimetableChangeRequestApi({
                            entryId: backendEntry.id,
                            proposedDay: ttReqDay,
                            proposedPeriods: [Number(ttReqPeriod)],
                            proposedRoom: ttReqRoom.trim() || 'Room A-101',
                            reason: ttReqReason.trim(),
                          });
                          timetableRequestId = created.id;
                        } catch (error) {
                          setToast(error instanceof Error ? error.message : 'Unable to submit timetable change request.');
                          return;
                        }
                        const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
                        updateState((prev) => ({
                          ...prev,
                          timetableChangeRequests: [
                            {
                              id: timetableRequestId,
                              entryId: targetEntryId,
                              requestedBy: faculty.name,
                              proposedDay: ttReqDay,
                              proposedPeriods: [Number(ttReqPeriod)],
                              proposedRoom: ttReqRoom.trim() || 'Room A-101',
                              reason: ttReqReason.trim(),
                              status: 'Pending',
                            },
                            ...(prev.timetableChangeRequests ?? []),
                          ],
                          notifications: [
                            {
                              id: uid('notif'),
                              title: 'Timetable Change Request Submitted',
                              message: `${faculty.name} requested moving class to ${ttReqDay} Period ${ttReqPeriod} (${ttReqRoom}).`,
                              type: 'General',
                              targetRoles: ['admin'],
                              createdBy: faculty.name,
                              createdAt: ts,
                              readBy: [],
                            },
                            ...prev.notifications,
                          ],
                        }));
                        setTtReqReason('');
                        setToast('Timetable change request sent to Admin for review & conflict validation.');
                      }}
                      className="space-y-3 text-xs"
                    >
                      <select value={ttReqEntryId || myEntries[0]?.id || ''} onChange={(e) => setTtReqEntryId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                        {myEntries.map((e) => {
                          const sub = state.subjects.find((s) => s.id === e.subjectId);
                          return <option key={e.id} value={e.id}>{e.dayOfWeek} P{e.periodNumbers.join('+')} — {sub?.code}</option>;
                        })}
                      </select>
                      <div className="grid grid-cols-3 gap-2">
                        <select value={ttReqDay} onChange={(e) => setTtReqDay(e.target.value as typeof ttReqDay)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                          {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => <option key={d}>{d}</option>)}
                        </select>
                        <input type="number" min={1} max={6} value={ttReqPeriod} onChange={(e) => setTtReqPeriod(Number(e.target.value))} placeholder="Period" className="rounded-lg border border-slate-300 px-2.5 py-2" />
                        <input value={ttReqRoom} onChange={(e) => setTtReqRoom(e.target.value)} placeholder="Proposed Room" className="rounded-lg border border-slate-300 px-2.5 py-2" />
                      </div>
                      <input value={ttReqReason} onChange={(e) => setTtReqReason(e.target.value)} placeholder="Reason for schedule change..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                      <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                        Submit Change Request
                      </button>
                    </form>
                  </Card>

                  <Card title="My Timetable Change Requests" topAccent="cyan">
                    {myChangeReqs.length === 0 ? (
                      <EmptyState title="No schedule change requests" description="Requests submitted to Admin appear here." />
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs">
                        {myChangeReqs.map((r) => (
                          <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                            <div>
                              <p className="font-semibold">{r.proposedDay} P{r.proposedPeriods.join('+')} · {r.proposedRoom}</p>
                              <p className="text-slate-500">{r.reason}</p>
                            </div>
                            <Badge tone={r.status === 'Approved' ? 'green' : r.status === 'Rejected' ? 'red' : 'amber'}>{r.status}</Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              </>
            );
          })()}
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
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {myAllocations.map((a) => {
              const sub = state.subjects.find((s) => s.id === a.subjectId);
              const bat = state.batches.find((b) => b.id === a.batchId);
              const br = state.branches.find((b) => b.id === a.branchId);
              const sem = state.semesters.find((s) => s.id === a.semesterId);
              const subSessions = mySessions.filter((s) => s.subjectId === a.subjectId && s.batchId === a.batchId);
              return (
                <Card
                  key={a.id}
                  title={`${sub?.code} — ${sub?.name}`}
                  topAccent="blue"
                  subtitle={`${br?.name} · ${sem?.label} · ${bat?.name}`}
                  action={<Badge>{a.status}</Badge>}
                >
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>Submitted Sessions: <strong>{subSessions.filter((s) => s.status === 'Submitted').length}</strong></span>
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

          {myElectiveOptions.length > 0 && (
            <Card title="Assigned Elective Subjects (Semesters 5–7)" subtitle="Elective group offerings and current student enrolment counts" topAccent="amber">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {myElectiveOptions.map((opt) => {
                  const sub = state.subjects.find((s) => s.id === opt.subjectId);
                  const grp = (state.electiveGroups ?? []).find((g) => g.id === opt.electiveGroupId);
                  const sem = state.semesters.find((s) => s.id === grp?.semesterId);
                  const count = (state.studentElectiveSelections ?? []).filter(
                    (sel) => sel.electiveOptionId === opt.id && sel.status !== 'Changed'
                  ).length;
                  return (
                    <div key={opt.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-slate-900">{sub?.code} — {sub?.name}</p>
                        <p className="text-[11px] text-slate-500">{sem?.label} · {grp?.name}</p>
                      </div>
                      <Badge tone="purple">{count}{opt.maxCapacity ? `/${opt.maxCapacity}` : ''} enrolled</Badge>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
            </div>
          )}

          {subjectsSub === 'classes' && (
            <div className="space-y-6">
              <SectionHeader
                title="My Classes & Batches"
                description="Scoped student lists: you only see students enrolled in your assigned teaching groups."
                actions={
                  <select
                    value={classSubFilter}
                    onChange={(e) => setClassSubFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="all">All Assigned Subjects</option>
                    {mySubjectIds.map((sid) => {
                      const sub = state.subjects.find((s) => s.id === sid);
                      return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                    })}
                  </select>
                }
              />
              <Card title="Authorized Enrolled Students" topAccent="cyan">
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
                    {state.students
                      .filter((st) => {
                        if (st.status !== 'Active') return false;
                        const inMyBatches = myAllocations.some(
                          (a) =>
                            a.batchId === st.batchId &&
                            st.enrolledSubjectIds.includes(a.subjectId) &&
                            (classSubFilter === 'all' || a.subjectId === classSubFilter)
                        );
                        return inMyBatches;
                      })
                      .map((st) => {
                        const bat = state.batches.find((b) => b.id === st.batchId);
                        const sharedSubs = st.enrolledSubjectIds
                          .filter((sid) => mySubjectIds.includes(sid))
                          .map((sid) => state.subjects.find((s) => s.id === sid)?.code)
                          .join(', ');
                        return (
                          <tr key={st.id}>
                            <td className="px-4 py-2.5 font-mono font-semibold">{st.rollNumber}</td>
                            <td className="px-4 py-2.5 font-medium text-slate-900">{st.name}</td>
                            <td className="px-4 py-2.5">{bat?.name}</td>
                            <td className="px-4 py-2.5 text-slate-600">{sharedSubs}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </TableWrap>
              </Card>
            </div>
          )}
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
              { id: 'assignments', label: 'Assignments & Grading', badge: (state.assignments ?? []).filter((a) => a.facultyId === faculty.id).length },
              { id: 'documents', label: 'Document Requests', badge: pendingSubs.length },
              { id: 'sem8', label: 'Projects & Internships', badge: mySupervisedProjects.length + mySupervisedInternships.length },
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
            <Card title={`Supervised Major Projects (${mySupervisedProjects.length})`} topAccent="blue">
              {mySupervisedProjects.length === 0 ? (
                <EmptyState title="No assigned Major Projects" description="Admin assigns Semester 8 Major Project supervision under Academic Configuration." />
              ) : (
                <div className="space-y-4 text-xs">
                  {mySupervisedProjects.map((proj) => {
                    const stu = state.students.find((s) => s.id === proj.studentId);
                    const milestones = (state.projectMilestones ?? []).filter((m) => m.majorProjectId === proj.id);
                    const reviews = (state.projectReviews ?? []).filter((r) => r.majorProjectId === proj.id);
                    const subs = (state.projectSubmissions ?? []).filter((s) => s.majorProjectId === proj.id);
                    const marksVal = projEvalMarks[proj.id] ?? proj.marksAwarded ?? 85;
                    return (
                      <div key={proj.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-900">{proj.title}</p>
                            <p className="text-slate-600">{stu?.rollNumber} — {stu?.name} · Domain: {proj.domain ?? 'General'}</p>
                          </div>
                          <Badge tone={proj.status === 'Evaluated' ? 'green' : 'blue'}>{proj.status}</Badge>
                        </div>

                        <div className="space-y-1">
                          <p className="font-semibold text-slate-700">Milestones ({milestones.length}) &amp; Submissions ({subs.length})</p>
                          {milestones.map((m) => (
                            <p key={m.id} className="text-[11px] text-slate-600">• {m.sortOrder}. {m.title} ({m.status})</p>
                          ))}
                          {subs.map((s) => (
                            <p key={s.id} className="text-[11px] text-blue-700">• [{s.submissionType}] <span className="font-mono">{s.fileName}</span></p>
                          ))}
                          <div className="flex gap-2 pt-1">
                            <input
                              value={milestoneTitleByProj[proj.id] ?? ''}
                              onChange={(e) => setMilestoneTitleByProj((p) => ({ ...p, [proj.id]: e.target.value }))}
                              placeholder="New milestone title..."
                              className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const title = (milestoneTitleByProj[proj.id] ?? '').trim();
                                if (!title) return;
                                if (!getStoredApiToken()) {
                                  setToast('Backend session required. Please sign in again.');
                                  return;
                                }
                                try {
                                  const backendProjects = await listMajorProjectsAdminApi();
                                  const bp = backendProjects.find(
                                    (x) => x.id === proj.id || (x.student.id === proj.studentId && x.title === proj.title),
                                  );
                                  if (!bp) throw new Error('Major project not found in PostgreSQL.');
                                  await addProjectMilestoneApi(bp.id, { title, sortOrder: milestones.length + 1 });
                                  addProjectMilestone(proj.id, { title });
                                  setMilestoneTitleByProj((p) => ({ ...p, [proj.id]: '' }));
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
                                if (!fb) return;
                                if (!getStoredApiToken()) {
                                  setToast('Backend session required. Please sign in again.');
                                  return;
                                }
                                const reviewDate = new Date().toISOString().slice(0, 10);
                                const progressPct = reviewPctByProj[proj.id] ?? 60;
                                try {
                                  const backendProjects = await listMajorProjectsAdminApi();
                                  const bp = backendProjects.find(
                                    (x) => x.id === proj.id || (x.student.id === proj.studentId && x.title === proj.title),
                                  );
                                  if (!bp) throw new Error('Major project not found in PostgreSQL.');
                                  await addProjectReviewApi(bp.id, {
                                    reviewDate,
                                    feedback: fb,
                                    progressPct,
                                    status: 'SATISFACTORY',
                                  });
                                  addProjectReview(proj.id, {
                                    facultyId: faculty.id,
                                    reviewDate,
                                    feedback: fb,
                                    progressPct,
                                    status: 'Satisfactory',
                                  });
                                  setReviewFeedbackByProj((p) => ({ ...p, [proj.id]: '' }));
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
                          <span className="font-semibold text-slate-800">Final Evaluation Marks (/ {proj.maxMarks}):</span>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              max={proj.maxMarks}
                              value={marksVal}
                              onChange={(e) => setProjEvalMarks((p) => ({ ...p, [proj.id]: Number(e.target.value) }))}
                              className="w-20 rounded border border-slate-300 bg-white px-2 py-1"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (!getStoredApiToken()) {
                                  setToast('Backend session required. Please sign in again.');
                                  return;
                                }
                                try {
                                  const backendProjects = await listMajorProjectsAdminApi();
                                  const bp = backendProjects.find(
                                    (x) => x.id === proj.id || (x.student.id === proj.studentId && x.title === proj.title),
                                  );
                                  if (!bp) throw new Error('Major project not found in PostgreSQL.');
                                  await evaluateMajorProjectApi(bp.id, {
                                    marksAwarded: marksVal,
                                    maxMarks: proj.maxMarks,
                                  });
                                  setToast(evaluateMajorProject(proj.id, { marksAwarded: marksVal, maxMarks: proj.maxMarks }).message);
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

            <Card title={`Supervised Internships (${mySupervisedInternships.length})`} topAccent="amber">
              {mySupervisedInternships.length === 0 ? (
                <EmptyState title="No assigned Internships" description="Verified Semester 8 internships assigned to you appear here." />
              ) : (
                <div className="space-y-4 text-xs">
                  {mySupervisedInternships.map((rec) => {
                    const stu = state.students.find((s) => s.id === rec.studentId);
                    const docs = (state.internshipSubmissions ?? []).filter((d) => d.internshipRecordId === rec.id);
                    const vals = internEvalMap[rec.id] ?? { sup: 35, viva: 25, rep: 25 };
                    return (
                      <div key={rec.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-900">{rec.organizationName} — {rec.roleTitle}</p>
                            <p className="text-slate-600">{stu?.rollNumber} ({stu?.name}) · {rec.durationWeeks} weeks</p>
                          </div>
                          <Badge tone={rec.status === 'Evaluated' ? 'green' : 'amber'}>{rec.status}</Badge>
                        </div>
                        <div className="space-y-1">
                          <p className="font-semibold text-slate-700">Uploaded Documents ({docs.length})</p>
                          {docs.map((d) => (
                            <p key={d.id} className="text-[11px] text-blue-700">• [{d.documentType}] <span className="font-mono">{d.fileName}</span></p>
                          ))}
                        </div>
                        <div className="grid grid-cols-4 gap-2 border-t border-slate-200 pt-2 items-end">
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
                              if (!getStoredApiToken()) {
                                setToast('Backend session required. Please sign in again.');
                                return;
                              }
                              try {
                                const backendInternships = await listInternshipsAdminApi();
                                const bi = backendInternships.find(
                                  (x) => x.id === rec.id || (x.student.id === rec.studentId && x.organizationName === rec.organizationName),
                                );
                                if (!bi) throw new Error('Internship record not found in PostgreSQL.');
                                await evaluateInternshipApi(bi.id, {
                                  supervisorMarks: vals.sup,
                                  vivaMarks: vals.viva,
                                  reportMarks: vals.rep,
                                  maxMarks: rec.maxMarks,
                                  finalized: true,
                                });
                                setToast(
                                  evaluateInternshipRecord(rec.id, {
                                    supervisorMarks: vals.sup,
                                    vivaMarks: vals.viva,
                                    reportMarks: vals.rep,
                                    maxMarks: rec.maxMarks,
                                    finalized: true,
                                  }).message
                                );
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
              { id: 'corrections', label: 'Correction Requests', badge: myCorrections.filter((c) => c.status === 'Pending').length },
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
                <select
                  value={regSubjectId}
                  onChange={(e) => {
                    setRegSubjectId(e.target.value);
                    handleLoadOrResetRegister(e.target.value, regBatchId);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {mySubjectIds.map((sid) => {
                    const sub = state.subjects.find((s) => s.id === sid);
                    return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                  })}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Assigned Batch</label>
                <select
                  value={regBatchId}
                  onChange={(e) => {
                    setRegBatchId(e.target.value);
                    handleLoadOrResetRegister(regSubjectId, e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {Array.from(new Set(myAllocations.map((a) => a.batchId))).map((bid) => {
                    const bat = state.batches.find((b) => b.id === bid);
                    return <option key={bid} value={bid}>{bat?.name}</option>;
                  })}
                </select>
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
                <div className="flex gap-2">
                  <select
                    value={regPeriod}
                    onChange={(e) => setRegPeriod(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    {PERIODS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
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
                  onClick={() => handleSubmitAttendance('Draft')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleSubmitAttendance('Submitted')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                >
                  <CheckSquare className="h-3.5 w-3.5" /> Submit Attendance
                </button>
              </div>
            }
          >
            {registerStudents.length === 0 ? (
              <EmptyState title="No enrolled students" description="Verify your subject and batch selection matches an active allocation." />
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
                            {(['Present', 'Absent', 'Late', 'On Duty', 'Medical Leave'] as const).map((status) => (
                              <button
                                key={status}
                                type="button"
                                onClick={() => setMarksMap((p) => ({ ...p, [st.id]: status }))}
                                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                  val === status
                                    ? status === 'Present' || status === 'On Duty'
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
                <span className="text-slate-500">Supports Present (P), Absent (A), Late (L), On Duty (OD), Medical Leave (ML)</span>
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
      {attendanceSub === 'history' && (
        <div className="space-y-6">
          <SectionHeader
            title="Attendance History"
            description="Review submitted and draft attendance sessions inside your assigned scope."
            actions={
              <select
                value={histSubjectFilter}
                onChange={(e) => setHistSubjectFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="all">All Subjects</option>
                {mySubjectIds.map((sid) => {
                  const sub = state.subjects.find((s) => s.id === sid);
                  return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                })}
              </select>
            }
          />
          <Card title="Recorded Sessions" topAccent="blue">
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
                {mySessions
                  .filter((s) => histSubjectFilter === 'all' || s.subjectId === histSubjectFilter)
                  .map((s) => {
                    const sub = state.subjects.find((x) => x.id === s.subjectId);
                    const vals = Object.values(s.records);
                    const present = vals.filter((v) => v === 'Present').length;
                    const absent = vals.filter((v) => v === 'Absent').length;
                    return (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{s.date}</div>
                          <div className="text-[11px] text-slate-500">{s.period}</div>
                        </td>
                        <td className="px-4 py-2.5">{sub?.code} — {sub?.name}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">{present}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-rose-700">{absent}</td>
                        <td className="px-4 py-2.5"><Badge>{s.status}</Badge></td>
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
          </Card>
        </div>
      )}

      {/* CORRECTION REQUESTS */}
      {attendanceSub === 'corrections' && (
        <div className="space-y-6">
          <SectionHeader
            title="Attendance Correction Requests"
            description={`Policy: ${state.settings.facultyDirectCorrection ? 'Direct Correction Allowed' : 'Admin Approval Required'} (Edit window: ${state.settings.editWindowHours}h).`}
          />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Request Correction" topAccent="coral" className="lg:col-span-1">
              <form onSubmit={handleSubmitCorrection} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Submitted Session</label>
                  <select
                    value={corrSessionId}
                    onChange={(e) => setCorrSessionId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {mySessions
                      .filter((s) => s.status === 'Submitted')
                      .map((s) => {
                        const sub = state.subjects.find((x) => x.id === s.subjectId);
                        return <option key={s.id} value={s.id}>{s.date} · {sub?.code} · {s.period}</option>;
                      })}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Student</label>
                  <select
                    value={corrStudentId}
                    onChange={(e) => setCorrStudentId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {state.students
                      .filter((st) => st.status === 'Active')
                      .map((st) => (
                        <option key={st.id} value={st.id}>{st.rollNumber} — {st.name}</option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Corrected Status</label>
                  <select
                    value={corrNewStatus}
                    onChange={(e) => setCorrNewStatus(e.target.value as Exclude<AttendanceRecordStatus, 'Unmarked'>)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="Present">Present</option>
                    <option value="Absent">Absent</option>
                    <option value="Late">Late</option>
                    <option value="On Duty">On Duty</option>
                    <option value="Medical Leave">Medical Leave</option>
                  </select>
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
                  {myCorrections.map((c) => {
                    const st = state.students.find((s) => s.id === c.studentId);
                    const sub = state.subjects.find((s) => s.id === c.subjectId);
                    const sess = state.attendanceSessions.find((x) => x.id === c.sessionId);
                    const isLocked = sess?.status === 'Locked';
                    const windowHours = state.settings.editWindowHours ?? 48;
                    const submittedMs = sess?.submittedAt ? Date.parse(sess.submittedAt.replace(' ', 'T')) : NaN;
                    const windowExpired = renderNow > 0 && Number.isFinite(submittedMs) && renderNow - submittedMs > windowHours * 3600 * 1000;
                    const escalated = isLocked || windowExpired || c.reviewLevel === 'Admin';
                    return (
                      <tr key={c.id}>
                        <td className="px-3 py-2 font-medium">{st?.rollNumber} — {st?.name}</td>
                        <td className="px-3 py-2">{sub?.code}</td>
                        <td className="px-3 py-2">{c.originalStatus} → <strong>{c.correctedStatus}</strong></td>
                        <td className="px-3 py-2 text-slate-600">{c.reason}</td>
                        <td className="px-3 py-2">
                          <Badge>{c.status}</Badge>
                          <span className="ml-1 text-[10px] text-slate-500">
                            ({isLocked ? 'Locked → Admin' : windowExpired ? `${windowHours}h Expired → Admin` : `Within ${windowHours}h Faculty Window`})
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {c.status === 'Pending' && !escalated && (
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
            </Card>
          </div>
        </div>
          )}
        </div>
      )}

      {/* ASSIGNMENTS & GRADING (mounted inside Assessments tab) */}
      {tab === 'assessments' && assessmentsSub === 'assignments' && (() => {
        const myAssignments = (state.assignments ?? []).filter((a) => a.facultyId === faculty.id);
        const targetAssignSub = state.subjects.find((s) => s.id === asgnSubjectId);
        const subjectComponents = (state.internalAssessmentComponents ?? []).filter(
          (c) => c.subjectId === asgnSubjectId && (!targetAssignSub || c.semesterId === targetAssignSub.semesterId)
        );
        const eligibleBatchStudents = state.students.filter(
          (s) => s.status === 'Active' && s.batchId === asgnBatchId && s.enrolledSubjectIds.includes(asgnSubjectId)
        );
        const activeAsgn = myAssignments.find((a) => a.id === activeAsgnId) ?? myAssignments[0];
        const activeRecipients = activeAsgn
          ? (state.assignmentRecipients ?? []).filter((r) => r.assignmentId === activeAsgn.id)
          : [];
        const activeSubs = activeAsgn
          ? (state.assignmentSubmissions ?? []).filter((s) => s.assignmentId === activeAsgn.id)
          : [];
        const activeEvals = activeAsgn
          ? (state.assignmentEvaluations ?? []).filter((e) => e.assignmentId === activeAsgn.id)
          : [];

        const handleCreateAssignment = async (publishNow: boolean) => {
          if (!asgnTitle.trim() || !asgnSubjectId || !asgnBatchId) {
            setToast('Enter assignment title, subject, and batch.');
            return;
          }
          const authorized = myAllocations.some((a) => a.subjectId === asgnSubjectId && a.batchId === asgnBatchId);
          if (!authorized) {
            setToast('You can only create assignments for your allocated subjects and batches.');
            return;
          }
          const compId = asgnIaComponentId || subjectComponents[0]?.id || '';
          const comp = subjectComponents.find((c) => c.id === compId);
          if (comp && asgnMaxMarks > comp.maxMarks) {
            setToast(`Assignment max marks (${asgnMaxMarks}) cannot exceed component allocation (${comp.maxMarks}).`);
            return;
          }
          const chosenRecipients = asgnAssignAll
            ? eligibleBatchStudents
            : eligibleBatchStudents.filter((s) => asgnSelectedStudents.includes(s.id));
          if (chosenRecipients.length === 0) {
            setToast('Select at least one enrolled student recipient.');
            return;
          }
          const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
          let asgnId = uid('asgn');
          const batchObj = state.batches.find((b) => b.id === asgnBatchId);
          const newAsgn: AssignmentItem = {
            id: asgnId,
            title: asgnTitle.trim(),
            description: asgnDesc.trim() || 'Complete the task and upload before deadline.',
            subjectId: asgnSubjectId,
            batchId: asgnBatchId,
            facultyId: faculty.id,
            academicYearId: batchObj?.academicYearId ?? 'ay-26',
            semesterId: targetAssignSub?.semesterId ?? batchObj?.semesterId ?? 'sem-3',
            internalAssessmentComponentId: compId || undefined,
            maxMarks: Math.max(1, Number(asgnMaxMarks) || 20),
            assignedDate: ts.slice(0, 10),
            dueDate: asgnDueDate,
            allowedFileTypes: ASSIGNMENT_ALLOWED_FORMATS,
            maxFileSizeMb: Math.max(1, Number(asgnMaxMb) || 10),
            allowResubmission: true,
            allowLateSubmission: true,
            attachmentFileName: asgnAttachment?.name,
            status: publishNow ? 'Published' : 'Draft',
          };
          const newRecipients = chosenRecipients.map((s) => ({
            id: uid('ar'),
            assignmentId: asgnId,
            studentId: s.id,
            assignedAt: ts.slice(0, 10),
            submissionStatus: 'Assigned' as const,
          }));
          if (!getStoredApiToken()) {
            setToast('Backend session required. Please sign in again.');
            return;
          }
          try {
            const attachmentContentBase64 = asgnAttachment ? await fileToBase64(asgnAttachment) : undefined;
            const created = await createAssignmentApi({
              title: newAsgn.title,
              description: newAsgn.description,
              subjectId: asgnSubjectId,
              batchId: asgnBatchId,
              academicYearId: newAsgn.academicYearId,
              semesterId: newAsgn.semesterId,
              internalAssessmentComponentId: compId || undefined,
              maxMarks: newAsgn.maxMarks,
              assignedDate: newAsgn.assignedDate,
              dueDate: newAsgn.dueDate,
              selectedStudentIds: asgnAssignAll ? undefined : chosenRecipients.map((student) => student.id),
              allowedFileTypes: [...ASSIGNMENT_ALLOWED_FORMATS],
              maxFileSizeMb: newAsgn.maxFileSizeMb,
              allowResubmission: newAsgn.allowResubmission,
              allowLateSubmission: newAsgn.allowLateSubmission,
              publishNow,
              ...(asgnAttachment && attachmentContentBase64
                ? {
                    attachmentFileName: asgnAttachment.name,
                    attachmentFileType: asgnAttachment.type || undefined,
                    attachmentContentBase64,
                  }
                : {}),
            });
            asgnId = created.id;
            newAsgn.id = created.id;
            newRecipients.forEach((recipient) => {
              recipient.assignmentId = created.id;
            });
          } catch (error) {
            setToast(error instanceof Error ? error.message : 'Unable to save assignment to the backend.');
            return;
          }
          updateState((prev) => ({
            ...prev,
            assignments: [newAsgn, ...(prev.assignments ?? [])],
            assignmentRecipients: [...newRecipients, ...(prev.assignmentRecipients ?? [])],
            notifications: publishNow
              ? [
                  {
                    id: uid('not'),
                    title: `New Assignment: ${newAsgn.title}`,
                    message: `${targetAssignSub?.code ?? ''} · Due ${newAsgn.dueDate} (${newAsgn.maxMarks} marks).`,
                    type: 'Document',
                    targetRoles: ['student'],
                    targetBatchId: asgnBatchId,
                    createdBy: faculty.name,
                    createdAt: ts,
                    readBy: [],
                  },
                  ...prev.notifications,
                ]
              : prev.notifications,
          }));
          setActiveAsgnId(asgnId);
          setAsgnTitle('');
          setAsgnDesc('');
          setAsgnAttachment(null);
          setToast(
            publishNow
              ? `Published "${newAsgn.title}" to ${chosenRecipients.length} student(s).`
              : `Saved draft assignment "${newAsgn.title}".`
          );
        };

        const handleGrantExtension = async (e: React.FormEvent) => {
          e.preventDefault();
          if (!activeAsgn || !extStudentId || !extReason.trim()) {
            setToast('Select student, extended date, and reason.');
            return;
          }
          const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
          if (!getStoredApiToken()) {
            setToast('Backend session required. Please sign in again.');
            return;
          }
          try {
            const backendAssignmentId = await resolveBackendAssignmentId(activeAsgn);
            await grantAssignmentExtensionApi(backendAssignmentId, {
              studentId: extStudentId,
              extendedDeadline: extDate,
              extensionReason: extReason.trim(),
            });
          } catch (error) {
            setToast(error instanceof Error ? error.message : 'Unable to save extension to the backend.');
            return;
          }
          updateState((prev) => ({
            ...prev,
            assignmentRecipients: (prev.assignmentRecipients ?? []).map((r) =>
              r.assignmentId === activeAsgn.id && r.studentId === extStudentId
                ? { ...r, individualDeadline: extDate }
                : r
            ),
            assignmentExtensions: [
              {
                id: uid('aext'),
                assignmentId: activeAsgn.id,
                studentId: extStudentId,
                originalDeadline: activeAsgn.dueDate,
                extendedDeadline: extDate,
                extensionReason: extReason.trim(),
                approvedBy: faculty.name,
                approvedAt: ts,
                status: 'Approved',
              },
              ...(prev.assignmentExtensions ?? []),
            ],
            notifications: [
              {
                id: uid('not'),
                title: `Deadline Extended — ${activeAsgn.title}`,
                message: `Individual extension granted until ${extDate}: ${extReason.trim()}`,
                type: 'Document',
                targetRoles: ['student'],
                targetStudentId: extStudentId,
                createdBy: faculty.name,
                createdAt: ts,
                readBy: [],
              },
              ...prev.notifications,
            ],
          }));
          setExtReason('');
          setToast(`Granted individual deadline extension until ${extDate}.`);
        };

        const handleSaveEvaluation = async (studentId: string, marksVal: number, feedback: string, action: 'Draft' | 'Finalized') => {
          if (!activeAsgn) return;
          if (marksVal < 0 || marksVal > activeAsgn.maxMarks) {
            setToast(`Marks must be between 0 and ${activeAsgn.maxMarks}.`);
            return;
          }
          const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
          const latestSub = activeSubs.find((s) => s.studentId === studentId && s.isLatestVersion);
          const existingEval = activeEvals.find((ev) => ev.studentId === studentId);
          const nextEvalId = existingEval?.id ?? uid('aev');
          if (!getStoredApiToken()) {
            setToast('Backend session required. Please sign in again.');
            return;
          }
          try {
            const backendAssignmentId = await resolveBackendAssignmentId(activeAsgn);
            const submissions = await getAssignmentSubmissionsApi(backendAssignmentId);
            const submission = submissions.find((item) => item.recipient.studentId === studentId);
            const evaluation = await evaluateAssignmentApi(backendAssignmentId, {
              studentId,
              marksAwarded: marksVal,
              feedback,
              submissionId: submission?.latestSubmission?.id,
            });
            if (action === 'Finalized' || existingEval?.evaluationStatus === 'Published') {
              await finalizeAssignmentEvaluationApi(evaluation.id);
            }
            if (existingEval?.evaluationStatus === 'Published') {
              await publishAssignmentEvaluationApi(evaluation.id);
            }
          } catch (error) {
            setToast(error instanceof Error ? error.message : 'Unable to save evaluation to the backend.');
            return;
          }
          updateState((prev) => {
            const nextEvals = [...(prev.assignmentEvaluations ?? [])];
            const histEntry = {
              previousMarks: existingEval?.marksAwarded,
              updatedMarks: marksVal,
              changedBy: faculty.name,
              reason: existingEval ? 'Faculty updated marks/feedback' : 'Initial Faculty evaluation',
              changedAt: ts,
            };
            const record = {
              id: nextEvalId,
              assignmentId: activeAsgn.id,
              studentId,
              submissionId: latestSub?.id,
              internalAssessmentComponentId: activeAsgn.internalAssessmentComponentId,
              maxMarks: activeAsgn.maxMarks,
              marksAwarded: marksVal,
              feedback,
              evaluationStatus: existingEval?.evaluationStatus === 'Published' ? ('Published' as const) : action,
              evaluatedBy: faculty.name,
              evaluatedAt: ts,
              finalizedAt: action === 'Finalized' ? ts : existingEval?.finalizedAt,
              publishedAt: existingEval?.publishedAt,
              history: [histEntry, ...(existingEval?.history ?? [])],
            };
            const idx = nextEvals.findIndex((x) => x.id === nextEvalId);
            if (idx >= 0) nextEvals[idx] = record;
            else nextEvals.unshift(record);
            return { ...prev, assignmentEvaluations: nextEvals };
          });
          if (existingEval?.evaluationStatus === 'Published') {
            publishAssignmentEvaluation(nextEvalId, faculty.name);
          } else {
            setToast(`Saved ${action} evaluation (${marksVal}/${activeAsgn.maxMarks}).`);
          }
        };

        return (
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
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Subject</label>
                      <select value={asgnSubjectId} onChange={(e) => setAsgnSubjectId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                        {mySubjectIds.map((sid) => {
                          const sub = state.subjects.find((s) => s.id === sid);
                          return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                        })}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Batch</label>
                      <select value={asgnBatchId} onChange={(e) => setAsgnBatchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                        {Array.from(new Set(myAllocations.map((a) => a.batchId))).map((bid) => {
                          const bat = state.batches.find((b) => b.id === bid);
                          return <option key={bid} value={bid}>{bat?.name}</option>;
                        })}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Internal Assessment Component (from Exam Module)</label>
                    <select value={asgnIaComponentId || subjectComponents[0]?.id || ''} onChange={(e) => setAsgnIaComponentId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {subjectComponents.length === 0 ? (
                        <option value="">No component configured by Examination</option>
                      ) : (
                        subjectComponents.map((c) => (
                          <option key={c.id} value={c.id}>{c.name} ({c.componentType} · Max {c.maxMarks})</option>
                        ))
                      )}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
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
                    <select
                      value={activeAsgn?.id ?? ''}
                      onChange={(e) => setActiveAsgnId(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
                    >
                      {myAssignments.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title} [{a.status} · {a.maxMarks} marks]
                        </option>
                      ))}
                    </select>
                  }
                >
                  {!activeAsgn ? (
                    <EmptyState title="No assignments yet" description="Create and publish an assignment to collect submissions and grade." />
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs border border-slate-200">
                        <span>
                          Due: <strong>{activeAsgn.dueDate}</strong> · Max Marks: <strong>{activeAsgn.maxMarks}</strong> · Component:{' '}
                          <strong>{state.internalAssessmentComponents?.find((c) => c.id === activeAsgn.internalAssessmentComponentId)?.name ?? 'Unmapped'}</strong>
                        </span>
                        {activeAsgn.status === 'Draft' && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!getStoredApiToken()) {
                                setToast('Backend session required. Please sign in again.');
                                return;
                              }
                              try {
                                const backendAssignmentId = await resolveBackendAssignmentId(activeAsgn);
                                await publishAssignmentApi(backendAssignmentId);
                                updateState((prev) => ({
                                  ...prev,
                                  assignments: (prev.assignments ?? []).map((x) => (x.id === activeAsgn.id ? { ...x, status: 'Published' } : x)),
                                }));
                                setToast(`Published ${activeAsgn.title} in PostgreSQL.`);
                              } catch (err) {
                                setToast(err instanceof Error ? err.message : 'Unable to publish assignment in backend.');
                              }
                            }}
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
                            <th className="px-3 py-2">Submission & Versions</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2">Marks & Feedback</th>
                            <th className="px-3 py-2 text-right">Evaluate</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {activeRecipients.map((r) => {
                            const stu = state.students.find((s) => s.id === r.studentId);
                            const stuSubs = activeSubs.filter((s) => s.studentId === r.studentId);
                            const latest = stuSubs.find((s) => s.isLatestVersion) ?? stuSubs[0];
                            const ev = activeEvals.find((e) => e.studentId === r.studentId);
                            const draftInput = gradeInputs[r.studentId] ?? {
                              marks: ev ? String(ev.marksAwarded) : '',
                              feedback: ev?.feedback ?? '',
                            };
                            const effDeadline = r.individualDeadline ?? activeAsgn.dueDate;
                            const isMissing = !latest && renderNow > 0 && Date.parse(`${effDeadline}T23:59:59Z`) < renderNow;
                            const displayStatus = isMissing ? 'Missing' : ev?.evaluationStatus === 'Published' ? 'Evaluated' : r.submissionStatus;
                            return (
                              <tr key={r.id}>
                                <td className="px-3 py-2">
                                  <p className="font-medium text-slate-900">{stu?.rollNumber} — {stu?.name}</p>
                                  {r.individualDeadline && <p className="text-[10px] text-amber-700">Extended: {r.individualDeadline}</p>}
                                </td>
                                <td className="px-3 py-2">
                                  {latest ? (
                                    <div>
                                      <p className="font-mono text-[#0052CC]">{latest.fileName} (v{latest.versionNumber})</p>
                                      <p className="text-[10px] text-slate-500">{latest.submittedAt} · {latest.fileSizeKb} KB</p>
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">No upload</span>
                                  )}
                                </td>
                                <td className="px-3 py-2">
                                  <Badge tone={displayStatus === 'Evaluated' ? 'green' : displayStatus === 'Missing' ? 'red' : displayStatus === 'Late Submitted' ? 'amber' : 'blue'}>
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
                                    onClick={() => handleSaveEvaluation(r.studentId, Number(draftInput.marks), draftInput.feedback, 'Finalized')}
                                    className="rounded border border-slate-300 px-2 py-1 font-semibold hover:bg-slate-50"
                                  >
                                    Finalize
                                  </button>
                                  {ev && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        if (!getStoredApiToken()) {
                                          setToast('Backend session required. Please sign in again.');
                                          return;
                                        }
                                        try {
                                          const backendAssignmentId = await resolveBackendAssignmentId(activeAsgn);
                                          const submissions = await getAssignmentSubmissionsApi(backendAssignmentId);
                                          const subRow = submissions.find((item) => item.recipient.studentId === r.studentId);
                                          let evalId = subRow?.evaluation?.id;
                                          if (!evalId) {
                                            const createdEval = await evaluateAssignmentApi(backendAssignmentId, {
                                              studentId: r.studentId,
                                              marksAwarded: ev.marksAwarded,
                                              feedback: ev.feedback,
                                              submissionId: subRow?.latestSubmission?.id,
                                            });
                                            evalId = createdEval.id;
                                          }
                                          if (!subRow?.evaluation || subRow.evaluation.evaluationStatus === 'DRAFT') {
                                            await finalizeAssignmentEvaluationApi(evalId);
                                          }
                                          await publishAssignmentEvaluationApi(evalId);
                                          const res = publishAssignmentEvaluation(ev.id, faculty.name);
                                          setToast(res.message);
                                        } catch (err) {
                                          setToast(err instanceof Error ? err.message : 'Unable to publish evaluation to backend.');
                                        }
                                      }}
                                      className="rounded bg-emerald-600 px-2 py-1 font-semibold text-white hover:bg-emerald-700"
                                    >
                                      {ev.evaluationStatus === 'Published' ? 'Re-Sync IA' : 'Publish & Sync'}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </TableWrap>

                      <form onSubmit={handleGrantExtension} className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-lg border border-amber-200 bg-amber-50/40 p-3 text-xs">
                        <select value={extStudentId} onChange={(e) => setExtStudentId(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5">
                          <option value="">Extend Deadline For...</option>
                          {activeRecipients.map((r) => {
                            const st = state.students.find((s) => s.id === r.studentId);
                            return <option key={r.studentId} value={r.studentId}>{st?.rollNumber} — {st?.name}</option>;
                          })}
                        </select>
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
        );
      })()}

      {/* DOCUMENT REQUESTS & REVIEWS (mounted inside Assessments tab) */}
      {tab === 'assessments' && assessmentsSub === 'documents' && (
        <div className="space-y-6">
          <SectionHeader title="Academic Document Requests & Reviews" description="Request lab reports or assignments from assigned students and review uploads." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Create Document Request" topAccent="blue" className="lg:col-span-1">
              <form onSubmit={handleCreateDocRequest} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Title</label>
                  <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="e.g. OS Scheduling Lab" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Assigned Subject</label>
                  <select value={docSubjectId} onChange={(e) => setDocSubjectId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                    {mySubjectIds.map((sid) => {
                      const sub = state.subjects.find((s) => s.id === sid);
                      return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                    })}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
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
            </Card>

            <Card title="Student Submissions Review Queue" topAccent="amber" className="lg:col-span-2">
              {state.documentSubmissions.length === 0 ? (
                <EmptyState title="No submissions yet" description="Uploaded student documents appear here for approval or rejection." />
              ) : (
                <div className="space-y-3">
                  {state.documentSubmissions.map((sub) => {
                    const req = state.documentRequests.find((r) => r.id === sub.requestId);
                    const st = state.students.find((s) => s.id === sub.studentId);
                    return (
                      <div key={sub.id} className="rounded-lg border border-slate-200 p-3.5 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900">{req?.title}</p>
                            <p className="text-slate-500">
                              {st?.rollNumber} — {st?.name} · File: <span className="font-mono">{sub.fileName}</span> ({sub.fileSizeKb} KB)
                            </p>
                          </div>
                          <Badge>{sub.status}</Badge>
                        </div>
                        {sub.status === 'Submitted' && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                              value={reviewRemarks[sub.id] ?? ''}
                              onChange={(e) => setReviewRemarks((p) => ({ ...p, [sub.id]: e.target.value }))}
                              placeholder="Optional review remarks..."
                              className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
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
              )}
            </Card>
          </div>
        </div>
      )}

      {/* MARKS, EVALUATION & EXAMINER SUBMISSION */}
      {tab === 'marks' && (
        <div className="space-y-6">
          <SubTabs
            active={marksSub}
            onChange={(id) => setMarksSub(id as typeof marksSub)}
            tabs={[
              { id: 'entry', label: 'Marks Entry & Gradebook', badge: overviewSummary?.badges.pendingMarksEntry ?? 0 },
              { id: 'evaluation', label: 'Script Evaluation', badge: overviewSummary?.badges.pendingScripts ?? 0 },
              { id: 'revaluation', label: 'Revaluation Requests', badge: overviewSummary?.badges.pendingRevaluations ?? 0 },
              { id: 'external', label: 'External Examiner Marks' },
            ]}
          />
          {marksSub === 'entry' && (
            <MarksEntryGradebook initialAssessmentId={marksTargetAssessmentId} onToast={setToast} />
          )}
          {marksSub === 'evaluation' && <ExaminationEvaluation onToast={setToast} />}
          {marksSub === 'revaluation' && <RevaluationRequests onToast={setToast} />}
          {marksSub === 'external' && <FacultyExternalMarksPanel onToast={setToast} />}
        </div>
      )}

      {/* EXAM DUTIES & SEATING */}
      {tab === 'duties' && (
        <div className="space-y-6">
          <SubTabs
            active={dutiesSub}
            onChange={(id) => setDutiesSub(id as typeof dutiesSub)}
            tabs={[
              { id: 'duties', label: 'Invigilation Duties', badge: overviewSummary?.badges.dutiesAwaitingResponse ?? 0 },
              { id: 'seating', label: 'Room & Seating Details' },
              { id: 'exam_schedule', label: 'Exam Schedule & Calendar' },
            ]}
          />
          {dutiesSub === 'duties' && (
            <InvigilationDuties
              onToast={setToast}
              onOpenSeating={(dutyId) => {
                setSeatingDutyId(dutyId);
                setDutiesSub('seating');
              }}
            />
          )}
          {dutiesSub === 'seating' && <RoomSeatingDetails initialDutyId={seatingDutyId} onToast={setToast} />}
          {dutiesSub === 'exam_schedule' && <PublishedScheduleAndCalendarPanel persona="faculty" />}
        </div>
      )}

      {/* ANALYTICS & REPORTS */}
      {tab === 'analytics' && (
        <div className="space-y-6">
          <SubTabs
            active={analyticsSub}
            onChange={(id) => setAnalyticsSub(id as typeof analyticsSub)}
            tabs={[
              { id: 'analytics', label: 'Academic Analytics' },
              { id: 'reports', label: 'Reports & Downloads' },
            ]}
          />
          {analyticsSub === 'analytics' && <AcademicAnalytics />}
          {analyticsSub === 'reports' && <ReportsDownloads onToast={setToast} />}
        </div>
      )}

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
          {notificationsSub === 'alerts' && (
            <div className="space-y-4">
              <SectionHeader title="Faculty Notifications" description="Duty assignments, evaluation reminders, revaluation alerts, correction updates, and circulars." />
              {mergedNotifs.map((n) => {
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
                          markNotificationRead(n.id);
                          void apiRequest(`/notifications/${n.id}/read`, { method: 'POST', emailHint: currentUser?.email }).catch(() => {});
                        }}
                        className="mt-2 font-semibold text-[#0061F2] hover:underline"
                      >
                        Mark as read
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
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
                <div><dt className="text-slate-500">Department</dt><dd>{dept?.name}</dd></div>
                <div><dt className="text-slate-500">Designation</dt><dd>{faculty.designation}</dd></div>
                <div><dt className="text-slate-500">Institutional Email</dt><dd>{faculty.institutionalEmail}</dd></div>
              </dl>
            </Card>
            <Card title="Update Permitted Contact Number" topAccent="amber">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!getStoredApiToken()) {
                    setToast('Backend session required. Please sign in again.');
                    return;
                  }
                  try {
                    await updateMyFacultyMobileApi(facMobile);
                  } catch (error) {
                    setToast(error instanceof Error ? error.message : 'Unable to update faculty contact number.');
                    return;
                  }
                  updateState((prev) => ({
                    ...prev,
                    faculty: prev.faculty.map((f) => (f.id === faculty.id ? { ...f, mobile: facMobile } : f)),
                  }));
                  setToast('Faculty contact number updated in PostgreSQL.');
                }}
                className="space-y-3"
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Mobile Number</label>
                  <input value={facMobile} onChange={(e) => setFacMobile(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Save Mobile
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
          const s = state.attendanceSessions.find((x) => x.id === detailSessionId);
          if (!s) return null;
          const isLocked = s.status === 'Locked';
          return (
            <div className="space-y-3">
              <div className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${isLocked ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  {isLocked ? <><Lock className="h-3.5 w-3.5" /> Locked by Admin ({s.lockedBy ?? 'Admin'}) — Direct Edits Blocked</> : `Session Status: ${s.status} — Assigned Faculty may edit directly until Admin locks`}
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
                  {Object.entries(s.records).map(([sid, status]) => {
                    const st = state.students.find((x) => x.id === sid);
                    return (
                      <tr key={sid}>
                        <td className="px-3 py-2 font-mono">{st?.rollNumber}</td>
                        <td className="px-3 py-2">{st?.name}</td>
                        <td className="px-3 py-2"><Badge tone={status === 'Present' ? 'green' : 'red'}>{status}</Badge></td>
                        <td className="px-3 py-2 text-right">
                          {!isLocked && (
                            <div className="inline-flex flex-wrap gap-1 justify-end">
                              {(['Present', 'Absent', 'Late', 'On Duty', 'Medical Leave'] as const).map((nextSt) => (
                                <button
                                  key={nextSt}
                                  type="button"
                                  disabled={status === nextSt}
                                  onClick={() => handleEditRecordInRoster(s.id, sid, nextSt)}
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
