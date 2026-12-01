'use client';

import React, { useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  RefreshCw,
  Settings,
  ShieldCheck,
  Ticket,
  Users,
} from 'lucide-react';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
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
import { computeGrade, downloadCsv, formatCurrency, uid } from '@/lib/cmsUtils';
import { Examination, ExamStatus, HallTicket, Student } from '@/types/cms';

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
  const { state, currentUser, updateState, runEligibilityForExam, markNotificationRead } = useCms();
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);
  const [selectedExamId, setSelectedExamId] = useState('exam-sem3');

  // New exam form
  const [newExamName, setNewExamName] = useState('');
  const [newExamType, setNewExamType] = useState<Examination['type']>('Regular');
  const [newExamSem, setNewExamSem] = useState('sem-3');
  const [newExamRegEnd, setNewExamRegEnd] = useState('2026-12-10');
  const [newExamStart, setNewExamStart] = useState('2026-12-18');
  const [newExamFee, setNewExamFee] = useState(2500);

  // Notification form
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMsg, setNotifMsg] = useState('');

  // Individual marks form
  const [markStudentId, setMarkStudentId] = useState('stu-3');
  const [markSubjectId, setMarkSubjectId] = useState('sub-dbms');
  const [markValue, setMarkValue] = useState('78');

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

  const exam = state.examinations.find((e) => e.id === selectedExamId) ?? state.examinations[0];
  const examRegs = state.examRegistrations.filter((r) => r.examId === exam?.id);
  const examElig = state.eligibilityRecords.filter((e) => e.examId === exam?.id);
  const examSlots = state.timetableSlots.filter((t) => t.examId === exam?.id);
  const examSeating = state.seatingAllocations.filter((s) => s.examId === exam?.id);
  const examTickets = state.hallTickets.filter((h) => h.examId === exam?.id);
  const examMarks = state.marksRecords.filter((m) => m.examId === exam?.id);

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'config', label: 'Configuration', icon: <Settings className="h-4 w-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" /> },
    { id: 'registrations', label: 'Registrations', icon: <ClipboardList className="h-4 w-4" />, badge: examRegs.length },
    { id: 'eligibility', label: 'Eligibility Engine', icon: <ShieldCheck className="h-4 w-4" />, badge: examElig.filter((e) => e.status === 'Ineligible').length },
    { id: 'halltickets', label: 'Hall Tickets', icon: <Ticket className="h-4 w-4" /> },
    { id: 'timetable', label: 'Timetable & Shifts', icon: <Calendar className="h-4 w-4" /> },
    { id: 'seating', label: 'Room & Seating', icon: <Building2 className="h-4 w-4" /> },
    { id: 'marks', label: 'Marks Management', icon: <FileSpreadsheet className="h-4 w-4" /> },
    { id: 'results', label: 'Results & Approval', icon: <Award className="h-4 w-4" /> },
    { id: 'supplementary', label: 'Supplementary', icon: <RefreshCw className="h-4 w-4" /> },
    { id: 'reports', label: 'Exam Reports', icon: <BarChart3 className="h-4 w-4" /> },
  ];

  const handleCreateExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExamName.trim()) {
      setToast('Enter an examination name.');
      return;
    }
    const semSubs = state.subjects.filter((s) => s.semesterId === newExamSem).map((s) => s.id);
    const created: Examination = {
      id: uid('exam'),
      name: newExamName.trim(),
      type: newExamType,
      academicYearId: 'ay-26',
      semesterId: newExamSem,
      courseId: 'crs-btech',
      branchId: 'br-cse',
      subjectIds: semSubs,
      regStart: '2026-11-30',
      regEnd: newExamRegEnd,
      examStart: newExamStart,
      examEnd: '2026-12-29',
      shifts: ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)'],
      minAttendancePct: newExamType === 'Supplementary' ? 0 : state.settings.minAttendancePct,
      condonationAllowed: newExamType === 'Regular',
      condonationFeeAmount: 1500,
      examFeeAmount: Number(newExamFee) || 0,
      status: 'Registration Open',
    };
    updateState((prev) => ({ ...prev, examinations: [created, ...prev.examinations] }));
    setSelectedExamId(created.id);
    setNewExamName('');
    setToast(`Created & opened "${created.name}".`);
  };

  const handleSetExamStatus = (status: ExamStatus) => {
    updateState((prev) => ({
      ...prev,
      examinations: prev.examinations.map((e) => (e.id === exam.id ? { ...e, status } : e)),
    }));
    setToast(`Examination status updated to ${status}.`);
  };

  const handlePublishExamNotification = (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifMsg.trim()) return;
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => ({
      ...prev,
      notifications: [
        {
          id: uid('notif'),
          title: notifTitle.trim(),
          message: notifMsg.trim(),
          type: 'Exam',
          targetRoles: ['student', 'exam'],
          createdBy: currentUser?.name ?? 'Exam Admin',
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));
    setNotifTitle('');
    setNotifMsg('');
    setToast('Examination notification published to Student Dashboard.');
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
      eligibilityRecords: prev.eligibilityRecords.map((e) =>
        e.id === eligId
          ? {
              ...e,
              status: alreadyPaid || exam.condonationFeeAmount === 0 ? 'Approved Override' : 'Ineligible',
              condonationStatus: alreadyPaid || exam.condonationFeeAmount === 0 ? 'Approved & Paid' : 'Requested',
              reasonCode: alreadyPaid ? 'CONDONATION_PAID_AND_APPROVED' : 'AWAITING_CONDONATION_FEE',
              approvedBy: currentUser?.name,
            }
          : e
      ),
    }));
    setToast(
      alreadyPaid || exam.condonationFeeAmount === 0
        ? 'Condonation approved and override granted.'
        : 'Condonation approved & Condonation Fee assigned in Accounts. Student becomes eligible once paid.'
    );
  };

  const handleGenerateHallTickets = () => {
    // Critical revalidation: always run latest eligibility check right before hall-ticket generation
    runEligibilityForExam(exam.id);
    const ts = new Date().toISOString().slice(0, 10);
    let generatedCount = 0;
    let blockedCount = 0;

    updateState((prev) => {
      const latestElig = prev.eligibilityRecords.filter((e) => e.examId === exam.id);
      const confirmedRegs = prev.examRegistrations.filter((r) => r.examId === exam.id && r.status === 'Confirmed');
      const newTickets: HallTicket[] = [];

      confirmedRegs.forEach((reg) => {
        const studentEligs = latestElig.filter((e) => e.studentId === reg.studentId);
        const allOk =
          studentEligs.length > 0 &&
          studentEligs.every((e) => e.status === 'Eligible' || e.status === 'Approved Override');
        if (!allOk) {
          blockedCount++;
          return;
        }
        const exists = prev.hallTickets.find((t) => t.examId === exam.id && t.studentId === reg.studentId);
        if (!exists) {
          generatedCount++;
          newTickets.push({
            id: uid('ht'),
            examId: exam.id,
            studentId: reg.studentId,
            ticketNumber: `HT-2026-${Math.floor(10000 + Math.random() * 89999)}`,
            generatedAt: ts,
            status: 'Generated',
          });
        }
      });

      return {
        ...prev,
        hallTickets: [...newTickets, ...prev.hallTickets],
      };
    });

    setToast(`Revalidated eligibility. Generated ${generatedCount} new hall ticket(s); blocked ${blockedCount} ineligible student(s).`);
  };

  const handlePublishHallTickets = () => {
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => ({
      ...prev,
      hallTickets: prev.hallTickets.map((t) =>
        t.examId === exam.id && t.status === 'Generated' ? { ...t, status: 'Published' } : t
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
    setToast('Generated hall tickets published to Student Dashboard!');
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

  const handleGenerateDraftTimetable = () => {
    const baseDate = new Date(exam.examStart);
    const created = exam.subjectIds.map((sid, idx) => {
      const d = new Date(baseDate);
      d.setDate(d.getDate() + idx * 2);
      return {
        id: uid('slot'),
        examId: exam.id,
        subjectId: sid,
        date: d.toISOString().slice(0, 10),
        shift: (idx % 2 === 0 ? 'Morning (09:30 - 12:30)' : 'Afternoon (14:00 - 17:00)') as 'Morning (09:30 - 12:30)' | 'Afternoon (14:00 - 17:00)',
        approved: false,
      };
    });
    updateState((prev) => ({
      ...prev,
      timetableSlots: [...prev.timetableSlots.filter((t) => t.examId !== exam.id), ...created],
    }));
    setToast(`Generated ${created.length} draft timetable slots with clash separation.`);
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
    setToast('Timetable approved and published to Student Dashboard.');
  };

  const handleGenerateSeating = () => {
    const rooms = state.examRooms.filter((r) => r.status === 'Available');
    if (rooms.length === 0 || examSlots.length === 0) {
      setToast('Ensure timetable slots and available rooms exist first.');
      return;
    }
    const allocations: typeof state.seatingAllocations = [];
    examSlots.forEach((slot) => {
      const candidates = examRegs.filter(
        (r) => r.status === 'Confirmed' && r.subjectIds.includes(slot.subjectId)
      );
      let roomIdx = 0;
      let seatCounter = 1;
      candidates.forEach((reg) => {
        while (roomIdx < rooms.length && seatCounter > rooms[roomIdx].capacity) {
          roomIdx++;
          seatCounter = 1;
        }
        const room = rooms[roomIdx];
        if (!room) return;
        allocations.push({
          id: uid('seat'),
          examId: exam.id,
          slotId: slot.id,
          roomId: room.id,
          studentId: reg.studentId,
          seatNumber: `${room.roomNumber}-S${String(seatCounter).padStart(2, '0')}`,
          approved: false,
        });
        seatCounter++;
      });
    });

    updateState((prev) => ({
      ...prev,
      seatingAllocations: [...prev.seatingAllocations.filter((s) => s.examId !== exam.id), ...allocations],
    }));
    setToast(`Allocated ${allocations.length} unique seat(s) with capacity validation.`);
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

  const handleSaveIndividualMark = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(markValue);
    const sub = state.subjects.find((s) => s.id === markSubjectId);
    const max = sub?.maxMarks ?? 100;
    if (Number.isNaN(val) || val < 0 || val > max) {
      setToast(`Invalid marks: must be between 0 and ${max}.`);
      return;
    }
    const { grade } = computeGrade(val, max);
    updateState((prev) => {
      const existing = prev.marksRecords.find(
        (m) => m.examId === exam.id && m.studentId === markStudentId && m.subjectId === markSubjectId
      );
      if (existing) {
        return {
          ...prev,
          marksRecords: prev.marksRecords.map((m) =>
            m.id === existing.id ? { ...m, marksObtained: val, grade, status: 'Draft' } : m
          ),
        };
      }
      return {
        ...prev,
        marksRecords: [createMarksEntry(exam.id, markStudentId, markSubjectId, val, max, 'Draft'), ...prev.marksRecords],
      };
    });
    setToast('Saved draft marks entry.');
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
    updateState((prev) => {
      let next = [...prev.marksRecords];
      validRows.forEach((row) => {
        next = next.filter(
          (m) => !(m.examId === exam.id && m.studentId === row.studentId && m.subjectId === row.subjectId)
        );
        next.unshift(
          createMarksEntry(exam.id, row.studentId!, row.subjectId!, row.marks, row.maxMarks ?? 100, 'Submitted', batchId)
        );
      });
      return { ...prev, marksRecords: next };
    });
    setImportPreview(null);
    setToast(`Imported ${validRows.length} valid marks record(s) under batch ${batchId}.`);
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
      {tab !== 'overview' && (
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
              value={examElig.filter((e) => e.status !== 'Ineligible').length}
              subtext={`${examElig.filter((e) => e.status === 'Ineligible').length} shortage flagged`}
              progress={
                examElig.length > 0
                  ? Math.round((examElig.filter((e) => e.status !== 'Ineligible').length / examElig.length) * 100)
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
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
                    <select value={newExamType} onChange={(e) => setNewExamType(e.target.value as Examination['type'])} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                      <option value="Regular">Regular</option>
                      <option value="Supplementary">Supplementary</option>
                      <option value="Internal">Internal</option>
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
                    <input type="number" value={newExamFee} onChange={(e) => setNewExamFee(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs" />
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
                <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Publish to Student Dashboard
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
            <StatCard tag="Cleared" label="Eligible / Override" value={examElig.filter((e) => e.status !== 'Ineligible').length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            <StatCard tag="Flagged" label="Attendance Shortage" value={examElig.filter((e) => e.status === 'Ineligible').length} accent="coral" icon={<Users className="h-5 w-5" />} />
          </div>
          <SectionHeader
            title="Eligibility Engine"
            description="Computes subject-wise eligibility from latest approved Attendance records. Supports Condonation & Override workflow."
            actions={
              <button
                type="button"
                onClick={() => {
                  const count = runEligibilityForExam(exam.id);
                  setToast(`Eligibility Engine evaluated ${count} subject record(s) from latest attendance.`);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Run Latest Eligibility Check
              </button>
            }
          />
          <Card title={`Subject-wise Eligibility Evaluations (${examElig.length})`} topAccent="amber">
            {examElig.length === 0 ? (
              <EmptyState title="No evaluations run yet" description="Click 'Run Latest Eligibility Check' to evaluate registered students." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5 text-right">Attendance</th>
                    <th className="px-4 py-2.5">Result</th>
                    <th className="px-4 py-2.5">Reason / Condonation</th>
                    <th className="px-4 py-2.5 text-right">Exception Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {examElig.map((e) => {
                    const st = state.students.find((s) => s.id === e.studentId);
                    const sub = state.subjects.find((s) => s.id === e.subjectId);
                    return (
                      <tr key={e.id}>
                        <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                        <td className="px-4 py-2.5">{sub?.code} — {sub?.name}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{e.attendancePct}% ({e.attendedClasses}/{e.conductedClasses})</td>
                        <td className="px-4 py-2.5"><Badge>{e.status}</Badge></td>
                        <td className="px-4 py-2.5 text-slate-600">{e.reasonCode} · {e.condonationStatus}</td>
                        <td className="px-4 py-2.5 text-right">
                          {e.status === 'Ineligible' && exam.condonationAllowed && e.condonationStatus === 'None' && (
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
            title="Hall-Ticket Management"
            description="Revalidates latest attendance eligibility immediately before generation. Ineligible students are blocked."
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
          <Card title={`Hall Tickets (${examTickets.length})`} topAccent="blue">
            {examTickets.length === 0 ? (
              <EmptyState title="No hall tickets generated yet" description="Ensure students are confirmed and eligible, then click Generate Bulk Tickets." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Ticket No</th>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Generated Date</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Preview</th>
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
                        <td className="px-4 py-2.5"><Badge>{t.status}</Badge></td>
                        <td className="px-4 py-2.5 text-right">
                          {st && (
                            <button
                              type="button"
                              onClick={() => setTicketPreview({ student: st, ticket: t })}
                              className="text-[#0061F2] font-semibold hover:underline"
                            >
                              Preview / Print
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

      {/* TIMETABLE & SHIFTS */}
      {tab === 'timetable' && (
        <div className="space-y-6">
          <SectionHeader
            title="Timetable & Shift Management"
            description="Draft schedule, detect student subject clashes, then approve and publish."
            actions={
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={handleGenerateDraftTimetable} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  Generate Draft Schedule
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

      {/* ROOM & SEATING */}
      {tab === 'seating' && (
        <div className="space-y-6">
          <SectionHeader
            title="Room & Seating Allocation"
            description="Prevents capacity overflow, duplicate student allocation, and duplicate seat numbers."
            actions={
              <div className="flex flex-wrap gap-2">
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
              <Card key={r.id} title={`Room ${r.roomNumber}`} topAccent="cyan" subtitle={r.building} action={<Badge>{r.status}</Badge>}>
                <p className="text-xs text-slate-600">Capacity: <strong>{r.capacity}</strong> · Accessible: {r.accessible ? 'Yes' : 'No'}</p>
              </Card>
            ))}
          </div>

          <Card title={`Seating Allocations (${examSeating.length})`} topAccent="amber">
            {examSeating.length === 0 ? (
              <EmptyState title="No seats allocated yet" description="Click 'Run Seating Engine' to assign rooms and unique seat numbers." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Room</th>
                    <th className="px-4 py-2.5">Seat Number</th>
                    <th className="px-4 py-2.5">Status</th>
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
                        <td className="px-4 py-2.5">{room?.roomNumber}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold">{a.seatNumber}</td>
                        <td className="px-4 py-2.5"><Badge tone={a.approved ? 'green' : 'amber'}>{a.approved ? 'Approved' : 'Draft'}</Badge></td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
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
                <div className="grid grid-cols-2 gap-3">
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
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Marks Obtained (Max 100)</label>
                    <input type="number" value={markValue} onChange={(e) => setMarkValue(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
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
                    <th className="px-4 py-2.5 text-center">Grade</th>
                    <th className="px-4 py-2.5">Workflow Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {examMarks.map((m) => {
                    const st = state.students.find((s) => s.id === m.studentId);
                    const sub = state.subjects.find((s) => s.id === m.subjectId);
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                        <td className="px-4 py-2.5">{sub?.code} — {sub?.name}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{m.marksObtained} / {m.maxMarks}</td>
                        <td className="px-4 py-2.5 text-center font-semibold">{m.grade}</td>
                        <td className="px-4 py-2.5"><Badge>{m.status}</Badge></td>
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
            description="Results remain hidden from students until Official Result Publication."
          />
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
                <tr><td className="px-4 py-2">Eligible Subject Evaluations</td><td className="px-4 py-2 text-right font-semibold text-emerald-700">{examElig.filter((e) => e.status !== 'Ineligible').length}</td></tr>
                <tr><td className="px-4 py-2">Attendance Shortage Flagged</td><td className="px-4 py-2 text-right font-semibold text-rose-700">{examElig.filter((e) => e.status === 'Ineligible').length}</td></tr>
                <tr><td className="px-4 py-2">Published Hall Tickets</td><td className="px-4 py-2 text-right font-semibold">{examTickets.filter((t) => t.status === 'Published').length}</td></tr>
                <tr><td className="px-4 py-2">Published Marks Records</td><td className="px-4 py-2 text-right font-semibold">{examMarks.filter((m) => m.status === 'Published').length}</td></tr>
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* PREVIEW MODALS */}
      <Modal open={!!ticketPreview} onClose={() => setTicketPreview(null)} title="Hall Ticket Preview" maxWidth="max-w-2xl">
        {ticketPreview && <HallTicketView state={state} student={ticketPreview.student} exam={exam} ticket={ticketPreview.ticket} />}
      </Modal>
      <Modal open={!!memoPreviewStudent} onClose={() => setMemoPreviewStudent(null)} title="Marks Memo Preview" maxWidth="max-w-2xl">
        {memoPreviewStudent && <MarksMemoView state={state} student={memoPreviewStudent} exam={exam} />}
      </Modal>
    </DashboardShell>
  );
}
