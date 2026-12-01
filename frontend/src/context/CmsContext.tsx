'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { INITIAL_CMS_STATE } from '@/data/seed';
import {
  computeAttendancePct,
  computeGrade,
  computeWeightedSessionTotals,
  DEFAULT_ATTENDANCE_STATUS_CONFIGS,
  DEFAULT_INITIAL_PASSWORD,
  evaluateDualEligibility,
  formatRollNumberFromConfig,
  getStudentOutstandingFee,
  uid,
  validateStudentRegistrationFields,
} from '@/lib/cmsUtils';
import {
  AttendanceSession,
  CmsState,
  EligibilityRecord,
  ExamStatus,
  GradeBand,
  MarksRecord,
  Role,
  Student,
  StudentImportBatch,
  StudentImportErrorItem,
  UserAccount,
} from '@/types/cms';

const STATE_KEY = 'ashoka_cms_state_v1';
const USER_KEY = 'ashoka_cms_user_v1';

interface CmsContextValue {
  state: CmsState;
  currentUser: UserAccount | null;
  hydrated: boolean;
  login: (email: string, password: string) => { ok: boolean; error?: string; user?: UserAccount };
  logout: () => void;
  changePassword: (currentPassword: string, newPassword: string) => { ok: boolean; message: string };
  resetDemoData: () => void;
  updateState: (updater: (prev: CmsState) => CmsState) => void;
  addAudit: (action: string, module: string, details: string) => void;
  markNotificationRead: (notifId: string) => void;
  getStudentSubjectAttendance: (studentId: string, subjectId: string) => { attended: number; conducted: number; pct: number };
  getStudentFeeSummary: (studentId: string) => { totalAssigned: number; totalPaid: number; outstanding: number; feeCleared: boolean };
  evaluateStudentExamEligibility: (
    examId: string,
    studentId: string,
    subjectIdsOverride?: string[]
  ) => {
    overallEligible: boolean;
    feeCleared: boolean;
    outstandingFeeAmount: number;
    blockedReason: string;
    subjectChecks: Array<{
      subjectId: string;
      attended: number;
      conducted: number;
      pct: number;
      requiredPct: number;
      status: EligibilityRecord['status'];
      reasonCode: string;
    }>;
  };
  processPayment: (feeRecordId: string, outcome: 'Successful' | 'Pending' | 'Failed') => string;
  reconcileTransaction: (txId: string, note?: string) => string;
  runEligibilityForExam: (examId: string) => number;
  registerStudentsBatch: (
    rows: Array<{
      name: string;
      institutionalEmail: string;
      mobile: string;
      dateOfBirth?: string;
      gender?: string;
      guardianName?: string;
      guardianMobile?: string;
      admissionNumber?: string;
      admissionDate?: string;
      admissionCategory?: string;
      previousQualification?: string;
      nationality?: string;
      address?: string;
      departmentId: string;
      courseId: string;
      branchId: string;
      batchId: string;
      academicYearId: string;
      semesterId: string;
      subjectIds?: string[];
    }>,
    bulkMeta?: { fileName: string; totalRows: number; preErrors?: StudentImportErrorItem[] }
  ) => { ok: boolean; created: Student[]; errors: StudentImportErrorItem[]; batch?: StudentImportBatch; message: string };
}

const CmsContext = createContext<CmsContextValue | null>(null);

export function CmsProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CmsState>(INITIAL_CMS_STATE);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const rawState = localStorage.getItem(STATE_KEY);
        if (rawState) {
          const parsed = JSON.parse(rawState) as Partial<CmsState>;
          const mergedSemesters = [
            ...INITIAL_CMS_STATE.semesters.filter(
              (s) => !(parsed.semesters ?? []).some((ps) => ps.id === s.id)
            ),
            ...(parsed.semesters ?? []),
          ].sort((a, b) => a.number - b.number);
          const mergedBatches = [
            ...INITIAL_CMS_STATE.batches.filter(
              (b) => !(parsed.batches ?? []).some((pb) => pb.id === b.id)
            ),
            ...(parsed.batches ?? []),
          ];
          const mergedSubjects = [
            ...INITIAL_CMS_STATE.subjects.filter(
              (s) => !(parsed.subjects ?? []).some((ps) => ps.id === s.id)
            ),
            ...(parsed.subjects ?? []),
          ];
          setState({
            ...INITIAL_CMS_STATE,
            ...parsed,
            semesters: mergedSemesters,
            batches: mergedBatches,
            subjects: mergedSubjects,
            rollNumberConfigs: parsed.rollNumberConfigs ?? INITIAL_CMS_STATE.rollNumberConfigs,
            studentImportBatches: parsed.studentImportBatches ?? INITIAL_CMS_STATE.studentImportBatches,
            timetablePeriods: parsed.timetablePeriods ?? INITIAL_CMS_STATE.timetablePeriods,
            classTimetableVersions: parsed.classTimetableVersions ?? INITIAL_CMS_STATE.classTimetableVersions,
            classTimetableEntries: parsed.classTimetableEntries ?? INITIAL_CMS_STATE.classTimetableEntries,
            timetableChangeRequests: parsed.timetableChangeRequests ?? INITIAL_CMS_STATE.timetableChangeRequests,
            examDayAttendance: parsed.examDayAttendance ?? INITIAL_CMS_STATE.examDayAttendance,
            settings: { ...INITIAL_CMS_STATE.settings, ...(parsed.settings ?? {}) },
          });
        }
        const rawUser = localStorage.getItem(USER_KEY);
        if (rawUser) {
          setCurrentUser(JSON.parse(rawUser));
        }
      } catch {
        // Fallback to initial seed on storage parse failure
      } finally {
        setHydrated(true);
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const updateState = (updater: (prev: CmsState) => CmsState) => {
    setState((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(STATE_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors in restricted environments
      }
      return next;
    });
  };

  const login = (email: string, password: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const user = state.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user) {
      return { ok: false, error: 'No account found with that institutional email.' };
    }
    if (!user.active) {
      return { ok: false, error: 'This account has been deactivated by an Administrator.' };
    }
    if (user.password !== password) {
      return { ok: false, error: 'Incorrect password. Please check your role credentials.' };
    }
    setCurrentUser(user);
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      // Ignore
    }
    return { ok: true, user };
  };

  const logout = () => {
    setCurrentUser(null);
    try {
      localStorage.removeItem(USER_KEY);
    } catch {
      // Ignore
    }
  };

  const changePassword = (currentPassword: string, newPassword: string) => {
    if (!currentUser) {
      return { ok: false, message: 'No authenticated user session found.' };
    }
    const trimmedNew = newPassword.trim();
    if (trimmedNew.length < 6) {
      return { ok: false, message: 'New password must be at least 6 characters.' };
    }
    const storedUser = state.users.find((u) => u.id === currentUser.id) ?? currentUser;
    if (storedUser.password !== currentPassword) {
      return { ok: false, message: 'Current password is incorrect.' };
    }
    if (trimmedNew === currentPassword) {
      return { ok: false, message: 'Choose a new password different from the default/current password.' };
    }
    const updatedUser: UserAccount = { ...storedUser, password: trimmedNew, mustResetPassword: false };
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === storedUser.id ? updatedUser : u)),
      auditLogs: [
        {
          id: uid('aud'),
          actor: storedUser.name,
          role: storedUser.role,
          action: 'USER_PASSWORD_RESET',
          module: 'Auth',
          details: `${storedUser.email} updated their login password`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    setCurrentUser(updatedUser);
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
    } catch {
      // Ignore
    }
    return { ok: true, message: 'Password updated successfully.' };
  };

  const resetDemoData = () => {
    setState(INITIAL_CMS_STATE);
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(INITIAL_CMS_STATE));
    } catch {
      // Ignore
    }
  };

  const nowStr = () => new Date().toISOString().slice(0, 16).replace('T', ' ');

  const addAudit = (action: string, module: string, details: string) => {
    const actor = currentUser?.name ?? 'System';
    const role = currentUser?.role ?? 'system';
    updateState((prev) => ({
      ...prev,
      auditLogs: [
        { id: uid('aud'), actor, role, action, module, details, timestamp: nowStr() },
        ...prev.auditLogs,
      ],
    }));
  };

  const markNotificationRead = (notifId: string) => {
    if (!currentUser) return;
    updateState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === notifId && !n.readBy.includes(currentUser.id)
          ? { ...n, readBy: [...n.readBy, currentUser.id] }
          : n
      ),
    }));
  };

  const getStudentSubjectAttendance = (studentId: string, subjectId: string) => {
    const sessions = state.attendanceSessions.filter(
      (s) => (s.status === 'Submitted' || s.status === 'Locked') && s.subjectId === subjectId && s.records[studentId]
    );
    const items = sessions.map((s) => ({
      status: s.records[studentId],
      periodCount: s.periodCount ?? 1,
    }));
    const res = computeWeightedSessionTotals(
      items,
      state.settings.attendanceStatusConfigs ?? DEFAULT_ATTENDANCE_STATUS_CONFIGS,
      state.settings.practicalCountingMode ?? 'PERIOD_WISE',
      state.settings.roundingMethod
    );
    return { attended: res.attended, conducted: res.conducted, pct: res.percentage };
  };

  const getStudentFeeSummary = (studentId: string) => {
    const records = state.studentFeeRecords.filter((f) => f.studentId === studentId);
    const totalAssigned = records.reduce((s, f) => s + f.assignedAmount, 0);
    const totalPaid = records.reduce((s, f) => s + f.paidAmount, 0);
    const outstanding = records.reduce((s, f) => s + Math.max(0, f.outstandingAmount), 0);
    return { totalAssigned, totalPaid, outstanding, feeCleared: outstanding <= 0 };
  };

  const evaluateStudentExamEligibility = (
    examId: string,
    studentId: string,
    subjectIdsOverride?: string[]
  ) => {
    const exam = state.examinations.find((e) => e.id === examId);
    const student = state.students.find((s) => s.id === studentId);
    const outstandingFeeAmount = getStudentOutstandingFee(state.studentFeeRecords, studentId);
    const feeCleared = outstandingFeeAmount <= 0;

    if (!exam || !student) {
      return {
        overallEligible: false,
        feeCleared,
        outstandingFeeAmount,
        blockedReason: !student ? 'Student record not found' : 'Examination not found',
        subjectChecks: [],
      };
    }

    const reg = state.examRegistrations.find((r) => r.examId === examId && r.studentId === studentId);
    const targetSubjectIds =
      subjectIdsOverride ??
      reg?.subjectIds ??
      student.enrolledSubjectIds.filter((sid) => exam.subjectIds.includes(sid));
    const subjectsToCheck = targetSubjectIds.length > 0 ? targetSubjectIds : exam.subjectIds;

    const subjectChecks = subjectsToCheck.map((subjectId) => {
      const existing = state.eligibilityRecords.find(
        (e) => e.examId === examId && e.studentId === studentId && e.subjectId === subjectId
      );
      const att = getStudentSubjectAttendance(studentId, subjectId);
      const reqPct = exam.type === 'Supplementary' ? 0 : exam.minAttendancePct;
      const canSitThisExam =
        student.status === 'Active' || (exam.type === 'Supplementary' && student.status === 'Passed Out');
      const isEnrolled =
        canSitThisExam &&
        (exam.type === 'Supplementary' || student.enrolledSubjectIds.includes(subjectId));
      const res = evaluateDualEligibility({
        attendancePct: att.pct,
        requiredPct: reqPct,
        outstandingFeeAmount,
        isOverridePaid: existing?.condonationStatus === 'Approved & Paid',
        isEnrolled,
      });
      return {
        subjectId,
        attended: att.attended,
        conducted: att.conducted,
        pct: att.pct,
        requiredPct: reqPct,
        status: res.status,
        reasonCode: res.reasonCode,
      };
    });

    const allSubjectsPass =
      subjectChecks.length > 0 &&
      subjectChecks.every((c) => c.status === 'Eligible' || c.status === 'Approved Override');
    const overallEligible =
      allSubjectsPass &&
      feeCleared &&
      (student.status === 'Active' || (exam.type === 'Supplementary' && student.status === 'Passed Out'));

    const hasAttendanceShortage = subjectChecks.some(
      (c) => c.reasonCode === 'ATTENDANCE_SHORTAGE' || c.reasonCode === 'ATTENDANCE_AND_FEE_BLOCK'
    );
    const blockedReason = overallEligible
      ? 'Eligible for Hall Ticket (Attendance & Fee Cleared)'
      : hasAttendanceShortage && !feeCleared
      ? `Attendance shortage below ${exam.minAttendancePct}% AND outstanding fee due (₹${outstandingFeeAmount})`
      : hasAttendanceShortage
      ? `Attendance shortage in ${subjectChecks.filter((c) => c.reasonCode.includes('ATTENDANCE')).length} subject(s)`
      : !feeCleared
      ? `Outstanding fee balance of ₹${outstandingFeeAmount} must be cleared in Accounts`
      : 'Student enrolment check failed';

    return {
      overallEligible,
      feeCleared,
      outstandingFeeAmount,
      blockedReason,
      subjectChecks,
    };
  };

  const syncStudentEligibilityWithFees = (
    eligibilityRecords: EligibilityRecord[],
    nextFeeRecords: CmsState['studentFeeRecords'],
    studentId: string,
    condonationPaid = false
  ): EligibilityRecord[] => {
    const nextOutstanding = getStudentOutstandingFee(nextFeeRecords, studentId);
    return eligibilityRecords.map((e) => {
      if (e.studentId !== studentId) return e;
      const nextCondonationStatus =
        condonationPaid && e.condonationStatus === 'Requested' ? ('Approved & Paid' as const) : e.condonationStatus;
      const res = evaluateDualEligibility({
        attendancePct: e.attendancePct,
        requiredPct: e.requiredPct,
        outstandingFeeAmount: nextOutstanding,
        isOverridePaid: nextCondonationStatus === 'Approved & Paid',
      });
      return {
        ...e,
        outstandingFeeAmount: nextOutstanding,
        feeCleared: res.feeCleared,
        condonationStatus: nextCondonationStatus,
        status: res.status,
        reasonCode: res.reasonCode,
      };
    });
  };

  const processPayment = (feeRecordId: string, outcome: 'Successful' | 'Pending' | 'Failed') => {
    const fee = state.studentFeeRecords.find((f) => f.id === feeRecordId);
    if (!fee) return 'Fee record not found.';
    const txId = uid('tx');
    const gwId = `GW-PAY-${Math.floor(100000 + Math.random() * 900000)}`;
    const evtId = `EVT-${Math.floor(100000 + Math.random() * 900000)}`;
    const receiptNo = outcome === 'Successful' ? `RCP-2026-${String(state.receipts.length + 1).padStart(4, '0')}` : undefined;
    const ts = nowStr();

    updateState((prev) => {
      const nextTransactions = [
        {
          id: txId,
          studentFeeRecordId: fee.id,
          studentId: fee.studentId,
          gatewayTxId: gwId,
          amount: fee.outstandingAmount,
          status: outcome,
          initiatedAt: ts,
          completedAt: outcome === 'Pending' ? undefined : ts,
          gatewayEventId: evtId,
          receiptNumber: receiptNo,
          reconciliationNote: outcome === 'Pending' ? 'Awaiting gateway settlement confirmation.' : undefined,
        },
        ...prev.transactions,
      ];

      const nextFeeRecords =
        outcome === 'Successful'
          ? prev.studentFeeRecords.map((f) =>
              f.id === fee.id
                ? { ...f, paidAmount: f.assignedAmount, outstandingAmount: 0, status: 'Paid' as const }
                : f
            )
          : prev.studentFeeRecords;

      const nextReceipts =
        outcome === 'Successful' && receiptNo
          ? [
              {
                id: uid('rcp'),
                receiptNumber: receiptNo,
                transactionId: txId,
                studentId: fee.studentId,
                feeName: fee.feeName,
                category: fee.category,
                amount: fee.outstandingAmount,
                issuedAt: ts.slice(0, 10),
              },
              ...prev.receipts,
            ]
          : prev.receipts;

      // Sync verified payment status to Examination registrations & Condonation if applicable
      const nextRegistrations =
        outcome === 'Successful' && fee.category === 'Examination Fee'
          ? prev.examRegistrations.map((r) =>
              r.studentId === fee.studentId && !r.feePaid
                ? { ...r, feePaid: true, transactionId: txId, status: 'Confirmed' as const }
                : r
            )
          : prev.examRegistrations;

      const nextEligibility =
        outcome === 'Successful'
          ? syncStudentEligibilityWithFees(
              prev.eligibilityRecords,
              nextFeeRecords,
              fee.studentId,
              fee.category === 'Condonation Fee'
            )
          : prev.eligibilityRecords;

      return {
        ...prev,
        transactions: nextTransactions,
        studentFeeRecords: nextFeeRecords,
        receipts: nextReceipts,
        examRegistrations: nextRegistrations,
        eligibilityRecords: nextEligibility,
        notifications: [
          {
            id: uid('notif'),
            title: outcome === 'Successful' ? `Payment Receipt ${receiptNo}` : `Payment ${outcome}`,
            message:
              outcome === 'Successful'
                ? `Payment of ₹${fee.outstandingAmount} for ${fee.feeName} verified (${gwId}).`
                : `Payment attempt (${gwId}) for ${fee.feeName} is currently ${outcome}.`,
            type: 'Fee',
            targetRoles: ['student', 'accounts'],
            targetStudentId: fee.studentId,
            createdBy: 'Accounts Payment Verification',
            createdAt: ts,
            readBy: [],
          },
          ...prev.notifications,
        ],
        auditLogs: [
          {
            id: uid('aud'),
            actor: currentUser?.name ?? 'Student',
            role: currentUser?.role ?? 'student',
            action: `PAYMENT_${outcome.toUpperCase()}`,
            module: 'Accounts',
            details: `${gwId} for ${fee.feeName} (₹${fee.outstandingAmount}) -> ${outcome}`,
            timestamp: ts,
          },
          ...prev.auditLogs,
        ],
      };
    });

    return outcome === 'Successful'
      ? `Payment verified (${gwId}). Receipt ${receiptNo} generated.`
      : outcome === 'Pending'
      ? `Payment is Pending (${gwId}). Accounts Reconciliation can verify settlement.`
      : `Payment Failed (${gwId}). No amount deducted; please retry.`;
  };

  const reconcileTransaction = (txId: string, note = 'Verified settlement via Accounts reconciliation') => {
    const tx = state.transactions.find((t) => t.id === txId);
    if (!tx) return 'Transaction not found.';
    const fee = state.studentFeeRecords.find((f) => f.id === tx.studentFeeRecordId);
    const ts = nowStr();
    const receiptNo = tx.receiptNumber ?? `RCP-2026-${String(state.receipts.length + 1).padStart(4, '0')}`;

    updateState((prev) => {
      const nextFeeRecords = prev.studentFeeRecords.map((f) =>
        f.id === tx.studentFeeRecordId
          ? { ...f, paidAmount: f.assignedAmount, outstandingAmount: 0, status: 'Paid' as const }
          : f
      );
      const nextEligibility = syncStudentEligibilityWithFees(
        prev.eligibilityRecords,
        nextFeeRecords,
        tx.studentId,
        fee?.category === 'Condonation Fee'
      );
      const nextRegistrations =
        fee?.category === 'Examination Fee'
          ? prev.examRegistrations.map((r) =>
              r.studentId === tx.studentId && !r.feePaid
                ? { ...r, feePaid: true, transactionId: tx.id, status: 'Confirmed' as const }
                : r
            )
          : prev.examRegistrations;

      return {
        ...prev,
        transactions: prev.transactions.map((t) =>
          t.id === txId
            ? {
                ...t,
                status: 'Reconciled' as const,
                completedAt: ts,
                receiptNumber: receiptNo,
                reconciliationNote: note,
              }
            : t
        ),
        studentFeeRecords: nextFeeRecords,
        examRegistrations: nextRegistrations,
        eligibilityRecords: nextEligibility,
        receipts: prev.receipts.some((r) => r.transactionId === txId)
          ? prev.receipts
          : [
              {
                id: uid('rcp'),
                receiptNumber: receiptNo,
                transactionId: tx.id,
                studentId: tx.studentId,
                feeName: fee?.feeName ?? 'Verified Fee Settlement',
                category: fee?.category ?? 'Semester Fee',
                amount: tx.amount,
                issuedAt: ts.slice(0, 10),
              },
              ...prev.receipts,
            ],
        notifications: [
          {
            id: uid('notif'),
            title: `Fee Reconciled & Receipt ${receiptNo}`,
            message: `Accounts verified payment ${tx.gatewayTxId} (₹${tx.amount}). Examination fee clearance updated.`,
            type: 'Fee',
            targetRoles: ['student', 'exam', 'accounts'],
            targetStudentId: tx.studentId,
            createdBy: currentUser?.name ?? 'Accounts Staff',
            createdAt: ts,
            readBy: [],
          },
          ...prev.notifications,
        ],
        auditLogs: [
          {
            id: uid('aud'),
            actor: currentUser?.name ?? 'Accounts Staff',
            role: currentUser?.role ?? 'accounts',
            action: 'RECONCILE_PAYMENT',
            module: 'Accounts',
            details: `Reconciled ${tx.gatewayTxId} (₹${tx.amount}) -> cleared fee & synced eligibility`,
            timestamp: ts,
          },
          ...prev.auditLogs,
        ],
      };
    });

    return `Reconciled ${tx.gatewayTxId}. Receipt ${receiptNo} issued and Exam Eligibility synced.`;
  };

  const runEligibilityForExam = (examId: string) => {
    const exam = state.examinations.find((e) => e.id === examId);
    if (!exam) return 0;
    const regs = state.examRegistrations.filter((r) => r.examId === examId && r.status === 'Confirmed');
    const cohortStudents = state.students.filter(
      (s) =>
        s.status === 'Active' &&
        s.courseId === exam.courseId &&
        s.branchId === exam.branchId &&
        s.semesterId === exam.semesterId
    );
    const regByStudent = new Map(regs.map((r) => [r.studentId, r]));
    const studentSubjectPairs: Array<{ studentId: string; subjectIds: string[] }> = [];
    const seenStudents = new Set<string>();

    regs.forEach((r) => {
      seenStudents.add(r.studentId);
      studentSubjectPairs.push({ studentId: r.studentId, subjectIds: r.subjectIds });
    });
    cohortStudents.forEach((s) => {
      if (!seenStudents.has(s.id)) {
        const enrolledExamSubjects = s.enrolledSubjectIds.filter((sid) => exam.subjectIds.includes(sid));
        if (enrolledExamSubjects.length > 0) {
          studentSubjectPairs.push({ studentId: s.id, subjectIds: enrolledExamSubjects });
        }
      }
    });

    const ts = nowStr();
    const evaluated: CmsState['eligibilityRecords'] = [];

    studentSubjectPairs.forEach(({ studentId, subjectIds }) => {
      const student = state.students.find((s) => s.id === studentId);
      const outstandingFeeAmount = getStudentOutstandingFee(state.studentFeeRecords, studentId);

      subjectIds.forEach((subId) => {
        const existing = state.eligibilityRecords.find(
          (e) => e.examId === examId && e.studentId === studentId && e.subjectId === subId
        );
        const sessions = state.attendanceSessions.filter(
          (s) => (s.status === 'Submitted' || s.status === 'Locked') && s.subjectId === subId && s.records[studentId]
        );
        const conducted = sessions.length;
        const attended = sessions.filter((s) => s.records[studentId] === 'Present').length;
        const pct = computeAttendancePct(attended, conducted, state.settings.roundingMethod);
        const reqPct = exam.type === 'Supplementary' ? 0 : exam.minAttendancePct;
        const canSitThisExam =
          Boolean(student) &&
          (student!.status === 'Active' || (exam.type === 'Supplementary' && student!.status === 'Passed Out'));
        const isEnrolled =
          canSitThisExam &&
          (exam.type === 'Supplementary' || student!.enrolledSubjectIds.includes(subId));
        const res = evaluateDualEligibility({
          attendancePct: pct,
          requiredPct: reqPct,
          outstandingFeeAmount,
          isOverridePaid: existing?.condonationStatus === 'Approved & Paid',
          isEnrolled,
        });

        evaluated.push({
          id: existing?.id ?? uid('elig'),
          examId,
          studentId,
          subjectId: subId,
          attendedClasses: attended,
          conductedClasses: conducted,
          attendancePct: pct,
          requiredPct: reqPct,
          outstandingFeeAmount,
          feeCleared: res.feeCleared,
          status: res.status,
          reasonCode: regByStudent.has(studentId) ? res.reasonCode : res.reasonCode,
          condonationStatus: existing?.condonationStatus ?? 'None',
          evaluatedAt: ts,
          approvedBy: existing?.approvedBy,
        });
      });
    });

    updateState((prev) => ({
      ...prev,
      eligibilityRecords: [
        ...prev.eligibilityRecords.filter((e) => e.examId !== examId),
        ...evaluated,
      ],
      examinations: prev.examinations.map((e) =>
        e.id === examId && (e.status === 'Registration Closed' || e.status === 'Registration Open')
          ? { ...e, status: 'Eligibility Evaluated' as ExamStatus }
          : e
      ),
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Exam Admin',
          role: currentUser?.role ?? 'exam',
          action: 'RUN_ELIGIBILITY_ENGINE',
          module: 'Examinations',
          details: `Evaluated ${evaluated.length} dual-condition (Attendance >= ${exam.minAttendancePct}% & Fee Clearance) records for ${exam.name}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));

    return evaluated.length;
  };

  const registerStudentsBatch: CmsContextValue['registerStudentsBatch'] = (rows, bulkMeta) => {
    const ts = nowStr();
    const created: Student[] = [];
    const errors: StudentImportErrorItem[] = [...(bulkMeta?.preErrors ?? [])];

    updateState((prev) => {
      const nextConfigs = prev.rollNumberConfigs.map((c) => ({ ...c }));
      const existingEmails = new Set(prev.students.map((s) => s.institutionalEmail.toLowerCase()));
      const existingRolls = new Set(prev.students.map((s) => s.rollNumber));
      const existingAdmNos = new Set(
        prev.students.map((s) => s.admissionNumber).filter((x): x is string => Boolean(x))
      );
      const nextStudents = [...prev.students];
      const nextUsers = [...prev.users];

      rows.forEach((row, idx) => {
        const check = validateStudentRegistrationFields({
          name: row.name,
          email: row.institutionalEmail,
          mobile: row.mobile,
        });
        if (!check.valid) {
          errors.push({ rowNumber: idx + 1, field: check.field!, message: check.message!, name: row.name, email: row.institutionalEmail });
          return;
        }
        const email = row.institutionalEmail.trim().toLowerCase();
        if (existingEmails.has(email)) {
          errors.push({ rowNumber: idx + 1, field: 'email', message: `Duplicate email: ${email}`, name: row.name, email });
          return;
        }
        if (row.admissionNumber && existingAdmNos.has(row.admissionNumber.trim())) {
          errors.push({ rowNumber: idx + 1, field: 'admissionNumber', message: `Duplicate admission no: ${row.admissionNumber}`, name: row.name, email });
          return;
        }
        const ay = prev.academicYears.find((x) => x.id === row.academicYearId);
        const crs = prev.courses.find((x) => x.id === row.courseId);
        const br = prev.branches.find((x) => x.id === row.branchId);
        const sem = prev.semesters.find((x) => x.id === row.semesterId);
        const bat = prev.batches.find((x) => x.id === row.batchId);
        if (!ay || !crs || !br || !sem || !bat) {
          errors.push({ rowNumber: idx + 1, field: 'academic', message: 'Invalid academic structure mapping', name: row.name, email });
          return;
        }

        const cfg = nextConfigs.find(
          (c) => c.active && c.academicYearId === row.academicYearId && c.courseId === row.courseId && c.branchId === row.branchId
        );
        let roll = '';
        if (cfg) {
          try {
            roll = formatRollNumberFromConfig(cfg, cfg.nextSequence);
            cfg.nextSequence += 1;
          } catch (err) {
            errors.push({ rowNumber: idx + 1, field: 'rollNumber', message: err instanceof Error ? err.message : 'Roll sequence limit', name: row.name, email });
            return;
          }
        } else {
          roll = `ASH26-${br.code}-${String(nextStudents.length + 1).padStart(3, '0')}`;
        }
        if (existingRolls.has(roll)) {
          errors.push({ rowNumber: idx + 1, field: 'rollNumber', message: `Roll number conflict: ${roll}`, name: row.name, email });
          return;
        }

        const coreSubIds = prev.subjects
          .filter((s) => s.branchId === row.branchId && s.semesterId === row.semesterId && !s.isElective)
          .map((s) => s.id);
        const stuId = uid('stu');
        const newStu: Student = {
          id: stuId,
          rollNumber: roll,
          registrationNumber: `REG2026${String(1000 + nextStudents.length + 1)}`,
          admissionNumber: row.admissionNumber?.trim() || undefined,
          admissionDate: row.admissionDate || ts.slice(0, 10),
          admissionCategory: row.admissionCategory || 'Merit',
          name: row.name.trim(),
          dateOfBirth: row.dateOfBirth,
          gender: row.gender,
          nationality: row.nationality || 'Indian',
          institutionalEmail: email,
          personalEmail: email,
          mobile: row.mobile.trim(),
          emergencyContactName: row.guardianName?.trim() || 'Pending Update',
          emergencyContactRelation: 'Guardian',
          emergencyContactNumber: row.guardianMobile?.trim() || 'Pending Update',
          address: row.address?.trim() || 'Campus Hostel',
          guardianName: row.guardianName?.trim(),
          guardianMobile: row.guardianMobile?.trim(),
          previousQualification: row.previousQualification?.trim(),
          departmentId: row.departmentId || crs.departmentId,
          courseId: row.courseId,
          branchId: row.branchId,
          batchId: row.batchId,
          academicYearId: row.academicYearId,
          semesterId: row.semesterId,
          status: 'Active',
          aadhaarMasked: 'XXXX-XXXX-0000',
          enrolledSubjectIds: row.subjectIds && row.subjectIds.length > 0 ? row.subjectIds : coreSubIds,
          profileHistory: [
            {
              id: uid('ph'),
              field: 'Registration',
              previousValue: 'None',
              newValue: `${roll} (${ay.label} · ${br.code})`,
              modifiedBy: currentUser?.name ?? 'Admin',
              modifiedAt: ts,
            },
          ],
          statusHistory: [],
        };

        existingEmails.add(email);
        existingRolls.add(roll);
        if (newStu.admissionNumber) existingAdmNos.add(newStu.admissionNumber);
        nextStudents.unshift(newStu);
        created.push(newStu);

        if (!nextUsers.some((u) => u.email.toLowerCase() === email)) {
          nextUsers.push({
            id: uid('usr'),
            email,
            password: DEFAULT_INITIAL_PASSWORD,
            mustResetPassword: true,
            name: newStu.name,
            gender: newStu.gender,
            role: 'student',
            refId: stuId,
            active: true,
            permissions: ['student.self.view', 'student.self.edit_contact', 'exam.register', 'fee.pay'],
          });
        }
      });

      const batchRecord: StudentImportBatch | undefined = bulkMeta
        ? {
            id: uid('imp'),
            fileName: bulkMeta.fileName,
            uploadedBy: currentUser?.name ?? 'Admin',
            uploadedAt: ts,
            totalRows: bulkMeta.totalRows,
            validCount: rows.length,
            importedCount: created.length,
            failedCount: errors.length,
            status: 'Confirmed',
            errors,
          }
        : undefined;

      return {
        ...prev,
        students: nextStudents,
        users: nextUsers,
        rollNumberConfigs: nextConfigs,
        studentImportBatches: batchRecord ? [batchRecord, ...prev.studentImportBatches] : prev.studentImportBatches,
        auditLogs:
          created.length > 0
            ? [
                {
                  id: uid('aud'),
                  actor: currentUser?.name ?? 'Admin',
                  role: currentUser?.role ?? 'admin',
                  action: bulkMeta ? 'BULK_IMPORT_STUDENTS' : 'REGISTER_STUDENT',
                  module: 'Student Management',
                  details: bulkMeta
                    ? `Imported ${created.length}/${bulkMeta.totalRows} student(s) from ${bulkMeta.fileName}`
                    : `Registered ${created[0].name} (${created[0].rollNumber}) with Student login account`,
                  timestamp: ts,
                },
                ...prev.auditLogs,
              ]
            : prev.auditLogs,
      };
    });

    if (created.length === 0) {
      return {
        ok: false,
        created,
        errors,
        message: errors[0]?.message ?? 'No valid student records could be created.',
      };
    }
    return {
      ok: true,
      created,
      errors,
      message: bulkMeta
        ? `Imported ${created.length} student(s); ${errors.length} failed row(s). Initial password: ${DEFAULT_INITIAL_PASSWORD}`
        : `Registered ${created[0].name} (${created[0].rollNumber}) and provisioned login account (Initial password: ${DEFAULT_INITIAL_PASSWORD}).`,
    };
  };

  return (
    <CmsContext.Provider
      value={{
        state,
        currentUser,
        hydrated,
        login,
        logout,
        changePassword,
        resetDemoData,
        updateState,
        addAudit,
        markNotificationRead,
        getStudentSubjectAttendance,
        getStudentFeeSummary,
        evaluateStudentExamEligibility,
        processPayment,
        reconcileTransaction,
        runEligibilityForExam,
        registerStudentsBatch,
      }}
    >
      {children}
    </CmsContext.Provider>
  );
}

export function useCms() {
  const ctx = useContext(CmsContext);
  if (!ctx) throw new Error('useCms must be used within CmsProvider');
  return ctx;
}

export function roleDashboardPath(role: Role): string {
  const map: Record<Role, string> = {
    student: '/student',
    faculty: '/faculty',
    exam: '/examination',
    accounts: '/accounts',
    admin: '/admin',
  };
  return map[role];
}

export function createMarksEntry(
  examId: string,
  studentId: string,
  subjectId: string,
  marksObtained: number,
  maxMarks: number,
  status: MarksRecord['status'] = 'Draft',
  importBatchId?: string,
  gradeBands?: GradeBand[]
): MarksRecord {
  const { grade } = computeGrade(marksObtained, maxMarks, gradeBands);
  return {
    id: uid('mrk'),
    examId,
    studentId,
    subjectId,
    maxMarks,
    marksObtained,
    grade,
    status,
    importBatchId,
  };
}

export type { AttendanceSession };
