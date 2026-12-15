'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  FileCheck2,
  FileText,
  History,
  LayoutDashboard,
  RefreshCw,
  ShieldCheck,
  Ticket,
  Upload,
  User,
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
  DashboardSkeleton,
  TabPanelFallback,
  TableWrap,
  Toast,
  WelcomeBanner,
  Select,
} from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  AvailableElectivesResponseApi,
  BackendNotificationApi,
  CertificateApi,
  createCondonationRequestApi,
  createRazorpayOrderApi,
  dedupePortalLoad,
  DocumentRequestApi,
  DocumentSubmissionApi,
  fetchBackendNotificationsApi,
  getAvailableElectivesApi,
  getMyAssignmentsApi,
  getMyAttendanceApi,
  getMyClassTimetableApi,
  getMyEligibilityRecordsApi,
  getMyExamRegistrationsApi,
  getMyExamSlotsAndSeatingApi,
  getMyFeesApi,
  getMyHallTicketsApi,
  getMyInternalAssessmentApi,
  getMyMarksMemosApi,
  getMyReceiptsApi,
  getMyResultsApi,
  getMySem8StatusApi,
  getMyStudentProfileApi,
  getMySupplementaryExamsApi,
  getMySyllabusApi,
  getStudentArchiveApi,
  getStudentExamScheduleApi,
  listBackendExaminationsApi,
  listCircularsApi,
  listDocumentRequestsApi,
  listDocumentSubmissionsApi,
  listMyCertificatesApi,
  listMyRevaluationsApi,
  listMyStudentRequestsApi,
  markBackendNotificationReadApi,
  PaymentOrderApi,
  PaymentTransactionApi,
  PlannedExaminationApi,
  PublishedScheduleCardApi,
  ReceiptApi,
  registerForExaminationApi,
  requestRevaluationApi,
  scanRazorpaySandboxQrApi,
  StudentAssignmentItemApi,
  StudentAttendanceSummaryApi,
  StudentClassTimetableResponseApi,
  StudentExaminationItemApi,
  StudentFeeDueApi,
  StudentMeApi,
  StudentSem8OverviewApi,
  StudentSubjectSyllabusApi,
  submitDocumentApi,
  submitElectiveChangeRequestApi,
  submitElectiveSelectionApi,
  submitMyAssignmentApi,
  submitSem8InternshipApi,
  submitSem8InternshipDocumentApi,
  submitSem8ProjectApi,
  submitSem8ProjectDeliverableApi,
  updateMyStudentProfileApi,
  verifyRazorpayPaymentApi,
  openProtectedFile,
} from '@/lib/apiClient';
import {
  ASSIGNMENT_ALLOWED_FORMATS,
  fileToBase64,
  formatPaiseInr,
  isEligibilityPassingStatus,
  pseudoQrCells,
  toUpiUri,
  validateAssignmentFile,
} from '@/lib/cmsUtils';
import { NotificationItem, RevaluationType } from '@/types/cms';

const PublishedScheduleAndCalendarPanel = dynamic(
  () => import('@/components/calendar/PublishedScheduleAndCalendarPanel').then((m) => m.PublishedScheduleAndCalendarPanel),
  { loading: () => <TabPanelFallback /> },
);
const CertificatePreviewCard = dynamic(
  () => import('@/components/certificates/CertificatePreviewCard').then((m) => m.CertificatePreviewCard),
  { loading: () => <TabPanelFallback /> },
);
const StudentExamGateAndSeatingPanel = dynamic(
  () => import('@/components/exam/StudentExamLifecyclePanel').then((m) => m.StudentExamGateAndSeatingPanel),
  { loading: () => <TabPanelFallback /> },
);
const StudentSgpaMemosPanel = dynamic(
  () => import('@/components/exam/StudentExamLifecyclePanel').then((m) => m.StudentSgpaMemosPanel),
  { loading: () => <TabPanelFallback /> },
);
const StudentLabRecords = dynamic(
  () => import('@/components/faculty/StudentLabRecords').then((m) => m.StudentLabRecords),
  { loading: () => <TabPanelFallback /> },
);
const StudentPhotocopyRequests = dynamic(
  () => import('@/components/faculty/StudentPhotocopyRequests').then((m) => m.StudentPhotocopyRequests),
  { loading: () => <TabPanelFallback /> },
);
const StudentGraceMarks = dynamic(
  () => import('@/components/faculty/StudentGraceMarks').then((m) => m.StudentGraceMarks),
  { loading: () => <TabPanelFallback /> },
);

declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string;
      amount: number;
      currency: string;
      name: string;
      description: string;
      order_id: string;
      prefill?: { name?: string; email?: string; contact?: string };
      handler: (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => void;
      modal?: { ondismiss?: () => void };
    }) => { open: () => void };
  }
}

export default function StudentDashboardPage() {
  const { currentUser, apiToken } = useCms();

  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [examRefreshKey, setExamRefreshKey] = useState(0);

  // Authoritative backend data states
  const [profile, setProfile] = useState<StudentMeApi | null>(null);
  const [attendance, setAttendance] = useState<StudentAttendanceSummaryApi | null>(null);
  const [timetable, setTimetable] = useState<StudentClassTimetableResponseApi | null>(null);
  const [syllabus, setSyllabus] = useState<StudentSubjectSyllabusApi[]>([]);
  const [electives, setElectives] = useState<AvailableElectivesResponseApi | null>(null);
  const [sem8, setSem8] = useState<StudentSem8OverviewApi | null>(null);
  const [assignments, setAssignments] = useState<StudentAssignmentItemApi[]>([]);
  const [iaData, setIaData] = useState<Awaited<ReturnType<typeof getMyInternalAssessmentApi>> | null>(null);
  const [exams, setExams] = useState<PlannedExaminationApi[]>([]);
  const [scheduleCards, setScheduleCards] = useState<PublishedScheduleCardApi[]>([]);
  const [registrations, setRegistrations] = useState<Awaited<ReturnType<typeof getMyExamRegistrationsApi>>>([]);
  const [eligibility, setEligibility] = useState<Awaited<ReturnType<typeof getMyEligibilityRecordsApi>>>([]);
  const [hallTickets, setHallTickets] = useState<Awaited<ReturnType<typeof getMyHallTicketsApi>>>([]);
  const [seatingSlots, setSeatingSlots] = useState<Awaited<ReturnType<typeof getMyExamSlotsAndSeatingApi>>>([]);
  const [supplExams, setSupplExams] = useState<Awaited<ReturnType<typeof getMySupplementaryExamsApi>>>([]);
  const [studentRequests, setStudentRequests] = useState<Awaited<ReturnType<typeof listMyStudentRequestsApi>>>([]);
  const [dues, setDues] = useState<StudentFeeDueApi[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransactionApi[]>([]);
  const [receipts, setReceipts] = useState<ReceiptApi[]>([]);
  const [feeOrders, setFeeOrders] = useState<PaymentOrderApi[]>([]);
  const [results, setResults] = useState<Awaited<ReturnType<typeof getMyResultsApi>>>([]);
  const [memos, setMemos] = useState<Awaited<ReturnType<typeof getMyMarksMemosApi>>>([]);
  const [revaluations, setRevaluations] = useState<Awaited<ReturnType<typeof listMyRevaluationsApi>>>([]);
  const [docRequests, setDocRequests] = useState<DocumentRequestApi[]>([]);
  const [docSubmissions, setDocSubmissions] = useState<DocumentSubmissionApi[]>([]);
  const [certificates, setCertificates] = useState<CertificateApi[]>([]);
  const [circulars, setCirculars] = useState<Awaited<ReturnType<typeof listCircularsApi>>>([]);
  const [beNotifications, setBeNotifications] = useState<BackendNotificationApi[]>([]);
  const [archiveData, setArchiveData] = useState<Awaited<ReturnType<typeof getStudentArchiveApi>> | null>(null);

  // Profile editing state
  const [mobile, setMobile] = useState('');
  const [personalEmail, setPersonalEmail] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactRelation, setEmergencyContactRelation] = useState('');
  const [emergencyContactNumber, setEmergencyContactNumber] = useState('');
  const [address, setAddress] = useState('');
  const [aadhaarInput, setAadhaarInput] = useState('');

  // Electives & Sem 8 forms
  const [selectedOptByGroup, setSelectedOptByGroup] = useState<Record<string, string[]>>({});
  const [reqNewElective, setReqNewElective] = useState('');
  const [reqReason, setReqReason] = useState('');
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

  // Exam & Condonation UI state
  const [selectedExamSubjects, setSelectedExamSubjects] = useState<Record<string, string[]>>({});
  const [condReasonByExam, setCondReasonByExam] = useState<Record<string, string>>({});

  // Document real File upload modal state
  const [uploadReqId, setUploadReqId] = useState<string | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  // Revaluation modal state
  const [revalTarget, setRevalTarget] = useState<{ examId: string; subjectId: string; type: RevaluationType; label: string } | null>(null);
  const [revalReason, setRevalReason] = useState('');

  // Razorpay backend checkout modal state
  const [rzpOrder, setRzpOrder] = useState<{
    orderId: string;
    studentFeeRecordId: string;
    amountPaise: number;
    currency: string;
    mode: string;
    keyId: string;
    gatewayTxId: string;
    feeName: string;
  } | null>(null);
  const [rzpStage, setRzpStage] = useState<'qr' | 'scanning' | 'confirm' | 'processing' | 'success' | 'failed'>('qr');
  const [rzpPayment, setRzpPayment] = useState<{
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    upiRef: string;
  } | null>(null);
  const [rzpReceiptNo, setRzpReceiptNo] = useState<string | null>(null);
  const [rzpError, setRzpError] = useState<string | null>(null);
  const rzpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (rzpTimerRef.current) clearTimeout(rzpTimerRef.current); }, []);

  // Preview modals
  const [receiptModal, setReceiptModal] = useState<ReceiptApi | null>(null);
  const [certModal, setCertModal] = useState<CertificateApi | null>(null);
  const [ticketModal, setTicketModal] = useState<Awaited<ReturnType<typeof getMyHallTicketsApi>>[number] | null>(null);

  const lastStudentTokenRef = useRef<string | null>(null);
  const lastStudentSecondaryTokenRef = useRef<string | null>(null);

  const loadStudentCore = useCallback(async () => {
    if (!apiToken) {
      setLoading(false);
      return;
    }
    return dedupePortalLoad(`student-core:${apiToken}`, async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const me = await getMyStudentProfileApi();
      setProfile(me);
      setMobile(me.mobile ?? '');
      setPersonalEmail(me.personalEmail ?? '');
      setEmergencyContactName(me.emergencyContactName ?? '');
      setEmergencyContactRelation(me.emergencyContactRelation ?? '');
      setEmergencyContactNumber(me.emergencyContactNumber ?? '');
      setAddress(me.address ?? '');

      const settled = await Promise.allSettled([
        getMyAttendanceApi(),
        getMyAssignmentsApi(),
        listBackendExaminationsApi(),
        getMyFeesApi(),
        listDocumentRequestsApi(),
        listDocumentSubmissionsApi(),
        listMyCertificatesApi(),
        fetchBackendNotificationsApi(),
      ]);

      const pick = <T,>(idx: number, fallback: T): T =>
        settled[idx].status === 'fulfilled' ? (settled[idx] as PromiseFulfilledResult<T>).value : fallback;

      setAttendance(pick(0, null));
      setAssignments(pick(1, []));
      setExams(pick(2, []));
      const feeBundle = pick(3, { dues: [], transactions: [], receipts: [], orders: [] });
      setDues(feeBundle.dues ?? []);
      setTransactions(feeBundle.transactions ?? []);
      setFeeOrders(feeBundle.orders ?? []);
      setReceipts(feeBundle.receipts ?? []);
      setDocRequests(pick(4, []));
      setDocSubmissions(pick(5, []));
      setCertificates(pick(6, []));
      setBeNotifications(pick(7, []));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load student records from backend.');
    } finally {
      setLoading(false);
    }
    });
  }, [apiToken]);

  const profileId = profile?.id ?? null;

  const loadStudentSecondary = useCallback(async () => {
    if (!apiToken) return;
    return dedupePortalLoad(`student-secondary:${apiToken}`, async () => {
    try {
      const meId = profileId;
      const settled = await Promise.allSettled([
        getMyClassTimetableApi(),
        getAvailableElectivesApi(),
        getMySem8StatusApi(),
        getMyInternalAssessmentApi(),
        getStudentExamScheduleApi(),
        getMyExamRegistrationsApi(),
        getMyEligibilityRecordsApi(),
        getMyHallTicketsApi(),
        getMyExamSlotsAndSeatingApi(),
        getMySupplementaryExamsApi(),
        listMyStudentRequestsApi(),
        getMyReceiptsApi(),
        getMyResultsApi(),
        getMyMarksMemosApi(),
        listMyRevaluationsApi(),
        listCircularsApi(),
        meId ? getStudentArchiveApi(meId) : Promise.resolve(null),
        getMySyllabusApi(),
      ]);

      const pick = <T,>(idx: number, fallback: T): T =>
        settled[idx].status === 'fulfilled' ? (settled[idx] as PromiseFulfilledResult<T>).value : fallback;

      setTimetable(pick(0, null));
      setElectives(pick(1, null));
      setSem8(pick(2, null));
      setIaData(pick(3, null));
      setScheduleCards(pick(4, []));
      setRegistrations(pick(5, []));
      setEligibility(pick(6, []));
      setHallTickets(pick(7, []));
      setSeatingSlots(pick(8, []));
      setSupplExams(pick(9, []));
      setStudentRequests(pick(10, []));
      const receiptsVal = pick(11, null as ReceiptApi[] | null);
      if (receiptsVal) setReceipts(receiptsVal);
      setResults(pick(12, []));
      setMemos(pick(13, []));
      setRevaluations(pick(14, []));
      setCirculars(pick(15, []));
      setArchiveData(pick(16, null));
      setSyllabus(pick(17, []));
    } catch {
      // Non-fatal secondary hydration
    }
    });
  }, [apiToken, profileId]);

  const loadAllStudentData = useCallback(async () => {
    await Promise.all([loadStudentCore(), loadStudentSecondary()]);
  }, [loadStudentCore, loadStudentSecondary]);

  useEffect(() => {
    if (apiToken && lastStudentTokenRef.current === apiToken) return;
    const id = window.setTimeout(() => {
      if (apiToken) {
        if (lastStudentTokenRef.current === apiToken) return;
        lastStudentTokenRef.current = apiToken;
      }
      void loadStudentCore();
    }, 0);
    return () => window.clearTimeout(id);
  }, [apiToken, loadStudentCore]);

  useEffect(() => {
    if (!apiToken || !profile?.id || tab === 'overview') return;
    if (lastStudentSecondaryTokenRef.current === apiToken) return;
    const id = window.setTimeout(() => {
      if (lastStudentSecondaryTokenRef.current === apiToken) return;
      lastStudentSecondaryTokenRef.current = apiToken;
      void loadStudentSecondary();
    }, 0);
    return () => window.clearTimeout(id);
  }, [apiToken, profile?.id, tab, loadStudentSecondary]);

  // Helper to sync profile editor fields cleanly if student clicks reset/reload
  const enrolledEnrolments = profile?.subjectEnrolments?.filter((e) => e.active) ?? [];
  const enrolledSubjects = enrolledEnrolments.map((e) => e.subject);
  const electiveSubjects = enrolledSubjects.filter((s) => s.isElective);
  const totalCredits = enrolledSubjects.reduce((sum, s) => sum + s.credits, 0);

  const semNumber = profile?.semester?.number ?? 3;
  const semMode: 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR' =
    electives?.curriculumSemester?.structureType ??
    (semNumber >= 8 ? 'FINAL_YEAR' : semNumber >= 5 && semNumber <= 7 ? 'ELECTIVE' : 'REGULAR');

  const overallAttPct = attendance?.overall?.percentage ?? 0;
  const minAttendancePct = attendance?.thresholdPct ?? 75;
  const hasAttendanceData = (attendance?.overall?.conducted ?? 0) > 0;

  const totalAssignedPaise = dues.reduce((a, d) => a + d.assignedPaise, 0);
  const totalPaidPaise = dues.reduce((a, d) => a + d.paidPaise, 0);
  const totalOutstandingPaise = dues.reduce((a, d) => a + d.outstandingPaise, 0);

  const applicableExams: Array<PlannedExaminationApi | (StudentExaminationItemApi & { isSupplementary?: boolean })> = [
    ...exams.filter(
      (e) =>
        e.status !== 'DRAFT' &&
        profile &&
        e.courseId === profile.courseId &&
        e.branchId === profile.branchId &&
        e.semesterId === profile.semesterId,
    ),
    ...supplExams.filter((se) => !exams.some((ex) => ex.id === se.id)),
  ];

  const activeBackendExamId =
    applicableExams.find((e) => e.status === 'REGISTRATION_OPEN')?.id ??
    applicableExams[0]?.id ??
    scheduleCards[0]?.examinationId;

  const pendingDocsCount = docRequests.filter((r) => {
    const sub = docSubmissions.find((s) => s.requestId === r.id);
    return !sub || sub.status === 'REJECTED';
  }).length;

  const pendingAssignmentsCount = assignments.filter(
    (a) => a.recipient.submissionStatus === 'ASSIGNED' && a.canSubmit,
  ).length;

  const normalizedNotifs: NotificationItem[] = beNotifications.map((n) => ({
    id: `be-${n.id}`,
    title: n.title,
    message: n.message,
    type:
      n.type === 'FEE'
        ? 'Fee'
        : n.type === 'ATTENDANCE'
          ? 'Attendance'
          : n.type === 'DOCUMENT'
            ? 'Document'
            : n.type === 'GENERAL'
              ? 'General'
              : 'Exam',
    targetRoles: ['student'],
    targetStudentId: n.targetStudentId ?? undefined,
    createdBy: n.createdBy,
    createdAt: n.createdAt.slice(0, 16).replace('T', ' '),
    readBy: n.read ? [currentUser?.id ?? 'me'] : [],
  }));
  const unreadNotifs = beNotifications.filter((n) => !n.read).length;

  const handleMarkNotifRead = async (notifId: string) => {
    const rawId = notifId.startsWith('be-') ? notifId.slice(3) : notifId;
    setBeNotifications((prev) => prev.map((x) => (x.id === rawId ? { ...x, read: true } : x)));
    try {
      await markBackendNotificationReadApi(rawId);
    } catch {
      // Reload next cycle if transient failure
    }
  };

  // ---- Backend Action Handlers ----

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const digits = mobile.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      setToast('Mobile number must contain 10 to 15 digits.');
      return;
    }
    const aadhaarDigits = aadhaarInput.replace(/\D/g, '');
    if (aadhaarInput.trim() && aadhaarDigits.length !== 12) {
      setToast('Aadhaar number must contain exactly 12 digits.');
      return;
    }
    setBusyAction('profile');
    try {
      const res = await updateMyStudentProfileApi({
        mobile: mobile.trim(),
        personalEmail: personalEmail.trim() || undefined,
        emergencyContactName: emergencyContactName.trim(),
        emergencyContactRelation: emergencyContactRelation.trim(),
        emergencyContactNumber: emergencyContactNumber.trim(),
        address: address.trim(),
        ...(aadhaarDigits ? { aadhaar: aadhaarDigits } : {}),
      });
      if ('updated' in res && res.updated === false) {
        setToast(res.message);
        return;
      }
      setAadhaarInput('');
      await loadAllStudentData();
      setToast('Profile saved to database with audit trail entry.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleElectiveGroupSubmit = async (groupId: string, optionIds: string[]) => {
    setBusyAction(`elective-${groupId}`);
    try {
      await submitElectiveSelectionApi(groupId, optionIds);
      const updated = await getAvailableElectivesApi();
      setElectives(updated);
      setToast('Elective selection saved and submitted for Admin confirmation.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Elective selection rejected by validation rules.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleElectiveChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const currentElective = electiveSubjects[0];
    if (!currentElective) {
      setToast('No active elective subject found in your current enrolment.');
      return;
    }
    if (!reqNewElective || !reqReason.trim()) {
      setToast('Select a replacement elective and enter a reason.');
      return;
    }
    setBusyAction('elective-change');
    try {
      await submitElectiveChangeRequestApi({
        currentSubjectId: currentElective.id,
        requestedSubjectId: reqNewElective,
        reason: reqReason.trim(),
      });
      setReqReason('');
      setElectives(await getAvailableElectivesApi());
      setToast('Elective change request submitted to Exam Admin.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to submit elective change request.');
    } finally {
      setBusyAction(null);
    }
  };

  const openRzpCheckout = async (feeRecordId: string) => {
    setBusyAction(`order-${feeRecordId}`);
    try {
      const order = await createRazorpayOrderApi(feeRecordId);
      setRzpOrder({ ...order, studentFeeRecordId: feeRecordId });
      setRzpPayment(null);
      setRzpReceiptNo(null);
      setRzpError(null);
      setRzpStage('qr');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to create payment order.');
    } finally {
      setBusyAction(null);
    }
  };

  const startRzpScan = () => {
    if (!rzpOrder) return;
    if (rzpOrder.mode !== 'dummy') {
      setRzpError(null);
      setRzpStage('processing');
      const existing = document.querySelector<HTMLScriptElement>('script[data-ashoka-razorpay]');
      const openCheckout = () => {
        if (!window.Razorpay) {
          setRzpError('Razorpay Checkout could not load. Check your network connection.');
          setRzpStage('failed');
          return;
        }
        const checkout = new window.Razorpay({
          key: rzpOrder.keyId,
          amount: rzpOrder.amountPaise,
          currency: rzpOrder.currency,
          name: 'Ashoka College',
          description: rzpOrder.feeName,
          order_id: rzpOrder.orderId,
          prefill: {
            name: profile?.name,
            email: profile?.institutionalEmail,
            contact: profile?.mobile ?? undefined,
          },
          handler: (response) => {
            setRzpStage('processing');
            void verifyRazorpayPaymentApi({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            }).then(async (res) => {
              setRzpReceiptNo(res.receiptNumber ?? null);
              setRzpStage('success');
              setToast(res.receiptNumber ? `Payment verified! Receipt ${res.receiptNumber} generated.` : 'Payment verified!');
              await loadAllStudentData();
              setExamRefreshKey((k) => k + 1);
            }).catch((err) => {
              setRzpError(err instanceof Error ? err.message : 'Server signature verification failed.');
              setRzpStage('failed');
            });
          },
          modal: {
            ondismiss: () => setRzpStage('qr'),
          },
        });
        checkout.open();
      };
      if (existing) {
        if (window.Razorpay) openCheckout();
        else existing.addEventListener('load', openCheckout, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.async = true;
        script.dataset.ashokaRazorpay = 'true';
        script.onload = openCheckout;
        script.onerror = () => {
          setRzpError('Razorpay Checkout could not load.');
          setRzpStage('failed');
        };
        document.head.appendChild(script);
      }
      return;
    }
    setRzpError(null);
    setRzpStage('scanning');
    rzpTimerRef.current = setTimeout(async () => {
      try {
        const res = await scanRazorpaySandboxQrApi(rzpOrder.orderId);
        setRzpPayment({
          razorpayOrderId: res.razorpay_order_id,
          razorpayPaymentId: res.razorpay_payment_id,
          razorpaySignature: res.razorpay_signature,
          upiRef: res.upiRef,
        });
        setRzpStage('confirm');
      } catch (err) {
        setRzpError(err instanceof Error ? err.message : 'Sandbox QR scan failed.');
        setRzpStage('failed');
      }
    }, 600);
  };

  const confirmRzpPay = async () => {
    if (!rzpPayment) return;
    setRzpStage('processing');
    try {
      const res = await verifyRazorpayPaymentApi({
        razorpayOrderId: rzpPayment.razorpayOrderId,
        razorpayPaymentId: rzpPayment.razorpayPaymentId,
        razorpaySignature: rzpPayment.razorpaySignature,
      });
      setRzpReceiptNo(res.receiptNumber ?? null);
      setRzpStage('success');
      setToast(res.receiptNumber ? `Payment verified! Receipt ${res.receiptNumber} generated.` : 'Payment verified!');
      await loadAllStudentData();
      setExamRefreshKey((k) => k + 1);
    } catch (err) {
      setRzpError(err instanceof Error ? err.message : 'Server signature verification failed.');
      setRzpStage('failed');
    }
  };

  const closeRzpCheckout = () => {
    if (rzpTimerRef.current) clearTimeout(rzpTimerRef.current);
    setRzpOrder(null);
    setRzpPayment(null);
    setRzpReceiptNo(null);
    setRzpError(null);
  };

  const handleExamRegister = async (examId: string, defaultSubjectIds: string[], openCheckoutAfter = false) => {
    const chosen = selectedExamSubjects[examId] ?? defaultSubjectIds;
    if (chosen.length === 0) {
      setToast('Select at least one subject for examination registration.');
      return;
    }
    setBusyAction(`reg-${examId}`);
    try {
      const reg = await registerForExaminationApi(examId, chosen);
      await loadAllStudentData();
      setExamRefreshKey((k) => k + 1);

      if (openCheckoutAfter && !reg.feePaid) {
        const latestFees = await getMyFeesApi();
        const examDue = latestFees.dues.find((d) => d.category === 'EXAMINATION_FEE' && d.outstandingPaise > 0);
        if (examDue) {
          await openRzpCheckout(examDue.id);
          return;
        }
      }
      setToast(
        reg.feePaid
          ? `Registration ${reg.applicationNo} confirmed!`
          : `Application ${reg.applicationNo} submitted (${reg.status}). Complete Exam Fee payment to confirm.`,
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Examination registration failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCondonationRequest = async (examId: string) => {
    const reason = (condReasonByExam[examId] ?? '').trim();
    if (!reason) {
      setToast('Please enter a justification for the condonation request.');
      return;
    }
    setBusyAction(`cond-${examId}`);
    try {
      await createCondonationRequestApi({ examId, reason });
      setCondReasonByExam((p) => ({ ...p, [examId]: '' }));
      await loadAllStudentData();
      setToast('Condonation request submitted for Examination Branch review.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to submit condonation request.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadAssignmentFile = async (item: StudentAssignmentItemApi, file: File | undefined) => {
    if (!file) return;
    const check = validateAssignmentFile(file.name, file.size, item.assignment.maxFileSizeMb, item.assignment.allowedFileTypes);
    if (!check.valid) {
      setToast(check.message ?? 'Invalid assignment file.');
      return;
    }
    setBusyAction(`asgn-${item.assignment.id}`);
    try {
      const contentBase64 = await fileToBase64(file);
      await submitMyAssignmentApi(item.assignment.id, {
        fileName: file.name,
        fileType: file.type || check.ext,
        fileSizeBytes: file.size,
        contentBase64,
      });
      await loadAllStudentData();
      setToast(`Uploaded ${file.name} securely to storage.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Assignment upload failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDocumentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadReqId || !uploadFile) {
      setToast('Please select a file from your device before submitting.');
      return;
    }
    const req = docRequests.find((r) => r.id === uploadReqId);
    if (req && uploadFile.size > req.maxSizeMb * 1024 * 1024) {
      setToast(`File exceeds maximum allowed size (${req.maxSizeMb} MB).`);
      return;
    }
    setBusyAction('doc-submit');
    try {
      const contentBase64 = await fileToBase64(uploadFile);
      await submitDocumentApi(uploadReqId, {
        fileName: uploadFile.name,
        fileType: uploadFile.type || undefined,
        fileSizeKb: Math.max(1, Math.ceil(uploadFile.size / 1024)),
        contentBase64,
      });
      setUploadReqId(null);
      setUploadFile(null);
      await loadAllStudentData();
      setToast('Document uploaded securely to Private Storage and sent for review.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevaluationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revalTarget) return;
    setBusyAction('reval');
    try {
      await requestRevaluationApi({
        examId: revalTarget.examId,
        subjectId: revalTarget.subjectId,
        type: revalTarget.type === 'RECOUNT' ? 'RECOUNT' : 'REVALUATION',
        reason: revalReason.trim() || undefined,
      });
      setRevalTarget(null);
      setRevalReason('');
      await loadAllStudentData();
      setToast('Revaluation / recount request created. Clear the raised fee in Fees & Payments.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to submit revaluation request.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !profile) {
    return (
      <DashboardShell role="student" navItems={[]} activeTab={tab} onSelectTab={setTab}>
        <DashboardSkeleton cardCount={4} />
        <p className="-mt-4 text-center text-xs text-slate-500">Loading student profile and academic records from the database…</p>
      </DashboardShell>
    );
  }

  if (!profile) {
    return (
      <DashboardShell role="student" navItems={[]} activeTab={tab} onSelectTab={setTab}>
        <EmptyState
          title={loadError ? 'Unable to load student profile' : 'No student profile linked'}
          description={loadError ?? 'Your authenticated account is not linked to an active Student record. Contact Admin.'}
        />
      </DashboardShell>
    );
  }

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'profile', label: 'My Profile', icon: <User className="h-4 w-4" /> },
    { id: 'academic', label: 'Academic Details', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'timetable', label: 'Timetable', icon: <Calendar className="h-4 w-4" /> },
    { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="h-4 w-4" /> },
    { id: 'exams', label: 'Examinations', icon: <Ticket className="h-4 w-4" /> },
    { id: 'results', label: 'Results & Marks Memos', icon: <Award className="h-4 w-4" /> },
    { id: 'fees', label: 'Fees & Payments', icon: <CreditCard className="h-4 w-4" />, badge: totalOutstandingPaise > 0 ? 1 : 0 },
    { id: 'assignments', label: 'Assignments & Internal', icon: <FileText className="h-4 w-4" />, badge: pendingAssignmentsCount },
    { id: 'documents', label: 'Document Submissions', icon: <Upload className="h-4 w-4" />, badge: pendingDocsCount },
    { id: 'lab-records', label: 'Lab Records', icon: <Upload className="h-4 w-4" /> },
    { id: 'photocopy', label: 'Script Photocopy', icon: <Upload className="h-4 w-4" /> },
    { id: 'grace-marks', label: 'Grace Marks', icon: <Upload className="h-4 w-4" /> },
    { id: 'certificates', label: 'Certificates', icon: <FileCheck2 className="h-4 w-4" /> },
    { id: 'circulars', label: 'Circulars & Alerts', icon: <Bell className="h-4 w-4" />, badge: unreadNotifs },
    { id: 'history', label: 'Academic History', icon: <History className="h-4 w-4" /> },
  ];

  const effectiveCandidateElectives =
    (electives?.groups ?? []).flatMap((g) => g.options.map((o) => o.subject)).filter((s) => !enrolledSubjects.some((es) => es.id === s.id));
  const dropdownElectives = effectiveCandidateElectives;

  return (
    <DashboardShell role="student" navItems={navItems} activeTab={tab} onSelectTab={setTab}>
      <Toast message={toast} onClear={() => setToast(null)} />
      {loadError && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          <span>{loadError}</span>
          <button type="button" onClick={() => void loadAllStudentData()} className="inline-flex items-center gap-1 font-semibold underline">
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              tag="Attendance"
              label="Overall Attendance"
              loading={loading}
              value={hasAttendanceData ? `${overallAttPct}%` : '0%'}
              subtext={hasAttendanceData ? `Min required: ${minAttendancePct}%` : 'No sessions conducted yet'}
              progress={overallAttPct}
              icon={<ClipboardCheck className="h-5 w-5" />}
              accent={!hasAttendanceData ? 'cyan' : overallAttPct >= minAttendancePct ? 'blue' : 'coral'}
              onClick={() => setTab('attendance')}
            />
            <StatCard
              tag="Fees & Dues"
              label="Outstanding Balance"
              loading={loading}
              value={formatPaiseInr(totalOutstandingPaise)}
              subtext={dues.length === 0 ? 'No fees assigned yet' : totalOutstandingPaise > 0 ? 'Click to pay online' : 'All dues cleared'}
              progress={totalAssignedPaise > 0 ? Math.round((totalPaidPaise / totalAssignedPaise) * 100) : 0}
              icon={<CreditCard className="h-5 w-5" />}
              accent={totalOutstandingPaise > 0 ? 'amber' : 'green'}
              onClick={() => setTab('fees')}
            />
            <StatCard
              tag="Documents"
              label="Pending Submissions"
              loading={loading}
              value={pendingDocsCount}
              subtext={`${docRequests.length} active requests`}
              progress={docRequests.length > 0 ? Math.round(((docRequests.length - pendingDocsCount) / docRequests.length) * 100) : 0}
              icon={<Upload className="h-5 w-5" />}
              accent="coral"
              onClick={() => setTab('documents')}
            />
            <StatCard
              tag="Circulars"
              label="Unread Notifications"
              loading={loading}
              value={unreadNotifs}
              subtext={`${certificates.length} certificate(s) ready`}
              progress={beNotifications.length > 0 ? Math.round(((beNotifications.length - unreadNotifs) / beNotifications.length) * 100) : 0}
              icon={<Bell className="h-5 w-5" />}
              accent="cyan"
              onClick={() => setTab('circulars')}
            />
          </div>

          <WelcomeBanner
            name={profile.name}
            subtitle={`${profile.course?.name ?? ''} · ${profile.branch?.name ?? ''} · ${profile.semester?.label ?? ''} (${profile.batch?.name ?? ''})`}
            meta={`Roll No: ${profile.rollNumber} · Reg No: ${profile.registrationNumber} · Status: ${profile.status}`}
            ctaLabel="Examinations & Hall Tickets"
            onCtaClick={() => setTab('exams')}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card
              title="Subject-wise Attendance"
              subtitle="Live verified Faculty sessions"
              topAccent="coral"
              action={
                <button type="button" onClick={() => setTab('attendance')} className="text-xs font-semibold text-[#0061F2] hover:underline">
                  View All
                </button>
              }
            >
              <div className="space-y-3.5">
                {(attendance?.subjects ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">No attendance sessions recorded yet.</p>
                ) : (
                  (attendance?.subjects ?? []).map((sub) => {
                    const short = sub.shortage || (sub.conducted > 0 && sub.percentage < minAttendancePct);
                    return (
                      <button
                        key={sub.subject.id}
                        type="button"
                        onClick={() => setTab('attendance')}
                        className="w-full text-left space-y-1.5 rounded-lg p-1.5 hover:bg-slate-50 transition-colors"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800 truncate pr-2">
                            {sub.subject.code} — {sub.subject.name}
                          </span>
                          <span className={`font-bold shrink-0 ${sub.conducted === 0 ? 'text-slate-500' : short ? 'text-[#F64E60]' : 'text-emerald-700'}`}>
                            {sub.percentage}% ({sub.attended}/{sub.conducted})
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div className={`h-full rounded-full ${short ? 'bg-[#F64E60]' : 'bg-[#0061F2]'}`} style={{ width: `${Math.min(100, sub.percentage)}%` }} />
                        </div>
                      </button>
                    );
                  })
                )}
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
                subtitle={totalOutstandingPaise > 0 ? `${formatPaiseInr(totalOutstandingPaise)} pending due` : 'View receipts & history'}
                onClick={() => setTab('fees')}
              />
              <ActionTile
                tone="coral"
                icon={<Award className="h-5 w-5" />}
                title="Results & Marks Memos"
                subtitle="View released results & download PDFs"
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
              items={normalizedNotifs}
              userId={currentUser?.id ?? ''}
              onMarkRead={(id) => void handleMarkNotifRead(id)}
              onViewAll={() => setTab('circulars')}
            />
          </div>

          <Card
            title="Linked Student Account & Record Summary"
            subtitle="Institutional registration, protected Aadhaar, emergency contact, and active enrolments"
            topAccent="blue"
            action={
              <button type="button" onClick={() => setTab('profile')} className="text-xs font-semibold text-[#0061F2] hover:underline">
                Open Full Profile
              </button>
            }
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Account &amp; Identity</p>
                <p className="font-semibold text-slate-900">{profile.name}</p>
                <p className="text-slate-600">Roll: <span className="font-mono font-semibold text-slate-900">{profile.rollNumber}</span></p>
                <p className="text-slate-600">Reg No: <span className="font-mono font-semibold text-slate-900">{profile.registrationNumber}</span></p>
                <p className="text-slate-600 truncate">{profile.institutionalEmail}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Contact &amp; Secure Aadhaar</p>
                <p className="text-slate-700">Mobile: <span className="font-mono font-medium text-slate-900">{profile.mobile}</span></p>
                <p className="text-slate-700">Aadhaar: <span className="font-mono font-medium text-slate-900">{profile.aadhaarMasked}</span></p>
                <p className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                  <ShieldCheck className="h-3 w-3" /> Encrypted &amp; Access-Controlled
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Academic Enrolment</p>
                <p className="font-semibold text-slate-900">{profile.course?.name} — {profile.branch?.name}</p>
                <p className="text-slate-600">{profile.academicYear?.label} · {profile.semester?.label}</p>
                <p className="text-slate-600">Batch: <span className="font-medium text-slate-900">{profile.batch?.name}</span></p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Emergency &amp; Electives</p>
                <p className="font-semibold text-slate-900">{profile.emergencyContactName} ({profile.emergencyContactRelation})</p>
                <p className="font-mono text-slate-700">{profile.emergencyContactNumber}</p>
                <p className="text-slate-600 pt-1">
                  Electives:{' '}
                  <span className="font-semibold text-slate-900">
                    {electiveSubjects.length > 0 ? electiveSubjects.map((s) => `${s.code} (${s.name})`).join(', ') : 'No electives selected'}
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
            description="Persisted directly in PostgreSQL (`Student` & `StudentProfileHistory`). Personal contact & emergency fields are editable (audited)."
          />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Linked Institutional Record (Read-Only)" topAccent="blue" className="lg:col-span-1">
              <dl className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2">
                  <div className="min-w-0">
                    <dt className="text-[10px] font-bold uppercase tracking-wide text-[#0052CC]">Linked Account</dt>
                    <dd className="font-mono font-semibold text-slate-900 mt-0.5 break-all">{profile.institutionalEmail}</dd>
                  </div>
                  <Badge tone="green">Verified UUID</Badge>
                </div>
                <div><dt className="text-slate-500">Full Name</dt><dd className="font-semibold text-slate-900 mt-0.5">{profile.name}</dd></div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div><dt className="text-slate-500">Roll Number</dt><dd className="font-mono font-semibold text-slate-900 mt-0.5">{profile.rollNumber}</dd></div>
                  <div><dt className="text-slate-500">Reg. No.</dt><dd className="font-mono font-semibold text-slate-900 mt-0.5">{profile.registrationNumber}</dd></div>
                </div>
                <div>
                  <dt className="text-slate-500">Aadhaar Number (Encrypted &amp; Masked)</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-slate-900">{profile.aadhaarMasked || 'Protected'}</dd>
                </div>
                <div><dt className="text-slate-500">Course &amp; Branch</dt><dd className="font-medium text-slate-900 mt-0.5">{profile.course?.name} — {profile.branch?.name}</dd></div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div><dt className="text-slate-500">Year</dt><dd className="font-medium text-slate-900 mt-0.5">{profile.academicYear?.label}</dd></div>
                  <div><dt className="text-slate-500">Semester</dt><dd className="font-medium text-slate-900 mt-0.5">{profile.semester?.label}</dd></div>
                  <div><dt className="text-slate-500">Batch</dt><dd className="font-medium text-slate-900 mt-0.5">{profile.batch?.name}</dd></div>
                </div>
                <div><dt className="text-slate-500">Status</dt><dd className="mt-1"><Badge>{profile.status}</Badge></dd></div>
              </dl>
            </Card>

            <Card title="Student-Editable Contact Details" subtitle="Saves via PATCH /students/me/profile" topAccent="amber" className="lg:col-span-2">
              <form onSubmit={(e) => void handleSaveProfile(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Mobile Number</label>
                  <input value={mobile} onChange={(e) => setMobile(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" required />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Personal Email</label>
                  <input type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Emergency Contact Name</label>
                  <input value={emergencyContactName} onChange={(e) => setEmergencyContactName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" required />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Emergency Relationship</label>
                  <input value={emergencyContactRelation} onChange={(e) => setEmergencyContactRelation(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" required />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Emergency Contact Number</label>
                  <input value={emergencyContactNumber} onChange={(e) => setEmergencyContactNumber(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" required />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Aadhaar Number (12 digits, encrypted)</label>
                  <input
                    value={aadhaarInput}
                    onChange={(e) => setAadhaarInput(e.target.value)}
                    placeholder={`Current: ${profile.aadhaarMasked || 'Not set'} — enter 12 digits to add or update`}
                    maxLength={14}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Residential Address</label>
                  <textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={busyAction === 'profile'}
                    className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                  >
                    {busyAction === 'profile' ? 'Saving...' : 'Save Contact Changes'}
                  </button>
                </div>
              </form>
            </Card>
          </div>

          <Card title="Profile Modification Audit History" topAccent="cyan">
            {(profile.profileHistory ?? []).filter((h) => h.field !== 'REGISTRATION').length === 0 ? (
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
                  {(profile.profileHistory ?? [])
                    .filter((h) => h.field !== 'REGISTRATION')
                    .map((h) => (
                      <tr key={h.id}>
                        <td className="px-4 py-2.5 font-medium">{h.field}</td>
                        <td className="px-4 py-2.5 text-slate-500">{h.previousValue}</td>
                        <td className="px-4 py-2.5 text-slate-900 font-medium">{h.newValue}</td>
                        <td className="px-4 py-2.5">{h.modifiedBy}</td>
                        <td className="px-4 py-2.5 text-slate-500">{h.modifiedAt.slice(0, 16).replace('T', ' ')}</td>
                      </tr>
                    ))}
                </tbody>
              </TableWrap>
            )}
          </Card>
        </div>
      )}

      {/* ACADEMIC DETAILS & ELECTIVES */}
      {tab === 'academic' && (
        <div className="space-y-6">
          <SectionHeader
            title="Academic Details & Enrolment"
            description={`Active Semester Mode: ${semMode} · ${totalCredits} Credits Enrolled`}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Session" label="Academic Year" value={profile.academicYear?.label ?? '—'} accent="blue" icon={<Calendar className="h-5 w-5" />} />
            <StatCard tag="Program" label="Course & Branch" value={`${profile.course?.code} / ${profile.branch?.code}`} subtext={profile.batch?.name} icon={<BookOpen className="h-5 w-5" />} accent="amber" />
            <StatCard tag="Semester" label="Current Enrolment" value={profile.semester?.label ?? '—'} subtext={`${enrolledSubjects.length} subjects enrolled`} icon={<CheckCircle2 className="h-5 w-5" />} accent="cyan" />
          </div>

          <Card title="Active Subject Enrolments" topAccent="blue">
            {enrolledSubjects.length === 0 ? (
              <EmptyState title="No active subject enrolments" description="Admin will link subjects under Academic Enrolment." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Code</th>
                    <th className="px-4 py-2.5">Subject Name</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Credits</th>
                    <th className="px-4 py-2.5 text-right">Max Marks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {enrolledSubjects.map((sub) => (
                    <tr key={sub.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">{sub.code}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{sub.name}</td>
                      <td className="px-4 py-2.5"><Badge tone={sub.isElective ? 'purple' : 'slate'}>{sub.isElective ? 'Elective' : 'Core'}</Badge></td>
                      <td className="px-4 py-2.5">{sub.credits}</td>
                      <td className="px-4 py-2.5 text-right">{sub.maxMarks}</td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card title="Subject Syllabus" subtitle="Units and topics added by your subject faculty" topAccent="blue">
            {syllabus.length === 0 ? (
              <EmptyState title="No syllabus available" description="Your faculty will add the syllabus for each subject here." />
            ) : (
              <div className="space-y-4">
                {syllabus.map((sub) => (
                  <div key={sub.subjectId} className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{sub.code} — {sub.name}</p>
                        <p className="text-[11px] text-slate-500">
                          Faculty: {sub.faculty ? sub.faculty.name : 'Not allocated'}
                        </p>
                      </div>
                      <Badge tone={sub.units.length === 0 ? 'slate' : sub.progressPct === 100 ? 'green' : 'blue'}>
                        {sub.units.length === 0 ? 'No syllabus yet' : `${sub.units.length} units · ${sub.completedTopics}/${sub.totalTopics} topics done`}
                      </Badge>
                    </div>
                    {sub.units.length > 0 && (
                      <div className="mt-3 space-y-3 text-xs">
                        {sub.units.map((unit) => (
                          <div key={unit.id}>
                            <p className="font-semibold text-slate-800">
                              Unit {unit.unitNumber}: {unit.title}
                              {unit.plannedDate ? <span className="ml-2 font-normal text-slate-500">Planned: {unit.plannedDate}</span> : null}
                            </p>
                            {unit.topics.length > 0 && (
                              <ul className="mt-1 list-disc pl-5 text-slate-600 space-y-0.5">
                                {unit.topics.map((topic) => (
                                  <li key={topic.id}>
                                    {topic.title}
                                    {topic.completed ? <span className="ml-1 text-emerald-600">(Done)</span> : null}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {semMode === 'ELECTIVE' && electives && (
            <Card title="Elective Subject Selection (Semesters 5–7)" subtitle="Saved in PostgreSQL and finalized upon Admin confirmation" topAccent="blue">
              {electives.groups.length === 0 ? (
                <EmptyState title="No elective groups configured" description="Admin will publish elective groups for your branch and semester." />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {electives.groups.map((grp) => {
                    const mySels = electives.selections.filter((s) => s.electiveGroupId === grp.id && s.status !== 'CHANGED');
                    const activePick = selectedOptByGroup[grp.id] ?? mySels.map((s) => s.electiveOptionId);
                    return (
                      <div key={grp.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900">{grp.name}</p>
                            <p className="text-[11px] text-slate-500">Pick {grp.minSelections}–{grp.maxSelections}</p>
                          </div>
                          {mySels[0] && <Badge tone={mySels[0].status === 'CONFIRMED' ? 'green' : 'amber'}>{mySels[0].status}</Badge>}
                        </div>
                        <div className="space-y-1.5">
                          {grp.options.map((opt) => {
                            const checked = activePick.includes(opt.id);
                            const count = opt.selections.filter((s) => s.status !== 'CHANGED').length;
                            return (
                              <label key={opt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 cursor-pointer">
                                <span className="flex items-center gap-2">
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
                                  <span><strong>{opt.subject.code}</strong> — {opt.subject.name}{opt.faculty ? ` (${opt.faculty.name})` : ''}</span>
                                </span>
                                <Badge>{count}{opt.maxCapacity ? `/${opt.maxCapacity}` : ''}</Badge>
                              </label>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          disabled={busyAction === `elective-${grp.id}`}
                          onClick={() => void handleElectiveGroupSubmit(grp.id, activePick)}
                          className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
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
              <Card title="Semester 8 — Major Project" topAccent="blue" action={sem8?.majorProject ? <Badge>{sem8.majorProject.status}</Badge> : undefined}>
                {sem8?.majorProject ? (
                  <div className="space-y-3 text-xs">
                    <p className="font-bold text-slate-900">{sem8.majorProject.title}</p>
                    <p className="text-slate-600">{sem8.majorProject.description}</p>
                    <div className="flex flex-wrap gap-2">
                      <Select aria-label="Deliverable type" value={projSubType} onChange={(e) => setProjSubType(e.target.value as typeof projSubType)} className="w-full sm:w-auto rounded border border-slate-300 px-2 py-1.5">
                        <option value="PROGRESS">Progress Update</option>
                        <option value="DELIVERABLE">Deliverable</option>
                        <option value="FINAL_REPORT">Final Project Report</option>
                      </Select>
                      <input aria-label="Deliverable filename" value={projFileName} onChange={(e) => setProjFileName(e.target.value)} placeholder="deliverable.pdf" className="min-w-0 flex-1 rounded border border-slate-300 px-2.5 py-1.5" />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!projFileName.trim() || !sem8.majorProject) return;
                          try {
                            await submitSem8ProjectDeliverableApi(sem8.majorProject.id, { submissionType: projSubType, fileName: projFileName });
                            setProjFileName('');
                            setSem8(await getMySem8StatusApi());
                            setToast('Project deliverable recorded.');
                          } catch (err) {
                            setToast(err instanceof Error ? err.message : 'Upload failed');
                          }
                        }}
                        className="rounded bg-[#0061F2] px-3 py-1.5 font-semibold text-white"
                      >
                        Upload
                      </button>
                    </div>
                  </div>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await submitSem8ProjectApi({ title: projTitle, description: projDesc, domain: projDomain });
                        setSem8(await getMySem8StatusApi());
                        setToast('Major project proposal submitted.');
                      } catch (err) {
                        setToast(err instanceof Error ? err.message : 'Unable to submit proposal');
                      }
                    }}
                    className="space-y-2 text-xs"
                  >
                    <input aria-label="Project Title" value={projTitle} onChange={(e) => setProjTitle(e.target.value)} placeholder="Project Title" className="w-full rounded border border-slate-300 px-3 py-2" required />
                    <input aria-label="Project Domain" value={projDomain} onChange={(e) => setProjDomain(e.target.value)} placeholder="Domain" className="w-full rounded border border-slate-300 px-3 py-2" />
                    <textarea aria-label="Project Synopsis" rows={2} value={projDesc} onChange={(e) => setProjDesc(e.target.value)} placeholder="Synopsis" className="w-full rounded border border-slate-300 px-3 py-2" required />
                    <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">Submit Proposal</button>
                  </form>
                )}
              </Card>

              <Card title="Semester 8 — Internship" topAccent="amber" action={sem8?.internship ? <Badge>{sem8.internship.status}</Badge> : undefined}>
                {sem8?.internship ? (
                  <div className="space-y-3 text-xs">
                    <p className="font-bold text-slate-900">{sem8.internship.organizationName} — {sem8.internship.roleTitle}</p>
                    <div className="flex flex-wrap gap-2">
                      <Select aria-label="Internship document type" value={internDocType} onChange={(e) => setInternDocType(e.target.value as typeof internDocType)} className="w-full sm:w-auto rounded border border-slate-300 px-2 py-1.5">
                        <option value="OFFER_LETTER">Offer Letter</option>
                        <option value="PROGRESS_LOG">Progress Log</option>
                        <option value="COMPLETION_CERTIFICATE">Completion Certificate</option>
                        <option value="FINAL_REPORT">Internship Report</option>
                      </Select>
                      <input aria-label="Internship document filename" value={internFileName} onChange={(e) => setInternFileName(e.target.value)} placeholder="internship_doc.pdf" className="min-w-0 flex-1 rounded border border-slate-300 px-2.5 py-1.5" />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!internFileName.trim() || !sem8.internship) return;
                          try {
                            await submitSem8InternshipDocumentApi(sem8.internship.id, { documentType: internDocType, fileName: internFileName });
                            setInternFileName('');
                            setSem8(await getMySem8StatusApi());
                            setToast('Internship document recorded.');
                          } catch (err) {
                            setToast(err instanceof Error ? err.message : 'Upload failed');
                          }
                        }}
                        className="rounded bg-[#0061F2] px-3 py-1.5 font-semibold text-white"
                      >
                        Upload
                      </button>
                    </div>
                  </div>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await submitSem8InternshipApi({
                          organizationName: internOrg,
                          roleTitle: internRole,
                          location: internLoc,
                          startDate: internStart,
                          endDate: internEnd,
                          durationWeeks: internWeeks,
                          externalMentorName: internMentor,
                          externalMentorContact: internContact,
                        });
                        setSem8(await getMySem8StatusApi());
                        setToast('Internship submitted.');
                      } catch (err) {
                        setToast(err instanceof Error ? err.message : 'Unable to submit internship');
                      }
                    }}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs"
                  >
                    <input aria-label="Organization" value={internOrg} onChange={(e) => setInternOrg(e.target.value)} placeholder="Organization" className="rounded border border-slate-300 px-2.5 py-1.5" required />
                    <input aria-label="Role" value={internRole} onChange={(e) => setInternRole(e.target.value)} placeholder="Role" className="rounded border border-slate-300 px-2.5 py-1.5" required />
                    <input aria-label="Location" value={internLoc} onChange={(e) => setInternLoc(e.target.value)} placeholder="Location" className="rounded border border-slate-300 px-2.5 py-1.5" />
                    <input aria-label="Duration Weeks" type="number" min={1} value={internWeeks} onChange={(e) => setInternWeeks(Number(e.target.value))} className="rounded border border-slate-300 px-2.5 py-1.5" />
                    <input aria-label="Start Date" type="date" value={internStart} onChange={(e) => setInternStart(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5" />
                    <input aria-label="End Date" type="date" value={internEnd} onChange={(e) => setInternEnd(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5" />
                    <input aria-label="Mentor Name" value={internMentor} onChange={(e) => setInternMentor(e.target.value)} placeholder="Mentor Name" className="rounded border border-slate-300 px-2.5 py-1.5" />
                    <input aria-label="Mentor Contact" value={internContact} onChange={(e) => setInternContact(e.target.value)} placeholder="Mentor Contact" className="rounded border border-slate-300 px-2.5 py-1.5" />
                    <button type="submit" className="sm:col-span-2 rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">Submit Internship</button>
                  </form>
                )}
              </Card>
            </div>
          )}

          {semMode !== 'FINAL_YEAR' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card title="Request Elective Change" topAccent="amber">
                <form onSubmit={(e) => void handleElectiveChangeSubmit(e)} className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Target Replacement Elective</label>
                    <Select value={reqNewElective} onChange={(e) => setReqNewElective(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                      <option value="">Select replacement elective...</option>
                      {dropdownElectives.map((s) => (
                        <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Reason for Request</label>
                    <textarea rows={2} value={reqReason} onChange={(e) => setReqReason(e.target.value)} placeholder="Explain academic rationale..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <button type="submit" disabled={busyAction === 'elective-change'} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                    Submit Elective Request
                  </button>
                </form>
              </Card>

              <Card title="My Elective & Academic Requests" topAccent="cyan">
                {(electives?.changeRequests ?? []).length === 0 && studentRequests.length === 0 ? (
                  <EmptyState title="No academic requests" description="Elective change or condonation requests appear here." />
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {(electives?.changeRequests ?? []).map((r) => (
                      <div key={r.id} className="rounded-lg border border-slate-200 p-3 space-y-1">
                        <div className="flex justify-between font-semibold">
                          <span>Elective Change: {r.currentSubject.code} → {r.requestedSubject.code}</span>
                          <Badge>{r.workflowStatus || r.status}</Badge>
                        </div>
                        <p className="text-slate-600">{r.reason}</p>
                        {r.remarks && <p className="text-[#0052CC]">Reviewer: {r.remarks}</p>}
                      </div>
                    ))}
                    {studentRequests.map((r) => (
                      <div key={r.id} className="rounded-lg border border-slate-200 p-3 space-y-1">
                        <div className="flex justify-between font-semibold">
                          <span>{r.type}</span>
                          <Badge>{r.status}</Badge>
                        </div>
                        <p className="text-slate-600">{r.reason}</p>
                        {r.remarks && <p className="text-[#0052CC]">Reviewer: {r.remarks}</p>}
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
          <SectionHeader title="Class & Examination Timetable" description="Published weekly class timetable from Admin and approved exam schedule from Examination Cell." />
          {(() => {
            const legacyMeta = timetable as unknown as { versionNumber?: number; publishedAt?: string | null } | null;
            const ttVersion = timetable?.version ?? (legacyMeta?.versionNumber ? { versionNumber: legacyMeta.versionNumber, publishedAt: legacyMeta.publishedAt } : null);
            const ttEntries = timetable?.entries ?? [];
            const ttPeriods = timetable?.periods ?? [];
            const publishedDateStr = typeof ttVersion?.publishedAt === 'string' ? ttVersion.publishedAt.slice(0, 10) : undefined;
            return (
          <Card
            title={`Weekly Class Timetable${ttVersion ? ` (v${ttVersion.versionNumber} · Published)` : ''}`}
            topAccent="blue"
            subtitle={publishedDateStr ? `Published ${publishedDateStr}` : undefined}
          >
            {ttEntries.length === 0 ? (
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
                  {ttEntries.map((e) => {
                    const pNums = e.periodNumbers ?? [];
                    const pFirst = pNums.length > 0 ? ttPeriods.find((p) => p.periodNumber === pNums[0]) : undefined;
                    const pLast = pNums.length > 0 ? ttPeriods.find((p) => p.periodNumber === pNums[pNums.length - 1]) : undefined;
                    const startLabel = pFirst?.startTime ?? e.startTime;
                    const endLabel = pLast?.endTime ?? e.endTime;
                    return (
                      <tr key={e.id}>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{e.dayOfWeek}</td>
                        <td className="px-4 py-2.5 font-mono">{startLabel && endLabel ? `${startLabel} - ${endLabel} ` : ''}{pNums.length > 0 ? `(P${pNums.join('+')})` : ''}</td>
                        <td className="px-4 py-2.5 font-medium">{e.subject?.code} — {e.subject?.name}</td>
                        <td className="px-4 py-2.5"><Badge tone={e.classType === 'LAB' || e.classType === 'PRACTICAL' ? 'purple' : 'blue'}>{e.classType}</Badge></td>
                        <td className="px-4 py-2.5">{e.faculty?.name}</td>
                        <td className="px-4 py-2.5 font-mono">{e.roomLabel}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </Card>
            );
          })()}

          <Card title="My Examination Schedule & Seating" topAccent="amber">
            {seatingSlots.length === 0 ? (
              <EmptyState title="No confirmed examination slots yet" description="Your published examination slots and allocated seats appear here." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Exam</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Shift</th>
                    <th className="px-4 py-2.5">Room & Seat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {seatingSlots.map((slot) => (
                    <tr key={slot.id}>
                      <td className="px-4 py-2.5">{slot.exam.name}</td>
                      <td className="px-4 py-2.5 font-medium">{slot.subject.code} — {slot.subject.name}</td>
                      <td className="px-4 py-2.5">{slot.date}</td>
                      <td className="px-4 py-2.5">{slot.shift}</td>
                      <td className="px-4 py-2.5 font-mono">
                        {slot.seatingAllocations[0] ? `${slot.seatingAllocations[0].room.roomNumber} (Seat ${slot.seatingAllocations[0].seatNumber})` : 'Pending'}
                      </td>
                    </tr>
                  ))}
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
            <StatCard loading={loading} tag="Overall" label="Attendance Average" value={hasAttendanceData ? `${overallAttPct}%` : '0%'} subtext={hasAttendanceData ? `Threshold: ${minAttendancePct}%` : 'No sessions conducted yet'} progress={overallAttPct} accent={!hasAttendanceData ? 'cyan' : overallAttPct >= minAttendancePct ? 'blue' : 'coral'} icon={<ClipboardCheck className="h-5 w-5" />} />
            <StatCard loading={loading} tag="Sessions" label="Classes Attended" value={`${attendance?.overall?.attended ?? 0} / ${attendance?.overall?.conducted ?? 0}`} subtext="Weighted across enrolled subjects" accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            <StatCard loading={loading} tag="Shortages" label="Subjects Below Threshold" value={(attendance?.subjects ?? []).filter((x) => x.shortage || (x.conducted > 0 && x.percentage < minAttendancePct)).length} subtext="Requires attention or condonation" accent={(attendance?.subjects ?? []).some((x) => x.shortage || (x.conducted > 0 && x.percentage < minAttendancePct)) ? 'coral' : 'cyan'} icon={<Bell className="h-5 w-5" />} />
          </div>
          <SectionHeader title="Subject-Wise Attendance (Read-Only)" description={`Live attendance fetched from PostgreSQL (threshold ${minAttendancePct}%). Contact Faculty for official corrections.`} />
          <Card title="Attendance Summary by Subject" topAccent="blue">
            {(attendance?.subjects ?? []).length === 0 ? (
              <EmptyState title="No attendance records yet" description="Faculty attendance sessions will appear here once submitted." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5 text-right">Conducted</th>
                    <th className="px-4 py-2.5 text-right">Attended</th>
                    <th className="px-4 py-2.5 text-right">Percentage</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {(attendance?.subjects ?? []).map((sub) => (
                    <tr key={sub.subject.id}>
                      <td className="px-4 py-2.5 font-medium">{sub.subject.code} — {sub.subject.name}</td>
                      <td className="px-4 py-2.5 text-right">{sub.conducted}</td>
                      <td className="px-4 py-2.5 text-right">{sub.attended}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{sub.percentage}%</td>
                      <td className="px-4 py-2.5">
                        {sub.conducted === 0 ? <Badge tone="slate">No Sessions</Badge> : <Badge tone={sub.shortage ? 'red' : 'green'}>{sub.shortage ? 'Shortage' : 'Sufficient'}</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>
        </div>
      )}

      {/* EXAMINATIONS & HALL TICKETS */}
      <KeepAliveTab active={tab === 'exams'}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Open" label="Applicable Examinations" value={applicableExams.length} subtext="Regular & Supplementary" accent="blue" icon={<Calendar className="h-5 w-5" />} />
            <StatCard tag="Registered" label="My Exam Applications" value={registrations.length} subtext="Synced with Accounts fee status" accent="amber" icon={<ClipboardCheck className="h-5 w-5" />} />
            <StatCard tag="Hall Tickets" label="Published Tickets" value={hallTickets.length} subtext="Official verified PDF copies" accent="green" icon={<Ticket className="h-5 w-5" />} />
          </div>

          <SectionHeader title="Examinations, Registration, Eligibility & Hall Tickets" description="All registration, eligibility verification, condonation, seating, and hall ticket flows are backed directly by Supabase." />

          <PublishedScheduleAndCalendarPanel persona="student" />
          <StudentExamGateAndSeatingPanel activeExamId={activeBackendExamId} refreshKey={examRefreshKey} onToast={setToast} />

          {hallTickets.length > 0 && (
            <Card title="My Published Hall Tickets" topAccent="green">
              <div className="space-y-2 text-xs">
                {hallTickets.map((ht) => (
                  <div key={ht.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                    <div>
                      <p className="font-bold text-slate-900">{ht.exam.name} — <span className="font-mono">{ht.ticketNumber}</span></p>
                      <p className="text-slate-600">Exam Window: {ht.exam.examStart} → {ht.exam.examEnd}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="green">{ht.status}</Badge>
                      {ht.signedUrl && (
                        <button
                          type="button"
                          onClick={() => void openProtectedFile(ht.signedUrl!, `${ht.ticketNumber}.pdf`)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white"
                        >
                          <Download className="h-3.5 w-3.5" /> Download PDF
                        </button>
                      )}
                      <button type="button" onClick={() => setTicketModal(ht)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700">
                        Details
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <div className="space-y-4">
            {applicableExams.length === 0 ? (
              <EmptyState title="No published examinations yet" description="Once the Examination Controller creates and opens registration, applicable exams appear here." />
            ) : (
              applicableExams.map((exam) => {
                const reg = registrations.find((r) => r.examId === exam.id);
                const eligList = eligibility.filter((el) => el.examId === exam.id);
                const examSubjects = (exam.subjects ?? []).map((s) => s.subject);
                const defaultSubIds = examSubjects.length > 0 ? examSubjects.map((s) => s.id) : enrolledSubjects.map((s) => s.id);
                const currentSelection = selectedExamSubjects[exam.id] ?? defaultSubIds;
                const examDue = dues.find((d) => d.category === 'EXAMINATION_FEE' && d.semesterId === exam.semesterId);
                const shortageRecords = eligList.filter((e) => e.attendancePct < e.requiredPct && (e.condonationStatus === 'NONE' || e.condonationStatus === 'REJECTED'));
                const pendingCond = studentRequests.find((r) => r.type === 'CONDONATION' && r.examId === exam.id && r.status === 'PENDING');

                return (
                  <Card
                    key={exam.id}
                    title={exam.name}
                    topAccent="blue"
                    subtitle={`${exam.type} Exam · Fee: ${formatPaiseInr(exam.examFeePaise)} · Window: ${exam.regStart} → ${exam.regEnd}`}
                    action={<Badge>{exam.status}</Badge>}
                  >
                    <div className="space-y-4 text-xs">
                      {!reg && exam.status === 'REGISTRATION_OPEN' && (
                        <div className="space-y-3 rounded-lg bg-slate-50 p-4 border border-slate-200">
                          <p className="font-semibold text-slate-800">Select Subjects for Examination Registration</p>
                          <div className="flex flex-wrap gap-2">
                            {(examSubjects.length > 0 ? examSubjects : enrolledSubjects).map((sub) => {
                              const checked = currentSelection.includes(sub.id);
                              return (
                                <label key={sub.id} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 cursor-pointer ${checked ? 'border-[#0061F2] bg-blue-50 text-[#0052CC]' : 'border-slate-200 bg-white'}`}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked ? currentSelection.filter((x) => x !== sub.id) : [...currentSelection, sub.id];
                                      setSelectedExamSubjects((p) => ({ ...p, [exam.id]: next }));
                                    }}
                                  />
                                  {sub.code} — {sub.name}
                                </label>
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {exam.examFeePaise > 0 ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busyAction === `reg-${exam.id}`}
                                  onClick={() => void handleExamRegister(exam.id, currentSelection, true)}
                                  className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                                >
                                  Register &amp; Pay Fee ({formatPaiseInr(exam.examFeePaise)})
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction === `reg-${exam.id}`}
                                  onClick={() => void handleExamRegister(exam.id, currentSelection, false)}
                                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700"
                                >
                                  Register Only (Pay Later)
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busyAction === `reg-${exam.id}`}
                                onClick={() => void handleExamRegister(exam.id, currentSelection, false)}
                                className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                              >
                                Submit Exam Registration
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {reg && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                          <div>
                            <p className="font-semibold text-slate-900">Application: <span className="font-mono">{reg.applicationNo}</span></p>
                            <p className="text-slate-600">{reg.subjectIds.length} subject(s) · Fee: {reg.feePaid ? 'Verified Paid' : 'Payment Required'}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge>{reg.status}</Badge>
                            {!reg.feePaid && examDue && examDue.outstandingPaise > 0 && (
                              <button type="button" onClick={() => void openRzpCheckout(examDue.id)} className="rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white">
                                Pay Exam Fee ({formatPaiseInr(examDue.outstandingPaise)})
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {eligList.length > 0 && (
                        <TableWrap>
                          <thead className="bg-slate-50 uppercase text-slate-500">
                            <tr>
                              <th className="px-3 py-2">Subject</th>
                              <th className="px-3 py-2 text-right">Attendance</th>
                              <th className="px-3 py-2">Fee Clearance</th>
                              <th className="px-3 py-2">Eligibility</th>
                              <th className="px-3 py-2">Condonation</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {eligList.map((el) => (
                              <tr key={el.id}>
                                <td className="px-3 py-2 font-medium">{el.subject.code} — {el.subject.name}</td>
                                <td className="px-3 py-2 text-right">{el.attendancePct}% / {el.requiredPct}%</td>
                                <td className="px-3 py-2"><Badge tone={el.feeCleared ? 'green' : 'red'}>{el.feeCleared ? 'Cleared' : 'Fee Due'}</Badge></td>
                                <td className="px-3 py-2"><Badge tone={isEligibilityPassingStatus(el.status) ? 'green' : 'red'}>{el.status}</Badge></td>
                                <td className="px-3 py-2">{el.condonationStatus}</td>
                              </tr>
                            ))}
                          </tbody>
                        </TableWrap>
                      )}

                      {shortageRecords.length > 0 && (
                        pendingCond ? (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-amber-900 font-medium">
                            Condonation request pending review ({pendingCond.submittedAt.slice(0, 10)}).
                          </div>
                        ) : (
                          <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3">
                            <p className="font-semibold text-amber-900">Request Attendance Condonation</p>
                            <textarea
                              rows={2}
                              value={condReasonByExam[exam.id] ?? ''}
                              onChange={(ev) => setCondReasonByExam((p) => ({ ...p, [exam.id]: ev.target.value }))}
                              placeholder="Enter medical or valid reason for attendance shortage..."
                              className="w-full rounded border border-amber-300 bg-white px-3 py-1.5"
                            />
                            <button
                              type="button"
                              disabled={busyAction === `cond-${exam.id}`}
                              onClick={() => void handleCondonationRequest(exam.id)}
                              className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                            >
                              Submit Condonation Request
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  </Card>
                );
              })
            )}
          </div>
      </KeepAliveTab>

      {/* RESULTS & MARKS MEMOS */}
      <KeepAliveTab active={tab === 'results'}>
          <SectionHeader title="Results, Official Marks Memos & Revaluation" description="Only verified, Admin-published marks and SGPA memos are visible." />

          <Card title="Published Results" topAccent="green">
            {results.length === 0 ? (
              <EmptyState
                title="Result awaiting publication"
                description="Your subject marks appear here after the Examination Controller verifies them and the Admin publishes the result."
              />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Exam</th>
                    <th className="px-4 py-2">Subject</th>
                    <th className="px-4 py-2 text-right">Total</th>
                    <th className="px-4 py-2">Grade</th>
                    <th className="px-4 py-2">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {results.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2">{r.exam?.name ?? '—'}</td>
                      <td className="px-4 py-2 font-medium">{r.subject?.code} — {r.subject?.name}</td>
                      <td className="px-4 py-2 text-right">{r.marksObtained}/{r.maxMarks}</td>
                      <td className="px-4 py-2 font-bold">{r.grade}</td>
                      <td className="px-4 py-2">
                        <Badge tone={r.passed === false ? 'red' : 'green'}>{r.passed === false ? 'Not Cleared' : 'Passed'}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <StudentSgpaMemosPanel refreshKey={examRefreshKey} />

          {revaluations.length > 0 && (
            <Card title="My Revaluation / Recount Requests" topAccent="cyan">
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Exam</th>
                    <th className="px-4 py-2">Subject</th>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2 text-center">Original → Revised</th>
                    <th className="px-4 py-2 text-center">Fee</th>
                    <th className="px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {revaluations.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2">{r.examination.name}</td>
                      <td className="px-4 py-2 font-medium">{r.subject.code} — {r.subject.name}</td>
                      <td className="px-4 py-2">{r.type}</td>
                      <td className="px-4 py-2 text-center">{r.originalMarks} → {r.revisedMarks ?? '—'}</td>
                      <td className="px-4 py-2 text-center"><Badge tone={r.feePaid ? 'green' : 'amber'}>{r.feePaid ? 'Paid' : formatPaiseInr(r.feeAmountPaise)}</Badge></td>
                      <td className="px-4 py-2"><Badge>{r.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
          )}

          {results.length > 0 && memos.length > 0 && (
            <Card title="Request Subject Revaluation or Recount" topAccent="blue">
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Exam</th>
                    <th className="px-4 py-2">Subject</th>
                    <th className="px-4 py-2 text-right">Total</th>
                    <th className="px-4 py-2">Grade</th>
                    <th className="px-4 py-2 text-center">Apply</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {results.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2">{r.exam.name}</td>
                      <td className="px-4 py-2 font-medium">{r.subject.code} — {r.subject.name}</td>
                      <td className="px-4 py-2 text-right">{r.marksObtained}/{r.maxMarks}</td>
                      <td className="px-4 py-2 font-bold">{r.grade}</td>
                      <td className="px-4 py-2 text-center space-x-2">
                        <button
                          type="button"
                          onClick={() => setRevalTarget({ examId: r.examId, subjectId: r.subjectId ?? r.subject.id, type: 'REVALUATION', label: `${r.subject.code} — ${r.subject.name}` })}
                          className="rounded border border-slate-300 px-2 py-1 font-semibold hover:bg-slate-50"
                        >
                          Revaluation
                        </button>
                        <button
                          type="button"
                          onClick={() => setRevalTarget({ examId: r.examId, subjectId: r.subjectId ?? r.subject.id, type: 'RECOUNT', label: `${r.subject.code} — ${r.subject.name}` })}
                          className="rounded border border-slate-300 px-2 py-1 font-semibold hover:bg-slate-50"
                        >
                          Recount
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
          )}
      </KeepAliveTab>

      {/* FEES & PAYMENTS */}
      {tab === 'fees' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard loading={loading} tag="Assigned" label="Total Fees Assigned" value={formatPaiseInr(totalAssignedPaise)} accent="blue" icon={<CreditCard className="h-5 w-5" />} />
            <StatCard loading={loading} tag="Paid" label="Verified Payments" value={formatPaiseInr(totalPaidPaise)} subtext={`${receipts.length} official receipt(s)`} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            <StatCard loading={loading} tag="Due" label="Outstanding Balance" value={formatPaiseInr(totalOutstandingPaise)} subtext={totalOutstandingPaise > 0 ? 'Pay securely below' : 'No dues pending'} accent={totalOutstandingPaise > 0 ? 'amber' : 'cyan'} icon={<FileText className="h-5 w-5" />} />
          </div>
          <SectionHeader title="Fees, Server-Verified Payments & Receipts" description="Every order and signature verification runs server-side on NestJS before fee clearance and receipt PDF creation." />

          <Card title="My Assigned Fee Dues" topAccent="amber">
            {dues.length === 0 ? (
              <EmptyState title="No fee dues assigned" description="Assigned semester, exam, condonation, or revaluation fees appear here." />
            ) : (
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
                  {dues.map((f) => (
                    <tr key={f.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{f.feeName}</td>
                      <td className="px-4 py-2.5">{f.category}</td>
                      <td className="px-4 py-2.5 text-right">{formatPaiseInr(f.assignedPaise)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatPaiseInr(f.outstandingPaise)}</td>
                      <td className="px-4 py-2.5">{f.dueDate}</td>
                      <td className="px-4 py-2.5"><Badge tone={f.status === 'PAID' ? 'green' : 'amber'}>{f.status}</Badge></td>
                      <td className="px-4 py-2.5 text-right">
                        {f.outstandingPaise > 0 ? (
                          <button
                            type="button"
                            disabled={busyAction === `order-${f.id}`}
                            onClick={() => void openRzpCheckout(f.id)}
                            className="rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                          >
                            {busyAction === `order-${f.id}` ? 'Starting...' : 'Pay Now'}
                          </button>
                        ) : (
                          <span className="text-emerald-700 font-medium">Cleared</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card title="Verified Payment Receipts" topAccent="green">
            {receipts.length === 0 ? (
              <EmptyState title="No receipts yet" description="Receipts appear once payment is verified server-side." />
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
                  {receipts.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">{r.receiptNumber}</td>
                      <td className="px-4 py-2.5">{r.feeName}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatPaiseInr(r.amountPaise)}</td>
                      <td className="px-4 py-2.5">{r.issuedAt.slice(0, 10)}</td>
                      <td className="px-4 py-2.5 text-right space-x-2">
                        {r.signedUrl && (
                          <a href={r.signedUrl} target="_blank" rel="noreferrer" className="rounded-lg bg-[#0061F2] px-2.5 py-1 font-semibold text-white">
                            Download PDF
                          </a>
                        )}
                        <button type="button" onClick={() => setReceiptModal(r)} className="rounded-lg border border-blue-200 bg-blue-50/50 px-2.5 py-1 font-semibold text-[#0052CC]">
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>

          {transactions.length > 0 && (
            <Card title="Payment Transaction History" topAccent="cyan">
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Gateway Ref</th>
                    <th className="px-4 py-2 text-right">Amount</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2">Initiated</th>
                    <th className="px-4 py-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-2 font-mono">{tx.gatewayTxId}</td>
                      <td className="px-4 py-2 text-right">{formatPaiseInr(tx.amountPaise)}</td>
                      <td className="px-4 py-2"><Badge tone={tx.status === 'SUCCESSFUL' || tx.status === 'RECONCILED' ? 'green' : tx.status === 'FAILED' ? 'red' : 'amber'}>{tx.status}</Badge></td>
                      <td className="px-4 py-2">{tx.initiatedAt.slice(0, 16).replace('T', ' ')}</td>
                      <td className="px-4 py-2 text-slate-500">{tx.reconciliationNote ?? '—'}{feeOrders.some((o) => o.transactionId === tx.id && o.refundId) ? ' (Refunded)' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
          )}
        </div>
      )}

      {/* ASSIGNMENTS & INTERNAL ASSESSMENT */}
      {tab === 'assignments' && (
        <div className="space-y-6">
          <SectionHeader
            title="Individual Assignments & Internal Assessment Marks"
            description={`Allowed formats: ${ASSIGNMENT_ALLOWED_FORMATS.slice(0, 10).join(', ').toUpperCase()}. Real files are stored securely in private storage.`}
          />
          <div className="space-y-4">
            {assignments.length === 0 ? (
              <EmptyState title="No assignments published yet" description="Published assignments from your subject faculty appear here." />
            ) : (
              assignments.map((item) => {
                const asgn = item.assignment;
                const latest = item.latestSubmission;
                const ev = item.publishedResult;
                return (
                  <Card
                    key={asgn.id}
                    title={`${asgn.title} (${asgn.subject.code})`}
                    subtitle={`Faculty: ${asgn.faculty.name} · Max Marks: ${asgn.maxMarks} · Component: ${asgn.internalComponent?.name ?? 'Internal'} · Deadline: ${item.effectiveDeadline}${item.recipient.individualDeadline ? ' (Extended)' : ''}`}
                    topAccent="blue"
                    action={<Badge tone={ev ? 'green' : item.recipient.submissionStatus === 'MISSING' ? 'red' : 'blue'}>{ev ? 'Evaluated' : item.recipient.submissionStatus}</Badge>}
                  >
                    <div className="space-y-3 text-xs">
                      <p className="text-slate-600">{asgn.description}</p>
                      {asgn.attachments.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-700">Materials:</span>
                          {asgn.attachments.map((att) => (
                            <a key={att.id} href={att.signedUrl ?? '#'} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded bg-blue-50 border border-blue-200 px-2.5 py-1 font-mono font-semibold text-[#0052CC]">
                              <Download className="h-3 w-3" /> {att.fileName}
                            </a>
                          ))}
                        </div>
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
                            <span>
                              Latest Upload: <strong className="font-mono">{latest.files[0]?.fileName ?? 'Submitted'}</strong> (v{latest.versionNumber})
                              {latest.files[0]?.signedUrl && (
                                <a href={latest.files[0].signedUrl} target="_blank" rel="noreferrer" className="ml-2 text-[#0061F2] underline">
                                  Download
                                </a>
                              )}
                            </span>
                          ) : (
                            <span>No submission uploaded yet.</span>
                          )}
                        </div>
                        {item.canSubmit && !ev && (
                          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0061F2] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0052CC]">
                            <Upload className="h-3.5 w-3.5" />
                            {busyAction === `asgn-${asgn.id}` ? 'Uploading...' : latest ? `Resubmit (v${latest.versionNumber + 1})` : 'Upload & Submit'}
                            <input
                              type="file"
                              disabled={busyAction === `asgn-${asgn.id}`}
                              accept={asgn.allowedFileTypes.map((ext) => `.${ext}`).join(',')}
                              onChange={(e) => void handleUploadAssignmentFile(item, e.target.files?.[0])}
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

          <Card title="Synced Subject Internal Assessment Marks" topAccent="cyan">
            {!iaData || iaData.results.length === 0 ? (
              <EmptyState title="No internal marks recorded yet" description="Published assignment evaluations and test components sync here." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Components</th>
                    <th className="px-4 py-2.5 text-right">Official Internal Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {iaData.results.map((res) => {
                    const subEntries = iaData.entries.filter((en) => en.subjectId === res.subjectId);
                    return (
                      <tr key={res.id}>
                        <td className="px-4 py-2.5 font-medium">{res.subject.code} — {res.subject.name}</td>
                        <td className="px-4 py-2.5 text-slate-600">{subEntries.map((e) => `${e.component.name}: ${e.marksAwarded}/${e.maxMarks}`).join(' · ') || 'Calculated'}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-[#0052CC]">{res.totalMarks} / {res.maxMarks}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </Card>
        </div>
      )}

      <KeepAliveTab active={tab === 'lab-records'}>
        <StudentLabRecords onToast={setToast} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'photocopy'}>
        <StudentPhotocopyRequests onToast={setToast} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'grace-marks'}>
        <StudentGraceMarks onToast={setToast} />
      </KeepAliveTab>

      {/* DOCUMENT SUBMISSIONS */}
      {tab === 'documents' && (
        <div className="space-y-6">
          <SectionHeader title="Document Submissions" description="Select an actual file to upload to Private Storage and submit for Faculty/Admin verification." />
          <div className="space-y-4">
            {docRequests.length === 0 ? (
              <EmptyState title="No document requests yet" description="Academic or departmental document requests appear here." />
            ) : (
              docRequests.map((req) => {
                const sub = docSubmissions.find((s) => s.requestId === req.id);
                return (
                  <Card
                    key={req.id}
                    title={req.title}
                    topAccent="coral"
                    subtitle={`${req.category} · Due: ${req.deadline} · Formats: ${req.allowedFormats} (Max ${req.maxSizeMb} MB)`}
                    action={<Badge tone={sub?.status === 'APPROVED' ? 'green' : sub?.status === 'REJECTED' ? 'red' : 'amber'}>{sub ? sub.status : 'PENDING'}</Badge>}
                  >
                    <p className="text-xs text-slate-600 mb-3">{req.description}</p>
                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      {sub ? (
                        <div className="text-slate-600">
                          Uploaded: <strong className="font-mono">{sub.fileName}</strong> ({sub.fileSizeKb} KB, v{sub.version})
                          {sub.signedUrl && (
                            <a href={sub.signedUrl} target="_blank" rel="noreferrer" className="ml-2 text-[#0061F2] underline">Download</a>
                          )}
                          {sub.remarks && <p className="text-rose-600 mt-0.5">Reviewer remarks: {sub.remarks}</p>}
                        </div>
                      ) : (
                        <span className="text-slate-500">No file submitted yet.</span>
                      )}
                      {(!sub || (sub.status === 'REJECTED' && sub.allowResubmit)) && (
                        <button
                          type="button"
                          onClick={() => {
                            setUploadReqId(req.id);
                            setUploadFile(null);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]"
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
          <SectionHeader title="Institutional Certificates" description="Official certificates generated and stored in Supabase Storage for your Student ID." />
          {certificates.length === 0 ? (
            <EmptyState title="No certificates issued yet" description="Certificates issued by Admin appear here for download." />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {certificates.map((c) => (
                <Card key={c.id} title={c.title} topAccent="cyan" subtitle={`Cert No: ${c.certificateNo} · Issued: ${c.issuedAt}`} action={<Badge tone="green">{c.type}</Badge>}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-slate-500 break-all">{c.fileName}</span>
                    <div className="flex flex-wrap gap-2">
                      {c.source === 'Uploaded' && c.signedUrl ? (
                        <button
                          type="button"
                          onClick={() => void openProtectedFile(c.signedUrl!, c.fileName)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white"
                        >
                          <Download className="h-3.5 w-3.5" /> Download PDF
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCertModal(c);
                            setTimeout(() => window.print(), 150);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#5B2324] px-3 py-1.5 font-semibold text-white hover:bg-[#481b1c]"
                        >
                          <Download className="h-3.5 w-3.5" /> Print / Save PDF
                        </button>
                      )}
                      <button type="button" onClick={() => setCertModal(c)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700">
                        Preview
                      </button>
                    </div>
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
          <SectionHeader title="Circulars & Notifications" description="Official institutional circulars and real-time notifications with persistent read state." />
          <div className="space-y-3">
            {beNotifications.length === 0 && circulars.length === 0 ? (
              <EmptyState title="No notifications yet" description="Official academic, fee, and examination alerts appear here." />
            ) : (
              beNotifications.map((n) => (
                <div key={n.id} className={`rounded-xl border p-4 bg-white shadow-xs ${!n.read ? 'border-l-4 border-l-[#0061F2] border-blue-200 bg-blue-50/20' : 'border-slate-200'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                      <Badge tone="blue">{n.type}</Badge>
                      {!n.read && <Badge tone="amber">Unread</Badge>}
                    </div>
                    <span className="text-xs text-slate-400">{n.createdAt.slice(0, 16).replace('T', ' ')} · {n.createdBy}</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">{n.message}</p>
                  {!n.read && (
                    <button type="button" onClick={() => void handleMarkNotifRead(n.id)} className="mt-2 text-xs font-semibold text-[#0061F2] hover:underline">
                      Mark as read
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ACADEMIC HISTORY */}
      {tab === 'history' && (
        <div className="space-y-6">
          <SectionHeader title="Academic History" description="Permanent student enrolment, examination registrations, marks, memos, and certificates from PostgreSQL." />
          {archiveData?.enrolments && archiveData.enrolments.length > 0 && (
            <Card title="Semester Enrolment Timeline" topAccent="blue">
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Enrolled Subjects</th>
                    <th className="px-4 py-2.5">Semesters Recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {archiveData.enrolments.map((en) => (
                    <tr key={en.id}>
                      <td className="px-4 py-2.5">{en.subjectEnrolments.map((se) => `${se.subject.code} (${se.subject.name})`).join(', ')}</td>
                      <td className="px-4 py-2.5">{en.semesterEnrolments.length} semester record(s)</td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
          )}
          <StudentSgpaMemosPanel refreshKey={examRefreshKey} />
        </div>
      )}

      {/* REAL FILE DOCUMENT UPLOAD MODAL (No typed demo filename) */}
      <Modal open={!!uploadReqId} onClose={() => { setUploadReqId(null); setUploadFile(null); }} title="Upload Student Document">
        <form onSubmit={(e) => void handleDocumentSubmit(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Select File to Upload (PDF / Document / Image)</label>
            <input
              type="file"
              required
              onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              className="w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#0052CC]"
            />
            {uploadFile && (
              <p className="mt-1.5 text-[11px] text-slate-600 font-mono">
                Selected: {uploadFile.name} ({Math.max(1, Math.ceil(uploadFile.size / 1024))} KB)
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setUploadReqId(null); setUploadFile(null); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium">
              Cancel
            </button>
            <button
              type="submit"
              disabled={!uploadFile || busyAction === 'doc-submit'}
              className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
            >
              {busyAction === 'doc-submit' ? 'Uploading...' : 'Submit File'}
            </button>
          </div>
        </form>
      </Modal>

      {/* BACKEND RAZORPAY CHECKOUT MODAL */}
      <Modal open={!!rzpOrder} onClose={closeRzpCheckout} title="Razorpay Secure Checkout" maxWidth="max-w-lg">
        {rzpOrder && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-[#0A2540] to-[#0B5FFF] p-4 text-white">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-widest text-white/70">
                  {rzpOrder.mode === 'dummy' ? 'Sandbox Simulation (Test Mode)' : 'Razorpay Live Checkout'}
                </p>
                <p className="truncate text-sm font-semibold">{rzpOrder.feeName}</p>
                <p className="truncate font-mono text-[10px] text-white/70">{rzpOrder.orderId}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-2xl font-bold">{formatPaiseInr(rzpOrder.amountPaise)}</p>
                <p className="text-[10px] text-white/70">Server Order Verified</p>
              </div>
            </div>

            {rzpOrder.mode === 'dummy' && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Development Sandbox Simulation: `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` are not configured in backend environment. Signatures are generated and verified strictly server-side.
              </div>
            )}

            {(rzpStage === 'qr' || rzpStage === 'scanning') && (
              <div className="space-y-3">
                {rzpOrder.mode === 'dummy' && (
                  <>
                    <div className="relative mx-auto w-fit">
                      <svg viewBox="0 0 21 21" className="h-44 w-44 rounded-lg border border-slate-200 bg-white">
                        {pseudoQrCells(rzpOrder.orderId, 21).flatMap((row, y) =>
                          row.map((on, x) => (on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#0f172a" /> : null)),
                        )}
                      </svg>
                      {rzpStage === 'scanning' && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg bg-white/70 backdrop-blur-[1px]">
                          <p className="animate-pulse font-semibold text-emerald-700">Requesting backend sandbox token…</p>
                        </div>
                      )}
                    </div>
                    <p className="truncate rounded border border-slate-200 bg-slate-50 px-2 py-1 text-center font-mono text-[10px] text-slate-600">
                      {toUpiUri(rzpOrder.orderId, Math.round(rzpOrder.amountPaise / 100))}
                    </p>
                  </>
                )}
                {rzpStage === 'qr' && (
                  <button type="button" onClick={startRzpScan} className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 font-semibold text-white hover:bg-emerald-700">
                    {rzpOrder.mode === 'dummy' ? 'Simulate Sandbox QR Scan (Backend)' : 'Pay with Razorpay Checkout'}
                  </button>
                )}
              </div>
            )}

            {rzpStage === 'confirm' && rzpPayment && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <p className="font-bold text-slate-900">Sandbox UPI Confirmation</p>
                  <Badge>{rzpPayment.upiRef}</Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Amount</span>
                  <strong className="text-base text-slate-900">{formatPaiseInr(rzpOrder.amountPaise)}</strong>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <button type="button" onClick={closeRzpCheckout} className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-600">
                    Cancel
                  </button>
                  <button type="button" onClick={() => void confirmRzpPay()} className="rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700">
                    Verify &amp; Complete Payment
                  </button>
                </div>
              </div>
            )}

            {rzpStage === 'processing' && (
              <div className="flex flex-col items-center gap-3 py-8">
                <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-[#0B5FFF]" />
                <p className="font-semibold text-slate-700">Verifying signature server-side…</p>
              </div>
            )}

            {rzpStage === 'success' && (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                <CheckCircle2 className="h-10 w-10 text-emerald-600" />
                <p className="text-base font-bold text-emerald-800">Payment Verified Server-Side</p>
                {rzpReceiptNo && <p className="font-mono font-semibold text-slate-900">Receipt: {rzpReceiptNo}</p>}
                <button type="button" onClick={closeRzpCheckout} className="mt-2 rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">Done</button>
              </div>
            )}

            {rzpStage === 'failed' && (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
                <p className="text-base font-bold text-rose-800">Payment Not Completed</p>
                <p className="text-slate-600">{rzpError}</p>
                <button type="button" onClick={closeRzpCheckout} className="mt-2 rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700">Close</button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* REVALUATION MODAL */}
      <Modal
        open={!!revalTarget}
        onClose={() => setRevalTarget(null)}
        title={revalTarget ? `${revalTarget.type} Request — ${revalTarget.label}` : 'Revaluation Request'}
        maxWidth="max-w-md"
      >
        {revalTarget && (
          <form className="space-y-3 text-xs" onSubmit={(e) => void handleRevaluationSubmit(e)}>
            <p className="text-slate-500">Submitting raises a revaluation/recount fee in Accounts. Pay it under Fees to forward to the Exam Cell.</p>
            <textarea
              value={revalReason}
              onChange={(e) => setRevalReason(e.target.value)}
              rows={3}
              placeholder="Optional reason..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRevalTarget(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
              <button type="submit" disabled={busyAction === 'reval'} className="rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white">Submit Request</button>
            </div>
          </form>
        )}
      </Modal>

      {/* RECEIPT DETAILS MODAL */}
      <Modal open={!!receiptModal} onClose={() => setReceiptModal(null)} title="Official Fee Receipt" maxWidth="max-w-lg">
        {receiptModal && (
          <div className="space-y-3 text-xs">
            <p><strong>Receipt No:</strong> <span className="font-mono">{receiptModal.receiptNumber}</span></p>
            <p><strong>Fee:</strong> {receiptModal.feeName} ({receiptModal.category})</p>
            <p><strong>Amount Paid:</strong> {formatPaiseInr(receiptModal.amountPaise)}</p>
            <p><strong>Issued Date:</strong> {receiptModal.issuedAt.slice(0, 10)}</p>
            {receiptModal.signedUrl && (
              <a href={receiptModal.signedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white">
                <Download className="h-3.5 w-3.5" /> Download Verified PDF Receipt
              </a>
            )}
          </div>
        )}
      </Modal>

      {/* HALL TICKET MODAL */}
      <Modal open={!!ticketModal} onClose={() => setTicketModal(null)} title="Examination Hall Ticket" maxWidth="max-w-lg">
        {ticketModal && (
          <div className="space-y-3 text-xs">
            <p><strong>Ticket Number:</strong> <span className="font-mono">{ticketModal.ticketNumber}</span></p>
            <p><strong>Examination:</strong> {ticketModal.exam.name} ({ticketModal.exam.type})</p>
            <p><strong>Student:</strong> {profile.name} ({profile.rollNumber})</p>
            <p><strong>Status:</strong> <Badge tone="green">{ticketModal.status}</Badge></p>
            {ticketModal.signedUrl && (
              <a href={ticketModal.signedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white">
                <Download className="h-3.5 w-3.5" /> Download Official Hall Ticket PDF
              </a>
            )}
          </div>
        )}
      </Modal>

      {/* CERTIFICATE MODAL */}
      <Modal open={!!certModal} onClose={() => setCertModal(null)} title="Institutional Certificate" maxWidth="max-w-3xl">
        {certModal && (
          <div className="space-y-4">
            <style>{`@page { size: A4 portrait; margin: 10mm; } @media print { html, body { width: 210mm !important; height: 297mm !important; margin: 0 !important; padding: 0 !important; background: #ffffff !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } body * { visibility: hidden !important; } #printable-certificate-area, #printable-certificate-area * { visibility: visible !important; } #printable-certificate-area { position: fixed !important; left: 0 !important; top: 0 !important; width: 190mm !important; min-height: 277mm !important; margin: 0 !important; padding: 0 !important; background: #ffffff !important; z-index: 99999 !important; display: flex !important; flex-direction: column !important; } #printable-certificate-area > div { flex: 1 1 auto !important; display: flex !important; flex-direction: column !important; } #printable-certificate-area > div > div { flex: 1 1 auto !important; display: flex !important; flex-direction: column !important; justify-content: space-between !important; } }`}</style>
            <div id="printable-certificate-area">
              <CertificatePreviewCard
                certificateNo={certModal.certificateNo}
                title={certModal.title}
                certificateType={certModal.type}
                issuedDate={certModal.issuedAt}
                studentName={profile.name}
                rollNumber={profile.rollNumber}
                registrationNumber={profile.registrationNumber}
                courseName={profile.course?.name}
                branchName={profile.branch?.name}
                academicYearLabel={profile.academicYear?.label}
                semesterLabel={profile.semester?.label}
                studentStatus={profile.status}
                mode={certModal.source === 'Uploaded' ? 'Uploaded' : 'Template'}
                uploadedFileName={certModal.fileName}
              />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {certModal.source === 'Uploaded' && certModal.signedUrl ? (
                <button
                  type="button"
                  onClick={() => void openProtectedFile(certModal.signedUrl!, certModal.fileName)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                >
                  <Download className="h-3.5 w-3.5" /> Download PDF
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#5B2324] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#481b1c]"
                >
                  <Download className="h-3.5 w-3.5" /> Print / Save as PDF
                </button>
              )}
              <button
                type="button"
                onClick={() => setCertModal(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              {certModal.signedUrl && (
                <a href={certModal.signedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  <Download className="h-3.5 w-3.5" /> Download Verified PDF Certificate
                </a>
              )}
            </div>
          </div>
        )}
      </Modal>
    </DashboardShell>
  );
}
