'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { INITIAL_CMS_STATE } from '@/data/seed';
import {
  type BackendAuthUser,
  authLoginApi,
  ensureBackendSession,
  getPortalStateApi,
  getStoredApiToken,
  loginBackend,
  logoutBackend,
  mapBackendRoleToFrontend,
  setStoredApiToken,
  syncPortalStateApi,
} from '@/lib/apiClient';
import {
  computeAttendancePct,
  computeGrade,
  computeInternalAssessmentSummary,
  computeWeightedSessionTotals,
  DEFAULT_ATTENDANCE_STATUS_CONFIGS,
  DEFAULT_INITIAL_PASSWORD,
  defaultCurriculumSemesterType,
  dummyRazorpaySignature,
  evaluateDualEligibility,
  formatRollNumberFromConfig,
  getStudentOutstandingFee,
  isNotificationVisibleToUser,
  uid,
  validateElectiveSelectionClient,
  validateStudentRegistrationFields,
} from '@/lib/cmsUtils';
import {
  AttendanceSession,
  CmsState,
  CurriculumSemesterType,
  EligibilityRecord,
  ExamRegistration,
  ExamStatus,
  GradeBand,
  MarksRecord,
  NotificationChannelsConfig,
  NotificationDelivery,
  PaymentOrder,
  RevaluationRequest,
  RevaluationType,
  Role,
  Student,
  StudentFeeRecord,
  StudentImportBatch,
  StudentImportErrorItem,
  UserAccount,
} from '@/types/cms';

const STATE_KEY = 'ashoka_cms_state_v1';
const USER_KEY = 'ashoka_cms_user_v1';

interface CmsContextValue {
  state: CmsState;
  currentUser: UserAccount | null;
  backendUser: BackendAuthUser | null;
  theme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark') => void;
  apiToken: string | null;
  hydrated: boolean;
  login: (email: string, password: string) => { ok: boolean; error?: string; user?: UserAccount };
  loginWithBackend: (email: string, password: string) => Promise<{ ok: boolean; error?: string; user?: UserAccount }>;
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
  createRazorpayOrder: (feeRecordId: string, feeOverride?: StudentFeeRecord) => { ok: boolean; message?: string; order?: PaymentOrder };
  simulateQrScan: (
    orderId: string
  ) => {
    ok: boolean;
    message?: string;
    payment?: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string; upiRef: string };
  };
  verifyRazorpayPayment: (orderId: string, paymentId: string, signature: string) => { ok: boolean; message: string; receiptNumber?: string };
  refundPayment: (orderId: string, amount?: number, reason?: string) => { ok: boolean; message: string };
  requestRevaluation: (input: { examId: string; subjectId: string; type: RevaluationType; reason?: string }) => { ok: boolean; message: string };
  reviewRevaluation: (id: string, decision: 'Approved' | 'Rejected', remarks?: string) => { ok: boolean; message: string };
  completeRevaluation: (id: string, revisedMarks: number) => { ok: boolean; message: string };
  dispatchNotification: (notificationId: string) => { ok: boolean; message: string; delivered: number; skipped: number };
  reconcileTransaction: (txId: string, note?: string) => string;
  runEligibilityForExam: (examId: string) => number;
  publishAssignmentEvaluation: (evaluationId: string, actorName?: string) => { ok: boolean; message: string };
  syncInternalComponentEntry: (input: {
    componentId: string;
    studentId: string;
    subjectId: string;
    semesterId: string;
    sourceAssignmentId?: string;
    maxMarks: number;
    marksAwarded: number;
    remarks?: string;
    actorName: string;
  }) => void;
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
  createCurriculumStructure: (input: { academicYearId: string; courseId: string; branchId?: string; regulationName: string; name: string }) => { ok: boolean; message: string };
  updateCurriculumSemester: (id: string, patch: Partial<{
    structureType: CurriculumSemesterType;
    hasCoreSubjects: boolean;
    hasElectives: boolean;
    hasMajorProject: boolean;
    hasInternship: boolean;
    minElectives: number;
    maxElectives: number;
    selectionStartDate: string;
    selectionEndDate: string;
    changeDeadlineDate: string;
    notes: string;
  }>) => void;
  createElectiveGroup: (input: {
    curriculumSemesterId: string;
    name: string;
    minSelections: number;
    maxSelections: number;
    selectionStartDate?: string;
    selectionEndDate?: string;
    changeDeadlineDate?: string;
  }) => { ok: boolean; message: string };
  addElectiveOption: (input: {
    electiveGroupId: string;
    subjectId: string;
    facultyId?: string;
    maxCapacity?: number;
    prerequisiteSubjectIds?: string[];
  }) => { ok: boolean; message: string };
  submitStudentElectiveSelection: (input: { studentId: string; electiveGroupId: string; optionIds: string[] }) => { ok: boolean; message: string };
  confirmElectiveSelections: (electiveGroupId?: string) => { ok: boolean; count: number; message: string };
  submitElectiveChangeRequest: (input: {
    studentId: string;
    electiveGroupId?: string;
    currentSubjectId: string;
    requestedSubjectId: string;
    reason: string;
  }) => { ok: boolean; message: string };
  reviewElectiveChangeRequest: (requestId: string, approve: boolean, remarks?: string) => { ok: boolean; message: string };
  submitMajorProject: (input: { studentId: string; title: string; description: string; domain?: string }) => { ok: boolean; message: string };
  assignProjectSupervisor: (majorProjectId: string, facultyId: string) => { ok: boolean; message: string };
  addProjectMilestone: (majorProjectId: string, input: { title: string; description?: string; dueDate?: string }) => void;
  submitProjectDeliverable: (majorProjectId: string, input: { submissionType: 'PROPOSAL' | 'PROGRESS' | 'DELIVERABLE' | 'FINAL_REPORT'; fileName: string; notes?: string }) => void;
  addProjectReview: (majorProjectId: string, input: { facultyId: string; milestoneId?: string; reviewDate: string; feedback: string; progressPct: number; status: 'Satisfactory' | 'Needs Revision' | 'Approved' }) => void;
  evaluateMajorProject: (majorProjectId: string, input: { marksAwarded: number; maxMarks: number; remarks?: string; componentId?: string }) => { ok: boolean; message: string };
  submitInternshipRecord: (input: {
    studentId: string;
    organizationName: string;
    roleTitle: string;
    location?: string;
    startDate: string;
    endDate: string;
    durationWeeks: number;
    externalMentorName?: string;
    externalMentorContact?: string;
  }) => { ok: boolean; message: string };
  verifyInternshipRecord: (internshipId: string, verified: boolean, facultyId?: string) => { ok: boolean; message: string };
  submitInternshipDocument: (internshipId: string, input: { documentType: 'OFFER_LETTER' | 'PROGRESS_LOG' | 'COMPLETION_CERTIFICATE' | 'FINAL_REPORT'; fileName: string; notes?: string }) => void;
  evaluateInternshipRecord: (internshipId: string, input: { supervisorMarks: number; vivaMarks: number; reportMarks: number; maxMarks: number; feedback?: string; finalized: boolean; componentId?: string }) => { ok: boolean; message: string };
  focusedCalendarId: string | null;
  setFocusedCalendarId: (id: string | null) => void;
}

const CmsContext = createContext<CmsContextValue | null>(null);

function mergeById<T extends { id: string }>(initial: T[], persisted?: T[]): T[] {
  const saved = persisted ?? [];
  return [...initial.filter((item) => !saved.some((p) => p.id === item.id)), ...saved];
}

function mergeParsedCmsState(parsed: Partial<CmsState>): CmsState {
  const loadedUsers = [
    ...INITIAL_CMS_STATE.users.filter((u) => !(parsed.users ?? []).some((pu) => pu.id === u.id)),
    ...(parsed.users ?? []).filter((u) => u.id !== 'usr-college-admin'),
  ];
  const mergedSemesters = mergeById(INITIAL_CMS_STATE.semesters, parsed.semesters).sort(
    (a, b) => a.number - b.number,
  );
  return {
    ...INITIAL_CMS_STATE,
    ...parsed,
    users: loadedUsers,
    departments: mergeById(INITIAL_CMS_STATE.departments, parsed.departments),
    courses: mergeById(INITIAL_CMS_STATE.courses, parsed.courses),
    branches: mergeById(INITIAL_CMS_STATE.branches, parsed.branches),
    semesters: mergedSemesters,
    batches: mergeById(INITIAL_CMS_STATE.batches, parsed.batches),
    subjects: mergeById(INITIAL_CMS_STATE.subjects, parsed.subjects),
    faculty: mergeById(INITIAL_CMS_STATE.faculty, parsed.faculty),
    students: mergeById(INITIAL_CMS_STATE.students, parsed.students),
    rollNumberConfigs: parsed.rollNumberConfigs ?? INITIAL_CMS_STATE.rollNumberConfigs,
    studentImportBatches: parsed.studentImportBatches ?? INITIAL_CMS_STATE.studentImportBatches,
    timetablePeriods: parsed.timetablePeriods ?? INITIAL_CMS_STATE.timetablePeriods,
    classTimetableVersions: parsed.classTimetableVersions ?? INITIAL_CMS_STATE.classTimetableVersions,
    classTimetableEntries: parsed.classTimetableEntries ?? INITIAL_CMS_STATE.classTimetableEntries,
    timetableChangeRequests: parsed.timetableChangeRequests ?? INITIAL_CMS_STATE.timetableChangeRequests,
    examDayAttendance: parsed.examDayAttendance ?? INITIAL_CMS_STATE.examDayAttendance,
    internalAssessmentComponents: mergeById(
      INITIAL_CMS_STATE.internalAssessmentComponents,
      parsed.internalAssessmentComponents,
    ),
    internalAssessmentEntries: parsed.internalAssessmentEntries ?? INITIAL_CMS_STATE.internalAssessmentEntries,
    internalAssessmentResults: parsed.internalAssessmentResults ?? INITIAL_CMS_STATE.internalAssessmentResults,
    assignments: parsed.assignments ?? INITIAL_CMS_STATE.assignments,
    assignmentRecipients: parsed.assignmentRecipients ?? INITIAL_CMS_STATE.assignmentRecipients,
    assignmentSubmissions: parsed.assignmentSubmissions ?? INITIAL_CMS_STATE.assignmentSubmissions,
    assignmentExtensions: parsed.assignmentExtensions ?? INITIAL_CMS_STATE.assignmentExtensions,
    assignmentEvaluations: parsed.assignmentEvaluations ?? INITIAL_CMS_STATE.assignmentEvaluations,
    curriculumStructures: parsed.curriculumStructures ?? INITIAL_CMS_STATE.curriculumStructures,
    curriculumSemesters: parsed.curriculumSemesters ?? INITIAL_CMS_STATE.curriculumSemesters,
    curriculumSubjects: parsed.curriculumSubjects ?? INITIAL_CMS_STATE.curriculumSubjects,
    electiveGroups: parsed.electiveGroups ?? INITIAL_CMS_STATE.electiveGroups,
    electiveOptions: parsed.electiveOptions ?? INITIAL_CMS_STATE.electiveOptions,
    studentElectiveSelections: parsed.studentElectiveSelections ?? INITIAL_CMS_STATE.studentElectiveSelections,
    electiveChangeRequests: parsed.electiveChangeRequests ?? INITIAL_CMS_STATE.electiveChangeRequests,
    majorProjects: parsed.majorProjects ?? INITIAL_CMS_STATE.majorProjects,
    projectSupervisors: parsed.projectSupervisors ?? INITIAL_CMS_STATE.projectSupervisors,
    projectMilestones: parsed.projectMilestones ?? INITIAL_CMS_STATE.projectMilestones,
    projectSubmissions: parsed.projectSubmissions ?? INITIAL_CMS_STATE.projectSubmissions,
    projectReviews: parsed.projectReviews ?? INITIAL_CMS_STATE.projectReviews,
    internshipRecords: parsed.internshipRecords ?? INITIAL_CMS_STATE.internshipRecords,
    internshipSupervisors: parsed.internshipSupervisors ?? INITIAL_CMS_STATE.internshipSupervisors,
    internshipSubmissions: parsed.internshipSubmissions ?? INITIAL_CMS_STATE.internshipSubmissions,
    internshipEvaluations: parsed.internshipEvaluations ?? INITIAL_CMS_STATE.internshipEvaluations,
    notifications: (parsed.notifications ?? INITIAL_CMS_STATE.notifications).map((n) =>
      n.id === 'notif-1' && !n.targetSemesterId ? { ...n, targetSemesterId: 'sem-3' } : n,
    ),
    notificationDeliveries: parsed.notificationDeliveries ?? INITIAL_CMS_STATE.notificationDeliveries,
    revaluationRequests: parsed.revaluationRequests ?? INITIAL_CMS_STATE.revaluationRequests,
    settings: { ...INITIAL_CMS_STATE.settings, ...(parsed.settings ?? {}) },
  };
}

export function CmsProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CmsState>(INITIAL_CMS_STATE);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [backendUser, setBackendUser] = useState<BackendAuthUser | null>(null);
  const [theme, setThemeState] = useState<'light' | 'dark'>('light');
  const [apiToken, setApiToken] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [focusedCalendarId, setFocusedCalendarId] = useState<string | null>(null);
  const portalVersionRef = useRef<number>(0);
  const syncTimerRef = useRef<number | null>(null);
  const pendingStateRef = useRef<CmsState | null>(null);
  const latestStateRef = useRef<CmsState>(INITIAL_CMS_STATE);

  const hydrateFromBackend = useCallback(async (tokenOverride?: string | null, bootstrapIfEmpty = false, fallbackState?: CmsState) => {
    const token = tokenOverride ?? getStoredApiToken();
    if (!token) return null;
    try {
      const res = await getPortalStateApi(token);
      if (res.initialized && res.state) {
        if (res.version >= portalVersionRef.current) {
          portalVersionRef.current = res.version;
          const merged = mergeParsedCmsState(res.state as Partial<CmsState>);
          latestStateRef.current = merged;
          setState(merged);
          try {
            localStorage.setItem(STATE_KEY, JSON.stringify(merged));
          } catch {
            // Ignore quota errors
          }
          return merged;
        }
      } else if (bootstrapIfEmpty && fallbackState) {
        const initRes = await syncPortalStateApi(fallbackState, 0, token);
        portalVersionRef.current = initRes.version;
      }
    } catch {
      // Backend optional in offline fallback
    }
    return null;
  }, []);

  const setTheme = (next: 'light' | 'dark') => {
    setThemeState(next);
    try {
      localStorage.setItem('ashoka_ui_theme_v1', next);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        let loadedState = INITIAL_CMS_STATE;
        let loadedUsers = INITIAL_CMS_STATE.users;
        const rawState = localStorage.getItem(STATE_KEY);
        if (rawState) {
          const parsed = JSON.parse(rawState) as Partial<CmsState>;
          const merged = mergeParsedCmsState(parsed);
          loadedUsers = merged.users;
          loadedState = merged;
          latestStateRef.current = merged;
          setState(merged);
        }
        // Always purge legacy persistent user sessions so fresh opens require sign-in.
        try {
          localStorage.removeItem(USER_KEY);
        } catch {
          // Ignore
        }
        try {
          const savedTheme = localStorage.getItem('ashoka_ui_theme_v1');
          if (savedTheme === 'dark' || savedTheme === 'light') {
            setThemeState(savedTheme);
          }
        } catch {
          // Ignore
        }
        const storedToken = getStoredApiToken();
        if (storedToken) setApiToken(storedToken);
        const rawUser = sessionStorage.getItem(USER_KEY);
        if (rawUser) {
          const parsedUser = JSON.parse(rawUser) as UserAccount;
          const activeAccount = loadedUsers.find(
            (u) =>
              (u.id === parsedUser.id || u.email.toLowerCase() === parsedUser.email.toLowerCase()) &&
              u.active,
          );
          if (storedToken) {
            setCurrentUser({ ...parsedUser, password: '' });
            void hydrateFromBackend(storedToken, parsedUser.role === 'admin', loadedState);
          } else if (activeAccount) {
            setCurrentUser({ ...activeAccount, password: '' });
            void ensureBackendSession(activeAccount.email).then((bu) => {
              if (bu) setBackendUser(bu);
            });
          } else {
            sessionStorage.removeItem(USER_KEY);
          }
        }
      } catch {
        // Fallback to initial seed on storage parse failure
      } finally {
        setHydrated(true);
      }
    }, 0);
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== STATE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue) as Partial<CmsState>;
        const merged = mergeParsedCmsState(parsed);
        latestStateRef.current = merged;
        setState(merged);
      } catch {
        // Ignore malformed external updates
      }
    };
    const handleFocus = () => {
      if (getStoredApiToken() && !pendingStateRef.current) {
        void hydrateFromBackend();
      }
    };
    const pollId = window.setInterval(() => {
      if (getStoredApiToken() && !pendingStateRef.current && document.visibilityState === 'visible') {
        void hydrateFromBackend();
      }
    }, 12000);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleFocus);
    return () => {
      window.clearTimeout(id);
      window.clearInterval(pollId);
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleFocus);
    };
  }, [hydrateFromBackend]);

  const scheduleBackendSync = useCallback((nextState: CmsState) => {
    const token = getStoredApiToken();
    if (!token) return;
    pendingStateRef.current = nextState;
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      const payload = pendingStateRef.current;
      pendingStateRef.current = null;
      if (!payload) return;
      syncPortalStateApi(payload, portalVersionRef.current, getStoredApiToken())
        .then((res) => {
          if (res?.version) {
            portalVersionRef.current = Math.max(portalVersionRef.current, res.version);
          }
        })
        .catch(() => {
          // Non-fatal in offline demo mode
        });
    }, 300);
  }, []);

  const updateState = (updater: (prev: CmsState) => CmsState) => {
    setState((prev) => {
      const next = updater(prev);
      latestStateRef.current = next;
      try {
        localStorage.setItem(STATE_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors in restricted environments
      }
      scheduleBackendSync(next);
      return next;
    });
  };

  const login = (email: string, password: string) => {
    let effectiveState = state;
    try {
      const rawState = localStorage.getItem(STATE_KEY);
      if (rawState) {
        effectiveState = mergeParsedCmsState(JSON.parse(rawState) as Partial<CmsState>);
        setState(effectiveState);
      }
    } catch {
      // Fall back to in-memory state
    }
    const cleanEmail = email.trim().toLowerCase();
    const user = effectiveState.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user) {
      return { ok: false, error: 'No account found with that institutional email.' };
    }
    if (!user.active) {
      return { ok: false, error: 'This account has been deactivated by an Administrator.' };
    }
    if (user.password !== password) {
      return { ok: false, error: 'Incorrect password. Please check your role credentials.' };
    }
    const linkedStu =
      user.role === 'student'
        ? effectiveState.students.find((s) => s.id === user.refId) ??
          effectiveState.students.find((s) => s.institutionalEmail.toLowerCase() === cleanEmail)
        : undefined;
    const linkedFac =
      user.role === 'faculty'
        ? effectiveState.faculty.find((f) => f.id === user.refId) ??
          effectiveState.faculty.find((f) => f.institutionalEmail.toLowerCase() === cleanEmail)
        : undefined;
    const sessionUser: UserAccount = {
      ...user,
      ...(linkedStu ? { refId: linkedStu.id, name: linkedStu.name } : {}),
      ...(linkedFac ? { refId: linkedFac.id, name: linkedFac.name } : {}),
      password: '',
    };
    setCurrentUser(sessionUser);
    try {
      sessionStorage.setItem(USER_KEY, JSON.stringify(sessionUser));
    } catch {
      // Ignore
    }
    void loginBackend(cleanEmail, password).then((bu) => {
      if (bu) setBackendUser(bu);
    });
    return { ok: true, user: sessionUser };
  };

  const loginWithBackend = async (
    email: string,
    password: string,
  ): Promise<{ ok: boolean; error?: string; user?: UserAccount }> => {
    const cleanEmail = email.trim().toLowerCase();
    try {
      const authRes = await authLoginApi(cleanEmail, password);
      const role = mapBackendRoleToFrontend(authRes.user.role);
      setStoredApiToken(authRes.accessToken);
      setApiToken(authRes.accessToken);
      const hydratedBackendState =
        (await hydrateFromBackend(authRes.accessToken, role === 'admin', latestStateRef.current)) ??
        latestStateRef.current;
      const linkedStu =
        role === 'student'
          ? hydratedBackendState.students.find((s) => s.institutionalEmail.toLowerCase() === cleanEmail) ??
            hydratedBackendState.students.find((s) => s.name.toLowerCase() === authRes.user.name.toLowerCase())
          : undefined;
      const linkedFac =
        role === 'faculty'
          ? hydratedBackendState.faculty.find((f) => f.institutionalEmail.toLowerCase() === cleanEmail) ??
            hydratedBackendState.faculty.find((f) => f.name.toLowerCase() === authRes.user.name.toLowerCase())
          : undefined;
      const sessionUser: UserAccount = {
        id: authRes.user.id,
        email: authRes.user.email,
        password: '',
        mustResetPassword: authRes.user.mustResetPassword,
        name: authRes.user.name,
        role,
        refId: linkedStu?.id ?? linkedFac?.id ?? authRes.user.studentId ?? authRes.user.facultyId ?? authRes.user.id,
        active: true,
        permissions: authRes.user.permissions,
      };
      setCurrentUser(sessionUser);
      try {
        sessionStorage.setItem(USER_KEY, JSON.stringify(sessionUser));
      } catch {
        // Ignore
      }
      return { ok: true, user: sessionUser };
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403 || status === 429) {
        // Check if account was provisioned locally (e.g. demo student/faculty not yet created on backend)
        const localFallback = login(email, password);
        if (localFallback.ok) {
          setStoredApiToken(null);
          setApiToken(null);
          return localFallback;
        }
        return { ok: false, error: (err as Error).message || 'Invalid credentials or inactive account.' };
      }
      // Network offline fallback
      const offline = login(email, password);
      if (offline.ok) {
        setStoredApiToken(null);
        setApiToken(null);
      }
      return offline;
    }
  };

  const logout = () => {
    setCurrentUser(null);
    setBackendUser(null);
    void logoutBackend();
    setApiToken(null);
    setStoredApiToken(null);
    try {
      sessionStorage.removeItem(USER_KEY);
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
    const sessionUser: UserAccount = { ...updatedUser, password: '' };
    setCurrentUser(sessionUser);
    try {
      sessionStorage.setItem(USER_KEY, JSON.stringify(sessionUser));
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

  const confirmExamRegistrationsForFee = (
    registrations: ExamRegistration[],
    fee: StudentFeeRecord | undefined,
    txId: string,
  ): ExamRegistration[] => {
    if (!fee || fee.category !== 'Examination Fee') return registrations;
    return registrations.map((r) => {
      if (r.studentId !== fee.studentId || r.feePaid) return r;
      const matchesSpecific =
        (r.feeRecordId && r.feeRecordId === fee.id) ||
        (fee.examId && r.examId === fee.examId);
      const isLegacyUnlinked = !r.feeRecordId && !fee.examId;
      return matchesSpecific || isLegacyUnlinked
        ? { ...r, feePaid: true, feeRecordId: r.feeRecordId ?? fee.id, transactionId: txId, status: 'Confirmed' as const }
        : r;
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
        outcome === 'Successful'
          ? confirmExamRegistrationsForFee(prev.examRegistrations, fee, txId)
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
        revaluationRequests:
          outcome === 'Successful'
            ? (prev.revaluationRequests ?? []).map((r) =>
                r.feeRecordId === fee.id && r.status === 'Pending' ? { ...r, feePaid: true, status: 'Paid' as const } : r
              )
            : (prev.revaluationRequests ?? []),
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

  const createRazorpayOrder = (
    feeRecordId: string,
    feeOverride?: StudentFeeRecord,
  ): { ok: boolean; message?: string; order?: PaymentOrder } => {
    const fee = feeOverride ?? state.studentFeeRecords.find((f) => f.id === feeRecordId);
    if (!fee) return { ok: false, message: 'Fee record not found.' };
    if (fee.outstandingAmount <= 0) return { ok: false, message: 'Fee already cleared.' };
    const ts = nowStr();
    const txId = uid('tx');
    const gwId = `GW-PAY-${Math.floor(100000 + Math.random() * 900000)}`;
    const order: PaymentOrder = {
      id: uid('ord'),
      orderId: `order_dummy_${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`,
      transactionId: txId,
      studentId: fee.studentId,
      studentFeeRecordId: fee.id,
      amount: fee.outstandingAmount,
      currency: 'INR',
      mode: 'dummy',
      status: 'Created',
      createdAt: ts,
      feeName: fee.feeName,
    };
    updateState((prev) => ({
      ...prev,
      transactions: [
        {
          id: txId,
          studentFeeRecordId: fee.id,
          studentId: fee.studentId,
          gatewayTxId: gwId,
          amount: fee.outstandingAmount,
          status: 'Initiated' as const,
          initiatedAt: ts,
        },
        ...prev.transactions,
      ],
      paymentOrders: [order, ...(prev.paymentOrders ?? [])],
    }));
    return { ok: true, order };
  };

  const simulateQrScan = (
    orderId: string
  ): {
    ok: boolean;
    message?: string;
    payment?: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string; upiRef: string };
  } => {
    const order = (state.paymentOrders ?? []).find((o) => o.orderId === orderId);
    if (!order) return { ok: false, message: 'Payment order not found.' };
    if (order.status === 'Paid') return { ok: false, message: 'Order already paid.' };
    const paymentId = `pay_dummy_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 8)}`;
    const signature = dummyRazorpaySignature(order.orderId, paymentId);
    updateState((prev) => ({
      ...prev,
      paymentOrders: (prev.paymentOrders ?? []).map((o) =>
        o.orderId === orderId ? { ...o, paymentId, signature, status: 'Scanned' as const } : o
      ),
      transactions: prev.transactions.map((t) =>
        t.id === order.transactionId ? { ...t, status: 'Gateway Processing' as const } : t
      ),
    }));
    return {
      ok: true,
      payment: {
        razorpayOrderId: order.orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
        upiRef: `UPI/${Math.floor(100000 + Math.random() * 900000)}`,
      },
    };
  };

  const verifyRazorpayPayment = (orderId: string, paymentId: string, signature: string) => {
    const order = (state.paymentOrders ?? []).find((o) => o.orderId === orderId);
    if (!order) return { ok: false, message: 'Payment order not found.' };
    if (order.status === 'Paid') return { ok: true, message: 'Payment already verified.' };
    const fee = state.studentFeeRecords.find((f) => f.id === order.studentFeeRecordId);
    if (!fee) return { ok: false, message: 'Fee record not found.' };
    const ts = nowStr();

    if (dummyRazorpaySignature(order.orderId, paymentId) !== signature) {
      updateState((prev) => ({
        ...prev,
        paymentOrders: (prev.paymentOrders ?? []).map((o) => (o.orderId === orderId ? { ...o, status: 'Failed' as const } : o)),
        transactions: prev.transactions.map((t) =>
          t.id === order.transactionId
            ? { ...t, status: 'Failed' as const, completedAt: ts, reconciliationNote: 'Razorpay signature verification failed' }
            : t
        ),
        auditLogs: [
          {
            id: uid('aud'),
            actor: currentUser?.name ?? 'Student',
            role: currentUser?.role ?? 'student',
            action: 'RAZORPAY_VERIFY_FAILED',
            module: 'Accounts',
            details: `Signature mismatch for ${order.orderId} / ${paymentId}`,
            timestamp: ts,
          },
          ...prev.auditLogs,
        ],
      }));
      return { ok: false, message: 'Signature verification failed. No amount was deducted.' };
    }

    const receiptNo = `RCP-2026-${String(state.receipts.length + 1).padStart(4, '0')}`;
    updateState((prev) => {
      const nextFeeRecords = prev.studentFeeRecords.map((f) =>
        f.id === fee.id ? { ...f, paidAmount: f.assignedAmount, outstandingAmount: 0, status: 'Paid' as const } : f
      );
      return {
        ...prev,
        studentFeeRecords: nextFeeRecords,
        receipts: [
          {
            id: uid('rcp'),
            receiptNumber: receiptNo,
            transactionId: order.transactionId,
            studentId: fee.studentId,
            feeName: fee.feeName,
            category: fee.category,
            amount: order.amount,
            issuedAt: ts.slice(0, 10),
          },
          ...prev.receipts,
        ],
        transactions: prev.transactions.map((t) =>
          t.id === order.transactionId
            ? {
                ...t,
                status: 'Successful' as const,
                completedAt: ts,
                receiptNumber: receiptNo,
                reconciliationNote: undefined,
              }
            : t
        ),
        paymentOrders: (prev.paymentOrders ?? []).map((o) =>
          o.orderId === orderId ? { ...o, status: 'Paid' as const, paidAt: ts, paymentId, signature } : o
        ),
        examRegistrations: confirmExamRegistrationsForFee(prev.examRegistrations, fee, order.transactionId),
        eligibilityRecords: syncStudentEligibilityWithFees(
          prev.eligibilityRecords,
          nextFeeRecords,
          fee.studentId,
          fee.category === 'Condonation Fee'
        ),
        revaluationRequests: (prev.revaluationRequests ?? []).map((r) =>
          r.feeRecordId === fee.id && r.status === 'Pending' ? { ...r, feePaid: true, status: 'Paid' as const } : r
        ),
        notifications: [
          {
            id: uid('notif'),
            title: `Payment Receipt ${receiptNo}`,
            message: `Razorpay payment of ₹${order.amount} for ${fee.feeName} verified (${order.orderId} / ${paymentId}).`,
            type: 'Fee',
            targetRoles: ['student', 'accounts'],
            targetStudentId: fee.studentId,
            createdBy: 'Razorpay Checkout Verification',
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
            action: 'RAZORPAY_VERIFY_SUCCESS',
            module: 'Accounts',
            details: `${order.orderId} / ${paymentId} settled ₹${order.amount} for ${fee.feeName}`,
            timestamp: ts,
          },
          ...prev.auditLogs,
        ],
      };
    });
    return { ok: true, message: `Payment verified. Receipt ${receiptNo} generated.`, receiptNumber: receiptNo };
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
      const nextRegistrations = confirmExamRegistrationsForFee(prev.examRegistrations, fee, tx.id);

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
          profileHistory: [],
          statusHistory: [],
        };

        existingEmails.add(email);
        existingRolls.add(roll);
        if (newStu.admissionNumber) existingAdmNos.add(newStu.admissionNumber);
        nextStudents.unshift(newStu);
        created.push(newStu);

        const existingUserIdx = nextUsers.findIndex((u) => u.email.toLowerCase() === email);
        const provisionedUser: UserAccount = {
          id: existingUserIdx >= 0 ? nextUsers[existingUserIdx].id : uid('usr'),
          email,
          password: DEFAULT_INITIAL_PASSWORD,
          mustResetPassword: true,
          name: newStu.name,
          gender: newStu.gender,
          role: 'student',
          refId: stuId,
          active: true,
          permissions: ['student.self.view', 'student.self.edit_contact', 'exam.register', 'fee.pay'],
        };
        if (existingUserIdx >= 0) {
          nextUsers[existingUserIdx] = provisionedUser;
        } else {
          nextUsers.push(provisionedUser);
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

  const syncInternalComponentEntry: CmsContextValue['syncInternalComponentEntry'] = (input) => {
    const ts = nowStr();
    updateState((prev) => {
      const entries = [...(prev.internalAssessmentEntries ?? [])];
      const existingIdx = input.sourceAssignmentId
        ? entries.findIndex(
            (e) =>
              e.studentId === input.studentId &&
              e.subjectId === input.subjectId &&
              e.semesterId === input.semesterId &&
              e.sourceAssignmentId === input.sourceAssignmentId
          )
        : entries.findIndex(
            (e) =>
              e.componentId === input.componentId &&
              e.studentId === input.studentId &&
              !e.sourceAssignmentId
          );
      if (existingIdx >= 0) {
        entries[existingIdx] = {
          ...entries[existingIdx],
          componentId: input.componentId,
          maxMarks: input.maxMarks,
          marksAwarded: input.marksAwarded,
          remarks: input.remarks ?? entries[existingIdx].remarks,
          updatedBy: input.actorName,
          updatedAt: ts,
        };
      } else {
        entries.push({
          id: uid('iae'),
          componentId: input.componentId,
          studentId: input.studentId,
          subjectId: input.subjectId,
          semesterId: input.semesterId,
          sourceAssignmentId: input.sourceAssignmentId,
          maxMarks: input.maxMarks,
          marksAwarded: input.marksAwarded,
          remarks: input.remarks,
          updatedBy: input.actorName,
          updatedAt: ts,
        });
      }

      const comps = (prev.internalAssessmentComponents ?? []).filter(
        (c) => c.subjectId === input.subjectId && c.semesterId === input.semesterId
      );
      const stuSubEntries = entries.filter(
        (e) => e.studentId === input.studentId && e.subjectId === input.subjectId && e.semesterId === input.semesterId
      );
      const summary = computeInternalAssessmentSummary(comps, stuSubEntries);
      const prevResults = prev.internalAssessmentResults ?? [];
      const existingResult = prevResults.find(
        (r) => r.studentId === input.studentId && r.subjectId === input.subjectId && r.semesterId === input.semesterId
      );
      const updatedResult = {
        id: existingResult?.id ?? uid('iar'),
        studentId: input.studentId,
        subjectId: input.subjectId,
        semesterId: input.semesterId,
        totalMarks: summary.totalMarks,
        maxMarks: summary.maxMarks,
        breakdown: summary.breakdown,
        calculatedAt: ts,
        history: [
          {
            previousTotal: existingResult?.totalMarks ?? 0,
            updatedTotal: summary.totalMarks,
            reason: input.remarks || 'Synced component marks',
            changedBy: input.actorName,
            changedAt: ts,
          },
          ...(existingResult?.history ?? []),
        ],
      };

      return {
        ...prev,
        internalAssessmentEntries: entries,
        internalAssessmentResults: [
          updatedResult,
          ...prevResults.filter((r) => r.id !== existingResult?.id),
        ],
      };
    });
  };

  const publishAssignmentEvaluation: CmsContextValue['publishAssignmentEvaluation'] = (evaluationId, actorName) => {
    const ev = (state.assignmentEvaluations ?? []).find((e) => e.id === evaluationId);
    if (!ev) return { ok: false, message: 'Evaluation record not found.' };
    const asgn = (state.assignments ?? []).find((a) => a.id === ev.assignmentId);
    if (!asgn) return { ok: false, message: 'Parent assignment not found.' };
    const ts = nowStr();
    const actor = actorName ?? currentUser?.name ?? 'Faculty';

    updateState((prev) => ({
      ...prev,
      assignmentEvaluations: (prev.assignmentEvaluations ?? []).map((x) =>
        x.id === evaluationId
          ? {
              ...x,
              evaluationStatus: 'Published',
              finalizedAt: x.finalizedAt ?? ts,
              publishedAt: x.publishedAt ?? ts,
            }
          : x
      ),
      assignmentRecipients: (prev.assignmentRecipients ?? []).map((r) =>
        r.assignmentId === asgn.id && r.studentId === ev.studentId ? { ...r, submissionStatus: 'Evaluated' } : r
      ),
      notifications: [
        {
          id: uid('not'),
          title: `Assignment Marks Published — ${asgn.title}`,
          message: `You scored ${ev.marksAwarded}/${ev.maxMarks}. Marks have been synced to Internal Assessment.`,
          type: 'Document',
          targetRoles: ['student'],
          targetStudentId: ev.studentId,
          createdBy: actor,
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));

    const compId = ev.internalAssessmentComponentId ?? asgn.internalAssessmentComponentId;
    if (compId) {
      syncInternalComponentEntry({
        componentId: compId,
        studentId: ev.studentId,
        subjectId: asgn.subjectId,
        semesterId: asgn.semesterId,
        sourceAssignmentId: asgn.id,
        maxMarks: ev.maxMarks,
        marksAwarded: ev.marksAwarded,
        remarks: asgn.title,
        actorName: actor,
      });
    }

    return {
      ok: true,
      message: compId
        ? `Published ${ev.marksAwarded}/${ev.maxMarks} and synced to Internal Assessment.`
        : `Published ${ev.marksAwarded}/${ev.maxMarks} to Student Dashboard.`,
    };
  };

  const DEFAULT_CHANNELS: NotificationChannelsConfig = { IN_APP: true, EMAIL: false, SMS: false, PUSH: false };

  // In-portal deployment: IN_APP deliveries are recorded as Delivered; EMAIL/SMS/PUSH
  // rows record Skipped (no external provider integrations).
  const dispatchNotification = (
    notificationId: string
  ): { ok: boolean; message: string; delivered: number; skipped: number } => {
    const notification = state.notifications.find((n) => n.id === notificationId);
    if (!notification) return { ok: false, message: 'Notification not found.', delivered: 0, skipped: 0 };
    const existing = (state.notificationDeliveries ?? []).filter((d) => d.notificationId === notificationId);
    if (existing.length > 0) {
      const delivered = existing.filter((d) => d.status === 'Delivered').length;
      return { ok: true, message: `Dispatch already recorded (${delivered} delivered).`, delivered, skipped: existing.length - delivered };
    }
    const channels = state.settings.notificationChannels ?? DEFAULT_CHANNELS;
    const ts = nowStr();
    const rows: NotificationDelivery[] = [];
    const recipients = state.users.filter(
      (u) => u.active && notification.targetRoles.includes(u.role)
    );
    for (const u of recipients) {
      const stu = u.role === 'student' ? state.students.find((s) => s.id === u.refId) : undefined;
      const fac = u.role === 'faculty' ? state.faculty.find((f) => f.id === u.refId) : undefined;
      const inScope = isNotificationVisibleToUser(notification, {
        role: u.role,
        currentUserRefId: u.refId,
        student: stu,
        faculty: fac,
        facultyAllocations: state.facultyAllocations,
        branches: state.branches,
      });
      if (!inScope) continue;
      const push = (channel: NotificationDelivery['channel'], recipient: string, status: 'Delivered' | 'Skipped', error?: string) =>
        rows.push({
          id: uid('dlv'),
          notificationId,
          channel,
          recipient,
          status,
          error,
          sentAt: status === 'Delivered' ? ts : undefined,
          createdAt: ts,
        });
      push('IN_APP', u.email, channels.IN_APP ? 'Delivered' : 'Skipped', channels.IN_APP ? undefined : 'IN_APP channel disabled in settings');
      push(
        'EMAIL',
        u.email,
        'Skipped',
        channels.EMAIL ? 'External email provider not integrated (in-portal deployment)' : 'EMAIL channel disabled in settings'
      );
      push(
        'SMS',
        stu?.mobile ?? 'unavailable',
        'Skipped',
        !stu?.mobile
          ? 'No mobile number on student record'
          : channels.SMS
            ? 'External SMS provider not integrated (in-portal deployment)'
            : 'SMS channel disabled in settings'
      );
      push(
        'PUSH',
        u.pushToken ?? 'unavailable',
        'Skipped',
        !u.pushToken
          ? 'No push token registered for user'
          : channels.PUSH
            ? 'External push provider not integrated (in-portal deployment)'
            : 'PUSH channel disabled in settings'
      );
    }
    const delivered = rows.filter((r) => r.status === 'Delivered').length;
    updateState((prev) => ({
      ...prev,
      notificationDeliveries: [...rows, ...(prev.notificationDeliveries ?? [])],
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'System',
          role: currentUser?.role ?? 'system',
          action: 'NOTIFICATION_DISPATCHED',
          module: 'Notifications',
          details: `"${notification.title}": ${recipients.length} recipient(s), ${delivered} IN_APP delivered, ${rows.length - delivered} skipped`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    return { ok: true, message: `Dispatch recorded: ${delivered} delivered, ${rows.length - delivered} skipped.`, delivered, skipped: rows.length - delivered };
  };

  const requestRevaluation = (input: { examId: string; subjectId: string; type: RevaluationType; reason?: string }) => {
    const studentId = currentUser?.role === 'student' ? currentUser.refId : undefined;
    if (!studentId) return { ok: false, message: 'Student profile not linked.' };
    const marks = state.marksRecords.find(
      (m) => m.examId === input.examId && m.studentId === studentId && m.subjectId === input.subjectId
    );
    if (!marks || marks.status !== 'Published') {
      return { ok: false, message: 'No published marks record found for this exam/subject.' };
    }
    const exam = state.examinations.find((e) => e.id === input.examId);
    if (!exam) return { ok: false, message: 'Examination not found.' };
    const requests = state.revaluationRequests ?? [];
    if (requests.some((r) => r.studentId === studentId && r.examId === input.examId && r.subjectId === input.subjectId && r.type === input.type)) {
      return { ok: false, message: `A ${input.type === 'RECOUNT' ? 'recount' : 'revaluation'} request already exists for this subject.` };
    }
    const feeAmount = state.settings.revaluationFeeAmount ?? 1500;
    const ts = nowStr();
    const typeLabel = input.type === 'RECOUNT' ? 'Recount' : 'Revaluation';
    const subject = state.subjects.find((s) => s.id === input.subjectId);
    const feeRecordId = uid('sfr');
    const structureId = uid('fs');
    const newRequest: RevaluationRequest = {
      id: uid('rev'),
      studentId,
      examId: input.examId,
      subjectId: input.subjectId,
      marksRecordId: marks.id,
      type: input.type,
      status: 'Pending',
      originalMarks: marks.marksObtained,
      feeAmount,
      feePaid: false,
      feeRecordId,
      reason: input.reason,
      requestedAt: ts,
    };
    updateState((prev) => {
      const structures = [...prev.feeStructures];
      const existingFs = structures.find((f) => f.category === 'Revaluation Fee' && f.semesterId === exam.semesterId);
      const fsId = existingFs?.id ?? structureId;
      if (!existingFs) {
        structures.unshift({
          id: structureId,
          name: `Revaluation Fee — ${exam.name}`,
          category: 'Revaluation Fee',
          academicYearId: exam.academicYearId,
          courseId: exam.courseId,
          branchId: exam.branchId,
          semesterId: exam.semesterId,
          amount: feeAmount,
          dueDate: exam.examEnd,
          description: 'Revaluation / recount fee',
          version: `v${structures.length + 1}.0`,
          status: 'Active',
        });
      }
      return {
        ...prev,
        feeStructures: structures,
        studentFeeRecords: [
          {
            id: feeRecordId,
            studentId,
            feeStructureId: fsId,
            feeName: `${typeLabel} Fee — ${subject?.code ?? subject?.name ?? input.subjectId}`,
            category: 'Revaluation Fee',
            academicYearId: exam.academicYearId,
            semesterId: exam.semesterId,
            assignedAmount: feeAmount,
            paidAmount: 0,
            outstandingAmount: feeAmount,
            dueDate: exam.examEnd,
            status: 'Unpaid',
            createdAt: ts,
          },
          ...prev.studentFeeRecords,
        ],
        revaluationRequests: [newRequest, ...(prev.revaluationRequests ?? [])],
        auditLogs: [
          {
            id: uid('aud'),
            actor: currentUser?.name ?? 'Student',
            role: currentUser?.role ?? 'student',
            action: 'REVALUATION_REQUESTED',
            module: 'Results',
            details: `${typeLabel} for exam ${exam.name}, subject ${subject?.code ?? input.subjectId}; original marks ${marks.marksObtained}; fee ₹${feeAmount}`,
            timestamp: ts,
          },
          ...prev.auditLogs,
        ],
      };
    });
    return { ok: true, message: `${typeLabel} request submitted. Pay the fee under Fees to move it to Exam Cell review.` };
  };

  const reviewRevaluation = (id: string, decision: 'Approved' | 'Rejected', remarks?: string) => {
    const req = (state.revaluationRequests ?? []).find((r) => r.id === id);
    if (!req) return { ok: false, message: 'Revaluation request not found.' };
    if (req.status === 'Completed' || req.status === 'Rejected') {
      return { ok: false, message: `Request already ${req.status.toLowerCase()}.` };
    }
    if (decision === 'Approved' && !req.feePaid) {
      return { ok: false, message: 'Revaluation fee must be paid before approval.' };
    }
    const ts = nowStr();
    const actor = currentUser?.name ?? 'Exam Cell';
    updateState((prev) => ({
      ...prev,
      revaluationRequests: (prev.revaluationRequests ?? []).map((r) =>
        r.id === id ? { ...r, status: decision, reviewRemarks: remarks, reviewedBy: actor } : r
      ),
      notifications: [
        {
          id: uid('notif'),
          title: `Revaluation Request ${decision}`,
          message: `Your ${req.type === 'RECOUNT' ? 'recount' : 'revaluation'} request was ${decision.toLowerCase()}${remarks ? `: ${remarks}` : ''}.`,
          type: 'Exam',
          targetRoles: ['student'],
          targetStudentId: req.studentId,
          createdBy: actor,
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
      auditLogs: [
        {
          id: uid('aud'),
          actor,
          role: currentUser?.role ?? 'exam',
          action: 'REVALUATION_REVIEWED',
          module: 'Results',
          details: `Request ${id} -> ${decision}${remarks ? ` — ${remarks}` : ''}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    return { ok: true, message: `Request ${decision.toLowerCase()}.` };
  };

  const completeRevaluation = (id: string, revisedMarks: number) => {
    const req = (state.revaluationRequests ?? []).find((r) => r.id === id);
    if (!req) return { ok: false, message: 'Revaluation request not found.' };
    if (req.status !== 'Approved') {
      return { ok: false, message: `Only approved requests can be completed (current: ${req.status}).` };
    }
    const marks = req.marksRecordId ? state.marksRecords.find((m) => m.id === req.marksRecordId) : undefined;
    if (!marks) return { ok: false, message: 'Linked marks record not found.' };
    if (revisedMarks < 0 || revisedMarks > marks.maxMarks) {
      return { ok: false, message: `Marks must be between 0 and ${marks.maxMarks}.` };
    }
    const { grade } = computeGrade(revisedMarks, marks.maxMarks, state.settings.gradeBands);
    const ts = nowStr();
    const actor = currentUser?.name ?? 'Exam Cell';
    const typeLabel = req.type === 'RECOUNT' ? 'Recount' : 'Revaluation';
    updateState((prev) => ({
      ...prev,
      marksRecords: prev.marksRecords.map((m) =>
        m.id === marks.id
          ? {
              ...m,
              originalMarks: m.originalMarks ?? m.marksObtained,
              marksObtained: revisedMarks,
              grade,
              correctionReason: `${typeLabel} revised from ${m.marksObtained} to ${revisedMarks}`,
              memoVersion: (m.memoVersion ?? 1) + 1,
            }
          : m
      ),
      revaluationRequests: (prev.revaluationRequests ?? []).map((r) =>
        r.id === id ? { ...r, revisedMarks, revisedGrade: grade, status: 'Completed', completedAt: ts } : r
      ),
      notifications: [
        {
          id: uid('notif'),
          title: `Result Revised After ${typeLabel}`,
          message: `Your marks were revised from ${marks.marksObtained} to ${revisedMarks} (grade ${grade}). An updated Marks Memo is available.`,
          type: 'Exam',
          targetRoles: ['student'],
          targetStudentId: req.studentId,
          createdBy: actor,
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
      auditLogs: [
        {
          id: uid('aud'),
          actor,
          role: currentUser?.role ?? 'exam',
          action: 'REVALUATION_COMPLETED',
          module: 'Results',
          details: `${typeLabel}: ${marks.marksObtained} -> ${revisedMarks} (grade ${grade})`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    return { ok: true, message: `Marks revised to ${revisedMarks} (grade ${grade}).` };
  };

  const refundPayment = (orderId: string, amount?: number, reason?: string) => {
    const order = (state.paymentOrders ?? []).find((o) => o.orderId === orderId);
    if (!order) return { ok: false, message: 'Payment order not found.' };
    if (order.status !== 'Paid') {
      return { ok: false, message: `Only paid orders can be refunded (current: ${order.status}).` };
    }
    const fee = state.studentFeeRecords.find((f) => f.id === order.studentFeeRecordId);
    if (!fee) return { ok: false, message: 'Fee record not found.' };
    const already = order.refundAmount ?? 0;
    const refundAmount = Math.min(amount ?? order.amount, order.amount - already);
    if (refundAmount <= 0) return { ok: false, message: 'Order is already fully refunded.' };
    const ts = nowStr();
    const actor = currentUser?.name ?? 'Accounts';
    const refundId = `rfnd_dummy_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 6)}`;
    const paidAfter = Math.max(0, fee.paidAmount - refundAmount);
    const outstandingAfter = fee.assignedAmount - paidAfter;
    const feeStatus: 'Unpaid' | 'Partial' | 'Paid' = outstandingAfter <= 0 ? 'Paid' : paidAfter > 0 ? 'Partial' : 'Unpaid';
    updateState((prev) => ({
      ...prev,
      paymentOrders: (prev.paymentOrders ?? []).map((o) =>
        o.orderId === orderId
          ? { ...o, status: 'Refunded' as const, refundId, refundAmount: already + refundAmount, refundedAt: ts, refundNote: reason }
          : o
      ),
      studentFeeRecords: prev.studentFeeRecords.map((f) =>
        f.id === fee.id ? { ...f, paidAmount: paidAfter, outstandingAmount: outstandingAfter, status: feeStatus } : f
      ),
      notifications: [
        {
          id: uid('notif'),
          title: 'Payment Refunded',
          message: `Refund ${refundId} of ₹${refundAmount} was issued for ${fee.feeName}.`,
          type: 'Fee',
          targetRoles: ['student', 'accounts'],
          targetStudentId: order.studentId,
          createdBy: actor,
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
      auditLogs: [
        {
          id: uid('aud'),
          actor,
          role: currentUser?.role ?? 'accounts',
          action: 'REFUND_ISSUED',
          module: 'Accounts',
          details: `${refundId} (₹${refundAmount}) for ${orderId}: ${reason ?? 'no reason given'}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    return { ok: true, message: `Refund ${refundId} issued (₹${refundAmount}).` };
  };

  // ---- CURRICULUM, ELECTIVE (SEM 5-7) & SEMESTER 8 (PROJECT + INTERNSHIP) ACTIONS ----

  const createCurriculumStructure: CmsContextValue['createCurriculumStructure'] = (input) => {
    const structureId = uid('curr');
    const csemRows = state.semesters
      .slice()
      .sort((a, b) => a.number - b.number)
      .map((sem) => {
        const structureType = defaultCurriculumSemesterType(sem.number);
        return {
          id: uid('csem'),
          curriculumStructureId: structureId,
          semesterId: sem.id,
          semesterNumber: sem.number,
          structureType,
          hasCoreSubjects: structureType !== 'FINAL_YEAR',
          hasElectives: structureType === 'ELECTIVE',
          hasMajorProject: structureType === 'FINAL_YEAR',
          hasInternship: structureType === 'FINAL_YEAR',
          minElectives: structureType === 'ELECTIVE' ? 1 : 0,
          maxElectives: structureType === 'ELECTIVE' ? 2 : 0,
        };
      });
    updateState((prev) => ({
      ...prev,
      curriculumStructures: [
        ...(prev.curriculumStructures ?? []),
        { id: structureId, ...input, isActive: true },
      ],
      curriculumSemesters: [...(prev.curriculumSemesters ?? []), ...csemRows],
    }));
    addAudit('CREATE_CURRICULUM', 'Curriculum', `Created ${input.name} (${input.regulationName})`);
    return { ok: true, message: `Curriculum "${input.name}" initialized for Semesters 1–8.` };
  };

  const updateCurriculumSemester: CmsContextValue['updateCurriculumSemester'] = (id, patch) => {
    updateState((prev) => ({
      ...prev,
      curriculumSemesters: (prev.curriculumSemesters ?? []).map((cs) => (cs.id === id ? { ...cs, ...patch } : cs)),
    }));
    addAudit('UPDATE_CURRICULUM_SEMESTER', 'Curriculum', `Updated curriculum semester ${id}`);
  };

  const createElectiveGroup: CmsContextValue['createElectiveGroup'] = (input) => {
    const cs = (state.curriculumSemesters ?? []).find((c) => c.id === input.curriculumSemesterId);
    const struct = (state.curriculumStructures ?? []).find((st) => st.id === cs?.curriculumStructureId);
    if (!cs || !struct) return { ok: false, message: 'Curriculum semester not found.' };
    if (!cs.hasElectives || cs.structureType !== 'ELECTIVE') {
      return { ok: false, message: `Semester ${cs.semesterNumber} is ${cs.structureType}; electives are only enabled for Semesters 5–7.` };
    }
    if (!struct.branchId) return { ok: false, message: 'Select a branch on the curriculum structure first.' };
    if (input.maxSelections < input.minSelections) {
      return { ok: false, message: 'Max selections must be greater than or equal to min selections.' };
    }
    const id = uid('egrp');
    updateState((prev) => ({
      ...prev,
      electiveGroups: [
        ...(prev.electiveGroups ?? []),
        {
          id,
          curriculumSemesterId: cs.id,
          academicYearId: struct.academicYearId,
          courseId: struct.courseId,
          branchId: struct.branchId!,
          semesterId: cs.semesterId,
          name: input.name.trim(),
          minSelections: input.minSelections,
          maxSelections: input.maxSelections,
          selectionStartDate: input.selectionStartDate ?? cs.selectionStartDate,
          selectionEndDate: input.selectionEndDate ?? cs.selectionEndDate,
          changeDeadlineDate: input.changeDeadlineDate ?? cs.changeDeadlineDate,
          isActive: true,
        },
      ],
    }));
    addAudit('CREATE_ELECTIVE_GROUP', 'Electives', `Created ${input.name} on Semester ${cs.semesterNumber}`);
    return { ok: true, message: `Elective group "${input.name}" created.` };
  };

  const addElectiveOption: CmsContextValue['addElectiveOption'] = (input) => {
    const existing = (state.electiveOptions ?? []).some(
      (o) => o.electiveGroupId === input.electiveGroupId && o.subjectId === input.subjectId
    );
    if (existing) return { ok: false, message: 'Subject is already mapped to this elective group.' };
    updateState((prev) => ({
      ...prev,
      electiveOptions: [
        ...(prev.electiveOptions ?? []),
        {
          id: uid('eopt'),
          electiveGroupId: input.electiveGroupId,
          subjectId: input.subjectId,
          facultyId: input.facultyId || undefined,
          maxCapacity: input.maxCapacity,
          prerequisiteSubjectIds: input.prerequisiteSubjectIds ?? [],
          isActive: true,
        },
      ],
    }));
    addAudit('ADD_ELECTIVE_OPTION', 'Electives', `Mapped subject ${input.subjectId} to group ${input.electiveGroupId}`);
    return { ok: true, message: 'Elective option added to group.' };
  };

  const submitStudentElectiveSelection: CmsContextValue['submitStudentElectiveSelection'] = ({
    studentId,
    electiveGroupId,
    optionIds,
  }) => {
    const stu = state.students.find((s) => s.id === studentId);
    const group = (state.electiveGroups ?? []).find((g) => g.id === electiveGroupId);
    const curSem = (state.curriculumSemesters ?? []).find((cs) => cs.id === group?.curriculumSemesterId);
    if (!stu || !group) return { ok: false, message: 'Student or elective group not found.' };
    const options = (state.electiveOptions ?? []).filter((o) => o.electiveGroupId === group.id && o.isActive);
    const selections = state.studentElectiveSelections ?? [];
    const check = validateElectiveSelectionClient({
      studentSemesterId: stu.semesterId,
      studentCourseId: stu.courseId,
      studentBranchId: stu.branchId,
      curriculumAllowsElectives: Boolean(curSem?.hasElectives && curSem.structureType === 'ELECTIVE'),
      group,
      selectedOptionIds: optionIds,
      options: options.map((o) => ({
        id: o.id,
        subjectId: o.subjectId,
        maxCapacity: o.maxCapacity,
        currentCount: selections.filter((s) => s.electiveOptionId === o.id && s.status !== 'Changed').length,
        prerequisiteSubjectIds: o.prerequisiteSubjectIds,
        alreadySelectedByStudent: selections.some(
          (s) => s.studentId === stu.id && s.electiveOptionId === o.id && s.status !== 'Changed'
        ),
      })),
      completedSubjectIds: stu.enrolledSubjectIds,
    });
    if (!check.ok) return { ok: false, message: check.reason ?? 'Validation failed.' };

    const ts = nowStr();
    const chosen = Array.from(new Set(optionIds))
      .map((optId) => options.find((o) => o.id === optId)!)
      .map((opt) => ({
        id: uid('esel'),
        studentId: stu.id,
        semesterId: stu.semesterId,
        electiveGroupId: group.id,
        electiveOptionId: opt.id,
        subjectId: opt.subjectId,
        status: 'Submitted' as const,
        selectedAt: ts,
      }));
    updateState((prev) => ({
      ...prev,
      studentElectiveSelections: [
        ...(prev.studentElectiveSelections ?? []).filter(
          (s) => !(s.studentId === stu.id && s.electiveGroupId === group.id && (s.status === 'Submitted' || s.status === 'Draft'))
        ),
        ...chosen,
      ],
    }));
    addAudit('SUBMIT_ELECTIVES', 'Electives', `${stu.rollNumber} submitted ${chosen.length} choice(s) for ${group.name}`);
    return { ok: true, message: `Submitted ${chosen.length} elective selection(s) for Admin confirmation.` };
  };

  const confirmElectiveSelections: CmsContextValue['confirmElectiveSelections'] = (electiveGroupId) => {
    const actor = currentUser?.name ?? 'Admin';
    const ts = nowStr();
    const pending = (state.studentElectiveSelections ?? []).filter(
      (s) => s.status === 'Submitted' && (!electiveGroupId || s.electiveGroupId === electiveGroupId)
    );
    if (pending.length === 0) return { ok: false, count: 0, message: 'No pending submitted selections to confirm.' };

    updateState((prev) => ({
      ...prev,
      studentElectiveSelections: (prev.studentElectiveSelections ?? []).map((s) =>
        s.status === 'Submitted' && (!electiveGroupId || s.electiveGroupId === electiveGroupId)
          ? { ...s, status: 'Confirmed', confirmedBy: actor, confirmedAt: ts }
          : s
      ),
      students: prev.students.map((stu) => {
        const addedIds = pending.filter((p) => p.studentId === stu.id).map((p) => p.subjectId);
        if (addedIds.length === 0) return stu;
        return {
          ...stu,
          enrolledSubjectIds: Array.from(new Set([...stu.enrolledSubjectIds, ...addedIds])),
        };
      }),
    }));
    addAudit('CONFIRM_ELECTIVES', 'Electives', `Confirmed ${pending.length} elective selection(s) and updated enrolments`);
    return { ok: true, count: pending.length, message: `Confirmed ${pending.length} selection(s) & created enrolments.` };
  };

  const submitElectiveChangeRequest: CmsContextValue['submitElectiveChangeRequest'] = (input) => {
    const stu = state.students.find((s) => s.id === input.studentId);
    if (!stu) return { ok: false, message: 'Student not found.' };
    if (input.currentSubjectId === input.requestedSubjectId) {
      return { ok: false, message: 'Requested elective must differ from current elective.' };
    }
    const group = input.electiveGroupId
      ? (state.electiveGroups ?? []).find((g) => g.id === input.electiveGroupId)
      : undefined;
    const today = new Date().toISOString().slice(0, 10);
    if (group?.changeDeadlineDate && today > group.changeDeadlineDate) {
      return { ok: false, message: `Elective change deadline (${group.changeDeadlineDate}) has passed.` };
    }
    const ts = nowStr();
    updateState((prev) => ({
      ...prev,
      electiveChangeRequests: [
        {
          id: uid('ecr'),
          studentId: stu.id,
          semesterId: stu.semesterId,
          electiveGroupId: input.electiveGroupId,
          currentSubjectId: input.currentSubjectId,
          requestedSubjectId: input.requestedSubjectId,
          reason: input.reason.trim(),
          status: 'Pending',
          submittedAt: ts,
        },
        ...(prev.electiveChangeRequests ?? []),
      ],
    }));
    addAudit('REQUEST_ELECTIVE_CHANGE', 'Electives', `${stu.rollNumber} requested elective swap`);
    return { ok: true, message: 'Elective change request submitted for Admin approval.' };
  };

  const reviewElectiveChangeRequest: CmsContextValue['reviewElectiveChangeRequest'] = (requestId, approve, remarks) => {
    const req = (state.electiveChangeRequests ?? []).find((r) => r.id === requestId);
    if (!req) return { ok: false, message: 'Elective change request not found.' };
    if (req.status !== 'Pending') return { ok: false, message: 'Request already processed.' };
    const actor = currentUser?.name ?? 'Admin';
    const ts = nowStr();
    updateState((prev) => ({
      ...prev,
      electiveChangeRequests: (prev.electiveChangeRequests ?? []).map((r) =>
        r.id === requestId
          ? {
              ...r,
              status: approve ? 'Approved' : 'Rejected',
              reviewedBy: actor,
              reviewedAt: ts,
              remarks: remarks?.trim() || (approve ? 'Approved; historical records preserved.' : 'Rejected'),
            }
          : r
      ),
      students: approve
        ? prev.students.map((stu) =>
            stu.id === req.studentId
              ? {
                  ...stu,
                  enrolledSubjectIds: Array.from(
                    new Set([
                      ...stu.enrolledSubjectIds.filter((id) => id !== req.currentSubjectId),
                      req.requestedSubjectId,
                    ])
                  ),
                  profileHistory: [
                    {
                      id: uid('ph'),
                      field: 'Elective Enrolment',
                      previousValue: prev.subjects.find((x) => x.id === req.currentSubjectId)?.code ?? req.currentSubjectId,
                      newValue: prev.subjects.find((x) => x.id === req.requestedSubjectId)?.code ?? req.requestedSubjectId,
                      modifiedBy: actor,
                      modifiedAt: ts,
                    },
                    ...stu.profileHistory,
                  ],
                }
              : stu
          )
        : prev.students,
      studentElectiveSelections: approve
        ? (prev.studentElectiveSelections ?? []).map((sel) =>
            sel.studentId === req.studentId && sel.subjectId === req.currentSubjectId
              ? { ...sel, status: 'Changed' }
              : sel
          )
        : prev.studentElectiveSelections,
    }));
    addAudit(
      approve ? 'APPROVE_ELECTIVE_CHANGE' : 'REJECT_ELECTIVE_CHANGE',
      'Electives',
      `${req.studentId}: ${req.currentSubjectId} -> ${req.requestedSubjectId}`
    );
    return { ok: true, message: approve ? 'Elective change approved & enrolment updated.' : 'Elective change request rejected.' };
  };

  const submitMajorProject: CmsContextValue['submitMajorProject'] = (input) => {
    const stu = state.students.find((s) => s.id === input.studentId);
    const sem = state.semesters.find((s) => s.id === stu?.semesterId);
    if (!stu || !sem) return { ok: false, message: 'Student not found.' };
    if (sem.number !== 8) {
      return { ok: false, message: 'Major Project is configured exclusively for Semester 8.' };
    }
    const existing = (state.majorProjects ?? []).find((p) => p.studentId === stu.id && p.semesterId === stu.semesterId);
    const id = existing?.id ?? uid('mproj');
    const ts = nowStr();
    const defaultComp = state.internalAssessmentComponents.find(
      (c) => c.semesterId === stu.semesterId && c.componentType === 'PROJECT'
    );
    updateState((prev) => ({
      ...prev,
      majorProjects: existing
        ? (prev.majorProjects ?? []).map((p) =>
            p.id === id
              ? { ...p, title: input.title.trim(), description: input.description.trim(), domain: input.domain?.trim(), status: 'Submitted' }
              : p
          )
        : [
            {
              id,
              studentId: stu.id,
              academicYearId: stu.academicYearId,
              semesterId: stu.semesterId,
              internalAssessmentComponentId: defaultComp?.id,
              title: input.title.trim(),
              description: input.description.trim(),
              domain: input.domain?.trim(),
              status: 'Submitted',
              maxMarks: defaultComp?.maxMarks ?? 100,
              submittedAt: ts,
            },
            ...(prev.majorProjects ?? []),
          ],
    }));
    addAudit('SUBMIT_MAJOR_PROJECT', 'Semester8', `${stu.rollNumber} submitted Major Project proposal`);
    return { ok: true, message: 'Major Project proposal submitted.' };
  };

  const assignProjectSupervisor: CmsContextValue['assignProjectSupervisor'] = (majorProjectId, facultyId) => {
    const actor = currentUser?.name ?? 'Admin';
    const ts = nowStr();
    updateState((prev) => ({
      ...prev,
      projectSupervisors: [
        ...(prev.projectSupervisors ?? []).map((s) =>
          s.majorProjectId === majorProjectId ? { ...s, isActive: false } : s
        ),
        { id: uid('psup'), majorProjectId, facultyId, assignedBy: actor, assignedAt: ts, isActive: true },
      ],
      majorProjects: (prev.majorProjects ?? []).map((p) =>
        p.id === majorProjectId && p.status === 'Submitted' ? { ...p, status: 'In Progress' } : p
      ),
    }));
    addAudit('ASSIGN_PROJECT_SUPERVISOR', 'Semester8', `Assigned supervisor ${facultyId} to project ${majorProjectId}`);
    return { ok: true, message: 'Project supervisor assigned.' };
  };

  const addProjectMilestone: CmsContextValue['addProjectMilestone'] = (majorProjectId, input) => {
    const existingCount = (state.projectMilestones ?? []).filter((m) => m.majorProjectId === majorProjectId).length;
    updateState((prev) => ({
      ...prev,
      projectMilestones: [
        ...(prev.projectMilestones ?? []),
        {
          id: uid('pmil'),
          majorProjectId,
          title: input.title.trim(),
          description: input.description?.trim(),
          dueDate: input.dueDate,
          status: 'Pending',
          sortOrder: existingCount + 1,
        },
      ],
    }));
  };

  const submitProjectDeliverable: CmsContextValue['submitProjectDeliverable'] = (majorProjectId, input) => {
    const ts = nowStr();
    updateState((prev) => ({
      ...prev,
      projectSubmissions: [
        {
          id: uid('psub'),
          majorProjectId,
          submissionType: input.submissionType,
          fileName: input.fileName.trim(),
          notes: input.notes?.trim(),
          submittedAt: ts,
        },
        ...(prev.projectSubmissions ?? []),
      ],
      majorProjects:
        input.submissionType === 'FINAL_REPORT'
          ? (prev.majorProjects ?? []).map((p) => (p.id === majorProjectId ? { ...p, status: 'Final Submitted' } : p))
          : prev.majorProjects,
    }));
    addAudit('SUBMIT_PROJECT_FILE', 'Semester8', `Uploaded ${input.submissionType}: ${input.fileName}`);
  };

  const addProjectReview: CmsContextValue['addProjectReview'] = (majorProjectId, input) => {
    updateState((prev) => ({
      ...prev,
      projectReviews: [
        {
          id: uid('prev'),
          majorProjectId,
          facultyId: input.facultyId,
          milestoneId: input.milestoneId,
          reviewDate: input.reviewDate,
          feedback: input.feedback.trim(),
          progressPct: Math.min(100, Math.max(0, input.progressPct)),
          status: input.status,
        },
        ...(prev.projectReviews ?? []),
      ],
      projectMilestones:
        input.milestoneId && input.status === 'Approved'
          ? (prev.projectMilestones ?? []).map((m) => (m.id === input.milestoneId ? { ...m, status: 'Completed' } : m))
          : prev.projectMilestones,
    }));
    addAudit('ADD_PROJECT_REVIEW', 'Semester8', `Recorded project review (${input.progressPct}%)`);
  };

  const evaluateMajorProject: CmsContextValue['evaluateMajorProject'] = (majorProjectId, input) => {
    const proj = (state.majorProjects ?? []).find((p) => p.id === majorProjectId);
    if (!proj) return { ok: false, message: 'Major Project not found.' };
    if (input.marksAwarded < 0 || input.marksAwarded > input.maxMarks) {
      return { ok: false, message: `Marks must be between 0 and ${input.maxMarks}.` };
    }
    const actor = currentUser?.name ?? 'Faculty';
    const ts = nowStr();
    const compId =
      input.componentId ??
      proj.internalAssessmentComponentId ??
      state.internalAssessmentComponents.find((c) => c.semesterId === proj.semesterId && c.componentType === 'PROJECT')?.id;
    updateState((prev) => ({
      ...prev,
      majorProjects: (prev.majorProjects ?? []).map((p) =>
        p.id === majorProjectId
          ? {
              ...p,
              marksAwarded: input.marksAwarded,
              maxMarks: input.maxMarks,
              remarks: input.remarks?.trim(),
              internalAssessmentComponentId: compId,
              status: 'Evaluated',
              evaluatedAt: ts,
            }
          : p
      ),
    }));
    const comp = state.internalAssessmentComponents.find((c) => c.id === compId);
    if (comp) {
      syncInternalComponentEntry({
        componentId: comp.id,
        studentId: proj.studentId,
        subjectId: comp.subjectId,
        semesterId: proj.semesterId,
        sourceAssignmentId: `proj-${proj.id}`,
        maxMarks: input.maxMarks,
        marksAwarded: input.marksAwarded,
        remarks: `Major Project: ${proj.title}`,
        actorName: actor,
      });
    }
    addAudit('EVALUATE_MAJOR_PROJECT', 'Semester8', `Awarded ${input.marksAwarded}/${input.maxMarks} for ${proj.title}`);
    return { ok: true, message: comp ? `Evaluated (${input.marksAwarded}/${input.maxMarks}) & synced to Internal Assessment.` : `Evaluated (${input.marksAwarded}/${input.maxMarks}).` };
  };

  const submitInternshipRecord: CmsContextValue['submitInternshipRecord'] = (input) => {
    const stu = state.students.find((s) => s.id === input.studentId);
    const sem = state.semesters.find((s) => s.id === stu?.semesterId);
    if (!stu || !sem) return { ok: false, message: 'Student not found.' };
    if (sem.number !== 8) return { ok: false, message: 'Internship module applies to Semester 8.' };
    const existing = (state.internshipRecords ?? []).find((r) => r.studentId === stu.id && r.semesterId === stu.semesterId);
    const id = existing?.id ?? uid('intern');
    const defaultComp = state.internalAssessmentComponents.find(
      (c) => c.semesterId === stu.semesterId && c.componentType === 'INTERNSHIP'
    );
    updateState((prev) => ({
      ...prev,
      internshipRecords: existing
        ? (prev.internshipRecords ?? []).map((r) =>
            r.id === id
              ? {
                  ...r,
                  organizationName: input.organizationName.trim(),
                  roleTitle: input.roleTitle.trim(),
                  location: input.location?.trim(),
                  startDate: input.startDate,
                  endDate: input.endDate,
                  durationWeeks: input.durationWeeks,
                  externalMentorName: input.externalMentorName?.trim(),
                  externalMentorContact: input.externalMentorContact?.trim(),
                  status: 'Submitted',
                }
              : r
          )
        : [
            {
              id,
              studentId: stu.id,
              academicYearId: stu.academicYearId,
              semesterId: stu.semesterId,
              internalAssessmentComponentId: defaultComp?.id,
              organizationName: input.organizationName.trim(),
              roleTitle: input.roleTitle.trim(),
              location: input.location?.trim(),
              startDate: input.startDate,
              endDate: input.endDate,
              durationWeeks: input.durationWeeks,
              externalMentorName: input.externalMentorName?.trim(),
              externalMentorContact: input.externalMentorContact?.trim(),
              status: 'Submitted',
              maxMarks: defaultComp?.maxMarks ?? 100,
            },
            ...(prev.internshipRecords ?? []),
          ],
    }));
    addAudit('SUBMIT_INTERNSHIP', 'Semester8', `${stu.rollNumber} submitted internship at ${input.organizationName}`);
    return { ok: true, message: 'Internship details submitted for verification.' };
  };

  const verifyInternshipRecord: CmsContextValue['verifyInternshipRecord'] = (internshipId, verified, facultyId) => {
    const actor = currentUser?.name ?? 'Admin';
    const ts = nowStr();
    updateState((prev) => ({
      ...prev,
      internshipRecords: (prev.internshipRecords ?? []).map((r) =>
        r.id === internshipId
          ? {
              ...r,
              status: verified ? 'Approved' : 'Under Review',
              verifiedBy: verified ? actor : undefined,
              verifiedAt: verified ? ts : undefined,
            }
          : r
      ),
      internshipSupervisors: facultyId
        ? [
            ...(prev.internshipSupervisors ?? []).map((s) =>
              s.internshipRecordId === internshipId ? { ...s, isActive: false } : s
            ),
            { id: uid('isup'), internshipRecordId: internshipId, facultyId, assignedBy: actor, assignedAt: ts, isActive: true },
          ]
        : prev.internshipSupervisors,
    }));
    addAudit('VERIFY_INTERNSHIP', 'Semester8', `${verified ? 'Verified' : 'Marked Under Review'} internship ${internshipId}`);
    return { ok: true, message: verified ? 'Internship verified & supervisor updated.' : 'Marked under review.' };
  };

  const submitInternshipDocument: CmsContextValue['submitInternshipDocument'] = (internshipId, input) => {
    const ts = nowStr();
    updateState((prev) => ({
      ...prev,
      internshipSubmissions: [
        {
          id: uid('isub'),
          internshipRecordId: internshipId,
          documentType: input.documentType,
          fileName: input.fileName.trim(),
          notes: input.notes?.trim(),
          submittedAt: ts,
        },
        ...(prev.internshipSubmissions ?? []),
      ],
      internshipRecords:
        input.documentType === 'FINAL_REPORT'
          ? (prev.internshipRecords ?? []).map((r) => (r.id === internshipId ? { ...r, status: 'Final Submitted' } : r))
          : prev.internshipRecords,
    }));
    addAudit('SUBMIT_INTERNSHIP_DOC', 'Semester8', `Uploaded ${input.documentType}: ${input.fileName}`);
  };

  const evaluateInternshipRecord: CmsContextValue['evaluateInternshipRecord'] = (internshipId, input) => {
    const rec = (state.internshipRecords ?? []).find((r) => r.id === internshipId);
    if (!rec) return { ok: false, message: 'Internship record not found.' };
    const totalMarks = Math.round((input.supervisorMarks + input.vivaMarks + input.reportMarks) * 100) / 100;
    if (totalMarks > input.maxMarks) {
      return { ok: false, message: `Combined marks (${totalMarks}) exceed maxMarks (${input.maxMarks}).` };
    }
    const actor = currentUser?.name ?? 'Faculty';
    const ts = nowStr();
    const compId =
      input.componentId ??
      rec.internalAssessmentComponentId ??
      state.internalAssessmentComponents.find((c) => c.semesterId === rec.semesterId && c.componentType === 'INTERNSHIP')?.id;
    updateState((prev) => ({
      ...prev,
      internshipEvaluations: [
        {
          id: uid('iev'),
          internshipRecordId: internshipId,
          evaluatorName: actor,
          supervisorMarks: input.supervisorMarks,
          vivaMarks: input.vivaMarks,
          reportMarks: input.reportMarks,
          totalMarks,
          maxMarks: input.maxMarks,
          feedback: input.feedback?.trim(),
          finalized: input.finalized,
          evaluatedAt: ts,
        },
        ...(prev.internshipEvaluations ?? []),
      ],
      internshipRecords: (prev.internshipRecords ?? []).map((r) =>
        r.id === internshipId
          ? {
              ...r,
              marksAwarded: totalMarks,
              maxMarks: input.maxMarks,
              internalAssessmentComponentId: compId,
              status: input.finalized ? 'Evaluated' : 'Under Review',
            }
          : r
      ),
    }));
    const comp = state.internalAssessmentComponents.find((c) => c.id === compId);
    if (comp && input.finalized) {
      syncInternalComponentEntry({
        componentId: comp.id,
        studentId: rec.studentId,
        subjectId: comp.subjectId,
        semesterId: rec.semesterId,
        sourceAssignmentId: `intern-${rec.id}`,
        maxMarks: input.maxMarks,
        marksAwarded: totalMarks,
        remarks: `Internship: ${rec.organizationName}`,
        actorName: actor,
      });
    }
    addAudit('EVALUATE_INTERNSHIP', 'Semester8', `Awarded ${totalMarks}/${input.maxMarks} for ${rec.organizationName}`);
    return {
      ok: true,
      message: comp && input.finalized
        ? `Internship evaluated (${totalMarks}/${input.maxMarks}) & synced to Internal Assessment.`
        : `Internship evaluation saved (${totalMarks}/${input.maxMarks}).`,
    };
  };

  return (
    <CmsContext.Provider
      value={{
        state,
        currentUser,
        backendUser,
        theme,
        setTheme,
        apiToken,
        hydrated,
        login,
        loginWithBackend,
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
        createRazorpayOrder,
        simulateQrScan,
        verifyRazorpayPayment,
        refundPayment,
        requestRevaluation,
        reviewRevaluation,
        completeRevaluation,
        dispatchNotification,
        reconcileTransaction,
        runEligibilityForExam,
        publishAssignmentEvaluation,
        syncInternalComponentEntry,
        registerStudentsBatch,
        createCurriculumStructure,
        updateCurriculumSemester,
        createElectiveGroup,
        addElectiveOption,
        submitStudentElectiveSelection,
        confirmElectiveSelections,
        submitElectiveChangeRequest,
        reviewElectiveChangeRequest,
        submitMajorProject,
        assignProjectSupervisor,
        addProjectMilestone,
        submitProjectDeliverable,
        addProjectReview,
        evaluateMajorProject,
        submitInternshipRecord,
        verifyInternshipRecord,
        submitInternshipDocument,
        evaluateInternshipRecord,
        focusedCalendarId,
        setFocusedCalendarId,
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
