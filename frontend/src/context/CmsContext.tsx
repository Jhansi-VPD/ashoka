'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { INITIAL_CMS_STATE } from '@/data/seed';
import { computeAttendancePct, computeGrade, uid } from '@/lib/cmsUtils';
import {
  AttendanceSession,
  CmsState,
  ExamStatus,
  MarksRecord,
  Role,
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
  resetDemoData: () => void;
  updateState: (updater: (prev: CmsState) => CmsState) => void;
  addAudit: (action: string, module: string, details: string) => void;
  markNotificationRead: (notifId: string) => void;
  getStudentSubjectAttendance: (studentId: string, subjectId: string) => { attended: number; conducted: number; pct: number };
  processPayment: (feeRecordId: string, outcome: 'Successful' | 'Pending' | 'Failed') => string;
  runEligibilityForExam: (examId: string) => number;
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
          setState(JSON.parse(rawState));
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
      (s) => s.status === 'Submitted' && s.subjectId === subjectId && s.records[studentId]
    );
    const conducted = sessions.length;
    const attended = sessions.filter((s) => s.records[studentId] === 'Present').length;
    return {
      attended,
      conducted,
      pct: computeAttendancePct(attended, conducted, state.settings.roundingMethod),
    };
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
        outcome === 'Successful' && fee.category === 'Condonation Fee'
          ? prev.eligibilityRecords.map((e) =>
              e.studentId === fee.studentId && e.condonationStatus === 'Requested'
                ? {
                    ...e,
                    status: 'Approved Override' as const,
                    condonationStatus: 'Approved & Paid' as const,
                    reasonCode: 'CONDONATION_PAID_AND_APPROVED',
                  }
                : e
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

  const runEligibilityForExam = (examId: string) => {
    const exam = state.examinations.find((e) => e.id === examId);
    if (!exam) return 0;
    const regs = state.examRegistrations.filter((r) => r.examId === examId && r.status === 'Confirmed');
    const ts = nowStr();
    const evaluated: CmsState['eligibilityRecords'] = [];

    regs.forEach((reg) => {
      reg.subjectIds.forEach((subId) => {
        const existing = state.eligibilityRecords.find(
          (e) => e.examId === examId && e.studentId === reg.studentId && e.subjectId === subId
        );
        const sessions = state.attendanceSessions.filter(
          (s) => s.status === 'Submitted' && s.subjectId === subId && s.records[reg.studentId]
        );
        const conducted = sessions.length;
        const attended = sessions.filter((s) => s.records[reg.studentId] === 'Present').length;
        const pct = computeAttendancePct(attended, conducted, state.settings.roundingMethod);
        const reqPct = exam.type === 'Supplementary' ? 0 : exam.minAttendancePct;
        const isOverridePaid = existing?.condonationStatus === 'Approved & Paid';
        const eligible = pct >= reqPct || isOverridePaid;

        evaluated.push({
          id: existing?.id ?? uid('elig'),
          examId,
          studentId: reg.studentId,
          subjectId: subId,
          attendedClasses: attended,
          conductedClasses: conducted,
          attendancePct: pct,
          requiredPct: reqPct,
          status: isOverridePaid ? 'Approved Override' : eligible ? 'Eligible' : 'Ineligible',
          reasonCode: isOverridePaid
            ? 'CONDONATION_PAID_AND_APPROVED'
            : eligible
            ? 'MEETS_THRESHOLD'
            : 'ATTENDANCE_SHORTAGE',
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
          details: `Evaluated ${evaluated.length} subject-wise eligibility records for ${exam.name}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));

    return evaluated.length;
  };

  return (
    <CmsContext.Provider
      value={{
        state,
        currentUser,
        hydrated,
        login,
        logout,
        resetDemoData,
        updateState,
        addAudit,
        markNotificationRead,
        getStudentSubjectAttendance,
        processPayment,
        runEligibilityForExam,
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
  importBatchId?: string
): MarksRecord {
  const { grade } = computeGrade(marksObtained, maxMarks);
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
