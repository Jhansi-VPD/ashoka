import { Role } from '@/types/cms';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://localhost:4000/api/v1';

export const API_BASE = API_BASE_URL;

export const API_TOKEN_KEY = 'ashoka_cms_api_token_v1';
const JWT_KEY = 'ashoka_jwt_access_v1';
const BACKEND_USER_KEY = 'ashoka_backend_user_v1';

export interface BackendAuthUser {
  id: string;
  email: string;
  name: string;
  role:
    | 'STUDENT'
    | 'FACULTY'
    | 'EXAMINATION'
    | 'EXAM_ADMIN'
    | 'ACCOUNTS'
    | 'COLLEGE_ADMIN'
    | 'SUPER_ADMIN'
    | (string & {});
  mustResetPassword?: boolean;
  permissions: string[];
  studentId?: string | null;
  facultyId?: string | null;
  isDepartmentHead?: boolean;
  departmentId?: string | null;
}

const DEMO_PASSWORDS: Record<string, string> = {
  'student@ashoka.edu': 'Student@123',
  'faculty@ashoka.edu': 'Faculty@123',
  'faculty2@ashoka.edu': 'Faculty@123',
  'exam@ashoka.edu': 'Exam@123',
  'accounts@ashoka.edu': 'Accounts@123',
  'admin@ashoka.edu': 'Admin@123',
};

export function mapBackendRoleToFrontend(role: BackendAuthUser['role']): Role {
  if (role === 'STUDENT') return 'student';
  if (role === 'FACULTY') return 'faculty';
  if (role === 'EXAMINATION' || role === 'EXAM_ADMIN') return 'exam';
  if (role === 'ACCOUNTS') return 'accounts';
  return 'admin';
}

export function getStoredApiToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return sessionStorage.getItem(API_TOKEN_KEY) || sessionStorage.getItem(JWT_KEY);
  } catch {
    return null;
  }
}

export function getStoredJwt(): string | null {
  return getStoredApiToken();
}

export function setStoredApiToken(token: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      sessionStorage.setItem(API_TOKEN_KEY, token);
      sessionStorage.setItem(JWT_KEY, token);
    } else {
      sessionStorage.removeItem(API_TOKEN_KEY);
      sessionStorage.removeItem(JWT_KEY);
    }
  } catch {
    // Ignore restricted storage
  }
}

export function setStoredSession(accessToken: string, user: BackendAuthUser) {
  if (typeof window === 'undefined') return;
  try {
    setStoredApiToken(accessToken);
    sessionStorage.setItem(BACKEND_USER_KEY, JSON.stringify(user));
    window.dispatchEvent(new CustomEvent('ashoka-auth-ready', { detail: user }));
  } catch {
    // Ignore storage errors
  }
}

export function getStoredBackendUser(): BackendAuthUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(BACKEND_USER_KEY);
    return raw ? (JSON.parse(raw) as BackendAuthUser) : null;
  } catch {
    return null;
  }
}

export function clearStoredSession() {
  if (typeof window === 'undefined') return;
  try {
    setStoredApiToken(null);
    sessionStorage.removeItem(BACKEND_USER_KEY);
  } catch {
    // Ignore
  }
}

let inflightLogin: Promise<BackendAuthUser | null> | null = null;

export async function loginBackend(email: string, password: string): Promise<BackendAuthUser | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { accessToken: string; user: BackendAuthUser };
    if (data.accessToken && data.user) {
      setStoredSession(data.accessToken, data.user);
      return data.user;
    }
    return null;
  } catch {
    return null;
  }
}

export async function ensureBackendSession(email?: string): Promise<BackendAuthUser | null> {
  const existingToken = getStoredJwt();
  const existingUser = getStoredBackendUser();
  if (
    existingToken &&
    existingUser &&
    (!email || existingUser.email.toLowerCase() === email.trim().toLowerCase())
  ) {
    return existingUser;
  }

  const targetEmail = email?.trim().toLowerCase();
  if (targetEmail && DEMO_PASSWORDS[targetEmail]) {
    if (!inflightLogin) {
      inflightLogin = loginBackend(targetEmail, DEMO_PASSWORDS[targetEmail]).finally(() => {
        inflightLogin = null;
      });
    }
    return inflightLogin;
  }
  return existingUser;
}

export async function logoutBackend(): Promise<void> {
  const token = getStoredJwt();
  clearStoredSession();
  try {
    await fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    // Ignore network error on logout
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string | null; emailHint?: string } = {},
): Promise<T> {
  const { token: explicitToken, emailHint, ...fetchOpts } = options;
  if (explicitToken === undefined && (!getStoredJwt() || emailHint)) {
    await ensureBackendSession(emailHint);
  }
  const token = explicitToken !== undefined ? explicitToken : getStoredJwt();
  const headers = new Headers(fetchOpts.headers);
  if (!headers.has('Content-Type') && !(fetchOpts.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const res = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    ...fetchOpts,
    headers,
    credentials: 'include',
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const errObj = body as { message?: string | string[] | { message?: string }; error?: string } | null;
    const rawMsg =
      (typeof errObj?.message === 'object' && !Array.isArray(errObj.message)
        ? errObj.message?.message
        : Array.isArray(errObj?.message)
          ? errObj.message.join('; ')
          : errObj?.message) ||
      errObj?.error ||
      `HTTP ${res.status}`;
    const err = new Error(String(rawMsg)) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = body;
    throw err;
  }
  return body as T;
}

export async function downloadBackendFile(path: string, filename: string, emailHint?: string) {
  await ensureBackendSession(emailHint);
  const token = getStoredJwt();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const res = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function authLoginApi(email: string, password: string) {
  return apiRequest<{ accessToken: string; user: BackendAuthUser }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
    token: null,
  });
}

// ==========================================
// Master Reference Data (live UUIDs from backend)
// ==========================================

export interface MasterRefsPayload {
  academicYears: Array<{ id: string; label: string; isCurrent: boolean }>;
  courses: Array<{ id: string; code: string; name: string; departmentId: string }>;
  branches: Array<{ id: string; code: string; name: string; courseId: string; departmentId: string }>;
  semesters: Array<{ id: string; number: number; label: string }>;
  subjects: Array<{ id: string; code: string; name: string; credits: number; branchId: string; semesterId: string; isElective: boolean; maxMarks: number }>;
  regulations: Array<{ code: string; label: string; source: string }>;
  holidayTypes: string[];
}

export async function fetchMasterRefsApi(): Promise<MasterRefsPayload> {
  const [academicYears, courses, branches, semesters, subjects, regulations, holidayTypes] = await Promise.all([
    apiRequest<MasterRefsPayload['academicYears']>('/academic-years'),
    apiRequest<MasterRefsPayload['courses']>('/courses'),
    apiRequest<MasterRefsPayload['branches']>('/branches'),
    apiRequest<MasterRefsPayload['semesters']>('/semesters'),
    apiRequest<MasterRefsPayload['subjects']>('/subjects'),
    apiRequest<MasterRefsPayload['regulations']>('/regulations').catch(() => []),
    apiRequest<string[]>('/holiday-types').catch(() => ['National', 'State', 'Festival', 'Institutional']),
  ]);
  return { academicYears, courses, branches, semesters, subjects, regulations, holidayTypes };
}

export const addRegulationApi = (code: string) =>
  apiRequest<{ code: string; regulations: string[] }>('/regulations', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });

// ==========================================
// Academic Calendar Types & APIs
// ==========================================

export type CalendarStatusApi = 'DRAFT' | 'PENDING_APPROVAL' | 'PUBLISHED' | 'REVISION_REQUIRED' | 'ARCHIVED';
export type CalendarEventTypeApi =
  | 'SEMESTER_START'
  | 'SEMESTER_END'
  | 'INTERNAL_ASSESSMENT'
  | 'PRACTICAL_EXAMINATION'
  | 'SEMESTER_END_EXAMINATION'
  | 'SUPPLEMENTARY_EXAMINATION'
  | 'PROJECT_EVALUATION'
  | 'REGISTRATION_PERIOD'
  | 'HOLIDAY'
  | 'COLLEGE_EVENT'
  | 'OTHER_ACADEMIC_ACTIVITY';

export interface AcademicCalendarEventApi {
  id: string;
  academicCalendarId: string;
  title: string;
  eventType: CalendarEventTypeApi;
  eventCategory?: string | null;
  yearNumber?: number | null;
  semesterInYear?: number | null;
  regulationName?: string | null;
  scheduleSlot?: string | null;
  holidayType?: string | null;
  courseId?: string | null;
  branchId?: string | null;
  semesterId?: string | null;
  startDate: string;
  endDate: string;
  description: string;
  instructions?: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'REVISION_REQUIRED' | 'CANCELLED';
  course?: { id: string; code: string; name: string } | null;
  branch?: { id: string; code: string; name: string } | null;
  semester?: { id: string; number: number; label: string } | null;
  academicCalendar?: { id: string; name: string; academicYearId: string; status: CalendarStatusApi; revisionNumber: number };
  examinations?: Array<{ id: string; name: string; status: string; calendarRevisionFlagged?: boolean }>;
}

export interface AcademicCalendarHistoryApi {
  id: string;
  action: string;
  actorName: string;
  previousStatus?: string | null;
  newStatus: string;
  notes?: string | null;
  createdAt: string;
}

export interface AcademicCalendarApplicabilityApi {
  id: string;
  academicCalendarId: string;
  courseId: string;
  regulationName?: string | null;
  academicYearLevel?: number | null;
  course?: { id: string; code: string; name: string };
}

export interface AcademicCalendarApi {
  id: string;
  name: string;
  academicYearId: string;
  courseId?: string | null;
  branchId?: string | null;
  semesterId?: string | null;
  startDate: string;
  endDate: string;
  description: string;
  status: CalendarStatusApi;
  revisionNumber: number;
  revisionReason?: string | null;
  applicableRegulations?: string[];
  applicabilities?: AcademicCalendarApplicabilityApi[];
  createdBy: string;
  updatedBy?: string | null;
  submittedBy?: string | null;
  publishedBy?: string | null;
  publishedAt?: string | null;
  alreadyPublished?: boolean;
  notificationWarning?: string;
  academicYear?: { id: string; label: string };
  course?: { id: string; code: string; name: string } | null;
  branch?: { id: string; code: string; name: string } | null;
  semester?: { id: string; number: number; label: string } | null;
  events: AcademicCalendarEventApi[];
  history: AcademicCalendarHistoryApi[];
}

export interface YearScheduleSlotPayload {
  id?: string;
  courseId: string;
  yearNumber: number;
  semesterInYear: number;
  regulationName?: string;
  scheduleSlot: 'MID_1' | 'MID_2' | 'SEMESTER_EXAM';
  title: string;
  startDate: string;
  endDate: string;
  semesterId?: string;
  branchId?: string;
  description?: string;
  instructions?: string;
}

export interface HolidayEntryPayload {
  id?: string;
  title: string;
  startDate: string;
  endDate?: string;
  holidayType: string;
  description?: string;
}

export interface ExamWindowEntryPayload {
  id?: string;
  title: string;
  eventType: CalendarEventTypeApi;
  courseId?: string;
  yearNumber?: number;
  semesterId?: string;
  branchId?: string;
  regulationName?: string;
  startDate: string;
  endDate: string;
  description?: string;
  instructions?: string;
}

export interface SaveStructuredCalendarPayload {
  name: string;
  academicYearId: string;
  startDate: string;
  endDate: string;
  description?: string;
  courseId?: string;
  branchId?: string;
  semesterId?: string;
  applicableCourseIds?: string[];
  applicableRegulations?: string[];
  applicabilities?: Array<{ courseId: string; regulationName?: string; academicYearLevel?: number }>;
  yearSchedules?: YearScheduleSlotPayload[];
  holidays?: HolidayEntryPayload[];
  examWindows?: ExamWindowEntryPayload[];
}

export interface PrintCalendarPayloadApi {
  institutionName: string;
  printedAt: string;
  calendar: AcademicCalendarApi;
  groupedSchedules: Array<{
    courseId: string;
    courseCode: string;
    courseName: string;
    yearNumber: number;
    regulationName: string;
    semester1: AcademicCalendarEventApi[];
    semester2: AcademicCalendarEventApi[];
  }>;
  holidays: AcademicCalendarEventApi[];
  examWindows: AcademicCalendarEventApi[];
}

export const listAcademicCalendarsApi = (params?: Record<string, string>) => {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString() : '';
  return apiRequest<AcademicCalendarApi[]>(`/academic-calendars${qs ? `?${qs}` : ''}`);
};

export const listPublishedCalendarsApi = (params?: Record<string, string>) => {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString() : '';
  return apiRequest<AcademicCalendarApi[]>(`/academic-calendars/published${qs ? `?${qs}` : ''}`);
};

export const getCalendarByIdApi = (id: string) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}`);

export const getPrintCalendarApi = (id: string) =>
  apiRequest<PrintCalendarPayloadApi>(`/academic-calendars/${id}/print`);

export const createAcademicCalendarApi = (payload: SaveStructuredCalendarPayload) =>
  apiRequest<AcademicCalendarApi>('/academic-calendars', { method: 'POST', body: JSON.stringify(payload) });

export const saveCalendarDraftApi = (id: string, payload: SaveStructuredCalendarPayload) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}/draft`, { method: 'PUT', body: JSON.stringify(payload) });

export const updateAcademicCalendarApi = (id: string, payload: Record<string, unknown>) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const addCalendarEventApi = (calendarId: string, payload: Record<string, unknown>) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${calendarId}/events`, { method: 'POST', body: JSON.stringify(payload) });

export const updateCalendarEventApi = (eventId: string, payload: Record<string, unknown>) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/events/${eventId}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteCalendarEventApi = (eventId: string) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/events/${eventId}`, { method: 'DELETE' });

export const submitCalendarApi = (id: string) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}/submit`, { method: 'POST', body: JSON.stringify({}) });

export const publishCalendarApi = (id: string) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}/publish`, { method: 'POST', body: JSON.stringify({}) });

export const reviseCalendarApi = (
  id: string,
  payload: { reason: string; keepPublished?: string; eventUpdates?: Array<{ eventId: string; startDate?: string; endDate?: string; title?: string }> },
) => apiRequest<{ calendar: AcademicCalendarApi; flaggedExaminationIds: string[] }>(`/academic-calendars/${id}/revise`, { method: 'POST', body: JSON.stringify(payload) });

export const getPublishedCalendarEventsApi = (params?: Record<string, string>) => {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString() : '';
  return apiRequest<AcademicCalendarEventApi[]>(`/academic-calendars/events/published${qs ? `?${qs}` : ''}`);
};

// ==========================================
// Examination Planning & Timetable Versioning APIs
// ==========================================

export type TimetableVersionStatusApi =
  | 'DRAFT'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'REJECTED'
  | 'REVISION_REQUIRED'
  | 'ARCHIVED';

export interface TimetableSessionApi {
  id: string;
  timetableVersionId: string;
  subjectId: string;
  examinationDate: string;
  startTime: string;
  endTime: string;
  reportingTime: string;
  durationMinutes: number;
  sessionName: string;
  instructions?: string | null;
  subject?: { id: string; code: string; name: string; isElective?: boolean };
}

export interface TimetableVersionApi {
  id: string;
  examinationId: string;
  versionNumber: number;
  status: TimetableVersionStatusApi;
  revisionReason?: string | null;
  submittedByName?: string | null;
  submittedAt?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  publishedByName?: string | null;
  publishedAt?: string | null;
  rejectedReason?: string | null;
  sessions: TimetableSessionApi[];
  approvals: Array<{
    id: string;
    approverName: string;
    approverRole: string;
    action: string;
    comments?: string | null;
    actionAt: string;
  }>;
  examination?: PlannedExaminationApi;
}

export interface PlannedExaminationApi {
  id: string;
  academicCalendarEventId?: string | null;
  examinationCode?: string | null;
  name: string;
  type: 'REGULAR' | 'SUPPLEMENTARY' | 'INTERNAL';
  category?: string | null;
  academicYearId: string;
  semesterId: string;
  courseId: string;
  branchId: string;
  regStart: string;
  regEnd: string;
  examStart: string;
  examEnd: string;
  timetablePublishDate?: string | null;
  hallTicketReleaseDate?: string | null;
  instructions?: string | null;
  defaultMaxMarks: number;
  defaultPassingMarks: number;
  examFeePaise: number;
  status: string;
  calendarRevisionFlagged: boolean;
  calendarRevisionNote?: string | null;
  outsideCalendarOverride: boolean;
  overrideJustification?: string | null;
  academicYear?: { id: string; label: string };
  course?: { id: string; code: string; name: string };
  branch?: { id: string; code: string; name: string };
  semester?: { id: string; number: number; label: string };
  calendarEvent?: AcademicCalendarEventApi | null;
  subjects?: Array<{
    id: string;
    subjectId: string;
    maximumMarks: number;
    passingMarks: number;
    subject: { id: string; code: string; name: string; isElective: boolean; credits: number };
  }>;
  timetableVersions?: TimetableVersionApi[];
  auditLogs?: Array<{ id: string; action: string; performedByName: string; performedAt: string; oldValues?: unknown; newValues?: unknown }>;
  _count?: { registrations: number };
}

export interface PlanningEventApi extends AcademicCalendarEventApi {
  suggestedExamType: 'REGULAR' | 'SUPPLEMENTARY' | 'INTERNAL';
  planningStatus:
    | 'UPCOMING'
    | 'PLANNING_REQUIRED'
    | 'EXAMINATION_CREATED'
    | 'TIMETABLE_UNDER_PREPARATION'
    | 'AWAITING_APPROVAL'
    | 'PUBLISHED'
    | 'REVISION_REQUIRED';
  academicCalendar: { id: string; name: string; academicYearId: string; courseId?: string | null; branchId?: string | null; semesterId?: string | null; status: CalendarStatusApi; revisionNumber: number; academicYear?: { label: string } };
  examinations: PlannedExaminationApi[];
}

export interface ApplicableSubjectApi {
  id: string;
  code: string;
  name: string;
  credits: number;
  isElective: boolean;
  subjectType: string;
  maximumMarks: number;
  passingMarks: number;
  applicableStudentCount: number;
  alreadySelected: boolean;
}

export interface TimetableValidationApi {
  valid: boolean;
  errors: Array<{
    type: string;
    subjectId: string;
    subjectCode?: string;
    conflictSubjectCode?: string;
    date: string;
    reason: string;
  }>;
  checkedStudents: number;
  sessionCount: number;
  windowStart: string;
  windowEnd: string;
}

export const listPlanningEventsApi = (params?: Record<string, string>) => {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString() : '';
  return apiRequest<PlanningEventApi[]>(`/examination-planning/events${qs ? `?${qs}` : ''}`);
};

export const getPlanningEventDetailsApi = (eventId: string) =>
  apiRequest<PlanningEventApi & { applicableSubjects: ApplicableSubjectApi[] }>(`/examination-planning/events/${eventId}`);

export const listBackendExaminationsApi = () =>
  apiRequest<PlannedExaminationApi[]>('/examinations');

export const createPlannedExamApi = (payload: Record<string, unknown>) =>
  apiRequest<PlannedExaminationApi>('/examinations', { method: 'POST', body: JSON.stringify(payload) });

export const updatePlannedExamApi = (examId: string, payload: Record<string, unknown>) =>
  apiRequest<PlannedExaminationApi>(`/examinations/${examId}/details`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteDraftExamApi = (examId: string) =>
  apiRequest<{ deleted: boolean }>(`/examinations/${examId}`, { method: 'DELETE' });

export const getExamDetailsApi = (examId: string) =>
  apiRequest<PlannedExaminationApi>(`/examinations/${examId}/details`);

export const getExamApplicableSubjectsApi = (examId: string) =>
  apiRequest<ApplicableSubjectApi[]>(`/examinations/${examId}/applicable-subjects`);

export const addExamSubjectsApi = (examId: string, subjects: Array<{ subjectId: string; maximumMarks?: number; passingMarks?: number }>) =>
  apiRequest<PlannedExaminationApi>(`/examinations/${examId}/subjects`, { method: 'POST', body: JSON.stringify({ subjects }) });

export const removeExamSubjectApi = (examId: string, subjectId: string) =>
  apiRequest<PlannedExaminationApi>(`/examinations/${examId}/subjects/${subjectId}`, { method: 'DELETE' });

export const submitExamForTimetableApi = (examId: string) =>
  apiRequest<PlannedExaminationApi>(`/examinations/${examId}/submit-for-timetable`, { method: 'POST', body: JSON.stringify({}) });

export const createTimetableVersionApi = (examId: string, payload: { revisionReason?: string; copyFromVersionId?: string }) =>
  apiRequest<TimetableVersionApi>(`/examinations/${examId}/timetable-versions`, { method: 'POST', body: JSON.stringify(payload) });

export const saveTimetableSessionsApi = (
  versionId: string,
  sessions: Array<{
    subjectId: string;
    examinationDate: string;
    startTime: string;
    endTime: string;
    reportingTime: string;
    durationMinutes: number;
    sessionName: string;
    instructions?: string;
  }>,
) => apiRequest<TimetableVersionApi>(`/timetable-versions/${versionId}/sessions`, { method: 'PUT', body: JSON.stringify({ sessions }) });

export const validateTimetableVersionApi = (versionId: string) =>
  apiRequest<TimetableValidationApi>(`/timetable-versions/${versionId}/validate`, { method: 'POST', body: JSON.stringify({}) });

export const submitTimetableVersionApi = (versionId: string) =>
  apiRequest<TimetableVersionApi>(`/timetable-versions/${versionId}/submit`, { method: 'POST', body: JSON.stringify({}) });

export const listApprovalQueueApi = () =>
  apiRequest<TimetableVersionApi[]>('/timetable-versions/approvals/pending');

export const reviewTimetableVersionApi = (
  versionId: string,
  payload: { action: 'APPROVED' | 'REJECTED' | 'MODIFICATION_REQUESTED'; comments?: string },
) => apiRequest<TimetableVersionApi>(`/timetable-versions/${versionId}/review`, { method: 'POST', body: JSON.stringify(payload) });

export const publishTimetableVersionApi = (versionId: string) =>
  apiRequest<TimetableVersionApi>(`/timetable-versions/${versionId}/publish`, { method: 'POST', body: JSON.stringify({}) });

export const getAdminExamOversightApi = () =>
  apiRequest<{
    calendars: AcademicCalendarApi[];
    examinations: PlannedExaminationApi[];
    approvals: TimetableVersionApi[];
  }>('/admin/examination-oversight');

export interface PublishedScheduleCardApi {
  examinationId: string;
  examinationName: string;
  examinationCode?: string | null;
  examType: string;
  academicYear: string;
  courseName: string;
  branchName: string;
  semesterLabel: string;
  instructions?: string | null;
  examStart?: string;
  examEnd?: string;
  regStart?: string;
  regEnd?: string;
  examFeePaise?: number;
  versionNumber: number;
  isRevised: boolean;
  revisionReason?: string | null;
  publishedAt?: string | null;
  registrationStatus?: string;
  applicationNo?: string | null;
  feePaid?: boolean;
  eligibilitySummary?: string;
  hallTicketStatus?: string;
  sessions: Array<TimetableSessionApi & { assignedClasses?: string[] }>;
  previousVersion?: { versionNumber: number; publishedAt?: string | null; sessions: TimetableSessionApi[] } | null;
  auditHistory?: Array<{ id: string; action: string; performedByName: string; performedAt: string }>;
}

export const getFacultyExamScheduleApi = () =>
  apiRequest<PublishedScheduleCardApi[]>('/faculty/examination-schedule');

export const getStudentExamScheduleApi = () =>
  apiRequest<PublishedScheduleCardApi[]>('/student/examination-schedule');

export const fetchBackendNotificationsApi = () =>
  apiRequest<Array<{
    id: string;
    title: string;
    message: string;
    type: string;
    targetCalendarId?: string | null;
    targetExamId?: string | null;
    createdBy: string;
    createdAt: string;
    read: boolean;
  }>>('/notifications/me');

export const markBackendNotificationReadApi = (id: string) =>
  apiRequest(`/notifications/${id}/read`, { method: 'POST', body: JSON.stringify({}) });

// ============================================================================
// Stage 2: Eligibility Precheck, Closing Verification & Fee Payment Extensions
// ============================================================================

export interface EligibilityPrecheckApi {
  examId: string;
  examName: string;
  alreadyRegistered: boolean;
  registration?: { id: string; applicationNo: string; status: string; verificationStatus: string } | null;
  eligibleToRegister: boolean;
  attendanceEligible: boolean;
  feeCleared: boolean;
  hasApprovedExtension: boolean;
  extensionRequest?: FeeExtensionRequestApi | null;
  overallAttendancePct: number;
  requiredPct: number;
  outstandingFeePaise: number;
  subjectBreakdown: Array<{
    subjectId: string;
    code: string;
    name: string;
    conducted: number;
    attended: number;
    percentage: number;
    requiredPct: number;
    condoned: boolean;
    attendanceOk: boolean;
  }>;
  blockReasons: string[];
}

export interface FeeExtensionRequestApi {
  id: string;
  studentId: string;
  examId?: string | null;
  outstandingPaise: number;
  reason: string;
  requestedPaymentDate: string;
  extendedDeadline?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string | null;
  reviewRemarks?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  student?: { id: string; rollNumber: string; name: string };
  examination?: { id: string; name: string; regEnd?: string } | null;
}

export const precheckExamEligibilityApi = (examId: string) =>
  apiRequest<EligibilityPrecheckApi>(`/examinations/${examId}/eligibility-precheck`);

export const closeAndVerifyExamRegistrationsApi = (examId: string) =>
  apiRequest<{
    examId: string;
    closed: boolean;
    summary: {
      totalClassStudents: number;
      registeredCount: number;
      verifiedCount: number;
      paymentPendingCount: number;
      ineligibleCount: number;
      attendanceShortageCount: number;
      notRegisteredCount: number;
    };
    rows: Array<{
      registrationId: string;
      studentId: string;
      rollNumber: string;
      studentName: string;
      applicationNo: string;
      verificationStatus: string;
      notes: string;
      minAttendancePct: number;
      outstandingFeePaise: number;
    }>;
    notRegisteredStudents: Array<{ id: string; rollNumber: string; name: string }>;
  }>(`/examinations/${examId}/close-and-verify`, { method: 'POST', body: JSON.stringify({}) });

export const createFeeExtensionRequestApi = (payload: {
  examId?: string;
  feeRecordId?: string;
  reason: string;
  requestedPaymentDate: string;
}) =>
  apiRequest<FeeExtensionRequestApi>('/fee-extension-requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const listMyFeeExtensionRequestsApi = () =>
  apiRequest<FeeExtensionRequestApi[]>('/fee-extension-requests/me');

export const listFeeExtensionRequestsApi = (status?: string) =>
  apiRequest<FeeExtensionRequestApi[]>(
    `/fee-extension-requests${status ? `?status=${encodeURIComponent(status)}` : ''}`,
  );

export const reviewFeeExtensionRequestApi = (
  id: string,
  payload: { decision: 'APPROVED' | 'REJECTED'; extendedDeadline?: string; remarks?: string },
) =>
  apiRequest<FeeExtensionRequestApi>(`/fee-extension-requests/${id}/review`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// ============================================================================
// Stage 3: Non-Adjacent Seating & 3-Day Bulk Hall Ticket Batches
// ============================================================================

export const generateNonAdjacentSeatingApi = (
  examId: string,
  payload: { policy?: 'CONSECUTIVE' | 'RANDOM' | 'ALTERNATE' | 'INTERLEAVED'; slotId?: string },
) =>
  apiRequest<{ plan: { id: string; version: number; allocationMethod: string }; allocations: unknown[] }>(
    `/examinations/${examId}/seating/generate`,
    { method: 'POST', body: JSON.stringify(payload) },
  );

export const validateExamSeatingApi = (examId: string) =>
  apiRequest<{
    valid: boolean;
    adjacencyConflicts: Array<{ roomId: string; rowLabel: string; colA: number; colB: number; subjectId: string }>;
    allocatedCount: number;
    confirmedRegistrations: number;
    totalRoomCapacity: number;
  }>(`/examinations/${examId}/seating/validate`);

export const getMyExamSeatingApi = () =>
  apiRequest<
    Array<{
      id: string;
      seatNumber: string;
      rowLabel?: string | null;
      colNumber?: number | null;
      room: { roomNumber: string; building: string; floor: string };
      exam: { id: string; name: string; type: string };
      slot: { date: string; shift: string; subject: { code: string; name: string } };
    }>
  >('/student/seating/me');

export interface ExamVerificationSummaryApi {
  examId: string;
  registeredCount: number;
  eligibleCount: number;
  ineligibleCount: number;
  missingFeeCount: number;
  attendanceShortageCount: number;
  ticketsGeneratedCount: number;
  rows: Array<{
    studentId: string;
    rollNumber: string;
    studentName: string;
    registrationStatus: string;
    verificationStatus: string;
    eligible: boolean;
    feeCleared: boolean;
    minAttendancePct: number;
    outstandingFeePaise: number;
    ticketNumber?: string | null;
    ticketStatus?: string | null;
  }>;
  batches: Array<{
    id: string;
    registeredCount: number;
    eligibleCount: number;
    ineligibleCount: number;
    generatedCount: number;
    skippedExistingCount: number;
    generatedBy: string;
    publishedAt?: string | null;
    createdAt: string;
  }>;
}

export const getExamVerificationSummaryApi = (
  examId: string,
  filters?: { branchId?: string; semesterId?: string; batchId?: string },
) => {
  const qs = new URLSearchParams();
  if (filters?.branchId) qs.set('branchId', filters.branchId);
  if (filters?.semesterId) qs.set('semesterId', filters.semesterId);
  if (filters?.batchId) qs.set('batchId', filters.batchId);
  const query = qs.toString();
  return apiRequest<ExamVerificationSummaryApi>(
    `/examinations/${examId}/verification-summary${query ? `?${query}` : ''}`,
  );
};

export const generateHallTicketsBatchApi = (
  examId: string,
  payload?: { branchId?: string; semesterId?: string; batchId?: string },
) =>
  apiRequest<{
    batchId: string;
    registered: number;
    eligible: number;
    generated: number;
    skippedExisting: number;
    blocked: number;
  }>(`/examinations/${examId}/hall-tickets/generate`, {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });

export const publishHallTicketsBatchApi = (examId: string) =>
  apiRequest<{ published: boolean; count: number }>(`/examinations/${examId}/hall-tickets/publish`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

// ============================================================================
// Stage 5 & 6: Faculty External Marks, SGPA Verification & Admin Result Authority
// ============================================================================

export interface FacultyMarksWorkbenchApi {
  allocations: Array<{
    id: string;
    subjectId: string;
    className: string;
    subject: { id: string; code: string; name: string; credits: number };
    branch: { id: string; code: string; name: string };
    semester: { id: string; number: number; label: string };
  }>;
  exams: Array<{
    id: string;
    name: string;
    type: string;
    status: string;
    subjects: Array<{
      id: string;
      subjectId: string;
      maximumMarks: number;
      internalMaxMarks: number;
      externalMaxMarks: number;
      internalWeightPct: number;
      externalWeightPct: number;
      subject: { id: string; code: string; name: string; credits: number };
    }>;
    registrations: Array<{
      studentId: string;
      subjectIds: string[];
      student: { id: string; rollNumber: string; name: string };
    }>;
    marksRecords: Array<{
      id: string;
      studentId: string;
      subjectId: string;
      internalMarks?: number | null;
      externalMarks?: number | null;
      marksObtained: number;
      maxMarks: number;
      grade: string;
      gradePoints?: number | null;
      status: string;
      resultCase: string;
    }>;
  }>;
  iaResults: Array<{
    studentId: string;
    subjectId: string;
    semesterId: string;
    totalMarks: number;
    maxMarks: number;
  }>;
}

export const getFacultyMarksWorkbenchApi = () =>
  apiRequest<FacultyMarksWorkbenchApi>('/faculty/marks-workbench');

export const saveFacultyExternalMarksApi = (
  examId: string,
  payload: {
    subjectId: string;
    rows: Array<{ studentId: string; externalMarks: number; resultCase?: string; remarks?: string }>;
    submit?: boolean;
  },
) =>
  apiRequest<{ savedCount: number; status: string }>(`/examinations/${examId}/faculty-marks`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const getFacultyPublishedResultsApi = () =>
  apiRequest<{
    subjectSummaries: Array<{
      subjectId: string;
      subjectCode: string;
      subjectName: string;
      className: string;
      totalPublished: number;
      passedCount: number;
      passRatePct: number;
      avgMarks: number;
    }>;
    records: Array<{
      id: string;
      marksObtained: number;
      maxMarks: number;
      internalMarks?: number | null;
      externalMarks?: number | null;
      grade: string;
      student: { id: string; rollNumber: string; name: string };
      subject: { code: string; name: string };
      exam: { id: string; name: string; type: string };
    }>;
  }>('/faculty/results');

export const verifyAndSubmitResultsApi = (examId: string) =>
  apiRequest<{ verified: boolean; totalRecords: number; totalStudents: number }>(
    `/examinations/${examId}/results/verify-and-submit`,
    { method: 'POST', body: JSON.stringify({}) },
  );

export interface ResultApprovalStatusApi {
  exam: { id: string; name: string; status: string } | null;
  totalRecords: number;
  statuses: { draft: number; submitted: number; reviewed: number; approved: number; published: number };
  latestApproval?: {
    id: string;
    submittedByName: string;
    submittedAt: string;
    totalRecords: number;
    totalStudents: number;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    approverName?: string | null;
    comments?: string | null;
    actionAt?: string | null;
  } | null;
  memosCount: number;
  studentSummaries: Array<{
    studentId: string;
    rollNumber: string;
    studentName: string;
    subjectsCount: number;
    totalMarks: number;
    maxMarks: number;
    sgpa: number;
    totalCredits: number;
    earnedCredits: number;
    backlogCount: number;
    overallPass: boolean;
  }>;
}

export const getResultApprovalStatusApi = (examId: string) =>
  apiRequest<ResultApprovalStatusApi>(`/examinations/${examId}/result-approval-status`);

export const adminApproveResultsApi = (examId: string, comments?: string) =>
  apiRequest<{ count: number }>(`/examinations/${examId}/results/approve`, {
    method: 'POST',
    body: JSON.stringify({ comments }),
  });

export const adminRejectResultsApi = (examId: string, comments: string) =>
  apiRequest<{ count: number }>(`/examinations/${examId}/results/reject`, {
    method: 'POST',
    body: JSON.stringify({ comments }),
  });

export const adminPublishResultsApi = (examId: string) =>
  apiRequest<{ publishedStudents: number }>(`/examinations/${examId}/results/publish`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

export const getMyResultsApi = () =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      internalMarks?: number | null;
      externalMarks?: number | null;
      marksObtained: number;
      maxMarks: number;
      grade: string;
      gradePoints?: number | null;
      credits?: number | null;
      passed?: boolean | null;
      subject: { id: string; code: string; name: string; credits: number };
      exam: { id: string; name: string; type: string };
    }>
  >('/results/me');

export const getMyMarksMemosApi = () =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      memoNumber: string;
      version: number;
      totalMarks: number;
      maxMarks: number;
      sgpa?: number | null;
      totalCredits: number;
      earnedCredits: number;
      backlogCount: number;
      overallPass: boolean;
      approvedBy?: string | null;
      publishedBy?: string | null;
      publishedAt: string;
      signedUrl?: string | null;
      exam: { id: string; name: string; type: string };
    }>
  >('/results/me/history');

// ============================================================================
// Tech Spec v2.0: EXAM_ADMIN Elective Queue, Configurable Shifts, Draft Batches, Passed-Out Archives
// ============================================================================

export interface EnrichedElectiveChangeRequestApi {
  id: string;
  studentId: string;
  semesterId: string;
  currentSubjectId: string;
  requestedSubjectId: string;
  reason: string;
  attendancePctSnapshot?: number | null;
  examRegistrationStatus?: string | null;
  effectiveDate?: string | null;
  workflowStatus: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string | null;
  remarks?: string | null;
  submittedAt: string;
  student: {
    id: string;
    rollNumber: string;
    name: string;
    institutionalEmail: string;
    course?: { name: string };
    branch?: { code: string; name: string };
    semester?: { label: string };
  };
  currentSubject: { code: string; name: string };
  requestedSubject: { code: string; name: string };
  liveAttendance?: { attended: number; conducted: number; percentage: number };
  examRegistrationContext?: {
    examId: string;
    examName: string;
    examStatus: string;
    registrationStatus: string;
    feePaid: boolean;
  } | null;
  history?: Array<{
    id: string;
    fromStatus?: string | null;
    toStatus: string;
    actorRole?: string | null;
    remarks?: string | null;
    createdAt: string;
  }>;
}

export const listElectiveChangeQueueApi = (status?: string) =>
  apiRequest<EnrichedElectiveChangeRequestApi[]>(
    `/electives/change-requests${status ? `?status=${encodeURIComponent(status)}` : ''}`,
  );

export const reviewElectiveChangeApi = (id: string, payload: { approve: boolean; remarks?: string }) =>
  apiRequest<EnrichedElectiveChangeRequestApi>(`/electives/change-requests/${id}/review`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export interface ExamShiftConfigApi {
  id: string;
  shiftCode: string;
  label: string;
  startTime: string;
  endTime: string;
  reportingTime: string;
  durationMinutes: number;
  isActive: boolean;
}

export const listExamShiftsApi = () => apiRequest<ExamShiftConfigApi[]>('/examination-shifts');

export const createExamShiftApi = (payload: {
  shiftCode: string;
  label: string;
  startTime: string;
  endTime: string;
  reportingTime: string;
  durationMinutes?: number;
}) => apiRequest<ExamShiftConfigApi>('/examination-shifts', { method: 'POST', body: JSON.stringify(payload) });

export const listGenerationBatchesApi = (examId: string) =>
  apiRequest<
    Array<{
      id: string;
      status: string;
      generatedBy: string;
      totalStudents: number;
      unallocatedCount: number;
      conflictCount: number;
      createdAt: string;
      conflicts: Array<{ id: string; conflictType: string; severity: string; description: string; resolved: boolean }>;
    }>
  >(`/examinations/${examId}/generation-batches`);

export const listPassedOutStudentsApi = (search?: string) =>
  apiRequest<{
    data: Array<{
      id: string;
      rollNumber: string;
      name: string;
      institutionalEmail: string;
      status: string;
      aadhaarMasked: string;
      course?: { name: string };
      branch?: { name: string };
      semester?: { label: string };
    }>;
    total: number;
  }>(`/students?status=PASSED_OUT${search ? `&search=${encodeURIComponent(search)}` : ''}`);

export const getStudentArchiveApi = (studentId: string) =>
  apiRequest<{
    id: string;
    rollNumber: string;
    name: string;
    status: string;
    aadhaarMasked: string;
    archiveRecord?: { graduatedAt: string; finalCgpa?: number | null; totalCreditsEarned: number; backlogsPending: number } | null;
    marksMemos: Array<{ id: string; memoNumber: string; sgpa?: number | null; totalMarks: number; maxMarks: number; overallPass: boolean; exam: { name: string } }>;
    examRegistrations: Array<{ id: string; applicationNo: string; status: string; exam: { name: string; type: string } }>;
    certificates: Array<{ id: string; certificateNo: string; title: string; type: string }>;
  }>(`/students/${studentId}/archive`);

export const getInstitutionSettingsApi = () =>
  apiRequest<Array<{ key: string; value: unknown }>>('/admin/settings');

export const putInstitutionSettingApi = (key: string, value: unknown) =>
  apiRequest(`/admin/settings/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });

export const getPortalStateApi = (token?: string | null) =>
  apiRequest<{
    initialized: boolean;
    version: number;
    updatedBy?: string | null;
    updatedAt?: string | null;
    state: Record<string, unknown> | null;
  }>('/portal/state', { token });

export const syncPortalStateApi = (
  state: unknown,
  baseVersion?: number,
  token?: string | null,
) =>
  apiRequest<{
    ok: boolean;
    version: number;
    updatedAt: string;
    relationalSummary?: Record<string, number>;
  }>('/portal/state', {
    method: 'PUT',
    token,
    body: JSON.stringify({ state, baseVersion }),
  });
