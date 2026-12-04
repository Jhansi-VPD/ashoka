'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  Download,
  FileEdit,
  FileText,
  History,
  LayoutDashboard,
  Lock,
  RefreshCw,
  User,
  Users,
} from 'lucide-react';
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
  TableWrap,
  Toast,
  WelcomeBanner,
} from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  BackendNotificationApi,
  createAssignmentApi,
  createAttendanceCorrectionApi,
  createAttendanceSessionApi,
  createDocumentRequestApi,
  createTimetableChangeRequestApi,
  DocumentRequestApi,
  DocumentSubmissionApi,
  editAttendanceRecordBeforeLockApi,
  evaluateAssignmentApi,
  fetchBackendNotificationsApi,
  finalizeAssignmentEvaluationApi,
  getAssignmentSubmissionsApi,
  getFacultySubjectStudentsApi,
  getMyFacultyAllocationsApi,
  getMyFacultyProfileApi,
  getMyFacultyTimetableApi,
  getSubjectIaComponentsApi,
  grantAssignmentExtensionApi,
  listAttendanceCorrectionsApi,
  listAttendanceSessionsApi,
  listDocumentRequestsApi,
  listDocumentSubmissionsApi,
  listFacultyAssignmentsApi,
  listTimetableChangeRequestsApi,
  markBackendNotificationReadApi,
  publishAssignmentApi,
  publishAssignmentEvaluationApi,
  reviewAttendanceCorrectionApi,
  reviewDocumentSubmissionApi,
  StudentClassTimetableResponseApi,
  updateMyFacultyMobileApi,
} from '@/lib/apiClient';
import {
  ASSIGNMENT_ALLOWED_FORMATS,
  downloadCsv,
  fileToBase64,
  normalizeAttendanceStatusLabel,
  parseAttendanceSpreadsheetFile,
} from '@/lib/cmsUtils';
import type { AttendanceRecordStatus, NotificationItem } from '@/types/cms';

const PERIODS = [
  'Period 1 (09:00 - 10:00)',
  'Period 2 (10:00 - 11:00)',
  'Period 3 (11:15 - 12:15)',
  'Period 4 (13:15 - 14:15)',
  'Period 5 (14:15 - 15:15)',
];

function toAttendanceEnum(status: AttendanceRecordStatus): string {
  if (status === 'Absent') return 'ABSENT';
  if (status === 'Late') return 'LATE';
  if (status === 'On Duty') return 'ON_DUTY';
  if (status === 'Medical Leave') return 'MEDICAL_LEAVE';
  if (status === 'Unmarked') return 'UNMARKED';
  return 'PRESENT';
}

function formatAttStatusLabel(code: string): string {
  if (code === 'PRESENT') return 'Present';
  if (code === 'ABSENT') return 'Absent';
  if (code === 'LATE') return 'Late';
  if (code === 'ON_DUTY') return 'On Duty';
  if (code === 'MEDICAL_LEAVE') return 'Medical Leave';
  return code;
}

type FacultyProfile = Awaited<ReturnType<typeof getMyFacultyProfileApi>>;
type FacultyAllocation = Awaited<ReturnType<typeof getMyFacultyAllocationsApi>>[number];
type FacultyStudent = Awaited<ReturnType<typeof getFacultySubjectStudentsApi>>[number];
type BackendSession = Awaited<ReturnType<typeof listAttendanceSessionsApi>>[number];
type BackendCorrection = Awaited<ReturnType<typeof listAttendanceCorrectionsApi>>[number];
type BackendAssignment = Awaited<ReturnType<typeof listFacultyAssignmentsApi>>[number];
type BackendAssignmentSub = Awaited<ReturnType<typeof getAssignmentSubmissionsApi>>[number];
type BackendTtChangeReq = Awaited<ReturnType<typeof listTimetableChangeRequestsApi>>[number];
type IaComponent = Awaited<ReturnType<typeof getSubjectIaComponentsApi>>[number];

export default function FacultyDashboardPage() {
  const { currentUser, apiToken } = useCms();
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Authoritative Backend State
  const [faculty, setFaculty] = useState<FacultyProfile | null>(null);
  const [allocations, setAllocations] = useState<FacultyAllocation[]>([]);
  const [timetable, setTimetable] = useState<StudentClassTimetableResponseApi | null>(null);
  const [ttChangeReqs, setTtChangeReqs] = useState<BackendTtChangeReq[]>([]);
  const [sessions, setSessions] = useState<BackendSession[]>([]);
  const [corrections, setCorrections] = useState<BackendCorrection[]>([]);
  const [assignments, setAssignments] = useState<BackendAssignment[]>([]);
  const [activeSubs, setActiveSubs] = useState<BackendAssignmentSub[]>([]);
  const [iaComponents, setIaComponents] = useState<IaComponent[]>([]);
  const [docRequests, setDocRequests] = useState<DocumentRequestApi[]>([]);
  const [docSubmissions, setDocSubmissions] = useState<DocumentSubmissionApi[]>([]);
  const [beNotifications, setBeNotifications] = useState<BackendNotificationApi[]>([]);

  // Scoped enrolled students for current register selection
  const [regSubjectId, setRegSubjectId] = useState('');
  const [regBatchId, setRegBatchId] = useState('');
  const [regStudents, setRegStudents] = useState<FacultyStudent[]>([]);
  const [regDate, setRegDate] = useState('2026-12-04');
  const [regPeriod, setRegPeriod] = useState(PERIODS[0]);
  const [regPeriodCount, setRegPeriodCount] = useState(1);
  const [marksMap, setMarksMap] = useState<Record<string, AttendanceRecordStatus>>({});

  // History & Detail Modal
  const [histSubjectFilter, setHistSubjectFilter] = useState('all');
  const [detailSessionId, setDetailSessionId] = useState<string | null>(null);

  // Corrections
  const [corrSessionId, setCorrSessionId] = useState('');
  const [corrStudentId, setCorrStudentId] = useState('');
  const [corrNewStatus, setCorrNewStatus] = useState<Exclude<AttendanceRecordStatus, 'Unmarked'>>('Present');
  const [corrReason, setCorrReason] = useState('');

  // Bulk import
  const [attCsvInput, setAttCsvInput] = useState('24CSE001,Present\n24CSE002,Absent');
  const [attImportPreview, setAttImportPreview] = useState<
    Array<{ row: number; roll: string; status?: Exclude<AttendanceRecordStatus, 'Unmarked'>; studentId?: string; valid: boolean; reason: string }> | null
  >(null);

  // Schedule change request
  const [ttReqEntryId, setTtReqEntryId] = useState('');
  const [ttReqDay, setTtReqDay] = useState('Friday');
  const [ttReqPeriod, setTtReqPeriod] = useState(2);
  const [ttReqRoom, setTtReqRoom] = useState('Room A-102');
  const [ttReqReason, setTtReqReason] = useState('');

  // Assignments
  const [asgnTitle, setAsgnTitle] = useState('');
  const [asgnDesc, setAsgnDesc] = useState('');
  const [asgnSubjectId, setAsgnSubjectId] = useState('');
  const [asgnBatchId, setAsgnBatchId] = useState('');
  const [asgnIaComponentId, setAsgnIaComponentId] = useState('');
  const [asgnMaxMarks, setAsgnMaxMarks] = useState(20);
  const [asgnDueDate, setAsgnDueDate] = useState('2026-12-10');
  const [asgnMaxMb, setAsgnMaxMb] = useState(10);
  const [asgnFile, setAsgnFile] = useState<File | null>(null);
  const [activeAsgnId, setActiveAsgnId] = useState('');
  const [extStudentId, setExtStudentId] = useState('');
  const [extDate, setExtDate] = useState('2026-12-14');
  const [extReason, setExtReason] = useState('');
  const [gradeInputs, setGradeInputs] = useState<Record<string, { marks: string; feedback: string }>>({});

  // Document Requests & Reviews
  const [docTitle, setDocTitle] = useState('');
  const [docDesc, setDocDesc] = useState('');
  const [docSubjectId, setDocSubjectId] = useState('');
  const [docDeadline, setDocDeadline] = useState('2026-12-12');
  const [docFormats, setDocFormats] = useState('PDF');
  const [reviewRemarks, setReviewRemarks] = useState<Record<string, string>>({});

  // Profile Mobile
  const [facMobile, setFacMobile] = useState('');

  const loadAllFaculty = useCallback(async () => {
    if (!apiToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const me = await getMyFacultyProfileApi();
      setFaculty(me);
      setFacMobile(me.mobile ?? '');

      const [allocRes, ttRes, ttReqRes, sessRes, corrRes, asgnRes, docReqRes, docSubRes, notifRes] =
        await Promise.allSettled([
          getMyFacultyAllocationsApi(),
          getMyFacultyTimetableApi(),
          listTimetableChangeRequestsApi(),
          listAttendanceSessionsApi(),
          listAttendanceCorrectionsApi(),
          listFacultyAssignmentsApi(),
          listDocumentRequestsApi(),
          listDocumentSubmissionsApi(),
          fetchBackendNotificationsApi(),
        ]);

      const allocs = allocRes.status === 'fulfilled' ? allocRes.value : [];
      setAllocations(allocs);
      if (allocs.length > 0) {
        setRegSubjectId((prev) => prev || allocs[0].subjectId);
        setRegBatchId((prev) => prev || allocs[0].batchId);
        setAsgnSubjectId((prev) => prev || allocs[0].subjectId);
        setAsgnBatchId((prev) => prev || allocs[0].batchId);
        setDocSubjectId((prev) => prev || allocs[0].subjectId);
      }
      if (ttRes.status === 'fulfilled') {
        setTimetable(ttRes.value);
        if (ttRes.value.entries.length > 0) {
          setTtReqEntryId((prev) => prev || ttRes.value.entries[0].id);
        }
      }
      if (ttReqRes.status === 'fulfilled') setTtChangeReqs(ttReqRes.value);
      if (sessRes.status === 'fulfilled') {
        setSessions(sessRes.value);
        if (sessRes.value.length > 0) setCorrSessionId((prev) => prev || sessRes.value[0].id);
      }
      if (corrRes.status === 'fulfilled') setCorrections(corrRes.value);
      if (asgnRes.status === 'fulfilled') {
        setAssignments(asgnRes.value);
        if (asgnRes.value.length > 0) setActiveAsgnId((prev) => prev || asgnRes.value[0].id);
      }
      if (docReqRes.status === 'fulfilled') setDocRequests(docReqRes.value);
      if (docSubRes.status === 'fulfilled') setDocSubmissions(docSubRes.value);
      if (notifRes.status === 'fulfilled') setBeNotifications(notifRes.value);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load Faculty profile from backend.');
    } finally {
      setLoading(false);
    }
  }, [apiToken]);

  useEffect(() => {
    void loadAllFaculty();
  }, [loadAllFaculty]);

  // Load scoped students whenever subject/batch changes
  useEffect(() => {
    if (!apiToken || !regSubjectId) return;
    getFacultySubjectStudentsApi(regSubjectId, regBatchId || undefined)
      .then((list) => {
        setRegStudents(list);
        setMarksMap((prev) => {
          const next: Record<string, AttendanceRecordStatus> = {};
          list.forEach((s) => { next[s.id] = prev[s.id] ?? 'Present'; });
          return next;
        });
        if (list.length > 0) setCorrStudentId((p) => p || list[0].id);
      })
      .catch(() => setRegStudents([]));
  }, [apiToken, regSubjectId, regBatchId]);

  // Load IA components when assignment subject changes
  useEffect(() => {
    if (!apiToken || !asgnSubjectId) return;
    const alloc = allocations.find((a) => a.subjectId === asgnSubjectId);
    getSubjectIaComponentsApi(asgnSubjectId, alloc?.semesterId)
      .then((list) => {
        setIaComponents(list);
        if (list.length > 0) setAsgnIaComponentId((p) => p || list[0].id);
      })
      .catch(() => setIaComponents([]));
  }, [apiToken, asgnSubjectId, allocations]);

  // Load submissions for selected assignment
  useEffect(() => {
    if (!apiToken || !activeAsgnId) {
      setActiveSubs([]);
      return;
    }
    getAssignmentSubmissionsApi(activeAsgnId)
      .then(setActiveSubs)
      .catch(() => setActiveSubs([]));
  }, [apiToken, activeAsgnId]);

  // Handlers
  const handleSubmitAttendance = async (mode: 'Draft' | 'Submitted') => {
    if (!regSubjectId || !regBatchId || regStudents.length === 0) {
      setToast('Select an assigned subject and batch with enrolled students.');
      return;
    }
    const payloadRecords = regStudents.map((s) => ({
      studentId: s.id,
      status: toAttendanceEnum(marksMap[s.id] ?? 'Present'),
    }));
    setBusy('att-submit');
    try {
      await createAttendanceSessionApi({
        subjectId: regSubjectId,
        batchId: regBatchId,
        date: regDate,
        period: regPeriod,
        periodCount: Math.max(1, Number(regPeriodCount) || 1),
        status: mode === 'Submitted' ? 'SUBMITTED' : 'DRAFT',
        records: payloadRecords,
      });
      await loadAllFaculty();
      setToast(`Attendance ${mode === 'Submitted' ? 'submitted to PostgreSQL' : 'saved as Draft'}.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to save attendance.');
    } finally {
      setBusy(null);
    }
  };

  const handleEditRecordBeforeLock = async (sessionId: string, recordId: string, newStatus: Exclude<AttendanceRecordStatus, 'Unmarked'>) => {
    setBusy(`edit-${recordId}`);
    try {
      await editAttendanceRecordBeforeLockApi(sessionId, recordId, toAttendanceEnum(newStatus), 'Direct edit before Admin lock');
      await loadAllFaculty();
      setToast(`Updated status to ${newStatus}.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Edit failed (session may be locked).');
    } finally {
      setBusy(null);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrSessionId || !corrStudentId || !corrReason.trim()) {
      setToast('Select session, student, and enter reason.');
      return;
    }
    setBusy('corr-submit');
    try {
      await createAttendanceCorrectionApi({
        sessionId: corrSessionId,
        studentId: corrStudentId,
        correctedStatus: toAttendanceEnum(corrNewStatus),
        reason: corrReason.trim(),
      });
      setCorrReason('');
      await loadAllFaculty();
      setToast('Correction request saved to PostgreSQL.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Correction request failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleReviewCorrection = async (corrId: string, decision: 'APPROVED' | 'REJECTED') => {
    setBusy(`rev-corr-${corrId}`);
    try {
      await reviewAttendanceCorrectionApi(corrId, decision);
      await loadAllFaculty();
      setToast(`Correction marked ${decision}.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to review correction.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateAssignment = async (publishNow: boolean) => {
    const alloc = allocations.find((a) => a.subjectId === asgnSubjectId && a.batchId === asgnBatchId);
    if (!alloc || !asgnTitle.trim()) {
      setToast('Select an assigned subject/batch and enter an assignment title.');
      return;
    }
    setBusy('create-asgn');
    try {
      let attachmentContentBase64: string | undefined;
      if (asgnFile) {
        attachmentContentBase64 = await fileToBase64(asgnFile);
      }
      const created = (await createAssignmentApi({
        title: asgnTitle.trim(),
        description: asgnDesc.trim() || 'Complete and upload before deadline.',
        subjectId: asgnSubjectId,
        batchId: asgnBatchId,
        academicYearId: alloc.academicYearId,
        semesterId: alloc.semesterId,
        internalAssessmentComponentId: asgnIaComponentId || undefined,
        maxMarks: Math.max(1, Number(asgnMaxMarks) || 20),
        assignedDate: new Date().toISOString().slice(0, 10),
        dueDate: asgnDueDate,
        publishNow,
        ...(asgnFile && attachmentContentBase64
          ? {
              attachmentFileName: asgnFile.name,
              attachmentFileType: asgnFile.type || undefined,
              attachmentContentBase64,
            }
          : {}),
      })) as { id: string };
      setAsgnTitle('');
      setAsgnDesc('');
      setAsgnFile(null);
      if (created?.id) setActiveAsgnId(created.id);
      await loadAllFaculty();
      setToast(publishNow ? 'Assignment published to Students with stored attachment.' : 'Assignment saved as Draft.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to create assignment.');
    } finally {
      setBusy(null);
    }
  };

  const handleSaveEvaluation = async (studentId: string, marksVal: number, feedback: string, publishNow = false) => {
    if (!activeAsgnId) return;
    setBusy(`eval-${studentId}`);
    try {
      const subRow = activeSubs.find((s) => s.recipient.studentId === studentId);
      const saved = await evaluateAssignmentApi(activeAsgnId, {
        studentId,
        marksAwarded: marksVal,
        feedback,
        submissionId: subRow?.latestSubmission?.id,
      });
      await finalizeAssignmentEvaluationApi(saved.id);
      if (publishNow) {
        await publishAssignmentEvaluationApi(saved.id);
      }
      setActiveSubs(await getAssignmentSubmissionsApi(activeAsgnId));
      setToast(publishNow ? 'Marks published and synced to Internal Assessment.' : 'Marks finalized.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateDocRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) {
      setToast('Enter document request title.');
      return;
    }
    const alloc = allocations.find((a) => a.subjectId === docSubjectId);
    setBusy('doc-req');
    try {
      await createDocumentRequestApi({
        title: docTitle.trim(),
        description: docDesc.trim() || 'Academic submission requested by faculty.',
        category: 'Academic Assignment',
        subjectId: docSubjectId || undefined,
        targetBatchId: alloc?.batchId,
        deadline: docDeadline,
        allowedFormats: docFormats,
        maxSizeMb: 10,
      });
      setDocTitle('');
      setDocDesc('');
      await loadAllFaculty();
      setToast('Document request published to Student Dashboard.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to create document request.');
    } finally {
      setBusy(null);
    }
  };

  const handleReviewDocSubmission = async (subId: string, status: 'APPROVED' | 'REJECTED') => {
    setBusy(`doc-rev-${subId}`);
    try {
      await reviewDocumentSubmissionApi(subId, {
        status,
        remarks: reviewRemarks[subId] || (status === 'APPROVED' ? 'Verified' : 'Please resubmit'),
        allowResubmit: status === 'REJECTED',
      });
      await loadAllFaculty();
      setToast(`Document submission marked ${status}.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to review submission.');
    } finally {
      setBusy(null);
    }
  };

  if (loading && !faculty) {
    return (
      <DashboardShell role="faculty" navItems={[]} activeTab={tab} onSelectTab={setTab}>
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          Loading Faculty portal data from Supabase...
        </div>
      </DashboardShell>
    );
  }

  if (!faculty) {
    return (
      <DashboardShell role="faculty" navItems={[]} activeTab={tab} onSelectTab={setTab}>
        <EmptyState
          title={loadError ? 'Unable to load faculty profile' : 'No faculty profile linked'}
          description={loadError ?? 'Your authenticated account is not linked to an active Faculty record. Contact Admin.'}
        />
      </DashboardShell>
    );
  }

  const uniqueSubjects = Array.from(new Map(allocations.map((a) => [a.subjectId, a.subject])).values());
  const uniqueBatches = Array.from(new Map(allocations.map((a) => [a.batchId, a.batch])).values());
  const pendingDocs = docSubmissions.filter((s) => s.status === 'SUBMITTED');
  const pendingCorrections = corrections.filter((c) => c.status === 'PENDING' || c.status === 'PENDING_FACULTY_REVIEW');
  const unreadCount = beNotifications.filter((n) => !n.read).length;

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'schedule', label: 'My Teaching Schedule', icon: <Calendar className="h-4 w-4" /> },
    { id: 'exam_schedule', label: 'Examination Schedule', icon: <ClipboardCheck className="h-4 w-4" /> },
    { id: 'external_marks', label: 'External Marks & Results', icon: <CheckSquare className="h-4 w-4" /> },
    { id: 'assignments', label: 'Assignments & Grading', icon: <FileText className="h-4 w-4" />, badge: assignments.length },
    { id: 'subjects', label: 'My Subjects', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'classes', label: 'My Classes & Batches', icon: <Users className="h-4 w-4" /> },
    { id: 'register', label: 'Attendance Register', icon: <ClipboardCheck className="h-4 w-4" /> },
    { id: 'history', label: 'Attendance History', icon: <History className="h-4 w-4" /> },
    { id: 'corrections', label: 'Correction Requests', icon: <FileEdit className="h-4 w-4" />, badge: pendingCorrections.length },
    { id: 'documents', label: 'Document Requests', icon: <FileText className="h-4 w-4" />, badge: pendingDocs.length },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" />, badge: unreadCount },
    { id: 'profile', label: 'My Profile', icon: <User className="h-4 w-4" /> },
  ];

  const normalizedNotifs: NotificationItem[] = beNotifications.map((n) => ({
    id: `be-${n.id}`,
    title: n.title,
    message: n.message,
    type: n.type === 'ATTENDANCE' ? 'Attendance' : n.type === 'DOCUMENT' ? 'Document' : 'Exam',
    targetRoles: ['faculty'],
    createdBy: n.createdBy,
    createdAt: n.createdAt.slice(0, 16).replace('T', ' '),
    readBy: n.read ? [currentUser?.id ?? 'me'] : [],
  }));

  const activeAsgn = assignments.find((a) => a.id === activeAsgnId) ?? assignments[0] ?? null;
  const detailSession = sessions.find((s) => s.id === detailSessionId) ?? null;

  return (
    <DashboardShell role="faculty" navItems={navItems} activeTab={tab} onSelectTab={setTab}>
      <Toast message={toast} onClear={() => setToast(null)} />
      {loadError && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          <span>{loadError}</span>
          <button type="button" onClick={() => void loadAllFaculty()} className="inline-flex items-center gap-1 font-semibold underline">
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {tab === 'exam_schedule' && <PublishedScheduleAndCalendarPanel persona="faculty" />}
      {tab === 'external_marks' && <FacultyExternalMarksPanel onToast={setToast} />}

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard tag="Allocations" label="Assigned Subjects" value={uniqueSubjects.length} subtext={`${allocations.length} active batch allocation(s)`} icon={<BookOpen className="h-5 w-5" />} accent="blue" onClick={() => setTab('subjects')} />
            <StatCard tag="Attendance" label="Sessions Recorded" value={sessions.length} subtext="Synced with Student Eligibility" icon={<ClipboardCheck className="h-5 w-5" />} accent="green" onClick={() => setTab('register')} />
            <StatCard tag="Assignments" label="Created Tasks" value={assignments.length} subtext="Mapped to Internal Assessment" icon={<FileText className="h-5 w-5" />} accent="amber" onClick={() => setTab('assignments')} />
            <StatCard tag="Reviews" label="Pending Docs & Corrections" value={pendingDocs.length + pendingCorrections.length} subtext="Student submissions & requests" icon={<Bell className="h-5 w-5" />} accent="coral" onClick={() => setTab('documents')} />
          </div>

          <WelcomeBanner
            name={faculty.name}
            subtitle={`${faculty.designation} · ${faculty.department?.name ?? ''} (${faculty.facultyCode})`}
            meta={`Active Subjects: ${uniqueSubjects.length} · Batches: ${uniqueBatches.length}`}
            ctaLabel="Mark Attendance Register"
            onCtaClick={() => setTab('register')}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card title="Quick Academic Actions" topAccent="blue">
              <div className="space-y-3">
                <ActionTile tone="blue" icon={<ClipboardCheck className="h-5 w-5" />} title="Open Attendance Register" subtitle="Mark & submit live sessions" onClick={() => setTab('register')} />
                <ActionTile tone="amber" icon={<FileText className="h-5 w-5" />} title="Assignments & IA Grading" subtitle={`${assignments.length} assignment(s)`} onClick={() => setTab('assignments')} />
                <ActionTile tone="coral" icon={<CheckSquare className="h-5 w-5" />} title="External Marks Workbench" subtitle="Enter & submit exam marks" onClick={() => setTab('external_marks')} />
              </div>
            </Card>
            <div className="lg:col-span-2">
              <NotificationTimeline
                items={normalizedNotifs}
                userId={currentUser?.id ?? ''}
                onMarkRead={(id) => void markBackendNotificationReadApi(id.replace(/^be-/, '')).then(() => loadAllFaculty()).catch(() => {})}
                onViewAll={() => setTab('notifications')}
              />
            </div>
          </div>
        </div>
      )}

      {/* TEACHING SCHEDULE */}
      {tab === 'schedule' && (
        <div className="space-y-6">
          <SectionHeader title="My Published Teaching Timetable" description="Fetched directly from published Class Timetable versions in Supabase." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Weekly Teaching Slots" topAccent="blue" className="lg:col-span-2">
              {!timetable || timetable.entries.length === 0 ? (
                <EmptyState title="No published timetable slots" description="Admin-published class timetable slots assigned to you appear here." />
              ) : (
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Day</th>
                      <th className="px-4 py-2.5">Periods</th>
                      <th className="px-4 py-2.5">Subject</th>
                      <th className="px-4 py-2.5">Room</th>
                      <th className="px-4 py-2.5">Type</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {timetable.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="px-4 py-2.5 font-semibold">{e.dayOfWeek}</td>
                        <td className="px-4 py-2.5 font-mono">P{e.periodNumbers.join('+')}</td>
                        <td className="px-4 py-2.5">{e.subject.code} — {e.subject.name}</td>
                        <td className="px-4 py-2.5 font-mono">{e.roomLabel}</td>
                        <td className="px-4 py-2.5"><Badge>{e.classType}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              )}
            </Card>

            <Card title="Request Slot Modification" topAccent="amber">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!ttReqEntryId || !ttReqReason.trim()) return;
                  try {
                    await createTimetableChangeRequestApi({
                      entryId: ttReqEntryId,
                      proposedDay: ttReqDay,
                      proposedPeriods: [ttReqPeriod],
                      proposedRoom: ttReqRoom,
                      reason: ttReqReason.trim(),
                    });
                    setTtReqReason('');
                    await loadAllFaculty();
                    setToast('Timetable change request submitted to Admin.');
                  } catch (err) {
                    setToast(err instanceof Error ? err.message : 'Unable to submit timetable request.');
                  }
                }}
                className="space-y-2.5 text-xs"
              >
                <select value={ttReqEntryId} onChange={(e) => setTtReqEntryId(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-2">
                  {(timetable?.entries ?? []).map((e) => (
                    <option key={e.id} value={e.id}>{e.dayOfWeek} P{e.periodNumbers.join('+')} · {e.subject.code}</option>
                  ))}
                </select>
                <select value={ttReqDay} onChange={(e) => setTtReqDay(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-2">
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input type="number" min={1} max={8} value={ttReqPeriod} onChange={(e) => setTtReqPeriod(Number(e.target.value))} className="rounded border border-slate-300 px-2.5 py-2" />
                  <input value={ttReqRoom} onChange={(e) => setTtReqRoom(e.target.value)} placeholder="Proposed Room" className="rounded border border-slate-300 px-2.5 py-2" />
                </div>
                <textarea rows={2} value={ttReqReason} onChange={(e) => setTtReqReason(e.target.value)} placeholder="Reason..." className="w-full rounded border border-slate-300 px-2.5 py-2" />
                <button type="submit" disabled={!ttReqEntryId} className="w-full rounded bg-[#0061F2] py-2 font-semibold text-white">Submit Request</button>
              </form>
              {ttChangeReqs.length > 0 && (
                <div className="mt-3 space-y-1.5 text-[11px]">
                  {ttChangeReqs.map((r) => (
                    <div key={r.id} className="flex justify-between border-t pt-1.5">
                      <span>{r.proposedDay} P{r.proposedPeriods.join('+')}</span>
                      <Badge>{r.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* ASSIGNMENTS & GRADING */}
      {tab === 'assignments' && (
        <div className="space-y-6">
          <SectionHeader title="Assignments & Internal Assessment Grading" description="Creates assignments, uploads attachments to private storage, grades submissions, and syncs marks to IA & Exam." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Create Assignment" topAccent="blue" className="lg:col-span-1">
              <div className="space-y-3 text-xs">
                <input value={asgnTitle} onChange={(e) => setAsgnTitle(e.target.value)} placeholder="Assignment Title *" className="w-full rounded border border-slate-300 px-3 py-2" />
                <div className="grid grid-cols-2 gap-2">
                  <select value={asgnSubjectId} onChange={(e) => setAsgnSubjectId(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-2">
                    {uniqueSubjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                  </select>
                  <select value={asgnBatchId} onChange={(e) => setAsgnBatchId(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-2">
                    {uniqueBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
                <select value={asgnIaComponentId} onChange={(e) => setAsgnIaComponentId(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-2">
                  <option value="">Map to IA Component (Optional)</option>
                  {iaComponents.map((c) => <option key={c.id} value={c.id}>{c.name} (Max {c.maxMarks})</option>)}
                </select>
                <div className="grid grid-cols-3 gap-2">
                  <input type="number" min={1} value={asgnMaxMarks} onChange={(e) => setAsgnMaxMarks(Number(e.target.value))} placeholder="Marks" className="rounded border border-slate-300 px-2.5 py-2" />
                  <input type="date" value={asgnDueDate} onChange={(e) => setAsgnDueDate(e.target.value)} className="rounded border border-slate-300 px-2 py-2" />
                  <input type="number" min={1} max={50} value={asgnMaxMb} onChange={(e) => setAsgnMaxMb(Number(e.target.value))} className="rounded border border-slate-300 px-2.5 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Attachment (Optional, uploaded to Storage)</label>
                  <input type="file" onChange={(e) => setAsgnFile(e.target.files?.[0] ?? null)} className="w-full text-[11px]" />
                </div>
                <textarea rows={2} value={asgnDesc} onChange={(e) => setAsgnDesc(e.target.value)} placeholder="Instructions..." className="w-full rounded border border-slate-300 px-3 py-2" />
                <div className="flex gap-2">
                  <button type="button" disabled={busy === 'create-asgn'} onClick={() => void handleCreateAssignment(false)} className="flex-1 rounded border border-slate-300 py-2 font-semibold">Draft</button>
                  <button type="button" disabled={busy === 'create-asgn'} onClick={() => void handleCreateAssignment(true)} className="flex-1 rounded bg-[#0061F2] py-2 font-semibold text-white">Publish</button>
                </div>
              </div>
            </Card>

            <div className="lg:col-span-2">
              <Card
                title="Submissions, Extensions & IA Grading"
                topAccent="amber"
                action={
                  <select value={activeAsgn?.id ?? ''} onChange={(e) => setActiveAsgnId(e.target.value)} className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs">
                    {assignments.map((a) => <option key={a.id} value={a.id}>{a.title} [{a.status}]</option>)}
                  </select>
                }
              >
                {!activeAsgn ? (
                  <EmptyState title="No assignments yet" description="Create and publish an assignment to collect uploads and evaluate." />
                ) : (
                  <div className="space-y-4 text-xs">
                    <div className="flex items-center justify-between rounded bg-slate-50 p-2.5 border">
                      <span>Due: <strong>{activeAsgn.dueDate}</strong> · Max Marks: <strong>{activeAsgn.maxMarks}</strong></span>
                      {activeAsgn.status === 'DRAFT' && (
                        <button type="button" onClick={() => void publishAssignmentApi(activeAsgn.id).then(() => loadAllFaculty())} className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white">
                          Publish Now
                        </button>
                      )}
                    </div>
                    <TableWrap>
                      <thead className="bg-slate-50 uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Student</th>
                          <th className="px-3 py-2">Upload</th>
                          <th className="px-3 py-2">Marks &amp; Feedback</th>
                          <th className="px-3 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeSubs.map((row) => {
                          const st = row.recipient.student;
                          const draft = gradeInputs[st.id] ?? {
                            marks: row.evaluation ? String(row.evaluation.marksAwarded) : '',
                            feedback: row.evaluation?.feedback ?? '',
                          };
                          return (
                            <tr key={row.recipient.id}>
                              <td className="px-3 py-2">
                                <p className="font-medium">{st.rollNumber} — {st.name}</p>
                                <Badge>{row.recipient.submissionStatus}</Badge>
                              </td>
                              <td className="px-3 py-2">
                                {row.latestSubmission?.files[0] ? (
                                  <a href={row.latestSubmission.files[0].signedUrl ?? '#'} target="_blank" rel="noreferrer" className="text-[#0061F2] font-mono underline">
                                    {row.latestSubmission.files[0].fileName} (v{row.latestSubmission.versionNumber})
                                  </a>
                                ) : (
                                  <span className="text-slate-400">No upload</span>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex gap-1">
                                  <input type="number" min={0} max={activeAsgn.maxMarks} value={draft.marks} onChange={(e) => setGradeInputs((p) => ({ ...p, [st.id]: { ...draft, marks: e.target.value } }))} className="w-16 rounded border px-2 py-1" />
                                  <input placeholder="Feedback..." value={draft.feedback} onChange={(e) => setGradeInputs((p) => ({ ...p, [st.id]: { ...draft, feedback: e.target.value } }))} className="w-28 rounded border px-2 py-1" />
                                </div>
                              </td>
                              <td className="px-3 py-2 text-right space-x-1">
                                <button type="button" onClick={() => void handleSaveEvaluation(st.id, Number(draft.marks), draft.feedback, false)} className="rounded border px-2 py-1 font-semibold">Finalize</button>
                                <button type="button" onClick={() => void handleSaveEvaluation(st.id, Number(draft.marks), draft.feedback, true)} className="rounded bg-emerald-600 px-2 py-1 font-semibold text-white">Publish &amp; Sync IA</button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!extStudentId || !extReason.trim()) return;
                        try {
                          await grantAssignmentExtensionApi(activeAsgn.id, { studentId: extStudentId, extendedDeadline: extDate, extensionReason: extReason.trim() });
                          setExtReason('');
                          setActiveSubs(await getAssignmentSubmissionsApi(activeAsgn.id));
                          setToast('Extension granted.');
                        } catch (err) {
                          setToast(err instanceof Error ? err.message : 'Extension failed.');
                        }
                      }}
                      className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded border border-amber-200 bg-amber-50/40 p-2.5"
                    >
                      <select value={extStudentId} onChange={(e) => setExtStudentId(e.target.value)} className="rounded border bg-white px-2 py-1.5">
                        <option value="">Extend Student...</option>
                        {activeSubs.map((r) => <option key={r.recipient.studentId} value={r.recipient.studentId}>{r.recipient.student.rollNumber} — {r.recipient.student.name}</option>)}
                      </select>
                      <input type="date" value={extDate} onChange={(e) => setExtDate(e.target.value)} className="rounded border bg-white px-2 py-1.5" />
                      <input value={extReason} onChange={(e) => setExtReason(e.target.value)} placeholder="Extension reason" className="rounded border bg-white px-2 py-1.5" />
                      <button type="submit" className="rounded bg-amber-600 px-3 py-1.5 font-semibold text-white">Grant Extension</button>
                    </form>
                  </div>
                )}
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* MY SUBJECTS & CLASSES */}
      {(tab === 'subjects' || tab === 'classes') && (
        <div className="space-y-6">
          <SectionHeader title="Assigned Subjects & Batches" description="Scoped strictly to active Admin FacultyAllocations." />
          <Card title={`Active Allocations (${allocations.length})`} topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5">Batch</th>
                  <th className="px-4 py-2.5">Branch &amp; Semester</th>
                  <th className="px-4 py-2.5">Class Name</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {allocations.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-medium">{a.subject.code} — {a.subject.name}</td>
                    <td className="px-4 py-2.5">{a.batch.name}</td>
                    <td className="px-4 py-2.5">{a.branch.code} · {a.semester.label}</td>
                    <td className="px-4 py-2.5 font-mono">{a.className}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* ATTENDANCE REGISTER */}
      {tab === 'register' && (
        <div className="space-y-6">
          <SectionHeader title="Attendance Register" description={`Validates allocation and persists directly to AttendanceSession & AttendanceRecord (Supported statuses synced with Student Dashboard).`} />
          <Card title="Session Parameters" topAccent="blue">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <select value={regSubjectId} onChange={(e) => setRegSubjectId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                {uniqueSubjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </select>
              <select value={regBatchId} onChange={(e) => setRegBatchId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                {uniqueBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input type="date" value={regDate} onChange={(e) => setRegDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
              <div className="flex gap-2">
                <select value={regPeriod} onChange={(e) => setRegPeriod(e.target.value)} className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-2">
                  {PERIODS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <input type="number" min={1} max={4} value={regPeriodCount} onChange={(e) => setRegPeriodCount(Number(e.target.value))} className="w-16 rounded-lg border border-slate-300 px-2 py-2 text-center" />
              </div>
            </div>
          </Card>

          <Card
            title={`Enrolled Student Register (${regStudents.length})`}
            topAccent="amber"
            action={
              <div className="flex gap-2">
                <button type="button" onClick={() => void handleSubmitAttendance('Draft')} disabled={busy === 'att-submit'} className="rounded-lg border px-3 py-1.5 text-xs font-semibold">Save Draft</button>
                <button type="button" onClick={() => void handleSubmitAttendance('Submitted')} disabled={busy === 'att-submit'} className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white">Submit Attendance</button>
              </div>
            }
          >
            {regStudents.length === 0 ? (
              <EmptyState title="No enrolled students" description="No active students enrolled in this subject & batch." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Roll No</th>
                    <th className="px-4 py-2.5">Student Name</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {regStudents.map((st) => {
                    const val = marksMap[st.id] ?? 'Present';
                    return (
                      <tr key={st.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold">{st.rollNumber}</td>
                        <td className="px-4 py-2.5">{st.name}</td>
                        <td className="px-4 py-2.5">
                          <div className="inline-flex flex-wrap gap-1">
                            {(['Present', 'Absent', 'Late', 'On Duty', 'Medical Leave'] as const).map((status) => (
                              <button
                                key={status}
                                type="button"
                                onClick={() => setMarksMap((p) => ({ ...p, [st.id]: status }))}
                                className={`rounded px-2.5 py-1 text-[11px] font-semibold ${val === status ? 'bg-[#0061F2] text-white' : 'bg-slate-100 text-slate-700'}`}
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
            title="Bulk Attendance CSV / Excel Loader"
            topAccent="cyan"
            action={
              <button
                type="button"
                onClick={() => downloadCsv('attendance_template.csv', ['Roll Number', 'Status'], regStudents.map((s) => [s.rollNumber, 'Present']))}
                className="inline-flex items-center gap-1 rounded border bg-white px-3 py-1.5 text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5" /> Template
              </button>
            }
          >
            <div className="space-y-3 text-xs">
              <input
                type="file"
                accept=".csv,.xlsx"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const rows = await parseAttendanceSpreadsheetFile(file);
                  setAttCsvInput(rows.map((r) => `${r.rollNumber},${r.status}`).join('\n'));
                  const preview = rows.map((row, idx) => {
                    const stu = regStudents.find((s) => s.rollNumber.toUpperCase() === row.rollNumber.trim().toUpperCase());
                    const status = normalizeAttendanceStatusLabel(row.status);
                    if (!stu || !status) return { row: idx + 1, roll: row.rollNumber, valid: false, reason: 'Unmatched student or status' };
                    return { row: idx + 1, roll: stu.rollNumber, status, studentId: stu.id, valid: true, reason: 'Valid' };
                  });
                  setAttImportPreview(preview);
                }}
              />
              {attImportPreview && (
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...marksMap };
                    attImportPreview.filter((r) => r.valid && r.studentId && r.status).forEach((r) => { next[r.studentId!] = r.status!; });
                    setMarksMap(next);
                    setAttImportPreview(null);
                    setToast('Applied validated CSV statuses to register. Click Submit Attendance to save.');
                  }}
                  className="rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                >
                  Apply {attImportPreview.filter((r) => r.valid).length} Valid Row(s)
                </button>
              )}
              <textarea rows={3} value={attCsvInput} onChange={(e) => setAttCsvInput(e.target.value)} className="w-full rounded border p-2 font-mono text-xs" />
            </div>
          </Card>
        </div>
      )}

      {/* ATTENDANCE HISTORY */}
      {tab === 'history' && (
        <div className="space-y-6">
          <SectionHeader
            title="Attendance History"
            description="Persisted AttendanceSessions. Pre-lock records can be edited directly."
            actions={
              <select value={histSubjectFilter} onChange={(e) => setHistSubjectFilter(e.target.value)} className="rounded border bg-white px-3 py-1.5 text-xs">
                <option value="all">All Subjects</option>
                {uniqueSubjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </select>
            }
          />
          <Card title={`Recorded Sessions (${sessions.length})`} topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Date &amp; Period</th>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5 text-right">Records</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {sessions
                  .filter((s) => histSubjectFilter === 'all' || s.subjectId === histSubjectFilter)
                  .map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2.5">{s.date} · {s.period}</td>
                      <td className="px-4 py-2.5">{s.subject.code} — {s.subject.name}</td>
                      <td className="px-4 py-2.5 text-right">{s.records.length}</td>
                      <td className="px-4 py-2.5"><Badge>{s.status}</Badge></td>
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" onClick={() => setDetailSessionId(s.id)} className="text-[#0061F2] font-semibold hover:underline">
                          View Roster
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* CORRECTION REQUESTS */}
      {tab === 'corrections' && (
        <div className="space-y-6">
          <SectionHeader title="Attendance Correction Requests" description="Submit or review post-submission attendance corrections." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Request Correction" topAccent="coral" className="lg:col-span-1">
              <form onSubmit={(e) => void handleSubmitCorrection(e)} className="space-y-3 text-xs">
                <select value={corrSessionId} onChange={(e) => setCorrSessionId(e.target.value)} className="w-full rounded border bg-white px-3 py-2">
                  {sessions.map((s) => <option key={s.id} value={s.id}>{s.date} · {s.subject.code} · {s.period}</option>)}
                </select>
                <select value={corrStudentId} onChange={(e) => setCorrStudentId(e.target.value)} className="w-full rounded border bg-white px-3 py-2">
                  {regStudents.map((st) => <option key={st.id} value={st.id}>{st.rollNumber} — {st.name}</option>)}
                </select>
                <select value={corrNewStatus} onChange={(e) => setCorrNewStatus(e.target.value as Exclude<AttendanceRecordStatus, 'Unmarked'>)} className="w-full rounded border bg-white px-3 py-2">
                  {(['Present', 'Absent', 'Late', 'On Duty', 'Medical Leave'] as const).map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
                <textarea rows={2} value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder="Reason..." className="w-full rounded border px-3 py-2" required />
                <button type="submit" disabled={busy === 'corr-submit'} className="w-full rounded bg-[#0061F2] py-2 font-semibold text-white">Submit Correction</button>
              </form>
            </Card>

            <Card title="Correction History" topAccent="blue" className="lg:col-span-2">
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Student</th>
                    <th className="px-3 py-2">Change</th>
                    <th className="px-3 py-2">Reason</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {corrections.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2">{c.student.rollNumber} — {c.student.name}</td>
                      <td className="px-3 py-2">{c.originalStatus} → {c.correctedStatus}</td>
                      <td className="px-3 py-2">{c.reason}</td>
                      <td className="px-3 py-2"><Badge>{c.status}</Badge></td>
                      <td className="px-3 py-2 text-right">
                        {c.status === 'PENDING_FACULTY_REVIEW' && (
                          <div className="inline-flex gap-1">
                            <button type="button" onClick={() => void handleReviewCorrection(c.id, 'APPROVED')} className="rounded bg-emerald-600 px-2 py-0.5 text-white">Approve</button>
                            <button type="button" onClick={() => void handleReviewCorrection(c.id, 'REJECTED')} className="rounded bg-rose-600 px-2 py-0.5 text-white">Reject</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
          </div>
        </div>
      )}

      {/* DOCUMENT REQUESTS & REVIEWS */}
      {tab === 'documents' && (
        <div className="space-y-6">
          <SectionHeader title="Academic Document Requests & Reviews" description="Create document submission requests and verify Student files uploaded to Private Storage." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Create Document Request" topAccent="blue" className="lg:col-span-1">
              <form onSubmit={(e) => void handleCreateDocRequest(e)} className="space-y-3 text-xs">
                <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Title (e.g. Lab Record)" className="w-full rounded border px-3 py-2" required />
                <select value={docSubjectId} onChange={(e) => setDocSubjectId(e.target.value)} className="w-full rounded border bg-white px-3 py-2">
                  {uniqueSubjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input type="date" value={docDeadline} onChange={(e) => setDocDeadline(e.target.value)} className="rounded border px-2 py-2" />
                  <input value={docFormats} onChange={(e) => setDocFormats(e.target.value)} placeholder="PDF,DOCX" className="rounded border px-2 py-2" />
                </div>
                <textarea rows={2} value={docDesc} onChange={(e) => setDocDesc(e.target.value)} placeholder="Instructions..." className="w-full rounded border px-3 py-2" />
                <button type="submit" disabled={busy === 'doc-req'} className="w-full rounded bg-[#0061F2] py-2 font-semibold text-white">Publish Request</button>
              </form>
            </Card>

            <Card title={`Student Submissions Review Queue (${docSubmissions.length})`} topAccent="amber" className="lg:col-span-2">
              {docSubmissions.length === 0 ? (
                <EmptyState title="No submissions yet" description="Uploaded student documents appear here for approval or rejection." />
              ) : (
                <div className="space-y-3 text-xs">
                  {docSubmissions.map((sub) => (
                    <div key={sub.id} className="rounded-lg border border-slate-200 p-3.5 space-y-2">
                      <div className="flex flex-wrap justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900">{sub.request?.title ?? 'Document Request'}</p>
                          <p className="text-slate-600">
                            {sub.student?.rollNumber} — {sub.student?.name} · <span className="font-mono">{sub.fileName}</span> ({sub.fileSizeKb} KB)
                            {sub.signedUrl && (
                              <a href={sub.signedUrl} target="_blank" rel="noreferrer" className="ml-2 text-[#0061F2] underline">
                                Download
                              </a>
                            )}
                          </p>
                        </div>
                        <Badge>{sub.status}</Badge>
                      </div>
                      {sub.status === 'SUBMITTED' && (
                        <div className="flex flex-wrap gap-2">
                          <input value={reviewRemarks[sub.id] ?? ''} onChange={(e) => setReviewRemarks((p) => ({ ...p, [sub.id]: e.target.value }))} placeholder="Remarks..." className="flex-1 rounded border px-2.5 py-1.5" />
                          <button type="button" onClick={() => void handleReviewDocSubmission(sub.id, 'APPROVED')} className="rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white">Approve</button>
                          <button type="button" onClick={() => void handleReviewDocSubmission(sub.id, 'REJECTED')} className="rounded bg-rose-600 px-3 py-1.5 font-semibold text-white">Reject</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
          {docRequests.length > 0 && (
            <Card title="Published Document Requests" topAccent="cyan">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {docRequests.map((r) => (
                  <div key={r.id} className="rounded border p-3">
                    <p className="font-bold">{r.title}</p>
                    <p className="text-slate-600">Due: {r.deadline} · Formats: {r.allowedFormats}</p>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* NOTIFICATIONS */}
      {tab === 'notifications' && (
        <div className="space-y-4">
          <SectionHeader title="Faculty Notifications" description="Allocation changes, exam schedules, and circulars." />
          {beNotifications.map((n) => (
            <div key={n.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <div className="flex justify-between">
                <span className="font-semibold text-sm">{n.title}</span>
                <Badge>{n.type}</Badge>
              </div>
              <p className="mt-1.5 text-slate-600">{n.message}</p>
              {!n.read && (
                <button type="button" onClick={() => void markBackendNotificationReadApi(n.id).then(() => loadAllFaculty())} className="mt-2 font-semibold text-[#0061F2] hover:underline">
                  Mark as read
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* MY PROFILE */}
      {tab === 'profile' && (
        <div className="space-y-6">
          <SectionHeader title="Faculty Profile" description="Persisted in PostgreSQL." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Official Institutional Record" topAccent="blue">
              <dl className="space-y-2.5 text-xs">
                <div><dt className="text-slate-500">Faculty Code</dt><dd className="font-mono font-semibold">{faculty.facultyCode}</dd></div>
                <div><dt className="text-slate-500">Name</dt><dd className="font-semibold">{faculty.name}</dd></div>
                <div><dt className="text-slate-500">Department</dt><dd>{faculty.department?.name ?? '—'}</dd></div>
                <div><dt className="text-slate-500">Designation</dt><dd>{faculty.designation}</dd></div>
                <div><dt className="text-slate-500">Email</dt><dd>{faculty.institutionalEmail}</dd></div>
              </dl>
            </Card>
            <Card title="Update Contact Number" topAccent="amber">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await updateMyFacultyMobileApi(facMobile);
                    await loadAllFaculty();
                    setToast('Faculty mobile updated in database.');
                  } catch (err) {
                    setToast(err instanceof Error ? err.message : 'Update failed.');
                  }
                }}
                className="space-y-3 text-xs"
              >
                <input value={facMobile} onChange={(e) => setFacMobile(e.target.value)} className="w-full rounded border px-3 py-2 text-sm" />
                <button type="submit" className="rounded bg-[#0061F2] px-4 py-2 font-semibold text-white">Save Mobile</button>
              </form>
            </Card>
          </div>
        </div>
      )}

      {/* SESSION ROSTER MODAL */}
      <Modal open={!!detailSession} onClose={() => setDetailSessionId(null)} title="Session Attendance Roster & Pre-Lock Direct Edit">
        {detailSession && (
          <div className="space-y-3 text-xs">
            <div className={`rounded border px-3 py-2 ${detailSession.status === 'LOCKED' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
              {detailSession.status === 'LOCKED' ? (
                <span className="inline-flex items-center gap-1 font-semibold"><Lock className="h-3.5 w-3.5" /> Locked by Admin — Submit Correction Request</span>
              ) : (
                `Status: ${detailSession.status} — Pre-lock edits audited automatically`
              )}
            </div>
            <TableWrap>
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Roll No</th>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detailSession.records.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-3 py-2 font-mono">{rec.student.rollNumber}</td>
                    <td className="px-3 py-2">{rec.student.name}</td>
                    <td className="px-3 py-2"><Badge>{formatAttStatusLabel(rec.status)}</Badge></td>
                    <td className="px-3 py-2 text-right">
                      {detailSession.status !== 'LOCKED' && (
                        <div className="inline-flex flex-wrap gap-1">
                          {(['Present', 'Absent', 'Late', 'On Duty', 'Medical Leave'] as const).map((nextSt) => (
                            <button
                              key={nextSt}
                              type="button"
                              disabled={toAttendanceEnum(nextSt) === rec.status || busy === `edit-${rec.id}`}
                              onClick={() => void handleEditRecordBeforeLock(detailSession.id, rec.id, nextSt)}
                              className="rounded border px-2 py-0.5 text-[11px] font-semibold disabled:opacity-40"
                            >
                              {nextSt}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </div>
        )}
      </Modal>
    </DashboardShell>
  );
}
