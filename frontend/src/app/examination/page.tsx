'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Ban,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  FileSpreadsheet,
  LayoutDashboard,
  RefreshCw,
  Settings,
  ShieldCheck,
  Ticket,
  UserCheck,
  Users,
} from 'lucide-react';
import { ExamPlanningTimetablePanel } from '@/components/calendar/ExamPlanningTimetablePanel';
import { ControllerStagesPanel } from '@/components/exam/ControllerStagesPanel';
import { ExamAdminElectiveQueuePanel, ExamShiftAndDraftBatchPanel } from '@/components/exam/TechSpecV2Panels';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
import { ExamFacultyBridge } from '@/components/admin/ExamFacultyBridge';
import { HallTicketView, MarksMemoView } from '@/components/ui/PrintableDocs';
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
import { createMarksEntry, useCms } from '@/context/CmsContext';
import {
  computeEffectiveSeatingCapacity,
  computeGrade,
  computeRoomGridSeat,
  detectExamScheduleClashes,
  downloadCsv,
  evaluateDualEligibility,
  formatCurrency,
  getStudentOutstandingFee,
  isEligibilityPassingStatus,
  packExamSchedule,
  uid,
} from '@/lib/cmsUtils';
import {
  Examination,
  ExamStatus,
  HallTicket,
  MarksRecord,
  NotificationItem,
  ResultCase,
  SeatingPolicy,
  Student,
} from '@/types/cms';

const LIFECYCLE_STEPS: ExamStatus[] = [
  'Draft',
  'Registration Open',
  'Registration Closed',
  'Eligibility Evaluated',
  'Timetable & Seating Approved',
  'Completed',
  'Results Published',
];

export default function ExaminationDashboardPage() {
  const {
    state,
    currentUser,
    updateState,
    runEligibilityForExam,
    evaluateStudentExamEligibility,
    syncInternalComponentEntry,
    markNotificationRead,
    reviewRevaluation,
    completeRevaluation,
  } = useCms();
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);
  const [selectedExamId, setSelectedExamId] = useState('exam-sem3');
  const [eligFilter, setEligFilter] = useState<'ALL' | 'ELIGIBLE' | 'BLOCKED'>('ALL');
  const [seatingPolicy, setSeatingPolicy] = useState<SeatingPolicy>('CONSECUTIVE');
  const [seatingSlotScope, setSeatingSlotScope] = useState<string>('ALL');
  const [gridViewSlotId, setGridViewSlotId] = useState<string>('');
  const [gridViewRoomId, setGridViewRoomId] = useState<string>('');

  // Revaluation review state
  const [revalCompleteId, setRevalCompleteId] = useState<string | null>(null);
  const [revalMarksInput, setRevalMarksInput] = useState('');

  // Exam-day operations state
  const [examDaySlotId, setExamDaySlotId] = useState('');
  const [examDayRoomId, setExamDayRoomId] = useState('');
  const [examDayDraft, setExamDayDraft] = useState<
    Record<string, { status: 'Present' | 'Absent' | 'Malpractice'; note: string }>
  >({});

  // New exam form
  const [newExamName, setNewExamName] = useState('');
  const [newExamType, setNewExamType] = useState<Examination['type']>('Regular');
  const [newExamBranchId, setNewExamBranchId] = useState(state.branches[0]?.id ?? 'br-cse');
  const [newExamSem, setNewExamSem] = useState('sem-3');
  const [newExamRegEnd, setNewExamRegEnd] = useState('2026-12-10');
  const [newExamStart, setNewExamStart] = useState('2026-12-18');
  const [newExamFee, setNewExamFee] = useState<number | ''>('');

  // Notification form
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMsg, setNotifMsg] = useState('');
  const [notifBranchId, setNotifBranchId] = useState('all');
  const [notifSemId, setNotifSemId] = useState('all');
  const [notifIncludeFaculty, setNotifIncludeFaculty] = useState(true);

  // Individual marks form
  const [markStudentId, setMarkStudentId] = useState('stu-3');
  const [markSubjectId, setMarkSubjectId] = useState('sub-dbms');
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

  // Internal Assessment state
  const [iaSubId, setIaSubId] = useState(state.subjects[0]?.id ?? 'sub-dbms');
  const [iaSemId, setIaSemId] = useState('sem-3');
  const [iaCompName, setIaCompName] = useState('');
  const [iaCompType, setIaCompType] = useState<'ASSIGNMENT' | 'TEST' | 'PRACTICAL' | 'OTHER'>('TEST');
  const [iaCompMax, setIaCompMax] = useState(30);
  const [iaStuId, setIaStuId] = useState(state.students[0]?.id ?? 'stu-1');
  const [iaEntryCompId, setIaEntryCompId] = useState((state.internalAssessmentComponents ?? [])[1]?.id ?? '');
  const [iaEntryMarks, setIaEntryMarks] = useState('24');
  const [iaEntryRemarks, setIaEntryRemarks] = useState('Mid-Sem Internal Test');

  const exam = state.examinations.find((e) => e.id === selectedExamId) ?? state.examinations[0];
  const examRegs = state.examRegistrations.filter((r) => r.examId === exam?.id);
  const examElig = state.eligibilityRecords.filter((e) => e.examId === exam?.id);
  const examSlots = state.timetableSlots.filter((t) => t.examId === exam?.id);
  const examSeating = state.seatingAllocations.filter((s) => s.examId === exam?.id);
  const examTickets = state.hallTickets.filter((h) => h.examId === exam?.id);
  const examDayRows = (state.examDayAttendance ?? []).filter((d) => d.examId === exam?.id);
  const examMarks = state.marksRecords.filter((m) => m.examId === exam?.id);
  const blockedEligCount = examElig.filter((e) => !isEligibilityPassingStatus(e.status)).length;

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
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
    { id: 'revaluation', label: 'Revaluation & Recount', icon: <RefreshCw className="h-4 w-4" />, badge: (state.revaluationRequests ?? []).filter((r) => r.status === 'Pending' || r.status === 'Paid' || r.status === 'Approved').length || undefined },
    { id: 'supplementary', label: 'Supplementary', icon: <RefreshCw className="h-4 w-4" /> },
    { id: 'facultyops', label: 'Evaluator & Invigilation', icon: <Users className="h-4 w-4" /> },
    { id: 'reports', label: 'Exam Reports', icon: <BarChart3 className="h-4 w-4" /> },
  ];

  const buildExamAnnouncementNotification = (targetExam: Examination, heading = 'Registration Open'): NotificationItem => {
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const semLabel = state.semesters.find((s) => s.id === targetExam.semesterId)?.label ?? targetExam.semesterId;
    const branchObj = state.branches.find((b) => b.id === targetExam.branchId);
    const branchLabel = branchObj?.name ?? targetExam.branchId;
    return {
      id: uid('notif'),
      title: `${targetExam.name} — ${heading}`,
      message: `${targetExam.type} Examination (${branchLabel} · ${semLabel}) · Exam Dates: ${targetExam.examStart} to ${targetExam.examEnd} · Registration closes ${targetExam.regEnd} · Exam Fee: ${formatCurrency(targetExam.examFeeAmount)}.`,
      type: 'Exam',
      targetRoles: ['student', 'faculty', 'exam'],
      targetExamId: targetExam.id,
      targetCourseId: targetExam.courseId,
      targetBranchId: targetExam.branchId,
      targetSemesterId: targetExam.semesterId,
      createdBy: currentUser?.name ?? 'Examination Cell',
      createdAt: ts,
      readBy: [],
    };
  };

  const handleCreateExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExamName.trim()) {
      setToast('Enter an examination name.');
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    const branchObj = state.branches.find((b) => b.id === newExamBranchId) ?? state.branches[0];
    const resolvedBranchId = branchObj?.id ?? 'br-cse';
    const resolvedCourseId = branchObj?.courseId ?? 'crs-btech';
    const branchSubs = state.subjects.filter(
      (s) => s.semesterId === newExamSem && s.branchId === resolvedBranchId,
    );
    const semSubs = (
      branchSubs.length > 0 ? branchSubs : state.subjects.filter((s) => s.semesterId === newExamSem)
    ).map((s) => s.id);
    const parsedStart = new Date(`${newExamStart}T00:00:00Z`);
    const computedEnd = Number.isNaN(parsedStart.getTime())
      ? '2026-12-29'
      : new Date(parsedStart.getTime() + 8 * 86400000).toISOString().slice(0, 10);
    const created: Examination = {
      id: uid('exam'),
      name: newExamName.trim(),
      type: newExamType,
      academicYearId: state.academicYears.find((y) => y.isCurrent)?.id ?? 'ay-26',
      semesterId: newExamSem,
      courseId: resolvedCourseId,
      branchId: resolvedBranchId,
      subjectIds: semSubs,
      regStart: todayIso <= newExamRegEnd ? todayIso : newExamRegEnd,
      regEnd: newExamRegEnd,
      examStart: newExamStart,
      examEnd: computedEnd >= newExamStart ? computedEnd : newExamStart,
      shifts: ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)'],
      minAttendancePct: newExamType === 'Supplementary' ? 0 : state.settings.minAttendancePct,
      condonationAllowed: newExamType === 'Regular',
      condonationFeeAmount: state.settings.condonationFeeAmount ?? 1500,
      examFeeAmount: newExamFee === '' ? (state.settings.examFeeAmount ?? 2500) : Math.max(0, Number(newExamFee)),
      status: 'Registration Open',
    };
    const announcement = buildExamAnnouncementNotification(created, 'Registration Open');
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => ({
      ...prev,
      examinations: [created, ...prev.examinations],
      notifications: [announcement, ...prev.notifications],
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Exam Controller',
          role: currentUser?.role ?? 'exam',
          action: 'CREATE_EXAM_AND_NOTIFY',
          module: 'Examinations',
          details: `Published "${created.name}" (${branchObj?.code ?? resolvedBranchId}, Fee ₹${created.examFeeAmount}) and notified students & faculty`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    setSelectedExamId(created.id);
    setNewExamName('');
    setNewExamFee('');
    setToast(`Created & opened "${created.name}" and notified respective students & faculty.`);
  };

  const handleSetExamStatus = (status: ExamStatus) => {
    const shouldNotifyOpen =
      status === 'Registration Open' &&
      exam.status !== 'Registration Open' &&
      !state.notifications.some((n) => n.targetExamId === exam.id);
    updateState((prev) => ({
      ...prev,
      examinations: prev.examinations.map((e) => (e.id === exam.id ? { ...e, status } : e)),
      notifications: shouldNotifyOpen
        ? [buildExamAnnouncementNotification({ ...exam, status }, 'Registration Open'), ...prev.notifications]
        : prev.notifications,
    }));
    setToast(
      shouldNotifyOpen
        ? `Examination opened for registration and respective students & faculty notified.`
        : `Examination status updated to ${status}.`,
    );
  };

  const handlePublishExamNotification = (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifMsg.trim()) return;
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const targetBranch = notifBranchId === 'all' ? undefined : state.branches.find((b) => b.id === notifBranchId);
    updateState((prev) => ({
      ...prev,
      notifications: [
        {
          id: uid('notif'),
          title: notifTitle.trim(),
          message: notifMsg.trim(),
          type: 'Exam',
          targetRoles: notifIncludeFaculty ? ['student', 'faculty', 'exam'] : ['student', 'exam'],
          targetCourseId: targetBranch?.courseId,
          targetBranchId: targetBranch?.id,
          targetSemesterId: notifSemId === 'all' ? undefined : notifSemId,
          createdBy: currentUser?.name ?? 'Exam Admin',
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));
    setNotifTitle('');
    setNotifMsg('');
    setToast(
      notifIncludeFaculty
        ? 'Examination notification published to respective Students & Faculty.'
        : 'Examination notification published to Student Dashboard.',
    );
  };

  const handleApproveCondonation = (eligId: string) => {
    const rec = examElig.find((e) => e.id === eligId);
    if (!rec) return;
    const ts = new Date().toISOString().slice(0, 10);
    // Check if student already paid condonation fee or needs fee due created in Accounts
    const existingCondFee = state.studentFeeRecords.find(
      (f) => f.studentId === rec.studentId && f.category === 'Condonation Fee'
    );
    const alreadyPaid = existingCondFee?.status === 'Paid';

    updateState((prev) => ({
      ...prev,
      studentFeeRecords:
        !existingCondFee && exam.condonationFeeAmount > 0
          ? [
              ...prev.studentFeeRecords,
              {
                id: uid('sfr'),
                studentId: rec.studentId,
                feeStructureId: 'fs-cond3',
                feeName: `Attendance Condonation Fee — ${exam.name}`,
                category: 'Condonation Fee',
                academicYearId: exam.academicYearId,
                semesterId: exam.semesterId,
                assignedAmount: exam.condonationFeeAmount,
                paidAmount: 0,
                outstandingAmount: exam.condonationFeeAmount,
                dueDate: exam.examStart,
                status: 'Unpaid',
                createdAt: ts,
              },
            ]
          : prev.studentFeeRecords,
      eligibilityRecords: prev.eligibilityRecords.map((e) => {
        if (e.id !== eligId) return e;
        const nextCondStatus = alreadyPaid || exam.condonationFeeAmount === 0 ? ('Approved & Paid' as const) : ('Requested' as const);
        const outstanding = getStudentOutstandingFee(prev.studentFeeRecords, e.studentId) + (alreadyPaid || existingCondFee ? 0 : exam.condonationFeeAmount);
        const res = evaluateDualEligibility({
          attendancePct: e.attendancePct,
          requiredPct: e.requiredPct,
          outstandingFeeAmount: outstanding,
          isOverridePaid: nextCondStatus === 'Approved & Paid',
        });
        return {
          ...e,
          status: res.status,
          condonationStatus: nextCondStatus,
          feeCleared: res.feeCleared,
          outstandingFeeAmount: outstanding,
          reasonCode: nextCondStatus === 'Requested' ? 'AWAITING_CONDONATION_FEE' : res.reasonCode,
          approvedBy: currentUser?.name,
        };
      }),
    }));
    setToast(
      alreadyPaid || exam.condonationFeeAmount === 0
        ? 'Condonation approved and override granted.'
        : 'Condonation approved & Condonation Fee assigned in Accounts. Student becomes eligible once paid.'
    );
  };

  const handleReviewCondonationRequest = (reqId: string, decision: 'Approved' | 'Rejected') => {
    const req = state.studentRequests.find((r) => r.id === reqId);
    if (!req || !req.examId) {
      setToast('Request has no examination context.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 10);
    updateState((prev) => {
      const existingCondFee = prev.studentFeeRecords.find(
        (f) => f.studentId === req.studentId && f.category === 'Condonation Fee'
      );
      const alreadyPaid = existingCondFee?.status === 'Paid';
      const needFee = decision === 'Approved' && !existingCondFee && exam.condonationFeeAmount > 0;
      const nextFeeRecords = needFee
        ? [
            ...prev.studentFeeRecords,
            {
              id: uid('sfr'),
              studentId: req.studentId,
              feeStructureId: 'fs-cond3',
              feeName: `Attendance Condonation Fee — ${exam.name}`,
              category: 'Condonation Fee' as const,
              academicYearId: exam.academicYearId,
              semesterId: exam.semesterId,
              assignedAmount: exam.condonationFeeAmount,
              paidAmount: 0,
              outstandingAmount: exam.condonationFeeAmount,
              dueDate: exam.examStart,
              status: 'Unpaid' as const,
              createdAt: ts,
            },
          ]
        : prev.studentFeeRecords;
      const outstandingAfter = getStudentOutstandingFee(nextFeeRecords, req.studentId);
      const paid = alreadyPaid || exam.condonationFeeAmount === 0;

      let updatedCount = 0;
      const nextEligibility = prev.eligibilityRecords.map((e) => {
        if (e.examId !== req.examId || e.studentId !== req.studentId) return e;
        if (!(e.attendancePct < e.requiredPct)) return e;
        if (e.condonationStatus === 'Approved & Paid') return e;
        updatedCount++;
        if (decision === 'Approved') {
          return {
            ...e,
            status: paid && outstandingAfter <= 0 ? ('Approved Override' as const) : ('Review Required' as const),
            condonationStatus: paid ? ('Approved & Paid' as const) : ('Requested' as const),
            feeCleared: outstandingAfter <= 0,
            outstandingFeeAmount: outstandingAfter,
            reasonCode: paid ? 'CONDONATION_PAID_AND_APPROVED' : 'AWAITING_CONDONATION_FEE',
            approvedBy: currentUser?.name,
          };
        }
        return {
          ...e,
          condonationStatus: 'Rejected' as const,
          status: outstandingAfter <= 0 ? ('Attendance Shortage' as const) : ('Attendance & Fee Block' as const),
          reasonCode: 'CONDONATION_REJECTED_BY_EXAM_CELL',
          approvedBy: currentUser?.name,
        };
      });

      return {
        ...prev,
        studentFeeRecords: nextFeeRecords,
        eligibilityRecords: nextEligibility,
        studentRequests: prev.studentRequests.map((r) =>
          r.id === reqId
            ? {
                ...r,
                status: decision,
                reviewedBy: currentUser?.name,
                reviewedAt: ts,
                remarks:
                  decision === 'Approved'
                    ? `Condonation approved for ${updatedCount} subject record(s); ${
                        paid ? 'override granted.' : 'condonation fee assigned in Accounts.'
                      }`
                    : req.remarks ?? 'Condonation request rejected.',
              }
            : r
        ),
        notifications: [
          {
            id: uid('notif'),
            title: `Condonation ${decision} — ${exam.name}`,
            message:
              decision === 'Approved'
                ? paid
                  ? 'Your condonation override is active; hall-ticket eligibility is unlocked for the covered subject(s).'
                  : 'Your condonation was approved. Pay the Condonation Fee in Fees & Payments to unlock eligibility.'
                : 'Your condonation request was rejected by the Examination Branch.',
            type: 'Exam' as const,
            targetRoles: ['student' as const],
            targetStudentId: req.studentId,
            createdBy: currentUser?.name ?? 'Examination Branch',
            createdAt: ts,
            readBy: [],
          },
          ...prev.notifications,
        ],
        auditLogs: [
          {
            id: uid('aud'),
            actor: currentUser?.name ?? 'Exam Admin',
            role: currentUser?.role ?? 'exam',
            action: decision === 'Approved' ? 'APPROVE_CONDONATION_REQUEST' : 'REJECT_CONDONATION_REQUEST',
            module: 'Examinations',
            details: `Student condonation request ${decision.toLowerCase()} for ${req.studentId} (${exam.name}); ${updatedCount} eligibility record(s) updated`,
            timestamp: ts,
          },
          ...prev.auditLogs,
        ],
      };
    });
    setToast(
      decision === 'Approved'
        ? 'Condonation request approved; eligibility records updated and fee assignment synced.'
        : 'Condonation request rejected; shortage records reverted.'
    );
  };

  const handleGenerateHallTickets = () => {
    // Stage 3 critical revalidation: re-evaluate BOTH subject attendance & Accounts fee clearance live
    runEligibilityForExam(exam.id);
    const ts = new Date().toISOString().slice(0, 10);
    let generatedCount = 0;
    let blockedCount = 0;

    updateState((prev) => {
      const confirmedRegs = prev.examRegistrations.filter((r) => r.examId === exam.id && r.status === 'Confirmed');
      const newTickets: HallTicket[] = [];
      const blockedReasons: Record<string, string> = {};

      confirmedRegs.forEach((reg) => {
        const liveCheck = evaluateStudentExamEligibility(exam.id, reg.studentId, reg.subjectIds);
        if (!liveCheck.overallEligible) {
          blockedCount++;
          blockedReasons[reg.studentId] = liveCheck.blockedReason;
          return;
        }
        const exists = prev.hallTickets.find(
          (t) => t.examId === exam.id && t.studentId === reg.studentId && t.status !== 'Revoked' && t.status !== 'Blocked'
        );
        if (!exists) {
          generatedCount++;
          newTickets.push({
            id: uid('ht'),
            examId: exam.id,
            studentId: reg.studentId,
            ticketNumber: `HT-2026-${Math.floor(10000 + Math.random() * 89999)}`,
            generatedAt: ts,
            status: 'Generated',
            version: 1,
          });
        }
      });

      // Automatically block previously issued tickets if student became ineligible (attendance/fee change)
      const updatedExisting = prev.hallTickets.map((t) => {
        if (t.examId !== exam.id || t.status === 'Revoked') return t;
        const reason = blockedReasons[t.studentId];
        return reason ? { ...t, status: 'Blocked' as const, revokeReason: reason } : t;
      });

      return {
        ...prev,
        hallTickets: [...newTickets, ...updatedExisting],
      };
    });

    setToast(`Dual-condition revalidation complete: generated ${generatedCount} hall ticket(s); blocked ${blockedCount} ineligible student(s).`);
  };

  const handleVerifyHallTicket = (ticketId: string) => {
    updateState((prev) => ({
      ...prev,
      hallTickets: prev.hallTickets.map((t) =>
        t.id === ticketId && t.status === 'Generated'
          ? { ...t, status: 'Verified', verifiedBy: currentUser?.name ?? 'Exam Controller' }
          : t
      ),
    }));
    setToast('Hall ticket verified and ready for student publication.');
  };

  const handleConfirmRevokeTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeModal || !revokeModal.reason.trim()) {
      setToast('Revocation reason is mandatory.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const { ticket, reason } = revokeModal;
    updateState((prev) => ({
      ...prev,
      hallTickets: prev.hallTickets.map((t) =>
        t.id === ticket.id ? { ...t, status: 'Revoked', revokeReason: reason.trim() } : t
      ),
      notifications: [
        {
          id: uid('notif'),
          title: `Hall Ticket Revoked — ${exam.name}`,
          message: `Ticket ${ticket.ticketNumber} was revoked: ${reason.trim()}.`,
          type: 'Exam',
          targetRoles: ['student', 'exam'],
          targetStudentId: ticket.studentId,
          createdBy: currentUser?.name ?? 'Examination Controller',
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));
    setRevokeModal(null);
    setToast(`Revoked hall ticket ${ticket.ticketNumber} and notified student.`);
  };

  const handlePublishHallTickets = () => {
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => ({
      ...prev,
      hallTickets: prev.hallTickets.map((t) =>
        t.examId === exam.id && (t.status === 'Generated' || t.status === 'Verified')
          ? { ...t, status: 'Published' }
          : t
      ),
      notifications: [
        {
          id: uid('notif'),
          title: `Hall Tickets Released — ${exam.name}`,
          message: 'Eligible students can now view and download their examination hall ticket from Examinations.',
          type: 'Exam',
          targetRoles: ['student'],
          createdBy: currentUser?.name ?? 'Examination Branch',
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));
    setToast('Verified/Generated hall tickets published to Student Dashboard!');
  };

  const detectTimetableClashes = () => {
    const clashes: string[] = [];
    for (let i = 0; i < examSlots.length; i++) {
      for (let j = i + 1; j < examSlots.length; j++) {
        const a = examSlots[i];
        const b = examSlots[j];
        if (a.date === b.date && a.shift === b.shift) {
          const shared = examRegs.filter(
            (r) => r.subjectIds.includes(a.subjectId) && r.subjectIds.includes(b.subjectId)
          );
          if (shared.length > 0) {
            clashes.push(`Clash on ${a.date} (${a.shift}) for ${shared.length} student(s).`);
          }
        }
      }
    }
    return clashes;
  };

  const handleGenerateDraftSchedule = () => {
    // PRD §3.3: one action packs subjects into day/shift cells, detects candidate clashes
    // during generation, and seats confirmed candidates for capacity-feasible slots.
    const confirmedRegs = examRegs.filter((r) => r.status === 'Confirmed');
    const rooms = state.examRooms.filter((r) => r.status === 'Available');
    if (exam.subjectIds.length === 0) {
      setToast('No subjects attached to this examination.');
      return;
    }

    const cells = packExamSchedule(exam.subjectIds, exam.examStart, exam.shifts);
    const clashes = detectExamScheduleClashes(cells, confirmedRegs);
    if (clashes.length > 0) {
      setToast(`Draft blocked by clash: ${clashes[0].description}`);
      return;
    }

    const policy = seatingPolicy;
    const step = policy === 'ALTERNATE' ? 2 : 1;
    const capacity = computeEffectiveSeatingCapacity(rooms, step);
    const shortfalls = cells
      .map((cell) => {
        const candidates = confirmedRegs.filter((r) => r.subjectIds.includes(cell.subjectId)).length;
        return { subjectId: cell.subjectId, shortfall: Math.max(0, candidates - capacity) };
      })
      .filter((x) => x.shortfall > 0);
    const seatableSubjectIds = new Set(
      cells.filter((c) => !shortfalls.some((f) => f.subjectId === c.subjectId)).map((c) => c.subjectId)
    );

    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const nextPlanVersion = Math.max(0, ...examSeating.map((a) => a.planVersion ?? 1)) + 1;

    const slots = cells.map((c) => ({
      id: uid('slot'),
      examId: exam.id,
      subjectId: c.subjectId,
      date: c.date,
      shift: c.shift as 'Morning (09:30 - 12:30)' | 'Afternoon (14:00 - 17:00)',
      approved: false,
    }));

    const allocations: typeof state.seatingAllocations = [];
    for (const slot of slots.filter((s) => seatableSubjectIds.has(s.subjectId))) {
      let candidates = confirmedRegs.filter((r) => r.subjectIds.includes(slot.subjectId));
      if (policy === 'RANDOM') {
        candidates = [...candidates].sort(() => Math.random() - 0.5);
      } else if (policy === 'INTERLEAVED') {
        candidates = [...candidates].sort((a, b) => b.studentId.localeCompare(a.studentId));
      } else {
        candidates = [...candidates].sort((a, b) => a.studentId.localeCompare(b.studentId));
      }
      let roomIdx = 0;
      let seatCounter = 1;
      for (const reg of candidates) {
        while (roomIdx < rooms.length && seatCounter > rooms[roomIdx].capacity) {
          roomIdx++;
          seatCounter = 1;
        }
        const room = rooms[roomIdx];
        if (!room) break;
        const grid = computeRoomGridSeat(seatCounter, room.columnsCount ?? 6);
        allocations.push({
          id: uid('seat'),
          examId: exam.id,
          slotId: slot.id,
          roomId: room.id,
          studentId: reg.studentId,
          seatNumber: `${room.roomNumber}-${grid.seatCode}`,
          rowLabel: grid.rowLabel,
          colNumber: grid.colNumber,
          planVersion: nextPlanVersion,
          policy,
          approved: false,
        });
        seatCounter += step;
      }
    }

    updateState((prev) => ({
      ...prev,
      timetableSlots: [...prev.timetableSlots.filter((t) => t.examId !== exam.id), ...slots],
      seatingAllocations: [
        ...prev.seatingAllocations.filter((s) => s.examId !== exam.id),
        ...allocations,
      ],
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Exam Admin',
          role: currentUser?.role ?? 'exam',
          action: 'GENERATE_DRAFT_SCHEDULE',
          module: 'Examinations',
          details: `Single-action draft for ${exam.name}: ${slots.length} slot(s), plan v${nextPlanVersion} with ${allocations.length} seat(s), ${shortfalls.length} capacity shortfall(s)`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));

    setDraftShortfalls((p) => ({ ...p, [exam.id]: shortfalls }));
    setToast(
      shortfalls.length
        ? `Draft schedule generated: ${slots.length} slot(s), plan v${nextPlanVersion} with ${allocations.length} seat(s). ${shortfalls.length} subject(s) exceed room capacity (${capacity} effective seats) and remain unseated — add rooms or change the seating policy before approval.`
        : `Draft schedule generated in one action: ${slots.length} slot(s), ${policy.toLowerCase()} seating plan v${nextPlanVersion} with ${allocations.length} seat(s).`
    );
  };

  const handleApproveTimetable = () => {
    const clashes = detectTimetableClashes();
    if (clashes.length > 0) {
      setToast(`Cannot approve timetable: ${clashes[0]}`);
      return;
    }
    updateState((prev) => ({
      ...prev,
      timetableSlots: prev.timetableSlots.map((t) => (t.examId === exam.id ? { ...t, approved: true } : t)),
    }));
    setDraftShortfalls((p) => ({ ...p, [exam.id]: [] }));
    setToast('Timetable approved and published to Student Dashboard.');
  };

  const handleGenerateSeating = () => {
    const rooms = state.examRooms.filter((r) => r.status === 'Available');
    const targetSlots = seatingSlotScope === 'ALL' ? examSlots : examSlots.filter((s) => s.id === seatingSlotScope);
    if (rooms.length === 0 || targetSlots.length === 0) {
      setToast('Ensure timetable slots and available rooms exist first.');
      return;
    }
    const step = seatingPolicy === 'ALTERNATE' ? 2 : 1;
    const totalEffectiveSeats = rooms.reduce((sum, r) => sum + Math.floor((r.capacity + step - 1) / step), 0);
    const nextPlanVersion = Math.max(0, ...examSeating.map((a) => a.planVersion ?? 1)) + 1;

    const allocations: typeof state.seatingAllocations = [];
    for (const slot of targetSlots) {
      let candidates = examRegs.filter(
        (r) =>
          r.status === 'Confirmed' &&
          r.subjectIds.includes(slot.subjectId) &&
          evaluateStudentExamEligibility(exam.id, r.studentId, [slot.subjectId]).overallEligible
      );
      if (candidates.length > totalEffectiveSeats) {
        const sub = state.subjects.find((s) => s.id === slot.subjectId);
        setToast(
          `Capacity overflow blocked for ${sub?.code ?? slot.subjectId}: ${candidates.length} eligible student(s), only ${totalEffectiveSeats} effective seat(s) under ${seatingPolicy} policy.`
        );
        return;
      }
      if (seatingPolicy === 'RANDOM') {
        candidates = [...candidates].sort(() => Math.random() - 0.5);
      } else if (seatingPolicy === 'INTERLEAVED') {
        candidates = [...candidates].sort((a, b) => a.studentId.localeCompare(b.studentId)).reverse();
      }
      let roomIdx = 0;
      let seatCounter = 1;
      candidates.forEach((reg) => {
        while (roomIdx < rooms.length && seatCounter > rooms[roomIdx].capacity) {
          roomIdx++;
          seatCounter = 1;
        }
        const room = rooms[roomIdx];
        if (!room) return;
        const grid = computeRoomGridSeat(seatCounter, room.columnsCount ?? 6);
        allocations.push({
          id: uid('seat'),
          examId: exam.id,
          slotId: slot.id,
          roomId: room.id,
          studentId: reg.studentId,
          seatNumber: `${room.roomNumber}-${grid.seatCode}`,
          rowLabel: grid.rowLabel,
          colNumber: grid.colNumber,
          planVersion: nextPlanVersion,
          policy: seatingPolicy,
          approved: false,
        });
        seatCounter += step;
      });
    }

    const replacedSlotIds = new Set(targetSlots.map((s) => s.id));
    updateState((prev) => ({
      ...prev,
      seatingAllocations: [
        ...prev.seatingAllocations.filter((s) => !(s.examId === exam.id && replacedSlotIds.has(s.slotId))),
        ...allocations,
      ],
    }));
    setToast(`Generated Seating Plan v${nextPlanVersion}: allocated ${allocations.length} seat(s) using ${seatingPolicy} policy.`);
  };

  const handleManualReassignSeat = (allocationId: string, nextRoomId: string) => {
    const target = state.seatingAllocations.find((a) => a.id === allocationId);
    const room = state.examRooms.find((r) => r.id === nextRoomId);
    if (!target || !room || room.status !== 'Available') {
      setToast('Selected destination room is not available.');
      return;
    }
    const occupiedInRoom = state.seatingAllocations.filter(
      (a) => a.slotId === target.slotId && a.roomId === room.id && a.id !== target.id
    );
    if (occupiedInRoom.length >= room.capacity) {
      setToast(`Room ${room.roomNumber} is at full capacity (${room.capacity}).`);
      return;
    }
    const usedSeats = new Set(occupiedInRoom.map((a) => a.seatNumber));
    let seatCounter = 1;
    let candidateSeat = `${room.roomNumber}-${computeRoomGridSeat(seatCounter, room.columnsCount ?? 6).seatCode}`;
    let grid = computeRoomGridSeat(seatCounter, room.columnsCount ?? 6);
    while (usedSeats.has(candidateSeat) && seatCounter <= room.capacity) {
      seatCounter++;
      grid = computeRoomGridSeat(seatCounter, room.columnsCount ?? 6);
      candidateSeat = `${room.roomNumber}-${grid.seatCode}`;
    }
    updateState((prev) => ({
      ...prev,
      seatingAllocations: prev.seatingAllocations.map((a) =>
        a.id === allocationId
          ? { ...a, roomId: room.id, seatNumber: candidateSeat, rowLabel: grid.rowLabel, colNumber: grid.colNumber, approved: false }
          : a
      ),
    }));
    setToast(`Moved student to ${candidateSeat} (re-approval required before publishing).`);
  };

  const handleApproveSeating = () => {
    updateState((prev) => ({
      ...prev,
      seatingAllocations: prev.seatingAllocations.map((s) => (s.examId === exam.id ? { ...s, approved: true } : s)),
      examinations: prev.examinations.map((e) =>
        e.id === exam.id ? { ...e, status: 'Timetable & Seating Approved' } : e
      ),
    }));
    setToast('Room & Seating allocations approved and synced to Hall Tickets.');
  };

  const handleSaveExamDayAttendance = () => {
    const activeSlotId = examDaySlotId || examSlots[0]?.id;
    const activeRoomId = examDayRoomId || state.examRooms[0]?.id;
    if (!activeSlotId || !activeRoomId) {
      setToast('Select a valid examination timetable slot and room.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const roomAllocations = examSeating.filter((s) => s.slotId === activeSlotId && s.roomId === activeRoomId);
    const slotObj = examSlots.find((t) => t.id === activeSlotId);
    const candidateIds =
      roomAllocations.length > 0
        ? roomAllocations.map((a) => a.studentId)
        : examRegs.filter((r) => slotObj && r.subjectIds.includes(slotObj.subjectId)).map((r) => r.studentId);

    if (candidateIds.length === 0) {
      setToast('No candidates scheduled in this slot/room.');
      return;
    }

    const entries = candidateIds.map((studentId) => {
      const draft = examDayDraft[studentId];
      return {
        id: uid('exatt'),
        examId: exam.id,
        slotId: activeSlotId,
        roomId: activeRoomId,
        studentId,
        status: draft?.status ?? 'Present',
        incidentNote: draft?.note?.trim() || undefined,
        recordedBy: currentUser?.name ?? 'Exam Invigilator',
        recordedAt: ts,
      };
    });
    const malpracticeCount = entries.filter((e) => e.status === 'Malpractice').length;

    updateState((prev) => ({
      ...prev,
      examDayAttendance: [
        ...(prev.examDayAttendance ?? []).filter(
          (d) => !(d.examId === exam.id && d.slotId === activeSlotId && d.roomId === activeRoomId)
        ),
        ...entries,
      ],
      notifications:
        malpracticeCount > 0
          ? [
              {
                id: uid('notif'),
                title: `Exam-Day Malpractice Incident Flagged (${exam.name})`,
                message: `${malpracticeCount} malpractice incident(s) logged in room ${state.examRooms.find((r) => r.id === activeRoomId)?.roomNumber ?? activeRoomId}. Classroom attendance unaffected.`,
                type: 'Exam',
                targetRoles: ['exam', 'admin'],
                createdBy: currentUser?.name ?? 'Exam Invigilator',
                createdAt: ts,
                readBy: [],
              },
              ...prev.notifications,
            ]
          : prev.notifications,
    }));
    setToast(`Saved exam-day attendance for ${entries.length} candidate(s) (separate from classroom 75% attendance).`);
  };

  const handleSaveIndividualMark = (e: React.FormEvent) => {
    e.preventDefault();
    const sub = state.subjects.find((s) => s.id === markSubjectId);
    const max = sub?.maxMarks ?? 100;
    const val = markResultCase === 'Present' ? Number(markValue) : 0;
    if (markResultCase === 'Present' && (Number.isNaN(val) || val < 0 || val > max)) {
      setToast(`Invalid marks: must be between 0 and ${max}.`);
      return;
    }
    const existing = state.marksRecords.find(
      (m) => m.examId === exam.id && m.studentId === markStudentId && m.subjectId === markSubjectId
    );
    if (existing && existing.status !== 'Draft') {
      setToast(`Marks already locked in ${existing.status} stage. Return to Draft or use Controlled Published Correction.`);
      return;
    }
    const grade =
      markResultCase === 'Absent'
        ? 'AB'
        : markResultCase === 'Withheld'
        ? 'WH'
        : markResultCase === 'Exempted'
        ? 'EX'
        : computeGrade(val, max, state.settings.gradeBands).grade;

    updateState((prev) => {
      if (existing) {
        return {
          ...prev,
          marksRecords: prev.marksRecords.map((m) =>
            m.id === existing.id
              ? { ...m, marksObtained: val, grade, resultCase: markResultCase, status: 'Draft' }
              : m
          ),
        };
      }
      return {
        ...prev,
        marksRecords: [
          {
            ...createMarksEntry(exam.id, markStudentId, markSubjectId, val, max, 'Draft', undefined, state.settings.gradeBands),
            grade,
            resultCase: markResultCase,
            memoVersion: 1,
          },
          ...prev.marksRecords,
        ],
      };
    });
    setToast(`Saved draft ${markResultCase} entry.`);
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

  const handleConfirmCsvImport = () => {
    if (!importPreview) return;
    const validRows = importPreview.filter((r) => r.valid && r.studentId && r.subjectId);
    const batchId = uid('batch');
    let skippedLocked = 0;
    let importedCount = 0;

    updateState((prev) => {
      let next = [...prev.marksRecords];
      validRows.forEach((row) => {
        const existing = next.find(
          (m) => m.examId === exam.id && m.studentId === row.studentId && m.subjectId === row.subjectId
        );
        if (existing && existing.status !== 'Draft') {
          skippedLocked++;
          return;
        }
        next = next.filter(
          (m) => !(m.examId === exam.id && m.studentId === row.studentId && m.subjectId === row.subjectId)
        );
        importedCount++;
        next.unshift({
          ...createMarksEntry(exam.id, row.studentId!, row.subjectId!, row.marks, row.maxMarks ?? 100, 'Submitted', batchId, state.settings.gradeBands),
          resultCase: 'Present',
          memoVersion: 1,
        });
      });
      return { ...prev, marksRecords: next };
    });
    setImportPreview(null);
    setToast(
      `Imported ${importedCount} record(s) under ${batchId}.${skippedLocked > 0 ? ` Skipped ${skippedLocked} locked record(s).` : ''}`
    );
  };

  const handleCorrectPublishedMark = (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionModal) return;
    const val = Number(correctionModal.newMarks);
    const { mark, reason } = correctionModal;
    if (!reason.trim()) {
      setToast('Mandatory audit reason is required for post-publication correction.');
      return;
    }
    if (Number.isNaN(val) || val < 0 || val > mark.maxMarks) {
      setToast(`Marks must be between 0 and ${mark.maxMarks}.`);
      return;
    }
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const { grade } = computeGrade(val, mark.maxMarks, state.settings.gradeBands);
    const nextMemoVer = (mark.memoVersion ?? 1) + 1;
    const sub = state.subjects.find((s) => s.id === mark.subjectId);

    updateState((prev) => ({
      ...prev,
      marksRecords: prev.marksRecords.map((m) =>
        m.id === mark.id
          ? {
              ...m,
              originalMarks: m.originalMarks ?? m.marksObtained,
              marksObtained: val,
              grade,
              resultCase: 'Present',
              correctionReason: reason.trim(),
              memoVersion: nextMemoVer,
              correctedBy: currentUser?.name ?? 'Controller of Examinations',
              correctedAt: ts,
            }
          : m
      ),
      notifications: [
        {
          id: uid('notif'),
          title: `Revised Marks Memo v${nextMemoVer} Issued (${exam.name})`,
          message: `Corrected ${sub?.code ?? mark.subjectId} marks to ${val}/${mark.maxMarks} (Grade ${grade}). Reason: ${reason.trim()}.`,
          type: 'Exam',
          targetRoles: ['student', 'exam'],
          targetStudentId: mark.studentId,
          createdBy: currentUser?.name ?? 'Result Approver',
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Result Approver',
          role: currentUser?.role ?? 'exam',
          action: 'POST_PUBLICATION_CORRECTION',
          module: 'Results',
          details: `Corrected ${mark.id} (${sub?.code}): ${mark.marksObtained} -> ${val}, Memo v${nextMemoVer}. Reason: ${reason.trim()}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    setCorrectionModal(null);
    setToast(`Published marks corrected safely. Original preserved & Memo v${nextMemoVer} notified.`);
  };

  const handleMarksWorkflow = (nextStatus: 'Submitted' | 'Reviewed' | 'Approved' | 'Draft' | 'Published') => {
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => ({
      ...prev,
      marksRecords: prev.marksRecords.map((m) => (m.examId === exam.id ? { ...m, status: nextStatus } : m)),
      examinations:
        nextStatus === 'Published'
          ? prev.examinations.map((e) => (e.id === exam.id ? { ...e, status: 'Results Published' } : e))
          : prev.examinations,
      notifications:
        nextStatus === 'Published'
          ? [
              {
                id: uid('notif'),
                title: `Official Results Published — ${exam.name}`,
                message: 'Your official results and downloadable Marks Memo are now available in Results & Marks Memos.',
                type: 'Exam',
                targetRoles: ['student', 'exam'],
                createdBy: currentUser?.name ?? 'Result Approver',
                createdAt: ts,
                readBy: [],
              },
              ...prev.notifications,
            ]
          : prev.notifications,
    }));
    setToast(
      nextStatus === 'Published'
        ? 'Results officially published & Marks Memos released to Student Dashboard!'
        : `Result batch moved to ${nextStatus}.`
    );
  };

  const handleExportReport = () => {
    if (reportType === 'registrations') {
      downloadCsv(
        `${exam.id}_registrations.csv`,
        ['Application No', 'Roll No', 'Student', 'Subjects', 'Fee Paid', 'Status'],
        examRegs.map((r) => {
          const st = state.students.find((s) => s.id === r.studentId);
          return [r.applicationNo, st?.rollNumber ?? '', st?.name ?? '', r.subjectIds.length, r.feePaid ? 'Yes' : 'No', r.status];
        })
      );
    } else if (reportType === 'eligibility') {
      downloadCsv(
        `${exam.id}_eligibility.csv`,
        ['Roll No', 'Student', 'Subject', 'Attendance %', 'Status', 'Condonation'],
        examElig.map((e) => {
          const st = state.students.find((s) => s.id === e.studentId);
          const sub = state.subjects.find((s) => s.id === e.subjectId);
          return [st?.rollNumber ?? '', st?.name ?? '', sub?.code ?? '', `${e.attendancePct}%`, e.status, e.condonationStatus];
        })
      );
    } else {
      downloadCsv(
        `${exam.id}_marks_results.csv`,
        ['Roll No', 'Student', 'Subject', 'Marks', 'Max', 'Grade', 'Workflow Status'],
        examMarks.map((m) => {
          const st = state.students.find((s) => s.id === m.studentId);
          const sub = state.subjects.find((s) => s.id === m.subjectId);
          return [st?.rollNumber ?? '', st?.name ?? '', sub?.code ?? '', m.marksObtained, m.maxMarks, m.grade, m.status];
        })
      );
    }
    setToast('Report exported as CSV.');
  };

  if (!exam) return null;
  const clashes = detectTimetableClashes();

  return (
    <DashboardShell role="exam" navItems={navItems} activeTab={tab} onSelectTab={setTab}>
      <Toast message={toast} onClear={() => setToast(null)} />

      {/* Active Examination Selector Bar (shown on operational tabs; on overview KPIs come first) */}
      {tab !== 'overview' && tab !== 'planning' && tab !== 'timetable_versions' && (
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600 uppercase tracking-wide">Active Examination:</span>
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900"
            >
              {state.examinations.map((e) => (
                <option key={e.id} value={e.id}>
                  [{e.type}] {e.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <Badge>{exam.type}</Badge>
            <Badge>{exam.status}</Badge>
          </div>
        </div>
      )}

      {/* EXAMINATION PLANNING & TIMETABLE VERSIONING */}
      {tab === 'planning' && (
        <ExamPlanningTimetablePanel
          mode="planning"
          onToast={setToast}
          onSwitchMode={(next) => setTab(next === 'timetable' ? 'timetable_versions' : 'planning')}
        />
      )}
      {tab === 'timetable_versions' && (
        <ExamPlanningTimetablePanel
          mode="timetable"
          onToast={setToast}
          onSwitchMode={(next) => setTab(next === 'timetable' ? 'timetable_versions' : 'planning')}
        />
      )}

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* FIRST IMPACT: Interactive KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              tag="Registrations"
              label="Total Applications"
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
              value={examMarks.length}
              subtext={exam.status}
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
            subtitle={`Active Examination: ${exam.name} (${exam.type})`}
            meta={`Status: ${exam.status} · Reg Window: ${exam.regStart} to ${exam.regEnd} · Min Attendance: ${exam.minAttendancePct}%`}
            ctaLabel="Run Eligibility Check"
            onCtaClick={() => {
              const c = runEligibilityForExam(exam.id);
              setToast(`Evaluated ${c} subject eligibility record(s) from latest attendance.`);
              setTab('eligibility');
            }}
          />

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-600 uppercase tracking-wide">Switch Active Exam:</span>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900"
              >
                {state.examinations.map((e) => (
                  <option key={e.id} value={e.id}>
                    [{e.type}] {e.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <Badge>{exam.type}</Badge>
              <Badge>{exam.status}</Badge>
            </div>
          </div>

          <Card title="Examination Lifecycle Tracker" topAccent="blue" subtitle="Strict stage progression for the selected examination">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {LIFECYCLE_STEPS.map((step, idx) => {
                const currentIdx = LIFECYCLE_STEPS.indexOf(exam.status);
                const done = idx <= currentIdx;
                return (
                  <div
                    key={step}
                    className={`rounded-lg border p-2.5 text-xs ${
                      done ? 'border-[#0061F2]/40 bg-blue-50 text-[#0052CC]' : 'border-slate-200 bg-slate-50 text-slate-400'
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
              items={state.notifications.filter((n) => n.targetRoles.includes('exam'))}
              userId={currentUser?.id ?? ''}
              onMarkRead={markNotificationRead}
              onViewAll={() => setTab('notifications')}
            />
          </div>
        </div>
      )}

      {/* CONFIGURATION */}
      {tab === 'config' && (
        <div className="space-y-6">
          <SectionHeader title="Examination Configuration" description="Configure examination types, dates, attendance thresholds, fees, and lifecycle status." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Create New Examination" topAccent="blue">
              <form onSubmit={handleCreateExam} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Examination Name</label>
                  <input value={newExamName} onChange={(e) => setNewExamName(e.target.value)} placeholder="e.g. B.Tech CSE Sem 3 Mid-Term" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
                    <select value={newExamType} onChange={(e) => setNewExamType(e.target.value as Examination['type'])} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                      <option value="Regular">Regular</option>
                      <option value="Supplementary">Supplementary</option>
                      <option value="Internal">Internal</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Branch</label>
                    <select value={newExamBranchId} onChange={(e) => setNewExamBranchId(e.target.value)} aria-label="Branch" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                      {state.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Semester</label>
                    <select value={newExamSem} onChange={(e) => setNewExamSem(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                      {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Reg Closes</label>
                    <input type="date" value={newExamRegEnd} onChange={(e) => setNewExamRegEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Exam Starts</label>
                    <input type="date" value={newExamStart} onChange={(e) => setNewExamStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs" />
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
                  Publish & Open Registration
                </button>
              </form>
            </Card>

            <Card title="Selected Examination Settings & Lifecycle Control" topAccent="amber">
              <dl className="space-y-2.5 text-xs mb-4">
                <div className="flex justify-between"><dt className="text-slate-500">Registration Window</dt><dd className="font-medium">{exam.regStart} → {exam.regEnd}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">Examination Window</dt><dd className="font-medium">{exam.examStart} → {exam.examEnd}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">Min Attendance Threshold</dt><dd className="font-semibold">{exam.minAttendancePct}%</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">Exam Fee / Condonation Fee</dt><dd className="font-semibold">{formatCurrency(exam.examFeeAmount)} / {formatCurrency(exam.condonationFeeAmount)}</dd></div>
              </dl>
              <p className="text-xs font-semibold text-slate-700 mb-2">Update Examination State</p>
              <div className="flex flex-wrap gap-2">
                {(['Draft', 'Registration Open', 'Registration Closed', 'Completed'] as ExamStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleSetExamStatus(st)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      exam.status === st ? 'border-[#0061F2] bg-[#0061F2] text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </Card>
          </div>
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
                <div className="grid grid-cols-2 gap-3">
                  <select value={notifBranchId} onChange={(e) => setNotifBranchId(e.target.value)} aria-label="Target Branch" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                    <option value="all">All Branches</option>
                    {state.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                  </select>
                  <select value={notifSemId} onChange={(e) => setNotifSemId(e.target.value)} aria-label="Target Semester" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                    <option value="all">All Semesters</option>
                    {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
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
              <div className="space-y-3">
                {state.notifications
                  .filter((n) => n.type === 'Exam')
                  .slice(0, 5)
                  .map((n) => (
                    <div key={n.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                      <p className="font-semibold text-slate-900">{n.title}</p>
                      <p className="mt-1 text-slate-600">{n.message}</p>
                      <p className="mt-1 text-[10px] text-slate-400">{n.createdAt}</p>
                    </div>
                  ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* REGISTRATIONS */}
      {tab === 'registrations' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Total" label="Applications Submitted" value={examRegs.length} accent="blue" icon={<ClipboardList className="h-5 w-5" />} />
            <StatCard tag="Confirmed" label="Fee Verified" value={examRegs.filter((r) => r.feePaid).length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            <StatCard tag="Pending" label="Awaiting Fee Payment" value={examRegs.filter((r) => !r.feePaid).length} accent="amber" icon={<Users className="h-5 w-5" />} />
          </div>
          <SectionHeader title="Examination Registrations" description="Tracks student registrations and verified fee status from Accounts." />
          <ControllerStagesPanel examId={exam?.id} stage="registrations" onToast={setToast} />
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
                        {r.subjectIds.map((sid) => state.subjects.find((s) => s.id === sid)?.code).join(', ')}
                      </td>
                      <td className="px-4 py-2.5"><Badge tone={r.feePaid ? 'green' : 'red'}>{r.feePaid ? 'Verified Paid' : 'Pending Payment'}</Badge></td>
                      <td className="px-4 py-2.5"><Badge>{r.status}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* ELIGIBILITY ENGINE */}
      {tab === 'eligibility' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Evaluated" label="Total Subject Records" value={examElig.length} accent="blue" icon={<ShieldCheck className="h-5 w-5" />} />
            <StatCard tag="Cleared" label="Eligible / Override" value={examElig.filter((e) => isEligibilityPassingStatus(e.status)).length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            <StatCard tag="Flagged" label="Attendance or Fee Block" value={blockedEligCount} accent="coral" icon={<Users className="h-5 w-5" />} />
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
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                      eligFilter === f
                        ? 'bg-[#14233C] text-white border-[#14233C]'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {f === 'ALL' ? 'All Records' : f === 'ELIGIBLE' ? 'Cleared Only' : 'Blocked Only'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    const count = runEligibilityForExam(exam.id);
                    setToast(`Dual-condition check evaluated ${count} record(s) from Attendance & Accounts.`);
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
                (r) => r.type === 'Condonation' && r.examId === exam.id && r.status === 'Pending'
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
                      const liveFeeDue = e.outstandingFeeAmount ?? getStudentOutstandingFee(state.studentFeeRecords, e.studentId);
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
                            {attShort && exam.condonationAllowed && e.condonationStatus === 'None' && (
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
        </div>
      )}

      {/* HALL TICKETS */}
      {tab === 'halltickets' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Confirmed" label="Registered Candidates" value={examRegs.filter((r) => r.status === 'Confirmed').length} accent="blue" icon={<Users className="h-5 w-5" />} />
            <StatCard tag="Generated" label="Issued Hall Tickets" value={examTickets.length} accent="amber" icon={<Ticket className="h-5 w-5" />} />
            <StatCard tag="Published" label="Visible to Students" value={examTickets.filter((t) => t.status === 'Published').length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
          </div>
          <SectionHeader
            title="Hall-Ticket Lifecycle & Revalidation"
            description="Revalidates latest Attendance & Accounts Fee Clearance before issuance. Lifecycle: Generated → Verified → Published (or Revoked/Blocked)."
            actions={
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleGenerateHallTickets}
                  className="rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                >
                  Revalidate & Generate Bulk Tickets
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
          <ControllerStagesPanel examId={exam?.id} stage="halltickets" onToast={setToast} />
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
        </div>
      )}

      {/* TIMETABLE & SHIFTS */}
      {tab === 'timetable' && (
        <div className="space-y-6">
          <ExamShiftAndDraftBatchPanel examId={exam?.id} onToast={setToast} />
          <SectionHeader
            title="Timetable & Shift Management"
            description="One action drafts the schedule: subjects packed into day/shift cells, candidate clashes detected during generation, and seating allocated — then approve & publish."
            actions={
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={handleGenerateDraftSchedule} className="rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Generate Draft Schedule (Timetable + Shifts + Seating)
                </button>
                <button type="button" onClick={handleApproveTimetable} className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                  Approve & Publish Timetable
                </button>
              </div>
            }
          />
          {clashes.length > 0 && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              {clashes.join(' ')}
            </div>
          )}
          {(draftShortfalls[exam.id] ?? []).length > 0 && (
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
                          onChange={(e) =>
                            updateState((prev) => ({
                              ...prev,
                              timetableSlots: prev.timetableSlots.map((t) =>
                                t.id === slot.id ? { ...t, date: e.target.value, approved: false } : t
                              ),
                            }))
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <select
                          value={slot.shift}
                          onChange={(e) =>
                            updateState((prev) => ({
                              ...prev,
                              timetableSlots: prev.timetableSlots.map((t) =>
                                t.id === slot.id
                                  ? { ...t, shift: e.target.value as typeof slot.shift, approved: false }
                                  : t
                              ),
                            }))
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          <option value="Morning (09:30 - 12:30)">Morning (09:30 - 12:30)</option>
                          <option value="Afternoon (14:00 - 17:00)">Afternoon (14:00 - 17:00)</option>
                        </select>
                      </td>
                      <td className="px-4 py-2.5"><Badge tone={slot.approved ? 'green' : 'amber'}>{slot.approved ? 'Approved' : 'Draft'}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* ELECTIVE CHANGES (EXAM DEPT ADMIN) */}
      {tab === 'elective_changes' && (
        <div className="space-y-6">
          <SectionHeader
            title="Elective Subject Change Requests (Examination Dept Admin)"
            description="Review student elective changes alongside current subject attendance, exam registration status, and full transition trail."
          />
          <ExamAdminElectiveQueuePanel onToast={setToast} />
        </div>
      )}

      {/* ROOM & SEATING */}
      {tab === 'seating' && (
        <div className="space-y-6">
          <ControllerStagesPanel examId={exam?.id} stage="seating" onToast={setToast} />
          <SectionHeader
            title="Room & Seating Allocation (Rows × Columns Grid)"
            description="Admin maintains rooms; Examination allocates eligible candidates per session or full exam batch with visual grid and manual adjustments."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={seatingSlotScope}
                  onChange={(e) => setSeatingSlotScope(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700"
                >
                  <option value="ALL">Scope: All Exam Slots (Batch)</option>
                  {examSlots.map((slot) => {
                    const sub = state.subjects.find((s) => s.id === slot.subjectId);
                    return <option key={slot.id} value={slot.id}>Slot: {sub?.code} ({slot.date})</option>;
                  })}
                </select>
                <select
                  value={seatingPolicy}
                  onChange={(e) => setSeatingPolicy(e.target.value as SeatingPolicy)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700"
                >
                  <option value="CONSECUTIVE">Sequential Roll Order</option>
                  <option value="RANDOM">Random Distribution</option>
                  <option value="ALTERNATE">Alternate Bench (1-Gap)</option>
                  <option value="INTERLEAVED">Mixed / Interleaved Branch</option>
                </select>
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
              <Card key={r.id} title={`Room ${r.roomNumber}`} topAccent="cyan" subtitle={`${r.building} · ${r.floor ?? 'Floor 1'}`} action={<Badge tone={r.status === 'Available' ? 'green' : 'red'}>{r.status}</Badge>}>
                <p className="text-xs text-slate-600">Grid: <strong>{r.rowsCount ?? 5}×{r.columnsCount ?? 6}</strong> ({r.capacity} seats) · Accessible: {r.accessible ? 'Yes' : 'No'}</p>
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
                const roomAllocs = examSeating.filter((a) => a.slotId === activeSlot.id && a.roomId === activeRoom.id);
                const bySeat = new Map(roomAllocs.map((a) => [a.seatNumber, a]));
                return (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2 text-xs">
                      <select value={activeSlot.id} onChange={(e) => setGridViewSlotId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold">
                        {examSlots.map((slot) => {
                          const sub = state.subjects.find((s) => s.id === slot.subjectId);
                          return <option key={slot.id} value={slot.id}>{sub?.code} — {slot.date}</option>;
                        })}
                      </select>
                      <select value={activeRoom.id} onChange={(e) => setGridViewRoomId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold">
                        {state.examRooms.map((r) => <option key={r.id} value={r.id}>{r.roomNumber} ({r.building})</option>)}
                      </select>
                    </div>
                    <div className="overflow-x-auto">
                      <div className="grid gap-1.5 min-w-[480px]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                        {Array.from({ length: rows * cols }).map((_, i) => {
                          const seatNum = i + 1;
                          const grid = computeRoomGridSeat(seatNum, cols);
                          const fullCode = `${activeRoom.roomNumber}-${grid.seatCode}`;
                          const alloc = bySeat.get(fullCode);
                          const st = alloc ? state.students.find((x) => x.id === alloc.studentId) : undefined;
                          return (
                            <div
                              key={fullCode}
                              className={`rounded border p-1.5 text-center text-[11px] ${
                                alloc ? 'border-blue-300 bg-blue-50 text-slate-900 font-semibold' : 'border-slate-200 bg-slate-50 text-slate-400'
                              }`}
                            >
                              <div className="font-mono text-[10px]">{grid.seatCode}</div>
                              <div className="truncate">{st ? st.rollNumber : 'Empty'}</div>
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

          <Card title={`Seating Allocations (${examSeating.length})`} topAccent="amber">
            {examSeating.length === 0 ? (
              <EmptyState title="No seats allocated yet" description="Choose scope & allocation method above and click 'Run Seating Engine' to assign rooms and unique grid seats." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Room</th>
                    <th className="px-4 py-2.5">Seat Grid</th>
                    <th className="px-4 py-2.5">Plan / Policy</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Manual Room Reassign</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {examSeating.map((a) => {
                    const st = state.students.find((s) => s.id === a.studentId);
                    const slot = state.timetableSlots.find((t) => t.id === a.slotId);
                    const sub = slot ? state.subjects.find((s) => s.id === slot.subjectId) : undefined;
                    const room = state.examRooms.find((r) => r.id === a.roomId);
                    return (
                      <tr key={a.id}>
                        <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                        <td className="px-4 py-2.5">{sub?.code}</td>
                        <td className="px-4 py-2.5">{room?.roomNumber} ({room?.building})</td>
                        <td className="px-4 py-2.5 font-mono font-semibold">{a.seatNumber}</td>
                        <td className="px-4 py-2.5 text-slate-600">v{a.planVersion ?? 1} · {a.policy ?? 'CONSECUTIVE'}</td>
                        <td className="px-4 py-2.5"><Badge tone={a.approved ? 'green' : 'amber'}>{a.approved ? 'Approved' : 'Draft'}</Badge></td>
                        <td className="px-4 py-2.5 text-right">
                          <select
                            value={a.roomId}
                            onChange={(e) => handleManualReassignSeat(a.id, e.target.value)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                          >
                            {state.examRooms.filter((rm) => rm.status === 'Available').map((rm) => (
                              <option key={rm.id} value={rm.id}>Move to {rm.roomNumber}</option>
                            ))}
                          </select>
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
                    <select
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
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Examination Room</label>
                    <select
                      value={examDayRoomId || state.examRooms[0]?.id}
                      onChange={(e) => setExamDayRoomId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {state.examRooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.roomNumber} — {r.building}
                        </option>
                      ))}
                    </select>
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
                                <select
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
                                </select>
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
                  <select value={markStudentId} onChange={(e) => setMarkStudentId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                    {state.students.map((s) => <option key={s.id} value={s.id}>{s.rollNumber} — {s.name}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Subject</label>
                    <select value={markSubjectId} onChange={(e) => setMarkSubjectId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                      {exam.subjectIds.map((sid) => {
                        const sub = state.subjects.find((s) => s.id === sid);
                        return <option key={sid} value={sid}>{sub?.code} — {sub?.name}</option>;
                      })}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Result Case</label>
                    <select value={markResultCase} onChange={(e) => setMarkResultCase(e.target.value as ResultCase)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                      <option value="Present">Present</option>
                      <option value="Absent">Absent (AB)</option>
                      <option value="Withheld">Withheld (WH)</option>
                      <option value="Exempted">Exempted (EX)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Marks (Max 100)</label>
                    <input
                      type="number"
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
                <div className="flex gap-2">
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
      {tab === 'results' && (
        <div className="space-y-6">
          <SectionHeader
            title="Results Review, Approval & Official Publication"
            description="Examination Controller verifies completeness and submits results; Admin holds final approval and publication authority."
          />
          <ControllerStagesPanel examId={exam?.id} stage="results" onToast={setToast} />
          <Card
            title="Result Batch Workflow Controls"
            topAccent="amber"
            subtitle="Draft → Submitted → Reviewed → Approved → Official Publication"
          >
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => handleMarksWorkflow('Draft')} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100">
                Return for Correction (Draft)
              </button>
              <button type="button" onClick={() => handleMarksWorkflow('Reviewed')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Mark Reviewed
              </button>
              <button type="button" onClick={() => handleMarksWorkflow('Approved')} className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-600">
                Approve Result Batch
              </button>
              <button type="button" onClick={() => handleMarksWorkflow('Published')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Official Result Publication & Release Memos
              </button>
            </div>
          </Card>

          <Card title="Student Result Summary" topAccent="green">
            {examMarks.length === 0 ? (
              <EmptyState title="No marks records for this exam" description="Enter or import marks in Marks Management first." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5 text-right">Subjects</th>
                    <th className="px-4 py-2.5 text-right">Total Marks</th>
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
                    return (
                      <tr key={sid}>
                        <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                        <td className="px-4 py-2.5 text-right">{rows.length}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{total} / {max}</td>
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
        </div>
      )}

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
                                  onClick={() => {
                                    const res = reviewRevaluation(r.id, 'Approved');
                                    setToast(res.message);
                                  }}
                                  className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = reviewRevaluation(r.id, 'Rejected', 'Rejected by Exam Cell');
                                    setToast(res.message);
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
                          setSelectedExamId(supp.id);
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

      {/* REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-6">
          <SectionHeader
            title="Examination Reports & Analytics"
            description="Operational reports across registrations, eligibility, shortages, hall tickets, marks, and results."
            actions={
              <div className="flex items-center gap-2">
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as typeof reportType)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="registrations">Registration Report</option>
                  <option value="eligibility">Eligibility Report</option>
                  <option value="shortage">Attendance Shortage Report</option>
                  <option value="halltickets">Hall Tickets Report</option>
                  <option value="marks">Marks Report</option>
                  <option value="results">Results Report</option>
                </select>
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
              Active exam: <strong>{exam.name}</strong> · Registrations: {examRegs.length} · Eligibility rows: {examElig.length} · Hall tickets: {examTickets.length} · Marks rows: {examMarks.length}.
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
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!iaCompName.trim() || iaCompMax <= 0) {
                      setToast('Enter a component name and positive maximum marks.');
                      return;
                    }
                    const id = uid('iac');
                    updateState((prev) => ({
                      ...prev,
                      internalAssessmentComponents: [
                        ...(prev.internalAssessmentComponents ?? []),
                        {
                          id,
                          subjectId: iaSubId,
                          semesterId: iaSemId,
                          name: iaCompName.trim(),
                          componentType: iaCompType,
                          maxMarks: Number(iaCompMax),
                          weightagePct: 100,
                          createdBy: currentUser?.name ?? 'Exam Controller',
                        },
                      ],
                    }));
                    setIaCompName('');
                    setToast(`Added component (${iaCompType}, max ${iaCompMax} marks).`);
                  }}
                  className="space-y-3 text-xs"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <select value={iaSubId} onChange={(e) => setIaSubId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                    </select>
                    <select value={iaSemId} onChange={(e) => setIaSemId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {state.semesters.map((sm) => <option key={sm.id} value={sm.id}>{sm.label}</option>)}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input value={iaCompName} onChange={(e) => setIaCompName(e.target.value)} placeholder="Component Name (e.g. Lab Assessment)" className="col-span-2 rounded-lg border border-slate-300 px-3 py-2" />
                    <input type="number" min={1} max={100} value={iaCompMax} onChange={(e) => setIaCompMax(Number(e.target.value))} placeholder="Max Marks" className="rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div className="flex gap-2">
                    <select value={iaCompType} onChange={(e) => setIaCompType(e.target.value as 'ASSIGNMENT' | 'TEST' | 'PRACTICAL' | 'OTHER')} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="ASSIGNMENT">Assignment Component</option>
                      <option value="TEST">Internal Test</option>
                      <option value="PRACTICAL">Practical / Lab</option>
                      <option value="OTHER">Other</option>
                    </select>
                    <button type="submit" className="flex-1 rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                      Save Assessment Component
                    </button>
                  </div>
                </form>
              </Card>

              <Card title="Enter Internal Test / Practical Marks" topAccent="amber">
                <form
                  onSubmit={(e) => {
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
                    syncInternalComponentEntry({
                      componentId: comp.id,
                      studentId: iaStuId,
                      subjectId: comp.subjectId,
                      semesterId: comp.semesterId,
                      maxMarks: comp.maxMarks,
                      marksAwarded: marks,
                      remarks: iaEntryRemarks.trim() || comp.name,
                      actorName: currentUser?.name ?? 'Exam Controller',
                    });
                    setToast(`Updated ${comp.name} marks (${marks}/${comp.maxMarks}) & recalculated internal total.`);
                  }}
                  className="space-y-3 text-xs"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <select value={iaStuId} onChange={(e) => setIaStuId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {state.students.filter((s) => s.status === 'Active').map((s) => (
                        <option key={s.id} value={s.id}>{s.rollNumber} — {s.name}</option>
                      ))}
                    </select>
                    <select value={iaEntryCompId || subComps[0]?.id || ''} onChange={(e) => setIaEntryCompId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {comps.map((c) => {
                        const sb = state.subjects.find((x) => x.id === c.subjectId);
                        return <option key={c.id} value={c.id}>{sb?.code} · {c.name} (Max {c.maxMarks})</option>;
                      })}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input type="number" min={0} step="0.5" value={iaEntryMarks} onChange={(e) => setIaEntryMarks(e.target.value)} placeholder="Marks" className="rounded-lg border border-slate-300 px-3 py-2" />
                    <input value={iaEntryRemarks} onChange={(e) => setIaEntryRemarks(e.target.value)} placeholder="Remarks" className="col-span-2 rounded-lg border border-slate-300 px-3 py-2" />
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
      {tab === 'facultyops' && <ExamFacultyBridge onToast={setToast} />}

      {/* PREVIEW MODALS */}
      <Modal open={!!ticketPreview} onClose={() => setTicketPreview(null)} title="Hall Ticket Preview" maxWidth="max-w-2xl">
        {ticketPreview && <HallTicketView state={state} student={ticketPreview.student} exam={exam} ticket={ticketPreview.ticket} />}
      </Modal>
      <Modal open={!!memoPreviewStudent} onClose={() => setMemoPreviewStudent(null)} title="Marks Memo Preview" maxWidth="max-w-2xl">
        {memoPreviewStudent && <MarksMemoView state={state} student={memoPreviewStudent} exam={exam} />}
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
          const mark = req?.marksRecordId ? state.marksRecords.find((m) => m.id === req.marksRecordId) : undefined;
          if (!req || !mark) return <p className="text-xs text-slate-500">Linked marks record not found.</p>;
          return (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                const res = completeRevaluation(req.id, Number(revalMarksInput));
                setToast(res.message);
                if (res.ok) {
                  setRevalCompleteId(null);
                  setRevalMarksInput('');
                }
              }}
            >
              <p className="text-xs text-slate-600">
                Preserves original marks (<strong>{mark.originalMarks ?? mark.marksObtained}</strong>), recomputes the grade from
                institutional bands, increments the Marks Memo version, and notifies the student.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Revised Marks (Max {mark.maxMarks})</label>
                <input
                  type="number"
                  required
                  min={0}
                  max={mark.maxMarks}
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
    </DashboardShell>
  );
}
