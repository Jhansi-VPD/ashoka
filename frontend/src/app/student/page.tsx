'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileCheck2,
  FileText,
  History,
  LayoutDashboard,
  ShieldCheck,
  Ticket,
  Upload,
  User,
} from 'lucide-react';
import { PublishedScheduleAndCalendarPanel } from '@/components/calendar/PublishedScheduleAndCalendarPanel';
import { StudentExamGateAndSeatingPanel, StudentSgpaMemosPanel } from '@/components/exam/StudentExamLifecyclePanel';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
import { HallTicketView, MarksMemoView, ReceiptView } from '@/components/ui/PrintableDocs';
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
  ASSIGNMENT_ALLOWED_FORMATS,
  checkAssignmentSubmissionWindow,
  computeWeightedOverallAttendance,
  findExamFeeRecord,
  formatCurrency,
  isEligibilityPassingStatus,
  isNotificationVisibleToUser,
  pseudoQrCells,
  randomDigits,
  toUpiUri,
  uid,
  validateAssignmentFile,
} from '@/lib/cmsUtils';
import { Examination, HallTicket, PaymentOrder, Receipt, RevaluationType, StudentFeeRecord } from '@/types/cms';

export default function StudentDashboardPage() {
  const {
    state,
    currentUser,
    updateState,
    markNotificationRead,
    getStudentSubjectAttendance,
    evaluateStudentExamEligibility,
    processPayment,
    createRazorpayOrder,
    simulateQrScan,
    verifyRazorpayPayment,
    requestRevaluation,
    submitStudentElectiveSelection,
    submitElectiveChangeRequest,
    submitMajorProject,
    submitProjectDeliverable,
    submitInternshipRecord,
    submitInternshipDocument,
  } = useCms();

  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);
  const [renderNow, setRenderNow] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => setRenderNow(Date.now()), 0);
    return () => window.clearTimeout(id);
  }, []);

  const student =
    state.students.find((s) => s.id === currentUser?.refId) ??
    (currentUser?.email
      ? state.students.find((s) => s.institutionalEmail.toLowerCase() === currentUser.email.toLowerCase())
      : undefined);

  // Profile editing state
  const [mobile, setMobile] = useState(student?.mobile ?? '');
  const [personalEmail, setPersonalEmail] = useState(student?.personalEmail ?? '');
  const [emergencyContactName, setEmergencyContactName] = useState(student?.emergencyContactName ?? '');
  const [emergencyContactRelation, setEmergencyContactRelation] = useState(student?.emergencyContactRelation ?? '');
  const [emergencyContactNumber, setEmergencyContactNumber] = useState(student?.emergencyContactNumber ?? '');
  const [address, setAddress] = useState(student?.address ?? '');

  useEffect(() => {
    if (!student) return;
    const id = window.setTimeout(() => {
      setMobile(student.mobile ?? '');
      setPersonalEmail(student.personalEmail ?? '');
      setEmergencyContactName(student.emergencyContactName ?? '');
      setEmergencyContactRelation(student.emergencyContactRelation ?? '');
      setEmergencyContactNumber(student.emergencyContactNumber ?? '');
      setAddress(student.address ?? '');
    }, 0);
    return () => window.clearTimeout(id);
  }, [student]);

  // Elective change request state
  const [reqNewElective, setReqNewElective] = useState('sub-cloud');
  const [reqReason, setReqReason] = useState('');

  // Condonation request reason state (per exam card)
  const [condReasonByExam, setCondReasonByExam] = useState<Record<string, string>>({});

  // Exam registration subject selection state
  const [selectedExamSubjects, setSelectedExamSubjects] = useState<Record<string, string[]>>({});

  // Document upload modal state
  const [uploadReqId, setUploadReqId] = useState<string | null>(null);
  const [uploadFileName, setUploadFileName] = useState('');
  const [uploadFileSize, setUploadFileSize] = useState(420);

  // Razorpay checkout modal state (dummy QR-scanner flow)
  const [rzpOrder, setRzpOrder] = useState<PaymentOrder | null>(null);
  const [rzpStage, setRzpStage] = useState<'qr' | 'scanning' | 'confirm' | 'processing' | 'success' | 'failed'>('qr');
  const [rzpPayment, setRzpPayment] = useState<{
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    upiRef: string;
  } | null>(null);
  const [rzpReceiptNo, setRzpReceiptNo] = useState<string | null>(null);
  const [rzpError, setRzpError] = useState<string | null>(null);
  const rzpTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearRzpTimers = () => {
    rzpTimers.current.forEach(clearTimeout);
    rzpTimers.current = [];
  };
  useEffect(() => () => clearRzpTimers(), []);

  // Elective selection & Semester 8 Major Project / Internship UI state
  const [selectedOptByGroup, setSelectedOptByGroup] = useState<Record<string, string[]>>({});
  const [projTitle, setProjTitle] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projDomain, setProjDomain] = useState('');
  const [projFileName, setProjFileName] = useState('');
  const [projSubType, setProjSubType] = useState<'PROPOSAL' | 'PROGRESS' | 'DELIVERABLE' | 'FINAL_REPORT'>('DELIVERABLE');
  const [internOrg, setInternOrg] = useState('');
  const [internRole, setInternRole] = useState('');
  const [internLoc, setInternLoc] = useState('');
  const [internStart, setInternStart] = useState('2026-12-01');
  const [internEnd, setInternEnd] = useState('2027-03-31');
  const [internWeeks, setInternWeeks] = useState(16);
  const [internMentor, setInternMentor] = useState('');
  const [internContact, setInternContact] = useState('');
  const [internFileName, setInternFileName] = useState('');
  const [internDocType, setInternDocType] = useState<'OFFER_LETTER' | 'PROGRESS_LOG' | 'COMPLETION_CERTIFICATE' | 'FINAL_REPORT'>('FINAL_REPORT');

  // Revaluation / recount request modal state
  const [revalTarget, setRevalTarget] = useState<{ examId: string; subjectId: string; type: RevaluationType; label: string } | null>(null);
  const [revalReason, setRevalReason] = useState('');

  // Printable preview modals
  const [ticketModal, setTicketModal] = useState<{ exam: Examination; ticket: HallTicket } | null>(null);
  const [memoExam, setMemoExam] = useState<Examination | null>(null);
  const [receiptModal, setReceiptModal] = useState<Receipt | null>(null);
  const [certPreview, setCertPreview] = useState<string | null>(null);

  if (!student) {
    return (
      <DashboardShell role="student" navItems={[]} activeTab={tab} onSelectTab={setTab}>
        <EmptyState
          title="No student profile linked"
          description="Your login is not linked to an active student record. Please sign out and contact Admin."
        />
      </DashboardShell>
    );
  }

  const department = state.departments.find((d) => d.id === student.departmentId);
  const course = state.courses.find((c) => c.id === student.courseId);
  const branch = state.branches.find((b) => b.id === student.branchId);
  const batch = state.batches.find((b) => b.id === student.batchId);
  const semester = state.semesters.find((s) => s.id === student.semesterId);
  const academicYear = state.academicYears.find((y) => y.id === student.academicYearId);
  const curriculumSem = (state.curriculumSemesters ?? []).find((cs) => cs.semesterId === student.semesterId);
  const semNumber = semester?.number ?? 3;
  const semMode: 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR' =
    curriculumSem?.structureType ?? (semNumber >= 8 ? 'FINAL_YEAR' : semNumber >= 5 && semNumber <= 7 ? 'ELECTIVE' : 'REGULAR');
  const myElectiveGroups = (state.electiveGroups ?? []).filter(
    (g) => g.isActive && g.academicYearId === student.academicYearId && g.courseId === student.courseId && g.branchId === student.branchId && g.semesterId === student.semesterId
  );
  const mySem8Project = (state.majorProjects ?? []).find((p) => p.studentId === student.id && p.semesterId === student.semesterId);
  const mySem8Internship = (state.internshipRecords ?? []).find((r) => r.studentId === student.id && r.semesterId === student.semesterId);

  const enrolledSubjects = state.subjects.filter((s) => student.enrolledSubjectIds.includes(s.id));
  const electiveSubjects = enrolledSubjects.filter((s) => s.isElective);
  const coreSubjects = enrolledSubjects.filter((s) => !s.isElective);
  const totalEnrolledCredits = enrolledSubjects.reduce((sum, sub) => sum + sub.credits, 0);
  const attendanceStats = enrolledSubjects.map((sub) => ({
    subject: sub,
    ...getStudentSubjectAttendance(student.id, sub.id),
  }));
  const overallAtt =
    state.settings.overallCalculationMethod === 'SIMPLE_AVERAGE' && attendanceStats.length > 0
      ? {
          attended: attendanceStats.reduce((a, b) => a + b.attended, 0),
          conducted: attendanceStats.reduce((a, b) => a + b.conducted, 0),
          percentage:
            Math.round((attendanceStats.reduce((a, b) => a + b.pct, 0) / attendanceStats.length) * 10) / 10,
        }
      : computeWeightedOverallAttendance(attendanceStats, state.settings.roundingMethod);
  const overallAttPct = overallAtt.conducted > 0 ? overallAtt.percentage : 0;
  const hasAttendanceData = overallAtt.conducted > 0;

  const myFees = state.studentFeeRecords.filter((f) => f.studentId === student.id);
  const totalDue = myFees.reduce((a, f) => a + f.outstandingAmount, 0);
  const myReceipts = state.receipts.filter((r) => r.studentId === student.id);

  const hasBacklogMarks = state.marksRecords.some((m) => m.studentId === student.id && m.grade === 'F' && m.status === 'Published');
  const applicableExams = state.examinations.filter(
    (e) =>
      e.status !== 'Draft' &&
      ((e.branchId === student.branchId && e.semesterId === student.semesterId) || (e.type === 'Supplementary' && hasBacklogMarks))
  );

  const myDocRequests = state.documentRequests.filter(
    (r) =>
      (!r.targetBatchId || r.targetBatchId === student.batchId) &&
      (!student.admissionDate || !r.createdAt || r.createdAt.slice(0, 10) >= student.admissionDate)
  );
  const pendingDocsCount = myDocRequests.filter((r) => {
    const sub = state.documentSubmissions.find((s) => s.requestId === r.id && s.studentId === student.id);
    return !sub || sub.status === 'Rejected';
  }).length;

  const myCerts = state.certificates.filter((c) => c.studentId === student.id);
  const myNotifs = state.notifications.filter((n) =>
    isNotificationVisibleToUser(n, {
      role: 'student',
      currentUserRefId: currentUser?.refId,
      student,
    }),
  );
  const unreadNotifs = myNotifs.filter((n) => !n.readBy.includes(currentUser?.id ?? '')).length;

  // PRD §2.1: historical results incl. supplementary attempts (published marks only)
  const historyExams = state.examinations
    .filter((e) => state.marksRecords.some((m) => m.examId === e.id && m.studentId === student.id && m.status === 'Published'))
    .sort((a, b) => (b.examStart ?? '').localeCompare(a.examStart ?? ''));
  const historyEnrolments = historyExams.map((e) => ({
    key: `${e.academicYearId}-${e.semesterId}`,
    year: state.academicYears.find((y) => y.id === e.academicYearId)?.label ?? '-',
    sem: state.semesters.find((s) => s.id === e.semesterId)?.label ?? '-',
    program: `${state.courses.find((c) => c.id === e.courseId)?.name ?? '-'} — ${state.branches.find((b) => b.id === e.branchId)?.name ?? '-'}`,
    status: 'Completed',
    tone: 'green' as const,
  }));
  const currentEnrolment = {
    key: `${student.academicYearId}-${student.semesterId}`,
    year: academicYear?.label ?? '-',
    sem: semester?.label ?? '-',
    program: `${course?.name} — ${branch?.name}`,
    status: 'In Progress',
    tone: 'blue' as const,
  };
  const historyTimeline = [
    ...historyEnrolments,
    ...(!historyEnrolments.some((r) => r.key === currentEnrolment.key) ? [currentEnrolment] : []),
  ];

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'profile', label: 'My Profile', icon: <User className="h-4 w-4" /> },
    { id: 'academic', label: 'Academic Details', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'timetable', label: 'Timetable', icon: <Calendar className="h-4 w-4" /> },
    { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="h-4 w-4" /> },
    { id: 'exams', label: 'Examinations', icon: <Ticket className="h-4 w-4" /> },
    { id: 'results', label: 'Results & Marks Memos', icon: <Award className="h-4 w-4" /> },
    { id: 'fees', label: 'Fees & Payments', icon: <CreditCard className="h-4 w-4" />, badge: totalDue > 0 ? 1 : 0 },
    {
      id: 'assignments',
      label: 'Assignments & Internal',
      icon: <FileText className="h-4 w-4" />,
      badge: (state.assignmentRecipients ?? []).filter((r) => r.studentId === student.id && r.submissionStatus === 'Assigned').length,
    },
    { id: 'documents', label: 'Document Submissions', icon: <Upload className="h-4 w-4" />, badge: pendingDocsCount },
    { id: 'certificates', label: 'Certificates', icon: <FileCheck2 className="h-4 w-4" /> },
    { id: 'circulars', label: 'Circulars & Alerts', icon: <Bell className="h-4 w-4" />, badge: unreadNotifs },
    { id: 'history', label: 'Academic History', icon: <History className="h-4 w-4" /> },
  ];

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const changes: { field: string; prev: string; next: string }[] = [];
    if (mobile !== student.mobile) changes.push({ field: 'mobile', prev: student.mobile, next: mobile });
    if (personalEmail !== student.personalEmail) changes.push({ field: 'personalEmail', prev: student.personalEmail, next: personalEmail });
    if (emergencyContactName !== student.emergencyContactName) changes.push({ field: 'emergencyContactName', prev: student.emergencyContactName, next: emergencyContactName });
    if (emergencyContactRelation !== student.emergencyContactRelation) changes.push({ field: 'emergencyContactRelation', prev: student.emergencyContactRelation, next: emergencyContactRelation });
    if (emergencyContactNumber !== student.emergencyContactNumber) changes.push({ field: 'emergencyContactNumber', prev: student.emergencyContactNumber, next: emergencyContactNumber });
    if (address !== student.address) changes.push({ field: 'address', prev: student.address, next: address });

    if (changes.length === 0) {
      setToast('No profile changes detected.');
      return;
    }

    updateState((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === student.id
          ? {
              ...s,
              mobile,
              personalEmail,
              emergencyContactName,
              emergencyContactRelation,
              emergencyContactNumber,
              address,
              profileHistory: [
                ...changes.map((c) => ({
                  id: uid('ph'),
                  field: c.field,
                  previousValue: c.prev,
                  newValue: c.next,
                  modifiedBy: student.name,
                  modifiedAt: ts,
                })),
                ...s.profileHistory,
              ],
            }
          : s
      ),
      auditLogs: [
        {
          id: uid('aud'),
          actor: student.name,
          role: 'student',
          action: 'UPDATE_SELF_PROFILE',
          module: 'Student Management',
          details: `Updated ${changes.map((c) => c.field).join(', ')}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    setToast('Profile updated immediately and logged to profile history.');
  };

  const handleElectiveRequest = (e: React.FormEvent) => {
    e.preventDefault();
    const currentElective = enrolledSubjects.find((s) => s.isElective);
    if (!currentElective) {
      setToast('No active elective found to replace.');
      return;
    }
    if (!reqReason.trim()) {
      setToast('Please provide a reason for elective change.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 10);
    updateState((prev) => ({
      ...prev,
      studentRequests: [
        {
          id: uid('sreq'),
          studentId: student.id,
          type: 'Elective Change',
          currentSubjectId: currentElective.id,
          requestedSubjectId: reqNewElective,
          reason: reqReason.trim(),
          submittedAt: ts,
          status: 'Pending',
        },
        ...prev.studentRequests,
      ],
    }));
    if (reqNewElective && currentElective) {
      submitElectiveChangeRequest({
        studentId: student.id,
        currentSubjectId: currentElective.id,
        requestedSubjectId: reqNewElective,
        reason: reqReason.trim(),
      });
    }
    setReqReason('');
    setToast('Elective change request submitted for Admin review.');
  };

  const handleExamRegister = (exam: Examination, openCheckoutAfter = false) => {
    const existing = state.examRegistrations.find((r) => r.examId === exam.id && r.studentId === student.id);
    if (existing) {
      setToast('You have already submitted a registration for this examination.');
      return;
    }
    const defaultSubs =
      exam.type === 'Regular' && enrolledSubjects.length > 0
        ? enrolledSubjects.map((s) => s.id)
        : exam.subjectIds;
    const chosen = selectedExamSubjects[exam.id] ?? defaultSubs;
    if (chosen.length === 0) {
      setToast('Select at least one enrolled subject to register.');
      return;
    }

    const examFee = findExamFeeRecord(state.studentFeeRecords, student.id, exam);
    const feePaid = examFee ? examFee.status === 'Paid' : exam.examFeeAmount === 0;
    const ts = new Date().toISOString().slice(0, 10);
    const appNo = `APP-2026-${randomDigits(3100, 9900)}`;

    const createdFeeRecord: StudentFeeRecord | undefined =
      !examFee && exam.examFeeAmount > 0
        ? {
            id: uid('sfr'),
            studentId: student.id,
            feeStructureId: `fs-exam-${exam.semesterId}`,
            feeName: `${exam.name} Fee`,
            category: 'Examination Fee',
            academicYearId: exam.academicYearId,
            semesterId: exam.semesterId,
            examId: exam.id,
            assignedAmount: exam.examFeeAmount,
            paidAmount: 0,
            outstandingAmount: exam.examFeeAmount,
            dueDate: exam.regEnd,
            status: 'Unpaid',
            createdAt: ts,
          }
        : undefined;
    const targetFee = createdFeeRecord ?? examFee;

    updateState((prev) => ({
      ...prev,
      studentFeeRecords: createdFeeRecord
        ? [...prev.studentFeeRecords, createdFeeRecord]
        : prev.studentFeeRecords,
      examRegistrations: [
        {
          id: uid('ereg'),
          examId: exam.id,
          studentId: student.id,
          applicationNo: appNo,
          subjectIds: chosen,
          feePaid,
          feeRecordId: targetFee?.id,
          registeredAt: ts,
          status: feePaid ? 'Confirmed' : 'Pending Payment',
        },
        ...prev.examRegistrations,
      ],
      notifications: [
        {
          id: uid('notif'),
          title: `Exam Registration ${feePaid ? 'Confirmed' : 'Pending Payment'}`,
          message: `Application ${appNo} submitted for ${exam.name}. ${
            feePaid ? 'Fee verified.' : `Complete Examination Fee (${formatCurrency(exam.examFeeAmount)}) in Fees & Payments.`
          }`,
          type: 'Exam',
          targetRoles: ['student', 'exam'],
          targetStudentId: student.id,
          createdBy: 'Examination Service',
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));

    if (openCheckoutAfter && targetFee && !feePaid) {
      openRzpCheckout(targetFee.id, targetFee);
      return;
    }

    setToast(
      feePaid
        ? `Registration ${appNo} confirmed! Note: Eligibility is evaluated separately.`
        : `Registration ${appNo} created as Pending Payment. Pay fee (${formatCurrency(exam.examFeeAmount)}) to confirm.`,
    );
  };

  const handleCondonationRequest = (exam: Examination) => {
    const shortageRecords = state.eligibilityRecords.filter(
      (e) =>
        e.examId === exam.id &&
        e.studentId === student.id &&
        e.attendancePct < e.requiredPct &&
        (e.condonationStatus === 'None' || e.condonationStatus === 'Rejected')
    );
    if (shortageRecords.length === 0) {
      setToast('No attendance shortage is open for condonation in this examination.');
      return;
    }
    const reason = (condReasonByExam[exam.id] ?? '').trim();
    if (!reason) {
      setToast('Please provide a justification for the condonation request.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 10);
    updateState((prev) => ({
      ...prev,
      studentRequests: [
        {
          id: uid('sreq'),
          studentId: student.id,
          type: 'Condonation' as const,
          examId: exam.id,
          reason,
          submittedAt: ts,
          status: 'Pending' as const,
        },
        ...prev.studentRequests,
      ],
      notifications: [
        {
          id: uid('notif'),
          title: `Condonation Request — ${exam.name}`,
          message: `${student.rollNumber} — ${student.name} requested attendance condonation for ${shortageRecords.length} subject(s). Review in the Eligibility Engine.`,
          type: 'Exam' as const,
          targetRoles: ['exam' as const],
          targetStudentId: student.id,
          createdBy: 'Student Condonation Request',
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));
    setCondReasonByExam((p) => ({ ...p, [exam.id]: '' }));
    setToast('Condonation request submitted; the Examination Branch will review it against your eligibility records.');
  };

  const handleDocumentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadReqId || !uploadFileName.trim()) {
      setToast('Please choose a document file to upload.');
      return;
    }
    const req = state.documentRequests.find((r) => r.id === uploadReqId);
    if (req && uploadFileSize > req.maxSizeMb * 1024) {
      setToast(`File exceeds maximum allowed size (${req.maxSizeMb} MB).`);
      return;
    }
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => {
      const existing = prev.documentSubmissions.find(
        (s) => s.requestId === uploadReqId && s.studentId === student.id
      );
      const nextHistory = existing
        ? [
            ...(existing.history ?? []),
            {
              version: existing.version ?? 1,
              fileName: existing.fileName,
              status: existing.status,
              remarks: existing.remarks,
              submittedAt: existing.submittedAt,
            },
          ]
        : [];
      return {
        ...prev,
        documentSubmissions: [
          {
            id: existing?.id ?? uid('dsub'),
            requestId: uploadReqId,
            studentId: student.id,
            fileName: uploadFileName.trim(),
            fileSizeKb: uploadFileSize,
            submittedAt: ts,
            status: 'Submitted',
            allowResubmit: true,
            version: (existing?.version ?? 0) + 1,
            history: nextHistory,
          },
          ...prev.documentSubmissions.filter(
            (s) => !(s.requestId === uploadReqId && s.studentId === student.id)
          ),
        ],
      };
    });
    setUploadReqId(null);
    setUploadFileName('');
    setToast('Document uploaded securely to Private Storage and sent for review.');
  };

  const closeRzpCheckout = () => {
    clearRzpTimers();
    setRzpOrder(null);
    setRzpPayment(null);
    setRzpReceiptNo(null);
    setRzpError(null);
    setRzpStage('qr');
  };

  const openRzpCheckout = (feeRecordId: string, feeOverride?: StudentFeeRecord) => {
    const res = createRazorpayOrder(feeRecordId, feeOverride);
    if (!res.ok || !res.order) {
      setToast(res.message ?? 'Unable to start payment.');
      return;
    }
    clearRzpTimers();
    setRzpOrder(res.order);
    setRzpPayment(null);
    setRzpReceiptNo(null);
    setRzpError(null);
    setRzpStage('qr');
  };

  const startRzpScan = () => {
    if (!rzpOrder) return;
    setRzpError(null);
    setRzpStage('scanning');
    rzpTimers.current.push(
      setTimeout(() => {
        const res = simulateQrScan(rzpOrder.orderId);
        if (!res.ok || !res.payment) {
          setRzpError(res.message ?? 'Scanner could not read the QR code.');
          setRzpStage('failed');
          return;
        }
        setRzpPayment(res.payment);
        setRzpStage('confirm');
      }, 1600)
    );
  };

  const confirmRzpPay = () => {
    if (!rzpPayment) return;
    setRzpStage('processing');
    rzpTimers.current.push(
      setTimeout(() => {
        const res = verifyRazorpayPayment(rzpPayment.razorpayOrderId, rzpPayment.razorpayPaymentId, rzpPayment.razorpaySignature);
        if (!res.ok) {
          setRzpError(res.message);
          setRzpStage('failed');
          return;
        }
        setRzpReceiptNo(res.receiptNumber ?? null);
        setRzpStage('success');
        setToast(res.message);
      }, 1400)
    );
  };

  return (
    <DashboardShell role="student" navItems={navItems} activeTab={tab} onSelectTab={setTab}>
      <Toast message={toast} onClear={() => setToast(null)} />

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* FIRST IMPACT: Interactive KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              tag="Attendance"
              label="Overall Attendance"
              value={hasAttendanceData ? `${overallAttPct}%` : '0%'}
              subtext={hasAttendanceData ? `Min required: ${state.settings.minAttendancePct}%` : 'No sessions conducted yet'}
              progress={overallAttPct}
              icon={<ClipboardCheck className="h-5 w-5" />}
              accent={!hasAttendanceData ? 'cyan' : overallAttPct >= state.settings.minAttendancePct ? 'blue' : 'coral'}
              onClick={() => setTab('attendance')}
            />
            <StatCard
              tag="Fees & Dues"
              label="Outstanding Balance"
              value={formatCurrency(totalDue)}
              subtext={myFees.length === 0 ? 'No fees assigned yet' : totalDue > 0 ? 'Click to pay online' : 'All dues cleared'}
              progress={
                myFees.reduce((a, f) => a + f.assignedAmount, 0) > 0
                  ? Math.round(
                      (myFees.reduce((a, f) => a + f.paidAmount, 0) /
                        myFees.reduce((a, f) => a + f.assignedAmount, 0)) *
                        100
                    )
                  : 0
              }
              icon={<CreditCard className="h-5 w-5" />}
              accent={totalDue > 0 ? 'amber' : 'green'}
              onClick={() => setTab('fees')}
            />
            <StatCard
              tag="Documents"
              label="Pending Submissions"
              value={pendingDocsCount}
              subtext={`${myDocRequests.length} active requests`}
              progress={
                myDocRequests.length > 0
                  ? Math.round(((myDocRequests.length - pendingDocsCount) / myDocRequests.length) * 100)
                  : 0
              }
              icon={<Upload className="h-5 w-5" />}
              accent="coral"
              onClick={() => setTab('documents')}
            />
            <StatCard
              tag="Circulars"
              label="Unread Notifications"
              value={unreadNotifs}
              subtext={`${myCerts.length} certificate(s) ready`}
              progress={
                myNotifs.length > 0
                  ? Math.round(((myNotifs.length - unreadNotifs) / myNotifs.length) * 100)
                  : 0
              }
              icon={<Bell className="h-5 w-5" />}
              accent="cyan"
              onClick={() => setTab('circulars')}
            />
          </div>

          {/* Welcome Banner */}
          <WelcomeBanner
            name={student.name}
            subtitle={`${course?.name} · ${branch?.name} · ${semester?.label} (${batch?.name})`}
            meta={`Roll No: ${student.rollNumber} · Reg No: ${student.registrationNumber} · Status: ${student.status}`}
            ctaLabel="Examinations & Hall Tickets"
            onCtaClick={() => setTab('exams')}
          />

          {/* 3-Column Interactive EduAdmin Bento Grid */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card
              title="Subject-wise Attendance"
              subtitle="Click any bar for full session log"
              topAccent="coral"
              action={
                <button
                  type="button"
                  onClick={() => setTab('attendance')}
                  className="text-xs font-semibold text-[#0061F2] hover:underline"
                >
                  View All
                </button>
              }
            >
              <div className="space-y-3.5">
                {attendanceStats.map(({ subject, attended, conducted, pct }) => {
                  const displayPct = conducted > 0 ? pct : 0;
                  const short = conducted > 0 && displayPct < state.settings.minAttendancePct;
                  return (
                    <button
                      key={subject.id}
                      type="button"
                      onClick={() => setTab('attendance')}
                      className="w-full text-left space-y-1.5 rounded-lg p-1.5 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 truncate pr-2">
                          {subject.code} — {subject.name}
                        </span>
                        <span className={`font-bold shrink-0 ${conducted === 0 ? 'text-slate-500' : short ? 'text-[#F64E60]' : 'text-emerald-700'}`}>
                          {displayPct}% ({attended}/{conducted})
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${short ? 'bg-[#F64E60]' : 'bg-[#0061F2]'}`}
                          style={{ width: `${Math.min(100, displayPct)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>

            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-bold text-slate-900">Quick Actions</h3>
                <span className="text-[11px] text-slate-500">Direct portal links</span>
              </div>
              <ActionTile
                tone="blue"
                icon={<Ticket className="h-5 w-5" />}
                title="Examinations & Registration"
                subtitle={`${applicableExams.length} active exam(s) · Check eligibility`}
                onClick={() => setTab('exams')}
              />
              <ActionTile
                tone="amber"
                icon={<CreditCard className="h-5 w-5" />}
                title="Fees & Online Payment"
                subtitle={totalDue > 0 ? `${formatCurrency(totalDue)} pending due` : 'View receipts & history'}
                onClick={() => setTab('fees')}
              />
              <ActionTile
                tone="coral"
                icon={<Award className="h-5 w-5" />}
                title="Results & Marks Memos"
                subtitle="View released results & print memos"
                onClick={() => setTab('results')}
              />
              <ActionTile
                tone="cyan"
                icon={<BookOpen className="h-5 w-5" />}
                title="Academic & Electives"
                subtitle={`${enrolledSubjects.length} enrolled subjects`}
                onClick={() => setTab('academic')}
              />
            </div>

            <NotificationTimeline
              items={myNotifs}
              userId={currentUser?.id ?? ''}
              onMarkRead={markNotificationRead}
              onViewAll={() => setTab('circulars')}
            />
          </div>

          <Card
            title="Linked Student Account & Record Summary"
            subtitle="Institutional registration, protected Aadhaar, emergency contact, and active enrolments"
            topAccent="blue"
            action={
              <button
                type="button"
                onClick={() => setTab('profile')}
                className="text-xs font-semibold text-[#0061F2] hover:underline"
              >
                Open Full Profile
              </button>
            }
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Account &amp; Identity</p>
                <p className="font-semibold text-slate-900">{student.name}</p>
                <p className="text-slate-600">Roll: <span className="font-mono font-semibold text-slate-900">{student.rollNumber}</span></p>
                <p className="text-slate-600">Reg No: <span className="font-mono font-semibold text-slate-900">{student.registrationNumber}</span></p>
                <p className="text-slate-600 truncate">{student.institutionalEmail}</p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Contact &amp; Secure Aadhaar</p>
                <p className="text-slate-700">Mobile: <span className="font-mono font-medium text-slate-900">{student.mobile}</span></p>
                <p className="text-slate-700">
                  Aadhaar: <span className="font-mono font-medium text-slate-900">{student.aadhaarMasked}</span>
                </p>
                <p className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                  <ShieldCheck className="h-3 w-3" />
                  Encrypted &amp; Access-Controlled
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Academic Enrolment</p>
                <p className="font-semibold text-slate-900">{course?.name} — {branch?.name}</p>
                <p className="text-slate-600">{academicYear?.label ?? '2026-2027'} · {semester?.label}</p>
                <p className="text-slate-600">Batch: <span className="font-medium text-slate-900">{batch?.name}</span></p>
                <p className="text-slate-600">{department?.name ?? 'Department'}</p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Emergency &amp; Electives</p>
                <p className="font-semibold text-slate-900">{student.emergencyContactName} ({student.emergencyContactRelation})</p>
                <p className="font-mono text-slate-700">{student.emergencyContactNumber}</p>
                <p className="text-slate-600 pt-1">
                  Electives:{' '}
                  <span className="font-semibold text-slate-900">
                    {electiveSubjects.length > 0
                      ? electiveSubjects.map((s) => `${s.code} (${s.name})`).join(', ')
                      : 'No electives selected'}
                  </span>
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* MY PROFILE */}
      {tab === 'profile' && (
        <div className="space-y-6">
          <SectionHeader
            title="My Profile & Linked Student Record"
            description="Individual account linked to institutional registration details. Personal contact & emergency fields are editable (audited); institutional & Aadhaar records follow role-based access controls."
          />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Linked Account & Institutional Record (Read-Only)" topAccent="blue" className="lg:col-span-1">
              <dl className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2">
                  <div>
                    <dt className="text-[10px] font-bold uppercase tracking-wide text-[#0052CC]">Linked Account</dt>
                    <dd className="font-mono font-semibold text-slate-900 mt-0.5">{currentUser?.email ?? student.institutionalEmail}</dd>
                  </div>
                  <Badge tone={currentUser?.active !== false ? 'green' : 'red'}>
                    {currentUser?.active !== false ? 'Linked · Active' : 'Inactive'}
                  </Badge>
                </div>
                <div><dt className="text-slate-500">Full Name</dt><dd className="font-semibold text-slate-900 mt-0.5">{student.name}</dd></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><dt className="text-slate-500">Roll Number</dt><dd className="font-mono font-semibold text-slate-900 mt-0.5">{student.rollNumber}</dd></div>
                  <div><dt className="text-slate-500">Registration No.</dt><dd className="font-mono font-semibold text-slate-900 mt-0.5">{student.registrationNumber}</dd></div>
                </div>
                <div><dt className="text-slate-500">Institutional Email</dt><dd className="font-medium text-slate-900 mt-0.5">{student.institutionalEmail}</dd></div>
                <div>
                  <dt className="text-slate-500">Aadhaar Number (Secured &amp; Masked)</dt>
                  <dd className="mt-0.5 flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">{student.aadhaarMasked || 'Not provided'}</span>
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      <ShieldCheck className="h-3 w-3" /> Encrypted Storage
                    </span>
                  </dd>
                </div>
                <div><dt className="text-slate-500">Department</dt><dd className="font-medium text-slate-900 mt-0.5">{department?.name ?? '—'}</dd></div>
                <div><dt className="text-slate-500">Course &amp; Branch</dt><dd className="font-medium text-slate-900 mt-0.5">{course?.name} — {branch?.name}</dd></div>
                <div className="grid grid-cols-3 gap-2">
                  <div><dt className="text-slate-500">Academic Year</dt><dd className="font-medium text-slate-900 mt-0.5">{academicYear?.label ?? '—'}</dd></div>
                  <div><dt className="text-slate-500">Semester</dt><dd className="font-medium text-slate-900 mt-0.5">{semester?.label ?? '—'}</dd></div>
                  <div><dt className="text-slate-500">Batch</dt><dd className="font-medium text-slate-900 mt-0.5">{batch?.name ?? '—'}</dd></div>
                </div>
                {(student.admissionNumber || student.admissionCategory || student.admissionDate) && (
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                    {student.admissionNumber && (
                      <div><dt className="text-slate-500">Admission No.</dt><dd className="font-mono text-slate-900 mt-0.5">{student.admissionNumber}</dd></div>
                    )}
                    {student.admissionCategory && (
                      <div><dt className="text-slate-500">Entry Type</dt><dd className="text-slate-900 mt-0.5">{student.admissionCategory}</dd></div>
                    )}
                    {student.admissionDate && (
                      <div><dt className="text-slate-500">Admission Date</dt><dd className="text-slate-900 mt-0.5">{student.admissionDate}</dd></div>
                    )}
                  </div>
                )}
                {(student.dateOfBirth || student.gender || student.nationality) && (
                  <div className="grid grid-cols-3 gap-2">
                    {student.dateOfBirth && <div><dt className="text-slate-500">DOB</dt><dd className="text-slate-900 mt-0.5">{student.dateOfBirth}</dd></div>}
                    {student.gender && <div><dt className="text-slate-500">Gender</dt><dd className="text-slate-900 mt-0.5">{student.gender}</dd></div>}
                    {student.nationality && <div><dt className="text-slate-500">Nationality</dt><dd className="text-slate-900 mt-0.5">{student.nationality}</dd></div>}
                  </div>
                )}
                <div><dt className="text-slate-500">Lifecycle Status</dt><dd className="mt-1"><Badge>{student.status}</Badge></dd></div>
              </dl>
            </Card>

            <Card title="Student-Editable Contact Details" subtitle="Updates immediately with audit trail" topAccent="amber" className="lg:col-span-2">
              <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Mobile Number</label>
                  <input
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0061F2] focus:outline-none focus:ring-2 focus:ring-[#0061F2]/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Personal Email</label>
                  <input
                    type="email"
                    value={personalEmail}
                    onChange={(e) => setPersonalEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0061F2] focus:outline-none focus:ring-2 focus:ring-[#0061F2]/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Emergency Contact Name</label>
                  <input
                    value={emergencyContactName}
                    onChange={(e) => setEmergencyContactName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0061F2] focus:outline-none focus:ring-2 focus:ring-[#0061F2]/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Emergency Contact Relationship</label>
                  <input
                    placeholder="Father / Mother / Guardian"
                    value={emergencyContactRelation}
                    onChange={(e) => setEmergencyContactRelation(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0061F2] focus:outline-none focus:ring-2 focus:ring-[#0061F2]/15"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Emergency Contact Number</label>
                  <input
                    value={emergencyContactNumber}
                    onChange={(e) => setEmergencyContactNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0061F2] focus:outline-none focus:ring-2 focus:ring-[#0061F2]/15"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Residential Address</label>
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0061F2] focus:outline-none focus:ring-2 focus:ring-[#0061F2]/15"
                  />
                </div>
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                  >
                    Save Contact Changes
                  </button>
                </div>
              </form>
            </Card>
          </div>

          <Card
            title="Elective Subject Selections & Academic Enrolment"
            subtitle={`${enrolledSubjects.length} total subject(s) (${coreSubjects.length} Core · ${electiveSubjects.length} Elective) · ${totalEnrolledCredits} total credits`}
            topAccent="blue"
            action={
              <button
                type="button"
                onClick={() => setTab('academic')}
                className="text-xs font-semibold text-[#0061F2] hover:underline"
              >
                Request Elective Change
              </button>
            }
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Selected Electives</p>
                {electiveSubjects.length === 0 ? (
                  <p className="text-slate-500">No elective subjects currently selected.</p>
                ) : (
                  <div className="space-y-1.5">
                    {electiveSubjects.map((sub) => (
                      <div key={sub.id} className="flex items-center justify-between rounded bg-white border border-slate-200 px-3 py-2">
                        <span>
                          <strong className="font-mono text-slate-900">{sub.code}</strong> — {sub.name}
                        </span>
                        <Badge tone="purple">{sub.credits} Cr</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Core Enrolments ({semester?.label ?? 'Current Semester'})</p>
                <div className="flex flex-wrap gap-1.5">
                  {coreSubjects.map((sub) => (
                    <span
                      key={sub.id}
                      className="rounded-md bg-white border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-800"
                    >
                      <span className="font-mono font-semibold text-[#0052CC]">{sub.code}</span> · {sub.name} ({sub.credits} Cr)
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </Card>

          <Card title="Profile Modification Audit History" topAccent="cyan">
            {(() => {
              const modifiedRows = student.profileHistory.filter((h) => h.field !== 'Registration');
              return modifiedRows.length === 0 ? (
                <EmptyState title="No modifications yet" description="Changes to your personal contact details are recorded here." />
              ) : (
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Field</th>
                      <th className="px-4 py-2.5">Previous Value</th>
                      <th className="px-4 py-2.5">New Value</th>
                      <th className="px-4 py-2.5">Modified By</th>
                      <th className="px-4 py-2.5">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {modifiedRows.map((h) => (
                      <tr key={h.id}>
                        <td className="px-4 py-2.5 font-medium">{h.field}</td>
                        <td className="px-4 py-2.5 text-slate-500">{h.previousValue}</td>
                        <td className="px-4 py-2.5 text-slate-900 font-medium">{h.newValue}</td>
                        <td className="px-4 py-2.5">{h.modifiedBy}</td>
                        <td className="px-4 py-2.5 text-slate-500">{h.modifiedAt}</td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              );
            })()}
          </Card>
        </div>
      )}

      {/* ACADEMIC DETAILS */}
      {tab === 'academic' && (
        <div className="space-y-6">
          <SectionHeader
            title="Academic Details & Enrolment"
            description="Managed by Academic Management. Submit an elective change request if permitted."
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Session" label="Academic Year" value={academicYear?.label ?? '2026-2027'} accent="blue" icon={<Calendar className="h-5 w-5" />} />
            <StatCard tag="Program" label="Course & Branch" value={`${course?.code} / ${branch?.code}`} subtext={batch?.name} icon={<BookOpen className="h-5 w-5" />} accent="amber" />
            <StatCard tag="Semester" label="Current Enrolment" value={semester?.label ?? 'Semester 3'} subtext={`${enrolledSubjects.length} subjects enrolled`} icon={<CheckCircle2 className="h-5 w-5" />} accent="cyan" />
          </div>

          <Card title="Active Subject Enrolments" topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Subject Name</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Credits</th>
                  <th className="px-4 py-2.5">Assigned Faculty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {enrolledSubjects.map((sub) => {
                  const alloc = state.facultyAllocations.find((a) => a.subjectId === sub.id && a.batchId === student.batchId);
                  const fac = alloc ? state.faculty.find((f) => f.id === alloc.facultyId) : undefined;
                  return (
                    <tr key={sub.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">{sub.code}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{sub.name}</td>
                      <td className="px-4 py-2.5"><Badge tone={sub.isElective ? 'purple' : 'slate'}>{sub.isElective ? 'Elective' : 'Core'}</Badge></td>
                      <td className="px-4 py-2.5">{sub.credits}</td>
                      <td className="px-4 py-2.5 text-slate-600">{fac?.name ?? 'TBA'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>

          <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <p className="font-bold text-[#14233C]">
                Curriculum Structure ({semester?.label}):{' '}
                {semMode === 'FINAL_YEAR'
                  ? 'Semester 8 — Major Project + Internship'
                  : semMode === 'ELECTIVE'
                    ? 'Semesters 5–7 — Core + Elective Selection'
                    : 'Semesters 1–4 — Regular Core Subjects'}
              </p>
              <p className="text-slate-600 mt-0.5">
                {semMode === 'FINAL_YEAR'
                  ? 'Final-year structure replaces regular elective subjects with Major Project supervision and Industrial Internship evaluation.'
                  : semMode === 'ELECTIVE'
                    ? 'Select available electives per group within configured limits, capacities, and selection deadlines.'
                    : 'Core curriculum semester. Elective selection is introduced from Semester 5; Major Project & Internship in Semester 8.'}
              </p>
            </div>
            <Badge tone={semMode === 'FINAL_YEAR' ? 'purple' : semMode === 'ELECTIVE' ? 'blue' : 'slate'}>
              {semMode === 'FINAL_YEAR' ? 'Final Year (Sem 8)' : semMode === 'ELECTIVE' ? 'Elective Sem (5–7)' : 'Regular Sem (1–4)'}
            </Badge>
          </div>

          {semMode === 'ELECTIVE' && (
            <Card title="Elective Subject Selection (Semesters 5–7)" subtitle="Select subjects in each group; Admin confirmation finalizes your subject enrolments." topAccent="blue">
              {myElectiveGroups.length === 0 ? (
                <EmptyState title="No elective groups configured yet" description="Admin will publish elective groups for your branch and semester under Academic Configuration." />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {myElectiveGroups.map((grp) => {
                    const opts = (state.electiveOptions ?? []).filter((o) => o.electiveGroupId === grp.id && o.isActive);
                    const mySels = (state.studentElectiveSelections ?? []).filter(
                      (s) => s.studentId === student.id && s.electiveGroupId === grp.id && s.status !== 'Changed'
                    );
                    const activePick = selectedOptByGroup[grp.id] ?? mySels.map((s) => s.electiveOptionId);
                    return (
                      <div key={grp.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-900">{grp.name}</p>
                            <p className="text-[11px] text-slate-500">
                              Pick {grp.minSelections}–{grp.maxSelections} · Window: {grp.selectionStartDate ?? 'Open'} → {grp.selectionEndDate ?? 'Open'}
                            </p>
                          </div>
                          {mySels[0] && <Badge tone={mySels[0].status === 'Confirmed' ? 'green' : 'amber'}>{mySels[0].status}</Badge>}
                        </div>
                        <div className="space-y-1.5">
                          {opts.map((opt) => {
                            const sub = state.subjects.find((s) => s.id === opt.subjectId);
                            const fac = state.faculty.find((f) => f.id === opt.facultyId);
                            const count = (state.studentElectiveSelections ?? []).filter(
                              (s) => s.electiveOptionId === opt.id && s.status !== 'Changed'
                            ).length;
                            const checked = activePick.includes(opt.id);
                            return (
                              <label key={opt.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 cursor-pointer hover:border-[#0061F2]">
                                <span className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setSelectedOptByGroup((prev) => {
                                        const cur = prev[grp.id] ?? mySels.map((s) => s.electiveOptionId);
                                        if (e.target.checked) {
                                          return { ...prev, [grp.id]: grp.maxSelections === 1 ? [opt.id] : [...cur, opt.id] };
                                        }
                                        return { ...prev, [grp.id]: cur.filter((id) => id !== opt.id) };
                                      });
                                    }}
                                  />
                                  <span className="truncate">
                                    <strong className="font-mono text-slate-900">{sub?.code}</strong> — {sub?.name}
                                    {fac ? <span className="text-slate-500"> · {fac.name}</span> : ''}
                                  </span>
                                </span>
                                <Badge tone={opt.maxCapacity && count >= opt.maxCapacity ? 'red' : 'slate'}>
                                  {count}{opt.maxCapacity ? `/${opt.maxCapacity} seats` : ' enrolled'}
                                </Badge>
                              </label>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const res = submitStudentElectiveSelection({
                              studentId: student.id,
                              electiveGroupId: grp.id,
                              optionIds: activePick,
                            });
                            setToast(res.message);
                          }}
                          className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0052CC]"
                        >
                          Submit Group Selection
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}

          {semMode === 'FINAL_YEAR' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card
                title="Semester 8 — Major Project"
                subtitle="Proposal, supervisor progress reviews, deliverable uploads & Internal Assessment marks"
                topAccent="blue"
                action={mySem8Project ? <Badge tone={mySem8Project.status === 'Evaluated' ? 'green' : 'blue'}>{mySem8Project.status}</Badge> : undefined}
              >
                <div className="space-y-4 text-xs">
                  {mySem8Project ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                      <p className="font-bold text-slate-900">{mySem8Project.title}</p>
                      <p className="text-slate-600">{mySem8Project.description}</p>
                      <p className="text-slate-700">
                        Supervisor:{' '}
                        <strong>
                          {(() => {
                            const sup = (state.projectSupervisors ?? []).find((ps) => ps.majorProjectId === mySem8Project.id && ps.isActive);
                            return state.faculty.find((f) => f.id === sup?.facultyId)?.name ?? 'Pending Admin Assignment';
                          })()}
                        </strong>
                        {mySem8Project.marksAwarded !== undefined && (
                          <> · Marks: <strong className="text-emerald-700">{mySem8Project.marksAwarded}/{mySem8Project.maxMarks}</strong></>
                        )}
                      </p>
                      {(state.projectReviews ?? []).filter((r) => r.majorProjectId === mySem8Project.id).slice(0, 2).map((rev) => (
                        <div key={rev.id} className="rounded bg-white border border-slate-200 px-2.5 py-1.5 text-[11px]">
                          <strong>{rev.reviewDate} ({rev.progressPct}% · {rev.status})</strong>: {rev.feedback}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!projTitle.trim() || !projDesc.trim()) return;
                        const res = submitMajorProject({ studentId: student.id, title: projTitle, description: projDesc, domain: projDomain });
                        setToast(res.message);
                      }}
                      className="space-y-2"
                    >
                      <input value={projTitle} onChange={(e) => setProjTitle(e.target.value)} placeholder="Major Project Title" className="w-full rounded-lg border border-slate-300 px-3 py-2" required />
                      <input value={projDomain} onChange={(e) => setProjDomain(e.target.value)} placeholder="Domain (e.g. Cloud / AI)" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                      <textarea rows={2} value={projDesc} onChange={(e) => setProjDesc(e.target.value)} placeholder="Project synopsis & objectives..." className="w-full rounded-lg border border-slate-300 px-3 py-2" required />
                      <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">Submit Project Proposal</button>
                    </form>
                  )}

                  {mySem8Project && (
                    <div className="space-y-2 border-t border-slate-100 pt-3">
                      <p className="font-semibold text-slate-800">Upload Deliverable / Final Report</p>
                      <div className="flex flex-wrap gap-2">
                        <select value={projSubType} onChange={(e) => setProjSubType(e.target.value as 'PROPOSAL' | 'PROGRESS' | 'DELIVERABLE' | 'FINAL_REPORT')} className="rounded border border-slate-300 bg-white px-2 py-1.5">
                          <option value="PROGRESS">Progress Update</option>
                          <option value="DELIVERABLE">Deliverable</option>
                          <option value="FINAL_REPORT">Final Project Report</option>
                        </select>
                        <input value={projFileName} onChange={(e) => setProjFileName(e.target.value)} placeholder="e.g. final_project_report.pdf" className="flex-1 rounded border border-slate-300 px-2.5 py-1.5" />
                        <button
                          type="button"
                          onClick={() => {
                            if (!projFileName.trim()) return;
                            submitProjectDeliverable(mySem8Project.id, { submissionType: projSubType, fileName: projFileName });
                            setProjFileName('');
                            setToast('Project deliverable uploaded.');
                          }}
                          className="rounded bg-[#0061F2] px-3 py-1.5 font-semibold text-white"
                        >
                          Upload
                        </button>
                      </div>
                      <div className="space-y-1">
                        {(state.projectSubmissions ?? []).filter((s) => s.majorProjectId === mySem8Project.id).map((s) => (
                          <p key={s.id} className="text-[11px] text-slate-600">• [{s.submissionType}] <span className="font-mono">{s.fileName}</span> ({s.submittedAt})</p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </Card>

              <Card
                title="Semester 8 — Internship Management"
                subtitle="Organization placement details, supervisor verification, certificates & final evaluation"
                topAccent="amber"
                action={mySem8Internship ? <Badge tone={mySem8Internship.status === 'Evaluated' || mySem8Internship.status === 'Approved' ? 'green' : 'amber'}>{mySem8Internship.status}</Badge> : undefined}
              >
                <div className="space-y-4 text-xs">
                  {mySem8Internship ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                      <p className="font-bold text-slate-900">{mySem8Internship.organizationName} — {mySem8Internship.roleTitle}</p>
                      <p className="text-slate-600">{mySem8Internship.location ?? 'Remote'} · {mySem8Internship.startDate} to {mySem8Internship.endDate} ({mySem8Internship.durationWeeks} weeks)</p>
                      <p className="text-slate-700">
                        Coordinator:{' '}
                        <strong>
                          {(() => {
                            const sup = (state.internshipSupervisors ?? []).find((isup) => isup.internshipRecordId === mySem8Internship.id && isup.isActive);
                            return state.faculty.find((f) => f.id === sup?.facultyId)?.name ?? 'Pending Assignment';
                          })()}
                        </strong>
                        {mySem8Internship.marksAwarded !== undefined && (
                          <> · Evaluation: <strong className="text-emerald-700">{mySem8Internship.marksAwarded}/{mySem8Internship.maxMarks}</strong></>
                        )}
                      </p>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!internOrg.trim() || !internRole.trim()) return;
                        const res = submitInternshipRecord({
                          studentId: student.id,
                          organizationName: internOrg,
                          roleTitle: internRole,
                          location: internLoc,
                          startDate: internStart,
                          endDate: internEnd,
                          durationWeeks: Number(internWeeks) || 8,
                          externalMentorName: internMentor,
                          externalMentorContact: internContact,
                        });
                        setToast(res.message);
                      }}
                      className="grid grid-cols-2 gap-2"
                    >
                      <input value={internOrg} onChange={(e) => setInternOrg(e.target.value)} placeholder="Organization Name" className="rounded border border-slate-300 px-2.5 py-1.5" required />
                      <input value={internRole} onChange={(e) => setInternRole(e.target.value)} placeholder="Internship Role" className="rounded border border-slate-300 px-2.5 py-1.5" required />
                      <input value={internLoc} onChange={(e) => setInternLoc(e.target.value)} placeholder="Location" className="rounded border border-slate-300 px-2.5 py-1.5" />
                      <input type="number" min={1} value={internWeeks} onChange={(e) => setInternWeeks(Number(e.target.value))} placeholder="Duration (weeks)" className="rounded border border-slate-300 px-2.5 py-1.5" />
                      <input type="date" value={internStart} onChange={(e) => setInternStart(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5" />
                      <input type="date" value={internEnd} onChange={(e) => setInternEnd(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5" />
                      <input value={internMentor} onChange={(e) => setInternMentor(e.target.value)} placeholder="External Mentor Name" className="rounded border border-slate-300 px-2.5 py-1.5" />
                      <input value={internContact} onChange={(e) => setInternContact(e.target.value)} placeholder="Mentor Email / Mobile" className="rounded border border-slate-300 px-2.5 py-1.5" />
                      <button type="submit" className="col-span-2 rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">Submit Internship Details</button>
                    </form>
                  )}

                  {mySem8Internship && (
                    <div className="space-y-2 border-t border-slate-100 pt-3">
                      <p className="font-semibold text-slate-800">Upload Offer Letter / Completion Certificate / Report</p>
                      <div className="flex flex-wrap gap-2">
                        <select value={internDocType} onChange={(e) => setInternDocType(e.target.value as 'OFFER_LETTER' | 'PROGRESS_LOG' | 'COMPLETION_CERTIFICATE' | 'FINAL_REPORT')} className="rounded border border-slate-300 bg-white px-2 py-1.5">
                          <option value="OFFER_LETTER">Offer Letter</option>
                          <option value="PROGRESS_LOG">Progress Log</option>
                          <option value="COMPLETION_CERTIFICATE">Completion Certificate</option>
                          <option value="FINAL_REPORT">Internship Report</option>
                        </select>
                        <input value={internFileName} onChange={(e) => setInternFileName(e.target.value)} placeholder="e.g. completion_certificate.pdf" className="flex-1 rounded border border-slate-300 px-2.5 py-1.5" />
                        <button
                          type="button"
                          onClick={() => {
                            if (!internFileName.trim()) return;
                            submitInternshipDocument(mySem8Internship.id, { documentType: internDocType, fileName: internFileName });
                            setInternFileName('');
                            setToast('Internship document uploaded.');
                          }}
                          className="rounded bg-[#0061F2] px-3 py-1.5 font-semibold text-white"
                        >
                          Upload
                        </button>
                      </div>
                      <div className="space-y-1">
                        {(state.internshipSubmissions ?? []).filter((s) => s.internshipRecordId === mySem8Internship.id).map((s) => (
                          <p key={s.id} className="text-[11px] text-slate-600">• [{s.documentType}] <span className="font-mono">{s.fileName}</span> ({s.submittedAt})</p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            </div>
          )}

          {semMode !== 'FINAL_YEAR' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card title="Request Elective Change" topAccent="amber" subtitle={semMode === 'ELECTIVE' ? 'Requires Admin approval; historical attendance preserved' : 'Available in Elective semesters (Semesters 5–7)'}>
              <form onSubmit={handleElectiveRequest} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Target Replacement Elective</label>
                  <select
                    value={reqNewElective}
                    onChange={(e) => setReqNewElective(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {state.subjects
                      .filter((s) => s.isElective && !student.enrolledSubjectIds.includes(s.id))
                      .map((s) => (
                        <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Reason for Request</label>
                  <textarea
                    rows={2}
                    value={reqReason}
                    onChange={(e) => setReqReason(e.target.value)}
                    placeholder="Explain academic rationale..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Submit Elective Request
                </button>
              </form>
            </Card>

            <Card title="My Submitted Academic Requests" topAccent="cyan">
              {state.studentRequests.filter((r) => r.studentId === student.id).length === 0 ? (
                <EmptyState title="No academic requests" description="Elective change or exception requests you submit appear here." />
              ) : (
                <div className="space-y-3">
                  {state.studentRequests
                    .filter((r) => r.studentId === student.id)
                    .map((r) => (
                      <div key={r.id} className="rounded-lg border border-slate-200 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900">{r.type}</span>
                          <Badge>{r.status}</Badge>
                        </div>
                        {r.type === 'Condonation' && r.examId && (
                          <p className="text-[11px] text-slate-500">
                            Examination: {state.examinations.find((e) => e.id === r.examId)?.name ?? r.examId}
                          </p>
                        )}
                        <p className="text-slate-600">{r.reason}</p>
                        {r.remarks && <p className="text-[#0052CC]">Reviewer remarks: {r.remarks}</p>}
                        <p className="text-[11px] text-slate-400">Submitted: {r.submittedAt}</p>
                      </div>
                    ))}
                </div>
              )}
            </Card>
          </div>
          )}
        </div>
      )}

      {/* TIMETABLE */}
      {tab === 'timetable' && (
        <div className="space-y-6">
          <SectionHeader title="Class & Examination Timetable" description="Live read-only view of your published batch class schedule and approved examination slots." />
          {(() => {
            const publishedVersion = [...(state.classTimetableVersions ?? [])]
              .filter((v) => v.batchId === student.batchId && v.status === 'Published')
              .sort((a, b) => b.versionNumber - a.versionNumber)[0];
            const classEntries = publishedVersion
              ? (state.classTimetableEntries ?? []).filter(
                  (e) => e.versionId === publishedVersion.id && student.enrolledSubjectIds.includes(e.subjectId)
                )
              : [];
            return (
              <Card
                title={`Weekly Class Timetable${publishedVersion ? ` (v${publishedVersion.versionNumber} · Published)` : ''}`}
                topAccent="blue"
                subtitle={publishedVersion ? `Effective ${publishedVersion.effectiveFrom} to ${publishedVersion.effectiveTo} · Read-only` : undefined}
              >
                {classEntries.length === 0 ? (
                  <EmptyState title="No published class timetable yet" description="Draft schedules remain hidden until Admin validates conflicts and publishes." />
                ) : (
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Day</th>
                        <th className="px-4 py-2.5">Time & Periods</th>
                        <th className="px-4 py-2.5">Subject</th>
                        <th className="px-4 py-2.5">Type</th>
                        <th className="px-4 py-2.5">Faculty</th>
                        <th className="px-4 py-2.5">Room / Lab</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const).flatMap((day) =>
                        classEntries
                          .filter((e) => e.dayOfWeek === day)
                          .sort((a, b) => (a.periodNumbers[0] ?? 0) - (b.periodNumbers[0] ?? 0))
                          .map((e) => {
                            const sub = state.subjects.find((s) => s.id === e.subjectId);
                            const fac = state.faculty.find((f) => f.id === e.facultyId);
                            return (
                              <tr key={e.id}>
                                <td className="px-4 py-2.5 font-semibold text-slate-900">{e.dayOfWeek}</td>
                                <td className="px-4 py-2.5 font-mono">{e.startTime} - {e.endTime} (P{e.periodNumbers.join('+')})</td>
                                <td className="px-4 py-2.5 font-medium">{sub?.code} — {sub?.name}</td>
                                <td className="px-4 py-2.5"><Badge tone={e.classType === 'LAB' || e.classType === 'PRACTICAL' ? 'purple' : 'blue'}>{e.classType}</Badge></td>
                                <td className="px-4 py-2.5">{fac?.name}</td>
                                <td className="px-4 py-2.5 font-mono">{e.roomLabel}</td>
                              </tr>
                            );
                          })
                      )}
                    </tbody>
                  </TableWrap>
                )}
              </Card>
            );
          })()}

          <Card title="Published Examination Schedule & Seating" topAccent="amber">
            {state.timetableSlots.filter((t) => t.approved).length === 0 ? (
              <EmptyState title="No published exam timetable yet" description="Once Examination Branch approves and publishes the timetable & seating, your slots will appear here." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Shift</th>
                    <th className="px-4 py-2.5">Room & Seat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {state.timetableSlots
                    .filter((t) => t.approved && student.enrolledSubjectIds.includes(t.subjectId))
                    .map((slot) => {
                      const sub = state.subjects.find((s) => s.id === slot.subjectId);
                      const seat = state.seatingAllocations.find(
                        (a) => a.slotId === slot.id && a.studentId === student.id && a.approved
                      );
                      const room = seat ? state.examRooms.find((r) => r.id === seat.roomId) : undefined;
                      return (
                        <tr key={slot.id}>
                          <td className="px-4 py-2.5 font-medium">{sub?.code} — {sub?.name}</td>
                          <td className="px-4 py-2.5">{slot.date}</td>
                          <td className="px-4 py-2.5">{slot.shift}</td>
                          <td className="px-4 py-2.5 font-mono">{room && seat ? `${room.roomNumber} (Seat ${seat.seatNumber})` : 'Pending'}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </TableWrap>
            )}
          </Card>
        </div>
      )}

      {/* ATTENDANCE */}
      {tab === 'attendance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Overall" label="Attendance Average" value={hasAttendanceData ? `${overallAttPct}%` : '0%'} subtext={hasAttendanceData ? `Threshold: ${state.settings.minAttendancePct}%` : 'No sessions conducted yet'} progress={overallAttPct} accent={!hasAttendanceData ? 'cyan' : overallAttPct >= state.settings.minAttendancePct ? 'blue' : 'coral'} icon={<ClipboardCheck className="h-5 w-5" />} />
            <StatCard tag="Sessions" label="Classes Attended" value={`${attendanceStats.reduce((a, b) => a + b.attended, 0)} / ${attendanceStats.reduce((a, b) => a + b.conducted, 0)}`} subtext="Across enrolled subjects" accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            <StatCard tag="Shortages" label="Subjects Below Threshold" value={attendanceStats.filter((x) => x.conducted > 0 && x.pct < state.settings.minAttendancePct).length} subtext="Requires attention or condonation" accent={attendanceStats.some((x) => x.conducted > 0 && x.pct < state.settings.minAttendancePct) ? 'coral' : 'cyan'} icon={<Bell className="h-5 w-5" />} />
          </div>
          <SectionHeader
            title="Subject-Wise Attendance (Read-Only)"
            description={`Minimum eligibility threshold: ${state.settings.minAttendancePct}% (${state.settings.roundingMethod} · Lab mode: ${state.settings.practicalCountingMode === 'SESSION_WISE' ? 'Session-wise' : 'Period-wise'}). Contact faculty for corrections.`}
          />
          {overallAtt.conducted > 0 && overallAttPct < state.settings.minAttendancePct && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
              Overall attendance ({overallAttPct}%) is below the {state.settings.minAttendancePct}% examination eligibility threshold.
            </div>
          )}
          <Card title="Attendance Summary by Subject" topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5 text-right">Conducted</th>
                  <th className="px-4 py-2.5 text-right">Attended</th>
                  <th className="px-4 py-2.5 text-right">Absent</th>
                  <th className="px-4 py-2.5 text-right">Percentage</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {attendanceStats.map(({ subject, attended, conducted, pct }) => {
                  const displayPct = conducted > 0 ? pct : 0;
                  const ok = conducted > 0 && displayPct >= state.settings.minAttendancePct;
                  return (
                    <tr key={subject.id}>
                      <td className="px-4 py-2.5 font-medium">{subject.code} — {subject.name}</td>
                      <td className="px-4 py-2.5 text-right">{conducted}</td>
                      <td className="px-4 py-2.5 text-right">{attended}</td>
                      <td className="px-4 py-2.5 text-right">{conducted - attended}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{displayPct}%</td>
                      <td className="px-4 py-2.5">
                        {conducted === 0 ? (
                          <Badge tone="slate">No Sessions</Badge>
                        ) : (
                          <Badge tone={ok ? 'green' : 'red'}>{ok ? 'Sufficient' : 'Shortage'}</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>

          <Card title="Recent Class Sessions" topAccent="cyan">
            {(() => {
              const mySessions = state.attendanceSessions.filter(
                (s) => (s.status === 'Submitted' || s.status === 'Locked') && s.records[student.id]
              );
              if (mySessions.length === 0) {
                return <EmptyState title="No attendance records yet" description="Class attendance marked for you by subject faculty will appear here." />;
              }
              return (
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Period</th>
                      <th className="px-4 py-2.5">Subject</th>
                      <th className="px-4 py-2.5">Marked Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {mySessions.map((s) => {
                      const sub = state.subjects.find((sb) => sb.id === s.subjectId);
                      const st = s.records[student.id];
                      const tone =
                        st === 'Present' || st === 'On Duty'
                          ? 'green'
                          : st === 'Late'
                          ? 'amber'
                          : st === 'Medical Leave'
                          ? 'blue'
                          : 'red';
                      return (
                        <tr key={s.id}>
                          <td className="px-4 py-2.5">{s.date}</td>
                          <td className="px-4 py-2.5 text-slate-600">{s.period}</td>
                          <td className="px-4 py-2.5 font-medium">{sub?.code} — {sub?.name}</td>
                          <td className="px-4 py-2.5"><Badge tone={tone}>{st}</Badge></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </TableWrap>
              );
            })()}
          </Card>
        </div>
      )}

      {/* EXAMINATIONS */}
      {tab === 'exams' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Open" label="Applicable Examinations" value={applicableExams.length} subtext="Regular & Supplementary" accent="blue" icon={<Calendar className="h-5 w-5" />} />
            <StatCard tag="Registered" label="My Exam Applications" value={state.examRegistrations.filter((r) => r.studentId === student.id).length} subtext="Synced with Accounts fee status" accent="amber" icon={<ClipboardCheck className="h-5 w-5" />} />
            <StatCard tag="Hall Tickets" label="Published Tickets" value={state.hallTickets.filter((t) => t.studentId === student.id && t.status === 'Published').length} subtext="Available after eligibility check" accent="green" icon={<Ticket className="h-5 w-5" />} />
          </div>
          <SectionHeader
            title="Examinations, Eligibility & Hall Tickets"
            description="Important: Successful registration & fee payment does not automatically grant hall-ticket eligibility."
          />

          <PublishedScheduleAndCalendarPanel persona="student" />
          <StudentExamGateAndSeatingPanel activeExamId={applicableExams[0]?.id} onToast={setToast} />

          <div className="space-y-4">
            {applicableExams.map((exam) => {
              const reg = state.examRegistrations.find((r) => r.examId === exam.id && r.studentId === student.id);
              const myExamFee = findExamFeeRecord(state.studentFeeRecords, student.id, exam);
              const myExamFeePaid = myExamFee ? myExamFee.status === 'Paid' : exam.examFeeAmount === 0;
              const liveEligibility = evaluateStudentExamEligibility(exam.id, student.id);
              const eligList = state.eligibilityRecords.filter((e) => e.examId === exam.id && e.studentId === student.id);
              const ticket = state.hallTickets.find(
                (t) => t.examId === exam.id && t.studentId === student.id && t.status === 'Published'
              );
              const publishedSlots = state.timetableSlots.filter((t) => t.examId === exam.id && t.approved);
              const defaultSubs =
                exam.type === 'Regular' && enrolledSubjects.length > 0
                  ? enrolledSubjects.map((s) => s.id)
                  : exam.subjectIds;
              const currentSelection = selectedExamSubjects[exam.id] ?? defaultSubs;
              const examBranchName = state.branches.find((b) => b.id === exam.branchId)?.code ?? exam.branchId;
              const examSemLabel = state.semesters.find((s) => s.id === exam.semesterId)?.label ?? exam.semesterId;

              return (
                <Card
                  key={exam.id}
                  title={exam.name}
                  topAccent="blue"
                  subtitle={`${exam.type} Exam · ${examBranchName} · ${examSemLabel} · Fee: ${formatCurrency(exam.examFeeAmount)}`}
                  action={<Badge>{exam.status}</Badge>}
                >
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs">
                      <div>
                        <p className="text-[11px] text-slate-500">Registration Window</p>
                        <p className="font-semibold text-slate-800">{exam.regStart} → {exam.regEnd}</p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Exam Dates</p>
                        <p className="font-semibold text-slate-800">{exam.examStart} → {exam.examEnd}</p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Examination Fee</p>
                        <p className="font-semibold text-[#0052CC]">
                          {exam.examFeeAmount > 0 ? formatCurrency(exam.examFeeAmount) : 'No Fee (₹0)'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Min Attendance / Shifts</p>
                        <p className="font-semibold text-slate-800">{exam.minAttendancePct}% · {exam.shifts.length} Shift(s)</p>
                      </div>
                    </div>

                    {/* Live Dual-Condition Eligibility Check (Stage 1 / Stage 2 / Stage 3) */}
                    <div
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
                        liveEligibility.overallEligible
                          ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                          : 'border-amber-200 bg-amber-50/70 text-amber-900'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <p className="font-semibold">
                          Live Dual Eligibility Status: {liveEligibility.overallEligible ? 'Cleared for Hall Ticket' : 'Action Required'}
                        </p>
                        <p>
                          1) Attendance (&ge; {exam.minAttendancePct}%):{' '}
                          <strong>
                            {liveEligibility.subjectChecks.every((c) => isEligibilityPassingStatus(c.status) || c.reasonCode === 'FEE_DUE')
                              ? 'All Subjects Clear'
                              : 'Shortage Flagged'}
                          </strong>{' '}
                          · 2) Accounts Fee Clearance:{' '}
                          <strong>
                            {liveEligibility.feeCleared ? '₹0 Cleared' : `${formatCurrency(liveEligibility.outstandingFeeAmount)} Due`}
                          </strong>
                        </p>
                        {!liveEligibility.overallEligible && (
                          <p className="text-[11px] font-medium text-rose-700">{liveEligibility.blockedReason}</p>
                        )}
                      </div>
                      {!liveEligibility.feeCleared && (
                        <button
                          type="button"
                          onClick={() => setTab('fees')}
                          className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                        >
                          Clear Dues in Fees & Payments
                        </button>
                      )}
                    </div>

                    {!reg && exam.status === 'Registration Open' && (
                      <div className="space-y-3 rounded-lg bg-slate-50 p-4 border border-slate-200">
                        <p className="text-xs font-semibold text-slate-800">Select Enrolled Subjects for Registration (Exam Fee: {formatCurrency(exam.examFeeAmount)})</p>
                        <div className="flex flex-wrap gap-2">
                          {defaultSubs.map((sid) => {
                            const sub = state.subjects.find((s) => s.id === sid);
                            const checked = currentSelection.includes(sid);
                            return (
                              <label
                                key={sid}
                                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs cursor-pointer ${
                                  checked ? 'border-[#0061F2] bg-blue-50 text-[#0052CC]' : 'border-slate-200 bg-white text-slate-700'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    const next = checked
                                      ? currentSelection.filter((x) => x !== sid)
                                      : [...currentSelection, sid];
                                    setSelectedExamSubjects((p) => ({ ...p, [exam.id]: next }));
                                  }}
                                />
                                {sub?.code} — {sub?.name}
                              </label>
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {exam.examFeeAmount > 0 && !myExamFeePaid ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleExamRegister(exam, true)}
                                className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                              >
                                Register & Pay Fee ({formatCurrency(exam.examFeeAmount)})
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExamRegister(exam, false)}
                                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Register Only (Pay Later)
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleExamRegister(exam, false)}
                              className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                            >
                              Submit Exam Registration
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {reg && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                        <div className="space-y-0.5">
                          <p className="font-semibold text-slate-900">
                            Application: <span className="font-mono">{reg.applicationNo}</span>
                          </p>
                          <p className="text-slate-600">
                            Subjects: {reg.subjectIds.length} · Fee Status:{' '}
                            {reg.feePaid
                              ? 'Verified Paid'
                              : `Payment Required (${formatCurrency(myExamFee?.outstandingAmount ?? exam.examFeeAmount)})`}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge>{reg.status}</Badge>
                          {!reg.feePaid && myExamFee && myExamFee.outstandingAmount > 0 && (
                            <button
                              type="button"
                              onClick={() => openRzpCheckout(myExamFee.id)}
                              className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                            >
                              Pay Exam Fee ({formatCurrency(myExamFee.outstandingAmount)})
                            </button>
                          )}
                          {ticket && (
                            <button
                              type="button"
                              onClick={() => setTicketModal({ exam, ticket })}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              <Ticket className="h-3.5 w-3.5" /> View Hall Ticket
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {eligList.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-slate-700 mb-2">Latest Eligibility Evaluation</p>
                        <TableWrap>
                          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                            <tr>
                              <th className="px-3 py-2">Subject</th>
                              <th className="px-3 py-2 text-right">Attendance</th>
                              <th className="px-3 py-2">Fee Status</th>
                              <th className="px-3 py-2">Eligibility</th>
                              <th className="px-3 py-2">Reason / Condonation</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {eligList.map((el) => {
                              const sub = state.subjects.find((s) => s.id === el.subjectId);
                              const feeCleared = el.feeCleared ?? liveEligibility.feeCleared;
                              return (
                                <tr key={el.id}>
                                  <td className="px-3 py-2 font-medium">{sub?.code} — {sub?.name}</td>
                                  <td className="px-3 py-2 text-right">{el.attendancePct}% (Req: {el.requiredPct}%)</td>
                                  <td className="px-3 py-2">
                                    <Badge tone={feeCleared ? 'green' : 'red'}>
                                      {feeCleared ? 'Cleared' : 'Fee Due'}
                                    </Badge>
                                  </td>
                                  <td className="px-3 py-2">
                                    <Badge tone={isEligibilityPassingStatus(el.status) ? 'green' : 'red'}>{el.status}</Badge>
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">{el.reasonCode} · {el.condonationStatus}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </TableWrap>
                      </div>
                    )}

                    {exam.condonationAllowed &&
                      (() => {
                        const shortageRecords = eligList.filter(
                          (e) =>
                            e.attendancePct < e.requiredPct &&
                            (e.condonationStatus === 'None' || e.condonationStatus === 'Rejected')
                        );
                        const pendingReq = state.studentRequests.find(
                          (r) =>
                            r.type === 'Condonation' &&
                            r.examId === exam.id &&
                            r.studentId === student.id &&
                            r.status === 'Pending'
                        );
                        if (shortageRecords.length === 0) return null;
                        if (pendingReq) {
                          return (
                            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
                              <p className="font-semibold">Condonation request pending review (submitted {pendingReq.submittedAt})</p>
                              <p className="mt-0.5 text-[11px] text-amber-800">
                                The Examination Branch will approve it against your shortage record(s); once approved, Accounts
                                will assign the Condonation Fee ({formatCurrency(exam.condonationFeeAmount)}). Your hall-ticket
                                eligibility unlocks after the fee is verified.
                              </p>
                            </div>
                          );
                        }
                        return (
                          <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3">
                            <p className="text-xs font-semibold text-amber-900">Attendance Condonation Request (PRD §3.1.7)</p>
                            <p className="text-[11px] text-amber-800">
                              Shortage subjects:{' '}
                              <strong>
                                {shortageRecords
                                  .map((e) => state.subjects.find((s) => s.id === e.subjectId)?.code ?? e.subjectId)
                                  .join(', ')}
                              </strong>
                              . One request covers all flagged subjects for this examination.
                            </p>
                            <textarea
                              rows={2}
                              value={condReasonByExam[exam.id] ?? ''}
                              onChange={(ev) => setCondReasonByExam((p) => ({ ...p, [exam.id]: ev.target.value }))}
                              placeholder="State the genuine reason for the attendance shortage (medical, duty, emergency)..."
                              className="w-full rounded-lg border border-amber-300 px-3 py-2 text-xs bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleCondonationRequest(exam)}
                              className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-600"
                            >
                              Submit Condonation Request
                            </button>
                          </div>
                        );
                      })()}

                    {publishedSlots.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-slate-700 mb-2">Published Examination Schedule & Seat Details</p>
                        <TableWrap>
                          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                            <tr>
                              <th className="px-3 py-2">Subject</th>
                              <th className="px-3 py-2">Date</th>
                              <th className="px-3 py-2">Shift</th>
                              <th className="px-3 py-2">Room / Building & Seat</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {publishedSlots
                              .filter((s) => !reg || reg.subjectIds.includes(s.subjectId))
                              .map((slot) => {
                                const sub = state.subjects.find((s) => s.id === slot.subjectId);
                                const seat = state.seatingAllocations.find(
                                  (a) => a.examId === exam.id && a.slotId === slot.id && a.studentId === student.id && a.approved
                                );
                                const room = seat ? state.examRooms.find((r) => r.id === seat.roomId) : undefined;
                                return (
                                  <tr key={slot.id}>
                                    <td className="px-3 py-2 font-medium">{sub?.code} — {sub?.name}</td>
                                    <td className="px-3 py-2">{slot.date}</td>
                                    <td className="px-3 py-2">{slot.shift}</td>
                                    <td className="px-3 py-2 font-mono font-semibold">
                                      {room && seat ? `${room.roomNumber} (${room.building}) · Seat ${seat.seatNumber}` : 'Seating Pending Approval'}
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
              );
            })}
          </div>
        </div>
      )}

      {/* RESULTS & MARKS MEMOS */}
      {tab === 'results' && (
        <div className="space-y-6">
          <SectionHeader
            title="Results & Marks Memos"
            description="Only officially published results for your permanent student ID are visible."
          />
          <StudentSgpaMemosPanel />
          {(() => {
            const publishedExamIds = Array.from(
              new Set(
                state.marksRecords
                  .filter((m) => m.studentId === student.id && m.status === 'Published')
                  .map((m) => m.examId)
              )
            );
            const myRevals = (state.revaluationRequests ?? []).filter((r) => r.studentId === student.id);
            const windowDays = state.settings.revaluationWindowDays ?? 7;
            return (
              <div className="space-y-4">
                {myRevals.length > 0 && (
                  <Card title="My Revaluation / Recount Requests" topAccent="cyan">
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2">Exam</th>
                          <th className="px-4 py-2">Subject</th>
                          <th className="px-4 py-2 text-center">Type</th>
                          <th className="px-4 py-2 text-center">Original</th>
                          <th className="px-4 py-2 text-center">Revised</th>
                          <th className="px-4 py-2 text-center">Fee</th>
                          <th className="px-4 py-2 text-center">Status</th>
                          <th className="px-4 py-2">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {myRevals.map((r) => {
                          const sub = state.subjects.find((s) => s.id === r.subjectId);
                          const exam = state.examinations.find((e) => e.id === r.examId);
                          const feeRec = state.studentFeeRecords.find((f) => f.id === r.feeRecordId);
                          const tone =
                            r.status === 'Completed' ? 'green' : r.status === 'Rejected' ? 'red' : r.status === 'Approved' ? 'blue' : 'amber';
                          return (
                            <tr key={r.id}>
                              <td className="px-4 py-2">{exam?.name ?? '-'}</td>
                              <td className="px-4 py-2 font-medium">{sub ? `${sub.code} — ${sub.name}` : '-'}</td>
                              <td className="px-4 py-2 text-center">{r.type === 'RECOUNT' ? 'Recount' : 'Revaluation'}</td>
                              <td className="px-4 py-2 text-center">{r.originalMarks}</td>
                              <td className="px-4 py-2 text-center">{r.revisedMarks ?? '—'}{r.revisedGrade ? ` (${r.revisedGrade})` : ''}</td>
                              <td className="px-4 py-2 text-center">
                                {r.feePaid ? <Badge tone="green">Paid</Badge> : feeRec ? <Badge tone="amber">₹{r.feeAmount} due</Badge> : `₹${r.feeAmount}`}
                              </td>
                              <td className="px-4 py-2 text-center"><Badge tone={tone}>{r.status}</Badge></td>
                              <td className="px-4 py-2 text-slate-500">{r.reviewRemarks ?? r.reason ?? '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                    <p className="px-4 py-2 text-[11px] text-slate-500">
                      Unpaid fees appear under the Fees tab — pay them via the Razorpay checkout to forward your request to the Exam Cell.
                    </p>
                  </Card>
                )}
                {publishedExamIds.length === 0 ? (
                  <EmptyState
                    title="No officially released results yet"
                    description="Draft, submitted, and unapproved marks remain hidden until Examination Branch publishes official results."
                  />
                ) : (
                  publishedExamIds.map((eid) => {
                    const exam = state.examinations.find((e) => e.id === eid);
                    if (!exam) return null;
                    const rows = state.marksRecords.filter(
                      (m) => m.examId === eid && m.studentId === student.id && m.status === 'Published'
                    );
                    const memoVer = Math.max(1, ...rows.map((r) => r.memoVersion ?? 1));
                    return (
                      <Card
                        key={eid}
                        title={exam.name}
                        topAccent="green"
                        subtitle={`Released · ${rows.length} subjects · Marks Memo v${memoVer}`}
                        action={
                          <button
                            type="button"
                            onClick={() => setMemoExam(exam)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                          >
                            <FileText className="h-3.5 w-3.5" /> View Marks Memo
                          </button>
                        }
                      >
                        <TableWrap>
                          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                            <tr>
                              <th className="px-4 py-2">Subject</th>
                              <th className="px-4 py-2 text-right">Marks</th>
                              <th className="px-4 py-2 text-center">Grade</th>
                              <th className="px-4 py-2 text-center">Status</th>
                              <th className="px-4 py-2 text-center">Revaluation</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {rows.map((m) => {
                              const sub = state.subjects.find((s) => s.id === m.subjectId);
                              const pass = m.grade !== 'F';
                              const revalReq = myRevals.find((r) => r.subjectId === m.subjectId && r.type === 'REVALUATION');
                              const recountReq = myRevals.find((r) => r.subjectId === m.subjectId && r.type === 'RECOUNT');
                              const reqBtn = (type: RevaluationType, existing?: (typeof myRevals)[number]) =>
                                existing ? (
                                  <Badge tone={existing.status === 'Completed' ? 'green' : existing.status === 'Rejected' ? 'red' : 'blue'}>
                                    {existing.status}
                                  </Badge>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRevalTarget({
                                        examId: eid,
                                        subjectId: m.subjectId,
                                        type,
                                        label: `${sub?.code ?? ''} — ${sub?.name ?? ''}`,
                                      });
                                      setRevalReason('');
                                    }}
                                    className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                                  >
                                    Request
                                  </button>
                                );
                              return (
                                <tr key={m.id}>
                                  <td className="px-4 py-2 font-medium">{sub?.code} — {sub?.name}</td>
                                  <td className="px-4 py-2 text-right">{m.marksObtained} / {m.maxMarks}</td>
                                  <td className="px-4 py-2 text-center font-semibold">{m.grade}</td>
                                  <td className="px-4 py-2 text-center"><Badge tone={pass ? 'green' : 'red'}>{pass ? 'Pass' : 'Fail'}</Badge></td>
                                  <td className="px-4 py-2 text-center">
                                    <div className="flex items-center justify-center gap-1.5">
                                      <span className="text-[10px] text-slate-400">Reval:</span>
                                      {reqBtn('REVALUATION', revalReq)}
                                      <span className="text-[10px] text-slate-400">Recount:</span>
                                      {reqBtn('RECOUNT', recountReq)}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </TableWrap>
                      </Card>
                    );
                  })
                )}
                <p className="text-[11px] text-slate-500">
                  Revaluation / recount window: {windowDays} day(s) after result publication. A ₹{state.settings.revaluationFeeAmount ?? 1500} fee is raised per request and payable online.
                </p>
              </div>
            );
          })()}
        </div>
      )}

      {/* FEES & PAYMENTS */}
      {tab === 'fees' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Assigned" label="Total Fees Assigned" value={formatCurrency(myFees.reduce((a, f) => a + f.assignedAmount, 0))} accent="blue" icon={<CreditCard className="h-5 w-5" />} />
            <StatCard tag="Paid" label="Verified Payments" value={formatCurrency(myFees.reduce((a, f) => a + f.paidAmount, 0))} subtext={`${myReceipts.length} official receipts`} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            <StatCard tag="Due" label="Outstanding Balance" value={formatCurrency(totalDue)} subtext={totalDue > 0 ? 'Pay online below' : 'No dues pending'} accent={totalDue > 0 ? 'amber' : 'cyan'} icon={<FileText className="h-5 w-5" />} />
          </div>
          <SectionHeader
            title="Fees & Online Payments"
            description="Accounts owns fee records and backend verification. Receipts are generated only after verified success."
          />

          <Card title="My Assigned Fee Dues" topAccent="amber">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Fee Name</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Assigned</th>
                  <th className="px-4 py-2.5 text-right">Outstanding</th>
                  <th className="px-4 py-2.5">Due Date</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {myFees.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{f.feeName}</td>
                    <td className="px-4 py-2.5">{f.category}</td>
                    <td className="px-4 py-2.5 text-right">{formatCurrency(f.assignedAmount)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(f.outstandingAmount)}</td>
                    <td className="px-4 py-2.5">{f.dueDate}</td>
                    <td className="px-4 py-2.5"><Badge>{f.status}</Badge></td>
                    <td className="px-4 py-2.5 text-right">
                      {f.outstandingAmount > 0 ? (
                        <button
                          type="button"
                          onClick={() => openRzpCheckout(f.id)}
                          className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                        >
                          Pay Now
                        </button>
                      ) : (
                        <span className="text-emerald-700 font-medium">Cleared</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>

          <Card title="Verified Payment Receipts" topAccent="green">
            {myReceipts.length === 0 ? (
              <EmptyState title="No receipts yet" description="Receipts appear once your online payment is verified by Accounts." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Receipt No</th>
                    <th className="px-4 py-2.5">Fee Description</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5">Issued Date</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {myReceipts.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">{r.receiptNumber}</td>
                      <td className="px-4 py-2.5">{r.feeName}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(r.amount)}</td>
                      <td className="px-4 py-2.5">{r.issuedAt}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setReceiptModal(r)}
                          className="rounded-lg border border-blue-200 bg-blue-50/50 px-2.5 py-1 text-xs font-semibold text-[#0052CC] hover:bg-blue-100"
                        >
                          View Receipt
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>
        </div>
      )}

      {/* ASSIGNMENTS & INTERNAL ASSESSMENT MARKS */}
      {tab === 'assignments' && (() => {
        const myRecs = (state.assignmentRecipients ?? []).filter((r) => {
          if (r.studentId !== student.id) return false;
          const a = (state.assignments ?? []).find((x) => x.id === r.assignmentId);
          return a && (a.status === 'Published' || a.status === 'Closed');
        });
        const myIaResults = (state.internalAssessmentResults ?? []).filter((r) => r.studentId === student.id);

        const handleUploadAssignmentFile = (asgnId: string, file: File | undefined) => {
          if (!file) return;
          const asgn = (state.assignments ?? []).find((a) => a.id === asgnId);
          const rec = (state.assignmentRecipients ?? []).find((r) => r.assignmentId === asgnId && r.studentId === student.id);
          if (!asgn || !rec || asgn.status !== 'Published') {
            setToast('Assignment is not open for submission.');
            return;
          }
          const check = validateAssignmentFile(file.name, file.size, asgn.maxFileSizeMb, asgn.allowedFileTypes);
          if (!check.valid) {
            setToast(check.message ?? 'Invalid file format or size.');
            return;
          }
          const win = checkAssignmentSubmissionWindow(asgn.dueDate, rec.individualDeadline, renderNow || Date.now());
          if (!win.allowed) {
            setToast(`Submission deadline (${win.effectiveDeadline}) has passed.`);
            return;
          }
          const prevSubs = (state.assignmentSubmissions ?? []).filter((s) => s.assignmentId === asgnId && s.studentId === student.id);
          if (prevSubs.length > 0 && !asgn.allowResubmission) {
            setToast('Resubmission is disabled for this assignment.');
            return;
          }
          const nextVer = prevSubs.reduce((m, s) => Math.max(m, s.versionNumber), 0) + 1;
          const status = win.isLate ? ('Late Submitted' as const) : ('Submitted' as const);
          const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
          const sizeKb = Math.max(1, Math.round(file.size / 1024));
          updateState((prev) => ({
            ...prev,
            assignmentSubmissions: [
              {
                id: uid('asub'),
                assignmentId: asgnId,
                studentId: student.id,
                versionNumber: nextVer,
                fileName: file.name,
                fileType: check.ext,
                fileSizeKb: sizeKb,
                storageKey: `assignment-submissions/${student.id}/v${nextVer}_${file.name}`,
                submittedAt: ts,
                submissionStatus: status,
                isLate: win.isLate,
                isLatestVersion: true,
                history: [{ versionNumber: nextVer, action: nextVer > 1 ? 'RESUBMITTED' : 'SUBMITTED', details: file.name, recordedAt: ts }],
              },
              ...(prev.assignmentSubmissions ?? []).map((s) =>
                s.assignmentId === asgnId && s.studentId === student.id ? { ...s, isLatestVersion: false } : s
              ),
            ],
            assignmentRecipients: (prev.assignmentRecipients ?? []).map((r) =>
              r.id === rec.id ? { ...r, submissionStatus: status } : r
            ),
          }));
          setToast(`Uploaded ${file.name} (v${nextVer}, ${status}).`);
        };

        return (
          <div className="space-y-6">
            <SectionHeader
              title="Individual Assignments & Internal Assessment Marks"
              description={`Supported uploads: ${ASSIGNMENT_ALLOWED_FORMATS.slice(0, 10).join(', ').toUpperCase()}, images. Resubmit anytime before deadline; view marks after Faculty publication.`}
            />

            <div className="space-y-4">
              {myRecs.length === 0 ? (
                <EmptyState title="No assignments assigned yet" description="Published assignments from your subject faculty appear here." />
              ) : (
                myRecs.map((rec) => {
                  const asgn = (state.assignments ?? []).find((a) => a.id === rec.assignmentId)!;
                  const sub = state.subjects.find((s) => s.id === asgn.subjectId);
                  const fac = state.faculty.find((f) => f.id === asgn.facultyId);
                  const comp = (state.internalAssessmentComponents ?? []).find((c) => c.id === asgn.internalAssessmentComponentId);
                  const mySubs = (state.assignmentSubmissions ?? [])
                    .filter((s) => s.assignmentId === asgn.id && s.studentId === student.id)
                    .sort((a, b) => b.versionNumber - a.versionNumber);
                  const latest = mySubs[0];
                  const ev = (state.assignmentEvaluations ?? []).find(
                    (e) => e.assignmentId === asgn.id && e.studentId === student.id && e.evaluationStatus === 'Published'
                  );
                  const win = checkAssignmentSubmissionWindow(asgn.dueDate, rec.individualDeadline, renderNow || 0);
                  const isMissing = !latest && !win.allowed;
                  const statusLabel = ev ? 'Evaluated' : isMissing ? 'Missing' : rec.submissionStatus;
                  return (
                    <Card
                      key={rec.id}
                      title={`${asgn.title} (${sub?.code ?? ''})`}
                      subtitle={`Faculty: ${fac?.name ?? '-'} · Max Marks: ${asgn.maxMarks} · Component: ${comp?.name ?? 'Internal'} · Assigned: ${asgn.assignedDate} · Deadline: ${win.effectiveDeadline}${rec.individualDeadline ? ' (Extended)' : ''}`}
                      topAccent="blue"
                      action={<Badge tone={statusLabel === 'Evaluated' ? 'green' : statusLabel === 'Missing' ? 'red' : statusLabel === 'Late Submitted' ? 'amber' : 'blue'}>{statusLabel}</Badge>}
                    >
                      <div className="space-y-3 text-xs">
                        <p className="text-slate-600">{asgn.description}</p>
                        {asgn.attachmentFileName && (
                          <p className="text-slate-700">
                            Reference Material: <span className="font-mono font-semibold text-[#0052CC]">{asgn.attachmentFileName}</span>
                          </p>
                        )}
                        {ev && (
                          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                            <p className="font-bold">Published Score: {ev.marksAwarded} / {ev.maxMarks}</p>
                            {ev.feedback && <p className="mt-0.5 text-emerald-800">Faculty Feedback: {ev.feedback}</p>}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="text-slate-600">
                            {latest ? (
                              <span>Latest Upload: <strong className="font-mono">{latest.fileName}</strong> (v{latest.versionNumber}, {latest.submittedAt})</span>
                            ) : (
                              <span>No submission uploaded yet.</span>
                            )}
                          </div>
                          {asgn.status === 'Published' && win.allowed && (asgn.allowResubmission || !latest) && !ev && (
                            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0061F2] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0052CC]">
                              <Upload className="h-3.5 w-3.5" />
                              {latest ? `Resubmit (v${latest.versionNumber + 1})` : 'Upload & Submit'}
                              <input
                                type="file"
                                accept={asgn.allowedFileTypes.map((ext) => `.${ext}`).join(',')}
                                onChange={(e) => handleUploadAssignmentFile(asgn.id, e.target.files?.[0])}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })
              )}
            </div>

            <Card title="Synced Subject Internal Assessment Marks (Examination Module)" topAccent="cyan">
              {myIaResults.length === 0 ? (
                <EmptyState title="No internal marks recorded yet" description="Once Faculty publishes assignment evaluations or Exam adds test marks, totals calculate here." />
              ) : (
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Subject</th>
                      <th className="px-4 py-2.5">Component Breakdown</th>
                      <th className="px-4 py-2.5 text-right">Official Internal Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {myIaResults.map((res) => {
                      const sub = state.subjects.find((s) => s.id === res.subjectId);
                      return (
                        <tr key={res.id}>
                          <td className="px-4 py-2.5 font-medium">{sub?.code} — {sub?.name}</td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {res.breakdown.map((b) => `${b.name}: ${b.marksAwarded}/${b.maxMarks}`).join(' · ')}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-[#0052CC]">{res.totalMarks} / {res.maxMarks}</td>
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

      {/* DOCUMENT SUBMISSIONS */}
      {tab === 'documents' && (
        <div className="space-y-6">
          <SectionHeader title="Document Submissions" description="Upload academic or departmental documents requested by Faculty or Admin." />
          <div className="space-y-4">
            {myDocRequests.length === 0 ? (
              <EmptyState title="No document requests yet" description="Academic or compliance document requests for your batch will appear here." />
            ) : (
              myDocRequests.map((req) => {
                const sub = state.documentSubmissions.find((s) => s.requestId === req.id && s.studentId === student.id);
                return (
                  <Card
                    key={req.id}
                    title={req.title}
                    topAccent="coral"
                    subtitle={`${req.category} · Due: ${req.deadline} · Formats: ${req.allowedFormats} (Max ${req.maxSizeMb} MB)`}
                    action={<Badge>{sub ? sub.status : 'Pending'}</Badge>}
                  >
                    <p className="text-xs text-slate-600 mb-3">{req.description}</p>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      {sub ? (
                        <div className="text-xs text-slate-600">
                          Uploaded: <strong className="font-mono">{sub.fileName}</strong> ({sub.submittedAt})
                          {sub.remarks && <p className="text-rose-600 mt-0.5">Remarks: {sub.remarks}</p>}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500">No file submitted yet.</span>
                      )}
                      {(!sub || (sub.status === 'Rejected' && sub.allowResubmit)) && (
                        <button
                          type="button"
                          onClick={() => {
                            setUploadReqId(req.id);
                            setUploadFileName('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                        >
                          <Upload className="h-3.5 w-3.5" /> {sub ? 'Resubmit File' : 'Upload Document'}
                        </button>
                      )}
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* CERTIFICATES */}
      {tab === 'certificates' && (
        <div className="space-y-6">
          <SectionHeader title="Institutional Certificates" description="Published certificates linked to your permanent Student ID." />
          {myCerts.length === 0 ? (
            <EmptyState title="No certificates issued yet" description="Certificates issued or uploaded by Admin appear here for download." />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {myCerts.map((c) => (
                <Card
                  key={c.id}
                  title={c.title}
                  topAccent="cyan"
                  subtitle={`Cert No: ${c.certificateNo} · Issued: ${c.issuedAt}`}
                  action={<Badge tone="green">{c.type}</Badge>}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-500">{c.fileName}</span>
                    <button
                      type="button"
                      onClick={() => setCertPreview(c.id)}
                      className="rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]"
                    >
                      View & Print
                    </button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CIRCULARS & NOTIFICATIONS */}
      {tab === 'circulars' && (
        <div className="space-y-6">
          <SectionHeader title="Circulars & Notifications" description="Official examination, fee, attendance, and academic alerts." />
          <div className="space-y-3">
            {myNotifs.length === 0 ? (
              <EmptyState title="No notifications yet" description="New academic, fee, and examination circulars will appear here." />
            ) : (
              myNotifs.map((n) => {
                const unread = !n.readBy.includes(currentUser?.id ?? '');
                return (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-4 bg-white shadow-xs ${unread ? 'border-l-4 border-l-[#0061F2] border-blue-200 bg-blue-50/20' : 'border-slate-200'}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                        <Badge tone="blue">{n.type}</Badge>
                        {unread && <Badge tone="amber">Unread</Badge>}
                      </div>
                      <span className="text-xs text-slate-400">{n.createdAt} · {n.createdBy}</span>
                    </div>
                    <p className="mt-2 text-xs text-slate-600">{n.message}</p>
                    {unread && (
                      <button
                        type="button"
                        onClick={() => markNotificationRead(n.id)}
                        className="mt-2 text-xs font-semibold text-[#0061F2] hover:underline"
                      >
                        Mark as read
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ACADEMIC HISTORY */}
      {tab === 'history' && (
        <div className="space-y-6">
          <SectionHeader title="Academic History" description="Preserved semester enrolments and historical examination records (regular + supplementary)." />
          <Card title="Enrolment & Examination Timeline" topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Academic Year</th>
                  <th className="px-4 py-2.5">Semester</th>
                  <th className="px-4 py-2.5">Program / Branch</th>
                  <th className="px-4 py-2.5">Enrolment Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {historyTimeline.map((row) => (
                  <tr key={`${row.key}-${row.status}`}>
                    <td className="px-4 py-2.5">{row.year}</td>
                    <td className="px-4 py-2.5">{row.sem}</td>
                    <td className="px-4 py-2.5">{row.program}</td>
                    <td className="px-4 py-2.5"><Badge tone={row.tone}>{row.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>

          <SectionHeader title="Published Examination Record" description="Subject-wise official results preserved from every released examination, including supplementary attempts." />
          {historyExams.length === 0 ? (
            <EmptyState
              title="No published examination records yet"
              description="Once the Examination Cell publishes results (regular or supplementary), your permanent historical record appears here."
            />
          ) : (
            historyExams.map((e) => {
              const rows = state.marksRecords.filter(
                (m) => m.examId === e.id && m.studentId === student.id && m.status === 'Published'
              );
              const total = rows.reduce((a, b) => a + b.marksObtained, 0);
              const max = rows.reduce((a, b) => a + b.maxMarks, 0);
              const allPass = rows.every((m) => m.grade !== 'F' && m.grade !== 'AB' && m.grade !== 'WH');
              return (
                <Card
                  key={e.id}
                  title={`${e.name} (${e.type})`}
                  subtitle={`${state.semesters.find((s) => s.id === e.semesterId)?.label ?? '-'} · Official Marks Memo available in the Results tab`}
                  topAccent="cyan"
                  action={<Badge tone={allPass ? 'green' : 'red'}>{allPass ? 'Pass' : 'Not Cleared'}</Badge>}
                >
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Code</th>
                        <th className="px-4 py-2.5">Subject</th>
                        <th className="px-4 py-2.5 text-right">Marks</th>
                        <th className="px-4 py-2.5 text-right">Max</th>
                        <th className="px-4 py-2.5">Grade</th>
                        <th className="px-4 py-2.5">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {rows.map((m) => {
                        const sub = state.subjects.find((s) => s.id === m.subjectId);
                        const failed = m.grade === 'F' || m.grade === 'AB' || m.grade === 'WH';
                        return (
                          <tr key={m.id}>
                            <td className="px-4 py-2.5 font-mono font-semibold">{sub?.code ?? '-'}</td>
                            <td className="px-4 py-2.5">{sub?.name ?? '-'}</td>
                            <td className="px-4 py-2.5 text-right font-semibold">{m.marksObtained}</td>
                            <td className="px-4 py-2.5 text-right">{m.maxMarks}</td>
                            <td className="px-4 py-2.5 font-semibold">{m.grade}</td>
                            <td className="px-4 py-2.5"><Badge tone={failed ? 'red' : 'green'}>{failed ? 'Fail' : 'Pass'}</Badge></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TableWrap>
                  <p className="mt-3 text-xs text-slate-600">Grand Total: <strong>{total}/{max}</strong></p>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* DOCUMENT UPLOAD MODAL */}
      <Modal open={!!uploadReqId} onClose={() => setUploadReqId(null)} title="Upload Student Document">
        <form onSubmit={handleDocumentSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Choose File</label>
            <input
              type="file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setUploadFileName(file.name);
                  setUploadFileSize(Math.max(1, Math.round(file.size / 1024)));
                }
              }}
              className="w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#0052CC]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Or Enter File Name (Demo)</label>
            <input
              value={uploadFileName}
              onChange={(e) => setUploadFileName(e.target.value)}
              placeholder="e.g. aarav_dbms_report.pdf"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUploadReqId(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
              Submit Upload
            </button>
          </div>
        </form>
      </Modal>

      {/* RAZORPAY CHECKOUT — DUMMY UPI QR SCANNER */}
      <Modal open={!!rzpOrder} onClose={closeRzpCheckout} title="Razorpay Secure Checkout" maxWidth="max-w-lg">
        {rzpOrder && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between rounded-xl bg-gradient-to-r from-[#0A2540] to-[#0B5FFF] p-4 text-white">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-widest text-white/70">Razorpay Secure Checkout</p>
                <p className="truncate text-sm font-semibold">{rzpOrder.feeName}</p>
                <p className="truncate font-mono text-[10px] text-white/70">{rzpOrder.orderId}</p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-bold">{formatCurrency(rzpOrder.amount)}</p>
                <p className="text-[10px] text-white/70">Ashoka University · {rzpOrder.mode === 'dummy' ? 'Test Mode' : 'Live'}</p>
              </div>
            </div>

            {(rzpStage === 'qr' || rzpStage === 'scanning') && (
              <div className="space-y-3">
                <div className="relative mx-auto w-fit">
                  <svg viewBox={`0 0 21 21`} className="h-44 w-44 rounded-lg border border-slate-200 bg-white">
                    {(() => {
                      const cells = pseudoQrCells(rzpOrder.orderId, 21);
                      return (
                        <>
                          {cells.flatMap((row, y) =>
                            row.map((on, x) => (on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#0f172a" /> : null))
                          )}
                        </>
                      );
                    })()}
                  </svg>
                  {rzpStage === 'scanning' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg bg-white/60 backdrop-blur-[1px]">
                      <div className="h-0.5 w-full animate-pulse bg-emerald-500" />
                      <p className="animate-pulse font-semibold text-emerald-700">Scanning QR with UPI app…</p>
                    </div>
                  )}
                </div>
                <p className="text-center text-[11px] text-slate-500">Scan with any UPI app (GPay / PhonePe / Paytm)</p>
                <p className="truncate rounded border border-slate-200 bg-slate-50 px-2 py-1 text-center font-mono text-[10px] text-slate-600">
                  {toUpiUri(rzpOrder.orderId, rzpOrder.amount)}
                </p>
                {rzpStage === 'qr' && (
                  <button
                    type="button"
                    onClick={startRzpScan}
                    className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    Open Dummy Scanner &amp; Scan QR
                  </button>
                )}
              </div>
            )}

            {rzpStage === 'confirm' && rzpPayment && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <p className="font-bold text-slate-900">DummyPay UPI</p>
                  <Badge>{rzpPayment.upiRef}</Badge>
                </div>
                <dl className="space-y-1.5">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">From</dt>
                    <dd className="font-mono">{student.rollNumber.toLowerCase()}@upi</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">To</dt>
                    <dd className="font-mono">ashokacms@hdfcbank (Ashoka University)</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Amount</dt>
                    <dd className="text-base font-bold text-slate-900">{formatCurrency(rzpOrder.amount)}</dd>
                  </div>
                </dl>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={closeRzpCheckout}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={confirmRzpPay}
                    className="rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700"
                  >
                    Pay {formatCurrency(rzpOrder.amount)}
                  </button>
                </div>
              </div>
            )}

            {rzpStage === 'processing' && (
              <div className="flex flex-col items-center gap-3 py-8">
                <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-[#0B5FFF]" />
                <p className="font-semibold text-slate-700">Processing payment… do not close this window.</p>
              </div>
            )}

            {rzpStage === 'success' && (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                <CheckCircle2 className="h-10 w-10 text-emerald-600" />
                <p className="text-base font-bold text-emerald-800">Payment Successful</p>
                <p className="text-slate-600">{formatCurrency(rzpOrder.amount)} paid via UPI (signature verified server-side)</p>
                {rzpReceiptNo && (
                  <p className="mt-1 font-mono font-semibold text-slate-900">Receipt: {rzpReceiptNo}</p>
                )}
                <button
                  type="button"
                  onClick={closeRzpCheckout}
                  className="mt-2 rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]"
                >
                  Done
                </button>
              </div>
            )}

            {rzpStage === 'failed' && (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
                <p className="text-base font-bold text-rose-800">Payment Not Completed</p>
                <p className="text-slate-600">{rzpError ?? 'The gateway could not confirm this payment. No amount was deducted.'}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={closeRzpCheckout}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRzpError(null);
                      setRzpStage('qr');
                    }}
                    className="rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white hover:bg-[#0052CC]"
                  >
                    Retry Scan
                  </button>
                </div>
              </div>
            )}

            <details className="rounded-lg border border-slate-200 p-3">
              <summary className="cursor-pointer font-semibold text-slate-600">Advanced: gateway outcome simulator</summary>
              <p className="mt-2 text-slate-500">
                Accounts verifies the gateway webhook server-side before marking dues paid or issuing a receipt.
              </p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    const msg = processPayment(rzpOrder.studentFeeRecordId, 'Successful');
                    closeRzpCheckout();
                    setToast(msg);
                  }}
                  className="rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700"
                >
                  Verify Successful
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const msg = processPayment(rzpOrder.studentFeeRecordId, 'Pending');
                    closeRzpCheckout();
                    setToast(msg);
                  }}
                  className="rounded-lg bg-amber-500 px-3 py-2 font-semibold text-white hover:bg-amber-600"
                >
                  Simulate Pending
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const msg = processPayment(rzpOrder.studentFeeRecordId, 'Failed');
                    closeRzpCheckout();
                    setToast(msg);
                  }}
                  className="rounded-lg bg-rose-600 px-3 py-2 font-semibold text-white hover:bg-rose-700"
                >
                  Simulate Failure
                </button>
              </div>
            </details>
          </div>
        )}
      </Modal>

      {/* PRINTABLE PREVIEWS */}
      <Modal open={!!ticketModal} onClose={() => setTicketModal(null)} title="Examination Hall Ticket" maxWidth="max-w-2xl">
        {ticketModal && <HallTicketView state={state} student={student} exam={ticketModal.exam} ticket={ticketModal.ticket} />}
      </Modal>

      <Modal open={!!memoExam} onClose={() => setMemoExam(null)} title="Official Marks Memo" maxWidth="max-w-2xl">
        {memoExam && <MarksMemoView state={state} student={student} exam={memoExam} />}
      </Modal>

      <Modal
        open={!!revalTarget}
        onClose={() => setRevalTarget(null)}
        title={revalTarget ? `${revalTarget.type === 'RECOUNT' ? 'Recount' : 'Revaluation'} Request — ${revalTarget.label}` : 'Revaluation Request'}
        maxWidth="max-w-md"
      >
        {revalTarget && (
          <form
            className="space-y-3 text-xs"
            onSubmit={(e) => {
              e.preventDefault();
              const res = requestRevaluation({
                examId: revalTarget.examId,
                subjectId: revalTarget.subjectId,
                type: revalTarget.type,
                reason: revalReason.trim() || undefined,
              });
              setToast(res.message);
              if (res.ok) {
                setRevalTarget(null);
                setRevalReason('');
              }
            }}
          >
            <p className="text-slate-500">
              A fee of ₹{state.settings.revaluationFeeAmount ?? 1500} will be raised under Fees — pay it online to forward this request to the Exam Cell. Window closes {state.settings.revaluationWindowDays ?? 7} day(s) after publication.
            </p>
            <label className="block">
              <span className="font-semibold text-slate-600">Reason (optional)</span>
              <textarea
                value={revalReason}
                onChange={(e) => setRevalReason(e.target.value)}
                rows={3}
                placeholder="e.g. Suspected totaling error on the answer sheet"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-[#0061F2]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setRevalTarget(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]">
                Submit Request
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!receiptModal} onClose={() => setReceiptModal(null)} title="Official Fee Receipt" maxWidth="max-w-xl">
        {receiptModal && <ReceiptView state={state} student={student} receipt={receiptModal} />}
      </Modal>

      <Modal open={!!certPreview} onClose={() => setCertPreview(null)} title="Institutional Certificate" maxWidth="max-w-xl">
        {(() => {
          const cert = myCerts.find((c) => c.id === certPreview);
          if (!cert) return null;
          return (
            <div className="space-y-4">
              <div className="flex justify-end no-print">
                <button type="button" onClick={() => window.print()} className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white">
                  Print Certificate
                </button>
              </div>
              <div className="rounded-xl border-2 border-slate-800 p-6 text-center space-y-3">
                <p className="text-base font-bold uppercase">{state.settings.institutionName}</p>
                <p className="text-sm font-semibold text-[#0052CC]">{cert.title}</p>
                <p className="text-xs text-slate-700 leading-relaxed">
                  This is to certify that <strong>{student.name}</strong> (Roll No: <strong className="font-mono">{student.rollNumber}</strong>,
                  Reg No: <strong className="font-mono">{student.registrationNumber}</strong>) is a bonafide student of {course?.name} ({branch?.name}), {semester?.label}.
                </p>
                <div className="flex justify-between pt-4 text-[11px] text-slate-500 border-t border-slate-200">
                  <span>Cert No: {cert.certificateNo}</span>
                  <span>Issued: {cert.issuedAt}</span>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
    </DashboardShell>
  );
}
