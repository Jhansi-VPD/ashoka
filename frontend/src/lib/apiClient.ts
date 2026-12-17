import { Role } from '@/types/cms';

const configuredApiBaseUrl =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://localhost:4000/api/v1';

function isLocalFrontend() {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

export const API_BASE_URL = isLocalFrontend() ? 'http://localhost:4000/api/v1' : configuredApiBaseUrl;

export const API_BASE = API_BASE_URL;

export function resolveProtectedFileUrl(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  const backendOrigin = API_BASE_URL.replace(/\/api\/v1$/, '');
  return url.startsWith('/') ? `${backendOrigin}${url}` : `${backendOrigin}/${url}`;
}

export async function openProtectedFile(url?: string | null, fileName?: string): Promise<boolean> {
  const resolved = resolveProtectedFileUrl(url);
  if (!resolved) return false;
  if (resolved.startsWith('http') && !resolved.includes('/api/v1/files/object')) {
    window.open(resolved, '_blank', 'noopener,noreferrer');
    return true;
  }
  const token = getStoredApiToken();
  const res = await fetch(resolved, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    throw new Error(`Unable to download protected file (${res.status})`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  if (fileName) a.download = fileName;
  else a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
  return true;
}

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
    | 'ACCOUNTS'
    | 'SUPER_ADMIN'
    | (string & {});
  mustResetPassword?: boolean;
  permissions: string[];
  studentId?: string | null;
  facultyId?: string | null;
  isDepartmentHead?: boolean;
  departmentId?: string | null;
}

export function mapBackendRoleToFrontend(role: BackendAuthUser['role']): Role {
  if (role === 'STUDENT') return 'student';
  if (role === 'FACULTY') return 'faculty';
  if (role === 'EXAMINATION') return 'exam';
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
  invalidateMasterRefsCache();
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
    document.cookie = 'ashoka_session=1; path=/; max-age=86400; SameSite=Lax';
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
  invalidateMasterRefsCache();
  if (typeof window === 'undefined') return;
  try {
    setStoredApiToken(null);
    sessionStorage.removeItem(BACKEND_USER_KEY);
    document.cookie = 'ashoka_session=; path=/; max-age=0; SameSite=Lax';
  } catch {
    // Ignore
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
  return null;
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

const inFlightGets = new Map<string, Promise<unknown>>();
const inFlightPortalLoads = new Map<string, Promise<unknown>>();
const MASTER_REFS_TTL_MS = 60_000;
let masterRefsCache: { token: string | null; value: MasterRefsPayload; expiresAt: number } | null = null;
let inFlightMasterRefs: Promise<MasterRefsPayload> | null = null;

/** Deduplicates concurrent async workspace loaders sharing the same key. */
export function dedupePortalLoad<T>(key: string, loader: () => Promise<T>, force = false): Promise<T> {
  if (!force) {
    const existing = inFlightPortalLoads.get(key) as Promise<T> | undefined;
    if (existing) return existing;
  }
  const pending = loader().finally(() => {
    inFlightPortalLoads.delete(key);
  });
  inFlightPortalLoads.set(key, pending);
  return pending;
}

/** Clears cached master reference lists so subsequent reads fetch fresh metadata. */
export function invalidateMasterRefsCache(): void {
  masterRefsCache = null;
  inFlightMasterRefs = null;
}

function clonePayload<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string | null; emailHint?: string; _retried?: boolean } = {},
): Promise<T> {
  const { token: explicitToken, emailHint, _retried, ...fetchOpts } = options;
  if (explicitToken === undefined && (!getStoredJwt() || emailHint)) {
    await ensureBackendSession(emailHint);
  }
  const token = explicitToken !== undefined ? explicitToken : getStoredJwt();
  const method = (fetchOpts.method || 'GET').toUpperCase();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const canDedupeGet = method === 'GET' && fetchOpts.body === undefined && !_retried && !fetchOpts.signal;
  const dedupeKey = canDedupeGet ? `${token ?? 'anon'}:${normalizedPath}` : '';

  if (canDedupeGet) {
    const existing = inFlightGets.get(dedupeKey);
    if (existing) {
      return clonePayload((await existing) as T);
    }
  }

  const execute = async (): Promise<T> => {
    const headers = new Headers(fetchOpts.headers);
    if (!headers.has('Content-Type') && !(fetchOpts.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(`${API_BASE_URL}${normalizedPath}`, {
      ...fetchOpts,
      headers,
      credentials: 'include',
    });
    if (
      res.status === 401 &&
      !_retried &&
      options.token !== null &&
      path !== '/auth/login' &&
      path !== '/auth/refresh'
    ) {
      try {
        if (!inFlightRefresh) {
          inFlightRefresh = authRefreshApi().finally(() => {
            inFlightRefresh = null;
          });
        }
        const refreshed = await inFlightRefresh;
        setStoredApiToken(refreshed.accessToken);
        return apiRequest<T>(path, { ...options, token: refreshed.accessToken, _retried: true });
      } catch {
        setStoredApiToken(null);
      }
    }
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (!res.ok) {
      const errObj = body as {
        message?: string | string[] | { message?: string };
        error?: string | { code?: string; message?: string; details?: string[] | unknown };
      } | null;
      const nestedErrMsg =
        typeof errObj?.error === 'object' && errObj.error !== null
          ? Array.isArray(errObj.error.details) && errObj.error.details.length > 0
            ? `${errObj.error.message || 'Validation failed'}: ${errObj.error.details.join('; ')}`
            : errObj.error.message
          : undefined;
      const rawMsg =
        nestedErrMsg ||
        (typeof errObj?.message === 'object' && !Array.isArray(errObj.message)
          ? errObj.message?.message
          : Array.isArray(errObj?.message)
            ? errObj.message.join('; ')
            : errObj?.message) ||
        (typeof errObj?.error === 'string' ? errObj.error : undefined) ||
        `HTTP ${res.status}`;
      const err = new Error(String(rawMsg)) as Error & { status?: number; payload?: unknown };
      err.status = res.status;
      err.payload = body;
      throw err;
    }
    if (method !== 'GET') {
      invalidateMasterRefsCache();
    }
    return body as T;
  };

  if (!canDedupeGet) {
    return execute();
  }

  const pending = execute().finally(() => {
    inFlightGets.delete(dedupeKey);
  });
  inFlightGets.set(dedupeKey, pending);
  return clonePayload(await pending);
}

export async function downloadBackendFile(path: string, filename: string, emailHint?: string) {
  return downloadBackendBinary(path, filename, { method: 'GET', emailHint });
}

export async function downloadBackendBinary(
  path: string,
  fallbackFilename: string,
  options?: { method?: string; body?: unknown; emailHint?: string; _retried?: boolean },
) {
  await ensureBackendSession(options?.emailHint);
  let token = getStoredJwt();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const method = options?.method ?? 'GET';
  const makeRequest = async (authToken: string | null) =>
    fetch(`${API_BASE_URL}${normalizedPath}`, {
      method,
      credentials: 'include',
      headers: {
        ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });

  let res = await makeRequest(token);
  if (res.status === 401 && !options?._retried) {
    try {
      if (!inFlightRefresh) {
        inFlightRefresh = authRefreshApi().finally(() => {
          inFlightRefresh = null;
        });
      }
      const refreshed = await inFlightRefresh;
      setStoredApiToken(refreshed.accessToken);
      token = refreshed.accessToken;
      res = await makeRequest(token);
    } catch {
      setStoredApiToken(null);
    }
  }
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(errBody?.message)) msg = errBody.message.join('; ');
      else if (typeof errBody?.message === 'string') msg = errBody.message;
    } catch {
      // ignore non-json errors
    }
    throw new Error(msg);
  }
  const cd = res.headers.get('content-disposition') ?? '';
  const nameMatch = cd.match(/filename="?([^";]+)"?/i);
  const resolvedFilename = nameMatch?.[1] || fallbackFilename;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = resolvedFilename;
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

export async function authMeApi(token?: string | null) {
  return apiRequest<BackendAuthUser>('/auth/me', { token });
}

let inFlightRefresh: Promise<{ accessToken: string; user: BackendAuthUser }> | null = null;

export async function authRefreshApi() {
  return apiRequest<{ accessToken: string; user: BackendAuthUser }>('/auth/refresh', {
    method: 'POST',
    token: null,
    _retried: true,
  });
}

export async function authLogoutApi() {
  return apiRequest<{ message: string }>('/auth/logout', {
    method: 'POST',
  });
}

export async function authChangePasswordApi(currentPassword: string, newPassword: string) {
  return apiRequest<{ message: string }>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

// ==========================================
// Master Reference Data (live UUIDs from backend)
// ==========================================

export interface MasterRefsPayload {
  departments?: Array<{ id: string; code: string; name: string; status: string }>;
  academicYears: Array<{
    id: string;
    label: string;
    isCurrent: boolean;
    startDate?: string | null;
    endDate?: string | null;
    applicableDepartmentIds?: string[];
    applicableCourseIds?: string[];
    applicableRegulations?: string[];
    semesterMapping?: Record<string, unknown> | null;
    calendarTemplate?: Record<string, unknown> | null;
  }>;
  courses: Array<{ id: string; code: string; name: string; departmentId: string }>;
  branches: Array<{ id: string; code: string; name: string; courseId: string; departmentId: string }>;
  semesters: Array<{ id: string; number: number; label: string }>;
  batches?: Array<{ id: string; name: string; branchId: string; semesterId: string; academicYearId: string }>;
  subjects: Array<{ id: string; code: string; name: string; credits: number; branchId: string; semesterId: string; isElective: boolean; maxMarks: number }>;
  regulations: Array<{ code: string; label: string; source: string }>;
  holidayTypes: string[];
}

export async function fetchMasterRefsApi(): Promise<MasterRefsPayload> {
  const token = getStoredJwt();
  if (masterRefsCache && masterRefsCache.token === token && masterRefsCache.expiresAt > Date.now()) {
    return clonePayload(masterRefsCache.value);
  }
  if (inFlightMasterRefs) {
    return clonePayload(await inFlightMasterRefs);
  }

  inFlightMasterRefs = (async () => {
    const payload = await apiRequest<MasterRefsPayload>('/master-refs');
    masterRefsCache = { token, value: payload, expiresAt: Date.now() + MASTER_REFS_TTL_MS };
    return payload;
  })().finally(() => {
    inFlightMasterRefs = null;
  });

  return clonePayload(await inFlightMasterRefs);
}

export const addRegulationApi = (code: string) =>
  apiRequest<{ code: string; regulations: string[] }>('/regulations', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });

// ==========================================
// Academic Calendar Types & APIs
// ==========================================

export type CalendarStatusApi = 'DRAFT' | 'SUBMITTED' | 'PENDING_APPROVAL' | 'APPROVED' | 'PUBLISHED' | 'REVISION_REQUIRED' | 'ARCHIVED';
export type CalendarEventTypeApi =
  | 'SEMESTER_START'
  | 'SEMESTER_END'
  | 'CLASS_COMMENCEMENT'
  | 'INTERNAL_ASSESSMENT'
  | 'PRACTICAL_EXAMINATION'
  | 'SEMESTER_END_EXAMINATION'
  | 'SUPPLEMENTARY_EXAMINATION'
  | 'PROJECT_EVALUATION'
  | 'RESULT_PUBLICATION'
  | 'REGISTRATION_PERIOD'
  | 'HOLIDAY'
  | 'VACATION'
  | 'ACADEMIC_BREAK'
  | 'REOPENING_DATE'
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
  status: 'DRAFT' | 'APPROVED' | 'PUBLISHED' | 'REVISION_REQUIRED' | 'CANCELLED';
  course?: { id: string; code: string; name: string } | null;
  department?: { id: string; code: string; name: string } | null;
  branch?: { id: string; code: string; name: string } | null;
  semester?: { id: string; number: number; label: string } | null;
  batch?: { id: string; name: string } | null;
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
  applicableDepartmentIds?: string[];
  applicableBatchIds?: string[];
  templateConfig?: Record<string, unknown> | null;
  applicabilities?: AcademicCalendarApplicabilityApi[];
  monthlyWorkingDays?: Array<{
    semesterLabel: string;
    months: Array<{
      monthLabel: string;
      totalDays: number;
      holidays: number;
      workingDays: number;
      secondSaturdays: number;
    }>;
  }> | null;
  generalNotes?: string[];
  annualActivities?: Array<{
    sNo?: number;
    activity: string;
    indicativePeriod: string;
  }> | null;
  rejectedReason?: string | null;
  createdBy: string;
  updatedBy?: string | null;
  submittedBy?: string | null;
  submittedAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  publishedBy?: string | null;
  publishedAt?: string | null;
  approvedSnapshot?: unknown;
  publishedSnapshot?: unknown;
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

export interface CalendarValidationIssueApi {
  field: string;
  message: string;
  semesterNumber?: number;
  yearNumber?: number;
  courseId?: string;
  eventId?: string;
  code: string;
}

export interface CalendarValidationResultApi {
  valid: boolean;
  errors: CalendarValidationIssueApi[];
  warnings: CalendarValidationIssueApi[];
}

export interface SemesterGenerationConfigApi {
  semesterNumber: number;
  semesterId?: string;
  yearNumber?: number;
  semesterInYear?: number;
  courseId?: string;
  departmentId?: string;
  branchId?: string;
  batchId?: string;
  regulationName?: string;
  semesterCommencementDate: string;
  classCommencementDate: string;
  mid1StartDate: string;
  mid1EndDate?: string;
  mid1DurationDays?: number;
  mid2StartDate: string;
  mid2EndDate?: string;
  mid2DurationDays?: number;
  practicalStartDate?: string;
  practicalEndDate?: string;
  practicalDurationDays?: number;
  semExamStartDate: string;
  semExamEndDate?: string;
  semExamDurationDays?: number;
  semesterEndDate?: string;
  resultPublicationDate?: string;
  academicBreakStartDate?: string;
  academicBreakEndDate?: string;
  academicBreakDurationDays?: number;
  academicBreakTitle?: string;
  vacationStartDate?: string;
  vacationEndDate?: string;
  vacationDurationDays?: number;
  vacationTitle?: string;
  reopeningDate?: string;
  reopeningTitle?: string;
}

export interface NamedPeriodPayloadApi {
  id?: string;
  title: string;
  startDate: string;
  endDate?: string;
  durationDays?: number;
  holidayType?: string;
  description?: string;
  courseId?: string;
  departmentId?: string;
  branchId?: string;
  semesterId?: string;
  batchId?: string;
}

export interface GenerateCalendarPayloadApi {
  name: string;
  academicYearId: string;
  startDate: string;
  endDate: string;
  description?: string;
  applicableCourseIds?: string[];
  applicableDepartmentIds?: string[];
  applicableBatchIds?: string[];
  applicableRegulations?: string[];
  templateConfig?: Record<string, unknown>;
  semesters: SemesterGenerationConfigApi[];
  holidays?: NamedPeriodPayloadApi[];
  vacations?: NamedPeriodPayloadApi[];
  academicBreaks?: NamedPeriodPayloadApi[];
  reopeningDates?: NamedPeriodPayloadApi[];
}

export interface GeneratePreviewResponseApi {
  valid: boolean;
  errors: CalendarValidationIssueApi[];
  warnings: CalendarValidationIssueApi[];
  previewEvents: Array<Omit<AcademicCalendarEventApi, 'id' | 'academicCalendarId' | 'status'>>;
  summary: {
    totalEvents: number;
    semestersCovered: number[];
    mid1Count: number;
    mid2Count: number;
    semExamCount: number;
    practicalCount: number;
    holidayCount: number;
    vacationCount: number;
    breakCount: number;
  };
}

export const previewGenerateCalendarApi = (payload: GenerateCalendarPayloadApi) =>
  apiRequest<GeneratePreviewResponseApi>('/academic-calendars/generate/preview', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const generateCalendarApi = (payload: GenerateCalendarPayloadApi) =>
  apiRequest<AcademicCalendarApi>('/academic-calendars/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const regenerateCalendarApi = (id: string, payload: GenerateCalendarPayloadApi) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}/generate`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const validateCalendarApi = (id: string) =>
  apiRequest<CalendarValidationResultApi>(`/academic-calendars/${id}/validate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

export const withdrawCalendarApi = (id: string, reason?: string) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}/withdraw`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

export const returnCalendarApi = (id: string, reason: string) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}/return`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

export const approveCalendarApi = (id: string, notes?: string) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });

export const amendCalendarApi = (
  id: string,
  payload: { reason: string; keepPublished?: string; eventUpdates?: Array<{ eventId: string; startDate?: string; endDate?: string; title?: string }> },
) => apiRequest<{ calendar: AcademicCalendarApi; flaggedExaminationIds: string[] }>(`/academic-calendars/${id}/amend`, {
  method: 'POST',
  body: JSON.stringify(payload),
});

export const publishCalendarApi = (id: string) =>
  apiRequest<AcademicCalendarApi>(`/academic-calendars/${id}/publish`, { method: 'POST', body: JSON.stringify({}) });

export const getApprovedCalendarWindowsApi = (params: {
  academicYearId?: string;
  semesterId?: string;
  examType?: string;
  scheduleSlot?: string;
  courseId?: string;
  branchId?: string;
}) => {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => Boolean(v)) as Array<[string, string]>,
  ).toString();
  return apiRequest<AcademicCalendarEventApi[]>(`/examination-planning/windows${qs ? `?${qs}` : ''}`);
};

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
  scheduleSlot?: string | null;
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
  minAttendancePct?: number;
  condonationAllowed?: boolean;
  condonationFeePaise?: number;
  status: string;
  calendarRevisionFlagged: boolean;
  calendarRevisionNote?: string | null;
  outsideCalendarOverride: boolean;
  overrideJustification?: string | null;
  overrideAuthorizedBy?: string | null;
  overrideAuthorizedAt?: string | null;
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
  capacityWarnings?: Array<{
    date: string;
    shift: string;
    requiredCandidates: number;
    usableCapacity: number;
  }>;
}

export const listPlanningEventsApi = (params?: Record<string, string>) => {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString() : '';
  return apiRequest<PlanningEventApi[]>(`/examination-planning/events${qs ? `?${qs}` : ''}`);
};

export const getPlanningEventDetailsApi = (eventId: string) =>
  apiRequest<PlanningEventApi & { applicableSubjects: ApplicableSubjectApi[] }>(`/examination-planning/events/${eventId}`);

export const listBackendExaminationsApi = () =>
  apiRequest<PlannedExaminationApi[]>('/examinations?limit=200');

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

export interface BackendNotificationApi {
  id: string;
  title: string;
  message: string;
  type: string;
  targetCalendarId?: string | null;
  targetExamId?: string | null;
  targetStudentId?: string | null;
  targetCourseId?: string | null;
  targetBranchId?: string | null;
  targetSemesterId?: string | null;
  createdBy: string;
  createdAt: string;
  read: boolean;
}

export const fetchBackendNotificationsApi = () =>
  apiRequest<BackendNotificationApi[]>('/notifications/me');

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
      benchNumber?: string | null;
      room: { roomNumber: string; building: string; floor: string; blockCode?: string | null };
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
  payload?: { branchId?: string; semesterId?: string; batchId?: string; studentId?: string },
) =>
  apiRequest<{
    batchId: string;
    registered: number;
    eligible: number;
    generated: number;
    skippedExisting: number;
    blocked: number;
    blockedReasons?: Array<{ studentId: string; summary: string; reasonCodes: string[] }>;
    ticketNumber?: string | null;
  }>(`/examinations/${examId}/hall-tickets/generate`, {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });

export const publishHallTicketsBatchApi = (examId: string) =>
  apiRequest<{ published: boolean; count: number }>(`/examinations/${examId}/hall-tickets/publish`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

export const approveHallTicketsBatchApi = (examId: string, batchId?: string) =>
  apiRequest<{ approved: boolean; count: number; batchId: string | null }>(
    `/examinations/${examId}/hall-tickets/approve`,
    {
      method: 'POST',
      body: JSON.stringify(batchId ? { batchId } : {}),
    },
  );

export const downloadBulkHallTicketsApi = (
  examId: string,
  format: 'pdf' | 'zip' = 'pdf',
  scope: 'all' | 'published' = 'all',
  emailHint?: string,
) =>
  downloadBackendBinary(
    `/examinations/${examId}/hall-tickets/download`,
    `hall-tickets-${examId}.${format}`,
    {
      method: 'POST',
      body: { format, scope },
      emailHint,
    },
  );

export interface BulkSeatingConfigApi {
  examId: string;
  examName: string;
  type: string;
  registeredStudents: number;
  subjects: Array<{ id: string; code: string; name: string }>;
  availableRooms: Array<{
    id: string;
    roomNumber: string;
    building: string;
    capacity: number;
    netCapacity?: number;
    rowsCount: number;
    columnsCount: number;
    unavailableSeats: string[];
    blockedSeats: string[];
    centreId?: string | null;
    centreCode?: string | null;
    centreName?: string | null;
  }>;
  centres?: Array<{ id: string; code: string | null; name: string | null; roomCount: number; netCapacity: number }>;
  timetableSlots: Array<{ id: string; subjectId: string; date: string; shift: string }>;
  adjacencyModes: string[];
  defaultAdjacencyMode: string;
  permanentBlockedSeats: string[];
}

export interface BulkSeatingPreviewApi {
  plan: {
    id: string;
    planName: string;
    version: number;
    allocationMethod: string;
    status: string;
    generatedBy: string;
  } | null;
  allocations: Array<{
    id: string;
    roomId?: string;
    studentId: string;
    rollNumber: string;
    studentName: string;
    seatNumber: string;
    benchNumber?: string | null;
    roomNumber?: string;
    building?: string;
    floor?: string;
    roomCapacity?: number;
    slotId: string;
    subjectId?: string;
    slotDate?: string;
    slotShift?: string;
    rowLabel?: string | null;
    colNumber?: number | null;
    approved: boolean;
  }>;
  summary: {
    totalStudents?: number;
    seatedCount?: number;
    unseatedCount?: number;
    byRoom?: Record<string, number>;
    bySubject?: Record<string, number>;
  };
}

export const getBulkSeatingConfigApi = (examId: string) =>
  apiRequest<BulkSeatingConfigApi>(`/examinations/${examId}/seating/bulk-config`);

export const bulkGenerateSeatingApi = (
  examId: string,
  payload: { policy?: string; adjacencyMode?: string; slotIds?: string[]; centreId?: string; roomIds?: string[] },
) =>
  apiRequest<{
    planId: string;
    planName: string;
    version: number;
    allocationMethod: string;
    totalStudents: number;
    seatedStudents: number;
    unplacedStudents: number;
    totalCapacity: number;
    capacityShortfalls: unknown[];
    status: string;
  }>(`/examinations/${examId}/seating/bulk-generate`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const getBulkSeatingPreviewApi = (examId: string) =>
  apiRequest<BulkSeatingPreviewApi>(`/examinations/${examId}/seating/bulk-preview`);

export const bulkApproveSeatingApi = (examId: string) =>
  apiRequest<{ approved: boolean; planId: string }>(`/examinations/${examId}/seating/bulk-approve`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

export const downloadPrintableSeatingPdfApi = (
  examId: string,
  options?: { roomId?: string; slotId?: string; roomLabel?: string; emailHint?: string },
) => {
  const qs = new URLSearchParams();
  if (options?.roomId) qs.set('roomId', options.roomId);
  if (options?.slotId) qs.set('slotId', options.slotId);
  const query = qs.toString();
  const suffix = options?.roomLabel ? `-${options.roomLabel.replace(/[^a-zA-Z0-9_-]+/g, '_')}` : '';
  return downloadBackendBinary(
    `/examinations/${examId}/seating/printable-pdf${query ? `?${query}` : ''}`,
    `seating-charts-${examId}${suffix}.pdf`,
    { method: 'GET', emailHint: options?.emailHint },
  );
};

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

export interface BulkProcessResultsApi {
  batchId: string;
  preview: boolean;
  eligible: number;
  ineligible: number;
  missingMarks: number;
  alreadyProcessed: number;
  absent?: number;
  incomplete?: number;
  malpractice?: number;
  withheld?: number;
  processedStudents?: number;
  counts?: {
    totalStudents: number;
    ready: number;
    blocked: number;
    absentStudents: number;
    incompleteStudents: number;
    malpracticeStudents: number;
    withheldStudents: number;
  };
  exceptions?: {
    absent: Array<{ studentId: string; rollNumber: string; studentName: string; subjectId: string; type: string; reason: string }>;
    incomplete: Array<{ studentId: string; rollNumber: string; studentName: string; subjectId: string; type: string; reason: string }>;
    malpractice: Array<{ studentId: string; rollNumber: string; studentName: string; subjectId: string; type: string; reason: string }>;
    withheld: Array<{ studentId: string; rollNumber: string; studentName: string; subjectId: string; type: string; reason: string }>;
  };
  students?: Array<{
    studentId: string;
    rollNumber: string;
    studentName: string;
    subjectCount: number;
    totalMarks: number;
    maxMarks: number;
    sgpa: number;
    cgpa: number | null;
    earnedCredits: number;
    totalCredits: number;
    backlogCount: number;
    overallPass: boolean;
    outcome: string;
    readyToProcess: boolean;
  }>;
  errors?: Array<{ studentId: string; rollNumber: string; subjectId?: string; reason: string }>;
  message?: string;
}

export const bulkProcessResultsApi = (
  examId: string,
  payload?: { preview?: boolean; branchId?: string; semesterId?: string; batchId?: string },
) =>
  apiRequest<BulkProcessResultsApi>(`/examinations/${examId}/results/bulk-process`, {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });

export const downloadBulkMemosApi = (
  examId: string,
  format: 'pdf' | 'zip' = 'zip',
  emailHint?: string,
) =>
  downloadBackendBinary(
    `/examinations/${examId}/results/memos/download`,
    `marksheets-${examId}.${format}`,
    { method: 'POST', body: { format }, emailHint },
  );

export const downloadConsolidatedResultsApi = (
  examId: string,
  format: 'pdf' | 'xlsx' = 'pdf',
  emailHint?: string,
) =>
  downloadBackendBinary(
    `/examinations/${examId}/results/consolidated?format=${format}`,
    `consolidated-results-${examId}.${format}`,
    { method: 'GET', emailHint },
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
      subjectId?: string;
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
// Tech Spec v2.0: Examination Elective Queue, Configurable Shifts, Draft Batches, Passed-Out Archives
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

export const updateExamShiftApi = (
  id: string,
  payload: Partial<{
    shiftCode: string;
    label: string;
    startTime: string;
    endTime: string;
    reportingTime: string;
    durationMinutes: number;
    isActive: boolean;
  }>,
) => apiRequest<ExamShiftConfigApi>(`/examination-shifts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export interface ExamSettingsApi {
  institutionName: string;
  minAttendancePct: number;
  examFeePaise: number;
  condonationFeePaise: number;
  revaluationFeePaise: number;
  revaluationWindowDays: number;
  revaluationDiffThreshold: number;
  hallTicketShortagePolicy: 'BLOCK_ALL' | 'PARTIAL_ELIGIBLE_SUBJECTS';
  seatingAdjacencyMode: 'HORIZONTAL' | 'CHECKERBOARD_2D';
  electiveTransitionPolicy: 'SEPARATE_HISTORY' | 'CARRY_FORWARD';
  notificationChannels: { IN_APP: boolean; EMAIL: boolean; SMS: boolean; PUSH: boolean };
  gradeBands: Array<{ minPct: number; grade: string; passed: boolean }>;
}

export const getExamSettingsApi = () => apiRequest<ExamSettingsApi>('/examinations/settings');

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
    enrolments?: Array<{
      id: string;
      semesterEnrolments: Array<{ id: string; semesterId: string }>;
      subjectEnrolments: Array<{ id: string; subject: { code: string; name: string } }>;
    }>;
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

// ==========================================
// Student Self-Service & Core Operational APIs
// ==========================================

export interface StudentProfileHistoryApi {
  id: string;
  field: string;
  previousValue: string;
  newValue: string;
  modifiedBy: string;
  modifiedAt: string;
}

export interface StudentMeApi {
  id: string;
  rollNumber: string;
  registrationNumber: string;
  admissionNumber?: string | null;
  name: string;
  institutionalEmail: string;
  personalEmail?: string | null;
  mobile: string;
  guardianName?: string | null;
  emergencyContactName: string;
  emergencyContactRelation: string;
  emergencyContactNumber: string;
  address: string;
  aadhaarMasked: string;
  departmentId: string;
  courseId: string;
  branchId: string;
  batchId: string;
  academicYearId: string;
  semesterId: string;
  status: string;
  course?: { id: string; code: string; name: string };
  branch?: { id: string; code: string; name: string };
  batch?: { id: string; name: string };
  semester?: { id: string; number: number; label: string };
  academicYear?: { id: string; label: string };
  subjectEnrolments?: Array<{
    id: string;
    subjectId: string;
    enrollmentType: string;
    active: boolean;
    subject: { id: string; code: string; name: string; credits: number; isElective: boolean; maxMarks: number };
  }>;
  profileHistory?: StudentProfileHistoryApi[];
}

export const getMyStudentProfileApi = () => apiRequest<StudentMeApi>('/students/me');

export const updateMyStudentProfileApi = (payload: {
  mobile?: string;
  personalEmail?: string;
  emergencyContactName?: string;
  emergencyContactRelation?: string;
  emergencyContactNumber?: string;
  address?: string;
  aadhaar?: string;
}) =>
  apiRequest<StudentMeApi | { updated: false; message: string }>('/students/me/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

export interface StudentClassTimetableEntryApi {
  id: string;
  dayOfWeek: string;
  periodNumbers: number[];
  startTime?: string;
  endTime?: string;
  roomLabel: string;
  classType: string;
  subject: { id: string; code: string; name: string };
  faculty: { id: string; name: string; facultyCode?: string };
}

export interface StudentClassTimetableResponseApi {
  version: {
    id: string;
    versionNumber: number;
    publishedAt?: string | null;
    changeReason?: string | null;
  } | null;
  entries: StudentClassTimetableEntryApi[];
  periods: Array<{ periodNumber: number; label: string; startTime: string; endTime: string; periodType?: string }>;
}

export const getMyClassTimetableApi = () =>
  apiRequest<StudentClassTimetableResponseApi>('/students/me/class-timetable');

export interface StudentSyllabusTopicApi {
  id: string;
  title: string;
  completed: boolean;
  plannedDate?: string | null;
  actualDate?: string | null;
  sortOrder: number;
}

export interface StudentSyllabusUnitApi {
  id: string;
  unitNumber: number;
  title: string;
  plannedDate?: string | null;
  actualDate?: string | null;
  topics: StudentSyllabusTopicApi[];
}

export interface StudentSubjectSyllabusApi {
  subjectId: string;
  code: string;
  name: string;
  faculty: { id: string; name: string; facultyCode?: string } | null;
  units: StudentSyllabusUnitApi[];
  totalTopics: number;
  completedTopics: number;
  progressPct: number;
}

export const getMySyllabusApi = () =>
  apiRequest<StudentSubjectSyllabusApi[]>('/students/me/syllabus');

export interface StudentAttendanceSummaryApi {
  studentId: string;
  thresholdPct: number;
  overall: {
    attended: number;
    conducted: number;
    percentage: number;
    meetsRequirement?: boolean;
  };
  overallShortage?: boolean;
  subjects: Array<{
    subject: {
      id: string;
      code: string;
      name: string;
    };
    attended: number;
    conducted: number;
    absent?: number;
    percentage: number;
    shortage: boolean;
  }>;
  sessions?: Array<{
    id?: string;
    status: string;
    session?: {
      id: string;
      date: string;
      period: string;
      periodCount: number;
      status: string;
      subject: { id: string; code: string; name: string };
    };
  }>;
}

export const getMyAttendanceApi = () =>
  apiRequest<StudentAttendanceSummaryApi>('/students/me/attendance');

// ---- Electives & Curriculum ----

export interface AvailableElectivesResponseApi {
  semester: { id: string; number: number; label: string };
  curriculumSemester: {
    id: string;
    structureType: 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR';
    hasElectives: boolean;
    selectionStartDate?: string | null;
    selectionEndDate?: string | null;
    changeDeadlineDate?: string | null;
  } | null;
  groups: Array<{
    id: string;
    name: string;
    minSelections: number;
    maxSelections: number;
    selectionStartDate?: string | null;
    selectionEndDate?: string | null;
    changeDeadlineDate?: string | null;
    options: Array<{
      id: string;
      subjectId: string;
      maxCapacity?: number | null;
      prerequisiteSubjectIds: string[];
      subject: { id: string; code: string; name: string; credits: number };
      faculty?: { id: string; name: string } | null;
      selections: Array<{ id: string; studentId: string; status: string }>;
    }>;
  }>;
  selections: Array<{
    id: string;
    electiveGroupId: string;
    electiveOptionId: string;
    subjectId: string;
    status: string;
    subject: { id: string; code: string; name: string };
  }>;
  changeRequests: Array<{
    id: string;
    currentSubjectId: string;
    requestedSubjectId: string;
    reason: string;
    status: string;
    workflowStatus: string;
    remarks?: string | null;
    submittedAt: string;
    student?: { id: string; rollNumber: string; name: string };
    currentSubject: { id: string; code: string; name: string };
    requestedSubject: { id: string; code: string; name: string };
  }>;
}

export const getAvailableElectivesApi = () =>
  apiRequest<AvailableElectivesResponseApi>('/students/me/electives/available');

export const submitElectiveSelectionApi = (electiveGroupId: string, optionIds: string[]) =>
  apiRequest<Array<{ id: string; subjectId: string; status: string }>>('/students/me/electives/select', {
    method: 'POST',
    body: JSON.stringify({ electiveGroupId, optionIds }),
  });

export const submitElectiveChangeRequestApi = (payload: {
  currentSubjectId: string;
  requestedSubjectId: string;
  reason: string;
  electiveGroupId?: string;
  isDraft?: boolean;
}) =>
  apiRequest('/students/me/electives/change-requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const transitionElectiveChangeStatusApi = (id: string, status: 'SUBMITTED' | 'CANCELLED', remarks?: string) =>
  apiRequest(`/electives/change-requests/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, remarks }),
  });

// ---- Assignments & Internal Assessment ----

export interface StudentAssignmentItemApi {
  assignment: {
    id: string;
    title: string;
    description: string;
    subjectId: string;
    dueDate: string;
    maxMarks: number;
    maxFileSizeMb: number;
    allowedFileTypes: string[];
    allowResubmission: boolean;
    status: string;
    subject: { id: string; code: string; name: string };
    faculty: { id: string; name: string };
    attachments: Array<{ id: string; fileName: string; fileType: string; signedUrl?: string }>;
    internalComponent?: { id: string; name: string; componentType: string } | null;
  };
  recipient: {
    id: string;
    submissionStatus: string;
    individualDeadline?: string | null;
  };
  effectiveDeadline: string;
  canSubmit: boolean;
  latestSubmission: {
    id: string;
    versionNumber: number;
    submittedAt: string;
    submissionStatus: string;
    isLate: boolean;
    files: Array<{ id: string; fileName: string; fileType: string; fileSizeBytes: number; signedUrl?: string }>;
  } | null;
  publishedResult: {
    id: string;
    marksAwarded: number;
    maxMarks: number;
    feedback?: string | null;
    publishedAt?: string | null;
  } | null;
}

export const getMyAssignmentsApi = () =>
  apiRequest<StudentAssignmentItemApi[]>('/students/me/assignments');

export const submitMyAssignmentApi = (
  assignmentId: string,
  payload: { fileName: string; fileType?: string; fileSizeBytes: number; contentBase64: string },
) =>
  apiRequest(`/students/me/assignments/${assignmentId}/submissions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const getMyAssignmentSubmissionsApi = (assignmentId: string) =>
  apiRequest<Array<{ id: string; versionNumber: number; submittedAt: string; submissionStatus: string; files: Array<{ id: string; fileName: string }> }>>(
    `/students/me/assignments/${assignmentId}/submission`,
  );

export const getMyInternalAssessmentApi = () =>
  apiRequest<{
    results: Array<{
      id: string;
      subjectId: string;
      semesterId: string;
      totalMarks: number;
      maxMarks: number;
      subject: { id: string; code: string; name: string };
      semester: { id: string; label: string };
    }>;
    entries: Array<{
      id: string;
      componentId: string;
      subjectId: string;
      marksAwarded: number;
      maxMarks: number;
      remarks?: string | null;
      component: { id: string; name: string; componentType: string };
      sourceAssignment?: { id: string; title: string } | null;
    }>;
  }>('/students/me/internal-assessment');

// ---- Examinations, Registration, Condonation, Hall Tickets & Revaluation ----

export interface StudentExaminationItemApi {
  id: string;
  name: string;
  examinationCode?: string | null;
  type: 'REGULAR' | 'SUPPLEMENTARY' | 'INTERNAL';
  status: string;
  regStart: string;
  regEnd: string;
  examStart: string;
  examEnd: string;
  minAttendancePct: number;
  examFeePaise: number;
  condonationAllowed: boolean;
  condonationFeePaise: number;
  academicYearId?: string;
  semesterId: string;
  branchId: string;
  courseId: string;
  semester?: { id: string; label: string; number: number };
  subjects?: Array<{ id: string; subjectId: string; subject: { id: string; code: string; name: string; credits: number; maxMarks: number } }>;
}

export const registerForExaminationApi = (examId: string, subjectIds: string[]) =>
  apiRequest<{
    id: string;
    examId: string;
    applicationNo: string;
    subjectIds: string[];
    feePaid: boolean;
    status: string;
    verificationStatus?: string | null;
  }>(`/examinations/${examId}/register`, {
    method: 'POST',
    body: JSON.stringify({ subjectIds }),
  });

export const getMyEligibilityRecordsApi = (examId?: string) =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      subjectId: string;
      attendancePct: number;
      requiredPct: number;
      feeCleared: boolean;
      status: string;
      condonationStatus: string;
      reasonCode: string;
      subject: { id: string; code: string; name: string };
      exam: { id: string; name: string };
    }>
  >(`/eligibility/me${examId ? `?examId=${encodeURIComponent(examId)}` : ''}`);

export const getMyHallTicketsApi = () =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      ticketNumber: string;
      status: string;
      issuedAt: string;
      documentUri?: string | null;
      signedUrl?: string | null;
      exam: { id: string; name: string; type: string; examStart: string; examEnd: string };
    }>
  >('/hall-tickets/me');

export const getMyExamSlotsAndSeatingApi = () =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      subjectId: string;
      date: string;
      shift: string;
      subject: { id: string; code: string; name: string };
      exam: { id: string; name: string };
      seatingAllocations: Array<{ id: string; seatNumber: string; room: { roomNumber: string; building: string } }>;
    }>
  >('/exam-schedule/me');

export const getMySupplementaryExamsApi = () =>
  apiRequest<
    Array<
      StudentExaminationItemApi & {
        registrations: Array<{ id: string; applicationNo: string; status: string; feePaid: boolean; subjectIds: string[] }>;
        hallTickets: Array<{ id: string; ticketNumber: string; status: string }>;
      }
    >
  >('/supplementary-examinations/me');

export const createCondonationRequestApi = (payload: { reason: string; examId?: string; subjectId?: string }) =>
  apiRequest('/requests/condonation', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const listMyStudentRequestsApi = () =>
  apiRequest<
    Array<{
      id: string;
      type: string;
      examId?: string | null;
      subjectId?: string | null;
      reason: string;
      status: string;
      remarks?: string | null;
      submittedAt: string;
    }>
  >('/requests/me');

export const requestRevaluationApi = (payload: {
  examId: string;
  subjectId: string;
  type: 'REVALUATION' | 'RECOUNT';
  reason?: string;
}) =>
  apiRequest('/results/revaluation/request', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const listMyRevaluationsApi = () =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      subjectId: string;
      type: 'REVALUATION' | 'RECOUNT';
      originalMarks: number;
      revisedMarks?: number | null;
      feeAmountPaise: number;
      feePaid: boolean;
      status: string;
      reason?: string | null;
      reviewRemarks?: string | null;
      requestedAt: string;
      subject: { id: string; code: string; name: string };
      examination: { id: string; name: string };
    }>
  >('/results/revaluation/me');

// ---- Fees, Razorpay & Receipts ----

export interface StudentFeeDueApi {
  id: string;
  feeStructureId: string;
  feeName: string;
  category: string;
  academicYearId: string;
  semesterId: string;
  assignedPaise: number;
  paidPaise: number;
  outstandingPaise: number;
  dueDate: string;
  status: 'UNPAID' | 'PARTIAL' | 'PAID';
}

export interface PaymentTransactionApi {
  id: string;
  studentFeeRecordId: string;
  studentId: string;
  gatewayTxId: string;
  amountPaise: number;
  status: string;
  initiatedAt: string;
  completedAt?: string | null;
  reconciliationNote?: string | null;
  student?: { rollNumber: string; name: string };
  receipt?: { receiptNumber: string } | null;
}

export interface ReceiptApi {
  id: string;
  receiptNumber: string;
  transactionId: string;
  studentId: string;
  feeName: string;
  category: string;
  amountPaise: number;
  issuedAt: string;
  documentUri?: string | null;
  signedUrl?: string | null;
}

export interface PaymentOrderApi {
  id: string;
  orderId: string;
  transactionId: string;
  studentId: string;
  studentFeeRecordId: string;
  amountPaise: number;
  currency: string;
  mode: string;
  status: string;
  paymentId?: string | null;
  refundId?: string | null;
  refundAmountPaise?: number | null;
  createdAt: string;
  paidAt?: string | null;
  student?: { rollNumber: string; name: string };
  studentFeeRecord?: { feeName: string; category: string };
}

export const getMyFeesApi = () =>
  apiRequest<{
    dues: StudentFeeDueApi[];
    transactions: PaymentTransactionApi[];
    receipts: ReceiptApi[];
    orders: PaymentOrderApi[];
  }>('/fees/me');

export const getMyReceiptsApi = () => apiRequest<ReceiptApi[]>('/receipts/me');

export const createRazorpayOrderApi = (studentFeeRecordId: string, idempotencyKey?: string) =>
  apiRequest<{
    orderId: string;
    amountPaise: number;
    currency: string;
    mode: string;
    keyId: string;
    gatewayTxId: string;
    feeName: string;
  }>('/fees/razorpay/order', {
    method: 'POST',
    body: JSON.stringify({ studentFeeRecordId, idempotencyKey }),
  });

export const scanRazorpaySandboxQrApi = (orderId: string) =>
  apiRequest<{
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
    upiRef: string;
  }>('/fees/razorpay/scan', {
    method: 'POST',
    body: JSON.stringify({ orderId }),
  });

export const verifyRazorpayPaymentApi = (payload: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) =>
  apiRequest<{
    verified: boolean;
    idempotent?: boolean;
    orderId: string;
    paymentId?: string;
    receiptNumber?: string | null;
  }>('/fees/razorpay/verify', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// ---- Documents, Certificates & Circulars ----

export interface DocumentRequestApi {
  id: string;
  title: string;
  description: string;
  category: string;
  subjectId?: string | null;
  targetBatchId?: string | null;
  deadline: string;
  allowedFormats: string;
  maxSizeMb: number;
  createdBy: string;
  createdAt: string;
}

export interface DocumentSubmissionApi {
  id: string;
  requestId: string;
  studentId: string;
  fileName: string;
  storageUri: string;
  fileSizeKb: number;
  version: number;
  status: string;
  remarks?: string | null;
  allowResubmit: boolean;
  submittedAt: string;
  signedUrl?: string | null;
  request?: DocumentRequestApi;
  student?: { rollNumber: string; name: string };
}

export interface CertificateApi {
  id: string;
  studentId: string;
  title: string;
  type: string;
  certificateNo: string;
  issuedAt: string;
  source: string;
  fileName: string;
  storageUri?: string | null;
  signedUrl?: string | null;
  status?: string;
  revokeReason?: string | null;
  student?: { id: string; rollNumber: string; name: string };
}

export const listDocumentRequestsApi = () => apiRequest<DocumentRequestApi[]>('/document-requests');

export const submitDocumentApi = (
  requestId: string,
  payload: { fileName: string; fileType?: string; fileSizeKb?: number; contentBase64: string },
) =>
  apiRequest<DocumentSubmissionApi>(`/document-requests/${requestId}/submit`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const listDocumentSubmissionsApi = () => apiRequest<DocumentSubmissionApi[]>('/student-documents');

export const listMyCertificatesApi = () => apiRequest<CertificateApi[]>('/certificates/me');

export const listCircularsApi = () =>
  apiRequest<Array<{ id: string; title: string; message: string; type: string; createdBy: string; createdAt: string }>>('/circulars');

export const createCircularApi = (payload: {
  title: string;
  message: string;
  type?: 'GENERAL' | 'EXAM' | 'FEE' | 'ATTENDANCE' | 'DOCUMENT';
  targetRoles: string[];
  targetCourseId?: string;
  targetBranchId?: string;
  targetSemesterId?: string;
  targetBatchId?: string;
}) =>
  apiRequest('/circulars', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// ==========================================
// Faculty, Admin & Accounts Operational APIs
// ==========================================

export const getMyFacultyProfileApi = () =>
  apiRequest<{ id: string; facultyCode: string; name: string; institutionalEmail: string; mobile: string; designation: string; department?: { name: string } }>('/faculty/me');

export const updateMyFacultyMobileApi = (mobile: string) =>
  apiRequest('/faculty/me', { method: 'PATCH', body: JSON.stringify({ mobile }) });

export const grantAssignmentExtensionApi = (
  assignmentId: string,
  payload: { studentId: string; extendedDeadline: string; extensionReason: string },
) =>
  apiRequest(`/assignments/${assignmentId}/extensions`, { method: 'POST', body: JSON.stringify(payload) });

export const createTimetableChangeRequestApi = (payload: {
  entryId: string;
  proposedDay: string;
  proposedPeriods: number[];
  proposedRoom: string;
  reason: string;
}) =>
  apiRequest<{ id: string }>('/timetables/change-requests', { method: 'POST', body: JSON.stringify(payload) });

export const listTimetableChangeRequestsApi = () =>
  apiRequest<
    Array<{
      id: string;
      entryId: string;
      requestedBy?: string;
      proposedDay: string;
      proposedPeriods: number[];
      proposedRoom: string;
      reason: string;
      status: string;
      remarks?: string | null;
      entry?: { subject?: { code: string; name: string }; roomLabel: string; dayOfWeek: string };
    }>
  >('/timetables/change-requests');

export const getMyFacultyAllocationsApi = () =>
  apiRequest<
    Array<{
      id: string;
      facultyId: string;
      subjectId: string;
      courseId: string;
      branchId: string;
      academicYearId: string;
      semesterId: string;
      batchId: string;
      className: string;
      subject: { id: string; code: string; name: string };
      batch: { id: string; name: string; semester?: { id: string; label: string } | null; branch?: { id: string; code: string } | null };
      branch: { id: string; code: string; name: string };
      semester: { id: string; label: string };
      academicYear: { id: string; label: string };
    }>
  >('/faculty/me/allocations');

export const getFacultySubjectStudentsApi = (subjectId: string, batchId?: string) =>
  apiRequest<Array<{ id: string; rollNumber: string; name: string; batchId: string }>>(
    `/faculty/subjects/${subjectId}/students${batchId ? `?batchId=${encodeURIComponent(batchId)}` : ''}`,
  );

export interface FacultyClassTimetableEntryApi {
  id: string;
  dayOfWeek: string;
  periodNumbers: number[];
  startTime?: string | null;
  endTime?: string | null;
  roomLabel: string;
  classType: string;
  subject: { id: string; code: string; name: string };
  batch: { id: string; name: string };
  version?: { id: string; versionNumber: number; academicYearId?: string; semesterId?: string };
}

export const getMyFacultyTimetableApi = () => apiRequest<FacultyClassTimetableEntryApi[]>('/faculty/me/timetable');
export const getMyFacultyTodayTimetableApi = () => apiRequest<FacultyClassTimetableEntryApi[]>('/faculty/me/timetable/today');

export const listAttendanceSessionsApi = (subjectId?: string, batchId?: string) => {
  const q = new URLSearchParams();
  if (subjectId) q.set('subjectId', subjectId);
  if (batchId) q.set('batchId', batchId);
  const qs = q.toString();
  return apiRequest<
    Array<{
      id: string;
      subjectId: string;
      batchId: string;
      date: string;
      period: string;
      periodCount: number;
      status: string;
      submittedAt?: string | null;
      lockedBy?: string | null;
      subject: { id: string; code: string; name: string };
      batch: { id: string; name: string };
      recordHistory?: Array<{ id: string }>;
      records: Array<{ id: string; studentId: string; status: string; student: { id: string; rollNumber: string; name: string } }>;
    }>
  >(`/attendance/sessions${qs ? `?${qs}` : ''}`);
};

export const createAttendanceSessionApi = (payload: {
  subjectId: string;
  batchId: string;
  timetableEntryId?: string;
  date: string;
  period: string;
  periodCount?: number;
  status?: 'DRAFT' | 'SUBMITTED';
  records: Array<{ studentId: string; status: string; remarks?: string }>;
}) =>
  apiRequest<{ id: string; records: Array<{ id: string; studentId: string; status: string }> }>('/attendance/sessions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const editAttendanceRecordBeforeLockApi = (sessionId: string, recordId: string, status: string, reason?: string) =>
  apiRequest(`/attendance/sessions/${sessionId}/records/${recordId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status, reason }),
  });

export const lockAttendanceSessionApi = (sessionId: string, lockReason?: string) =>
  apiRequest(`/attendance/sessions/${sessionId}/lock`, {
    method: 'POST',
    body: JSON.stringify({ lockReason }),
  });

export const createAttendanceCorrectionApi = (payload: {
  sessionId: string;
  studentId: string;
  correctedStatus: string;
  reason: string;
}) =>
  apiRequest<{ id: string }>('/attendance/corrections', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const listAttendanceCorrectionsApi = () =>
  apiRequest<
    Array<{
      id: string;
      sessionId: string;
      studentId: string;
      subjectId?: string;
      originalStatus: string;
      correctedStatus: string;
      reason: string;
      requestedBy: string;
      requestedAt?: string;
      reviewLevel: string;
      status: string;
      student: { rollNumber: string; name: string };
      subject: { id?: string; code: string; name: string };
      session: { date: string; period: string };
    }>
  >('/attendance/corrections');

export const reviewAttendanceCorrectionApi = (id: string, decision: 'APPROVED' | 'REJECTED', remarks?: string) =>
  apiRequest(`/attendance/corrections/${id}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ decision, remarks }),
  });

export const listFacultyAssignmentsApi = () =>
  apiRequest<
    Array<{
      id: string;
      title: string;
      description: string;
      subjectId: string;
      batchId: string;
      semesterId: string;
      maxMarks: number;
      assignedDate: string;
      dueDate: string;
      status: string;
      allowLateSubmission?: boolean;
      allowResubmission?: boolean;
      internalAssessmentComponentId?: string | null;
      internalComponent?: { id: string; name: string } | null;
      subject: { id: string; code: string; name: string };
      batch: { id: string; name: string };
      _count: { recipients: number; submissions: number; evaluations: number };
    }>
  >('/faculty/assignments');

export const getSubjectIaComponentsApi = (subjectId: string, semesterId?: string) =>
  apiRequest<Array<{ id: string; subjectId?: string; semesterId?: string; name: string; componentType: string; maxMarks: number; weightagePct?: number }>>(
    `/internal-assessment/subjects/${subjectId}/components${semesterId ? `?semesterId=${encodeURIComponent(semesterId)}` : ''}`,
  );

export const createAssignmentApi = (payload: {
  title: string;
  description: string;
  subjectId: string;
  batchId: string;
  academicYearId: string;
  semesterId: string;
  internalAssessmentComponentId?: string;
  maxMarks: number;
  assignedDate: string;
  dueDate: string;
  selectedStudentIds?: string[];
  allowedFileTypes?: string[];
  maxFileSizeMb?: number;
  allowResubmission?: boolean;
  allowLateSubmission?: boolean;
  publishNow?: boolean;
  attachmentFileName?: string;
  attachmentFileType?: string;
  attachmentContentBase64?: string;
}) =>
  apiRequest<{ id: string }>('/assignments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const publishAssignmentApi = (id: string) =>
  apiRequest(`/assignments/${id}/publish`, { method: 'POST', body: JSON.stringify({}) });

export const getAssignmentSubmissionsApi = (id: string) =>
  apiRequest<
    Array<{
      recipient: { id: string; studentId: string; submissionStatus: string; individualDeadline?: string | null; student: { id: string; rollNumber: string; name: string } };
      latestSubmission: { id: string; versionNumber: number; submittedAt: string; files: Array<{ id: string; fileName: string; signedUrl?: string }> } | null;
      evaluation: { id: string; marksAwarded: number; maxMarks: number; feedback?: string | null; evaluationStatus: string } | null;
    }>
  >(`/assignments/${id}/submissions`);

export const evaluateAssignmentApi = (
  assignmentId: string,
  payload: { studentId: string; marksAwarded: number; feedback?: string; submissionId?: string },
) =>
  apiRequest<{ id: string }>(`/assignments/${assignmentId}/evaluations`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const finalizeAssignmentEvaluationApi = (evalId: string) =>
  apiRequest(`/assignments/evaluations/${evalId}/finalize`, { method: 'POST', body: JSON.stringify({}) });

export const publishAssignmentEvaluationApi = (evalId: string) =>
  apiRequest(`/assignments/evaluations/${evalId}/publish`, { method: 'POST', body: JSON.stringify({}) });

export const createDocumentRequestApi = (payload: {
  title: string;
  description: string;
  category: string;
  deadline: string;
  allowedFormats: string;
  maxSizeMb?: number;
  subjectId?: string;
  targetBatchId?: string;
}) =>
  apiRequest<{ id: string }>('/document-requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const reviewDocumentSubmissionApi = (id: string, payload: { status: 'APPROVED' | 'REJECTED'; remarks?: string; allowResubmit?: boolean }) =>
  apiRequest(`/student-documents/${id}/review`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

// ---- Admin Provisioning, Timetables, Electives & Certificates ----

export const listDepartmentsApi = () =>
  apiRequest<Array<{ id: string; code: string; name: string; status?: string; createdAt?: string }>>('/departments');
export const listSemestersApi = () => apiRequest<Array<{ id: string; number: number; label: string }>>('/semesters');
export const getAttendanceRuleApi = () =>
  apiRequest<{
    id: string;
    minimumAttendancePercentage: number;
    overallCalculationMethod: string;
    practicalCountingMode: string;
    correctionWindowHours: number;
    autoLockEnabled: boolean;
    autoLockAfterHours: number;
    roundingMethod: string;
  }>('/attendance/rules');
export const listBatchesApi = () =>
  apiRequest<
    Array<{
      id: string;
      name: string;
      branchId: string;
      semesterId: string;
      academicYearId: string;
      classInChargeFacultyId?: string | null;
      classInCharge?: { id: string; name: string; facultyCode: string } | null;
    }>
  >('/batches');

export const setBatchClassInChargeApi = (batchId: string, facultyId: string | null) =>
  apiRequest(`/batches/${batchId}/class-in-charge`, {
    method: 'PATCH',
    body: JSON.stringify({ facultyId }),
  });

export const listStudentsAdminApi = (
  size = 500,
  page = 1,
  filters?: { search?: string; branchId?: string; semesterId?: string; status?: string },
) => {
  const qs = new URLSearchParams({ size: String(size), page: String(page) });
  if (filters?.search) qs.set('search', filters.search);
  if (filters?.branchId) qs.set('branchId', filters.branchId);
  if (filters?.semesterId) qs.set('semesterId', filters.semesterId);
  if (filters?.status) qs.set('status', filters.status);
  return apiRequest<{
    data: Array<StudentMeApi & { course?: { name: string }; branch?: { name: string }; semester?: { label: string }; batch?: { name: string } }>;
    total: number;
    page?: number;
    size?: number;
  }>(`/students?${qs.toString()}`);
};

export const getAdminDashboardStatsApi = () =>
  apiRequest<{
    students: number;
    activeStudents: number;
    passedOutStudents: number;
    certificatesTotal: number;
    faculty: number;
    departments: number;
    subjects: number;
    pendingRequests: number;
    pendingCorrections: number;
    feeOversight: { assignedPaise: number; paidPaise: number; outstandingPaise: number };
  }>('/admin/dashboard');

export const createStudentAdminApi = (payload: {
  name: string;
  institutionalEmail: string;
  mobile?: string;
  dateOfBirth?: string;
  gender?: string;
  admissionNumber?: string;
  admissionCategory?: string;
  guardianName?: string;
  guardianMobile?: string;
  previousQualification?: string;
  departmentId: string;
  courseId: string;
  branchId: string;
  batchId: string;
  academicYearId: string;
  semesterId: string;
  rollNumber: string;
  provisionAccount?: boolean;
  password?: string;
}) =>
  apiRequest('/students', { method: 'POST', body: JSON.stringify(payload) });

export const listFacultyAdminApi = () =>
  apiRequest<
    Array<{
      id: string;
      facultyCode: string;
      name: string;
      institutionalEmail: string;
      mobile: string;
      departmentId: string;
      designation: string;
      isDepartmentHead?: boolean;
      status: string;
    }>
  >('/faculty');

export const createFacultyAdminApi = (payload: {
  facultyCode?: string;
  name: string;
  institutionalEmail: string;
  mobile?: string;
  departmentId: string;
  designation: string;
  password?: string;
  isDepartmentHead?: boolean;
}) =>
  apiRequest('/faculty', { method: 'POST', body: JSON.stringify(payload) });

export const updateFacultyAdminApi = (
  id: string,
  payload: {
    facultyCode?: string;
    name?: string;
    institutionalEmail?: string;
    mobile?: string;
    departmentId?: string;
    designation?: string;
    isDepartmentHead?: boolean;
    status?: 'Active' | 'Inactive';
  }
) =>
  apiRequest(`/faculty/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const resetFacultyPasswordAdminApi = (id: string) =>
  apiRequest<{ id: string; facultyCode: string; email: string; mustResetPassword: boolean }>(
    `/faculty/${id}/reset-password`,
    { method: 'POST' }
  );

export const bulkCreateFacultyAdminApi = (
  rows: Array<{
    facultyCode?: string;
    name: string;
    institutionalEmail: string;
    mobile?: string;
    departmentId: string;
    designation: string;
    isDepartmentHead?: boolean;
  }>
) =>
  apiRequest<{
    importedCount: number;
    failedCount: number;
    created: Array<{ id: string; facultyCode: string; name: string }>;
    errors: Array<{ rowNumber: number; email: string; message: string }>;
  }>('/faculty/bulk', { method: 'POST', body: JSON.stringify({ rows }) });

export const listFacultyAllocationsAdminApi = (filters?: {
  facultyId?: string;
  subjectId?: string;
  batchId?: string;
  branchId?: string;
  semesterId?: string;
  status?: 'Active' | 'Inactive';
}) => {
  const params = new URLSearchParams();
  if (filters?.facultyId) params.set('facultyId', filters.facultyId);
  if (filters?.subjectId) params.set('subjectId', filters.subjectId);
  if (filters?.batchId) params.set('batchId', filters.batchId);
  if (filters?.branchId) params.set('branchId', filters.branchId);
  if (filters?.semesterId) params.set('semesterId', filters.semesterId);
  if (filters?.status) params.set('status', filters.status);
  const qs = params.toString();
  return apiRequest<
    Array<{
      id: string;
      facultyId: string;
      subjectId: string;
      courseId?: string;
      academicYearId?: string;
      batchId: string;
      branchId: string;
      semesterId: string;
      className: string;
      status?: string;
      effectiveFrom?: string;
      faculty?: { id?: string; name: string; facultyCode?: string; status?: string };
      subject?: { id?: string; code: string; name: string };
      batch?: { id?: string; name: string };
      branch?: { id?: string; code: string; name: string };
      semester?: { id?: string; number?: number; label: string };
    }>
  >(`/faculty-allocations${qs ? `?${qs}` : ''}`);
};

export const createFacultyAllocationAdminApi = (payload: {
  facultyId: string;
  subjectId: string;
  courseId: string;
  branchId: string;
  academicYearId: string;
  semesterId: string;
  batchId: string;
  className: string;
  effectiveFrom?: string;
  allowCoTeaching?: boolean;
}) =>
  apiRequest('/faculty-allocations', { method: 'POST', body: JSON.stringify(payload) });

export const updateFacultyAllocationAdminApi = (
  id: string,
  payload: {
    facultyId?: string;
    effectiveFrom?: string;
    status?: 'Active' | 'Inactive';
    allowCoTeaching?: boolean;
  },
) =>
  apiRequest(`/faculty-allocations/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteFacultyAllocationAdminApi = (id: string) =>
  apiRequest<{ id: string; status: string; activeTimetableEntries?: number }>(`/faculty-allocations/${id}`, {
    method: 'DELETE',
  });

export const listTimetablePeriodsApi = () =>
  apiRequest<Array<{ id: string; periodNumber: number; name: string; label?: string; startTime: string; endTime: string; periodType: string }>>('/timetables/periods');

export const deleteTimetablePeriodApi = (id: string) =>
  apiRequest<{ deleted: boolean }>(`/timetables/periods/${id}`, { method: 'DELETE' });

export const rejectClassTimetableVersionApi = (versionId: string, remarks?: string) =>
  apiRequest(`/timetables/versions/${versionId}/reject`, { method: 'POST', body: JSON.stringify({ remarks }) });

export const deleteClassTimetableVersionApi = (versionId: string) =>
  apiRequest<{ deleted: boolean }>(`/timetables/versions/${versionId}`, { method: 'DELETE' });

export const listClassTimetableVersionsApi = () =>
  apiRequest<
    Array<{
      id: string;
      academicYearId: string;
      courseId: string;
      branchId: string;
      semesterId: string;
      batchId: string;
      versionNumber: number;
      creationMethod?: string;
      status: string;
      effectiveFrom?: string;
      effectiveTo?: string;
      approvedBy?: string | null;
      publishedAt?: string | null;
      entries: Array<{ id: string; batchId?: string; dayOfWeek: string; periodNumbers: number[]; startTime?: string; endTime?: string; roomLabel: string; classType: string; subjectId: string; facultyId: string }>;
    }>
  >('/timetables/versions');

export const createClassTimetableVersionApi = (payload: {
  academicYearId: string;
  courseId: string;
  branchId: string;
  semesterId: string;
  batchId: string;
  effectiveFrom: string;
  effectiveTo: string;
  creationMethod?: string;
}) =>
  apiRequest<{ id: string }>('/timetables/versions', { method: 'POST', body: JSON.stringify(payload) });

export const addClassTimetableEntryApi = (
  versionId: string,
  payload: {
    subjectId: string;
    facultyId: string;
    batchId?: string;
    roomLabel: string;
    dayOfWeek: string;
    classType?: string;
    periodNumbers: number[];
    startTime: string;
    endTime: string;
  },
) =>
  apiRequest(`/timetables/versions/${versionId}/entries`, { method: 'POST', body: JSON.stringify(payload) });

export const validateClassTimetableVersionApi = (versionId: string) =>
  apiRequest<{
    valid: boolean;
    conflictCount?: number;
    warningCount?: number;
    conflicts: Array<{ type?: string; description: string; dayOfWeek?: string; overlapPeriods?: number[] }>;
    issues?: Array<{
      severity: 'ERROR' | 'WARNING' | 'INFO';
      type: string;
      description: string;
      dayOfWeek?: string;
      batchId?: string;
      subjectId?: string;
      facultyId?: string;
      roomLabel?: string;
    }>;
  }>(`/timetables/versions/${versionId}/validate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

export const getTimetableWorkspaceApi = () =>
  apiRequest<any>('/timetables/workspace');

export const getTimetableConfigApi = () =>
  apiRequest<any>('/timetables/config');

export const saveTimetableConfigApi = (payload: {
  configurationName?: string;
  workingDays?: string[];
  collegeStartTime?: string;
  collegeEndTime?: string;
  periodDuration?: number;
  numberOfPeriods?: number;
  breaks?: Array<{ name: string; startTime: string; endTime: string }>;
  effectiveFrom?: string;
  effectiveTo?: string;
}) => apiRequest<any>('/timetables/config', { method: 'POST', body: JSON.stringify(payload) });

export const importClassTimetableEntriesApi = (
  versionId: string,
  rows: Array<{
    dayOfWeek: string;
    periodNumber?: number | string;
    periodNumbers?: number[];
    subjectCode: string;
    facultyEmail?: string;
    facultyId?: string;
    roomLabel: string;
    classType?: string;
  }>,
  confirm: boolean,
) =>
  apiRequest<{
    validCount: number;
    errorCount: number;
    errors: Array<{ row: number; field: string; message: string }>;
    imported: boolean;
    validation?: Awaited<ReturnType<typeof validateClassTimetableVersionApi>>;
  }>(`/timetables/versions/${versionId}/import-entries`, {
    method: 'POST',
    body: JSON.stringify({ rows, confirm }),
  });

export const duplicateClassTimetableVersionApi = (versionId: string, targetBatchId?: string) =>
  apiRequest<{ id: string; versionNumber: number }>(`/timetables/versions/${versionId}/duplicate`, {
    method: 'POST',
    body: JSON.stringify({ targetBatchId }),
  });

export const copyTimetableDayApi = (versionId: string, fromDay: string, toDay: string) =>
  apiRequest<{ copied: number }>(`/timetables/versions/${versionId}/copy-day`, {
    method: 'POST',
    body: JSON.stringify({ fromDay, toDay }),
  });

export const getTimetableVersionHistoryApi = (versionId: string) =>
  apiRequest<{
    batchId: string;
    versions: any[];
    auditLogs: Array<{ id: string; actorName: string; action: string; details: string; timestamp: string }>;
  }>(`/timetables/versions/${versionId}/history`);

export const publishClassTimetableVersionApi = (versionId: string) =>
  apiRequest(`/timetables/versions/${versionId}/publish`, { method: 'POST', body: JSON.stringify({}) });

export const listElectiveOverviewApi = (semesterId?: string) =>
  apiRequest<{
    groups: Array<
      AvailableElectivesResponseApi['groups'][number] & {
        semesterId?: string;
        options: Array<
          AvailableElectivesResponseApi['groups'][number]['options'][number] & {
            selections?: Array<{ id: string; studentId: string; status: string }>;
          }
        >;
      }
    >;
    pendingStudents: Array<{ id: string; rollNumber: string; name: string }>;
    changeRequests: AvailableElectivesResponseApi['changeRequests'];
  }>(`/electives/overview${semesterId ? `?semesterId=${encodeURIComponent(semesterId)}` : ''}`);

export const confirmElectiveSelectionsApi = (electiveGroupId?: string) =>
  apiRequest<{ confirmed: number }>('/electives/selections/confirm', {
    method: 'POST',
    body: JSON.stringify({ electiveGroupId }),
  });

export const listStudentRequestsAdminApi = (type?: string, status?: string) => {
  const q = new URLSearchParams();
  if (type) q.set('type', type);
  if (status) q.set('status', status);
  const qs = q.toString();
  return apiRequest<Array<{ id: string; studentId: string; type: string; examId?: string | null; subjectId?: string | null; reason: string; status: string; submittedAt: string; student: { rollNumber: string; name: string } }>>(
    `/requests${qs ? `?${qs}` : ''}`,
  );
};

export const approveStudentRequestAdminApi = (id: string, remarks?: string) =>
  apiRequest(`/requests/${id}/approve`, { method: 'POST', body: JSON.stringify({ remarks }) });

export const rejectStudentRequestAdminApi = (id: string, remarks?: string) =>
  apiRequest(`/requests/${id}/reject`, { method: 'POST', body: JSON.stringify({ remarks }) });

export const issueCertificateAdminApi = (payload: {
  studentId: string;
  title: string;
  type: string;
  source?: string;
  remarks?: string;
  fileName?: string;
  mimeType?: string;
  contentBase64?: string;
}) =>
  apiRequest<CertificateApi>('/certificates', { method: 'POST', body: JSON.stringify(payload) });

export const listAllCertificatesAdminApi = () => apiRequest<CertificateApi[]>('/certificates');

export const revokeCertificateAdminApi = (certificateId: string, reason?: string) =>
  apiRequest<CertificateApi>(`/certificates/${certificateId}/revoke`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

// ---- Accounts & Fees APIs ----

export const listFeeStructuresApi = () =>
  apiRequest<
    Array<{
      id: string;
      name: string;
      category: string;
      academicYearId: string;
      courseId: string;
      branchId: string;
      semesterId: string;
      amountPaise: number;
      dueDate: string;
      description?: string;
      version: string;
      status?: 'Active' | 'Archived';
    }>
  >('/fee-structures');

export const createFeeStructureApi = (payload: {
  name: string;
  category: 'SEMESTER_FEE' | 'EXAMINATION_FEE' | 'CONDONATION_FEE' | 'REVALUATION_FEE';
  academicYearId: string;
  courseId: string;
  branchId: string;
  semesterId: string;
  amountPaise: number;
  dueDate: string;
  description: string;
  autoAssign?: boolean;
}) =>
  apiRequest('/fee-structures', { method: 'POST', body: JSON.stringify(payload) });

export const updateFeeStructureApi = (
  id: string,
  payload: {
    name?: string;
    category?: 'SEMESTER_FEE' | 'EXAMINATION_FEE' | 'CONDONATION_FEE' | 'REVALUATION_FEE';
    academicYearId?: string;
    courseId?: string;
    branchId?: string;
    semesterId?: string;
    amountPaise?: number;
    dueDate?: string;
    description?: string;
    status?: 'Active' | 'Archived';
  },
) =>
  apiRequest(`/fee-structures/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteFeeStructureApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/fee-structures/${id}`, { method: 'DELETE' });

export const listStudentFeesAdminApi = (status?: string) =>
  apiRequest<Array<StudentFeeDueApi & { studentId: string; student?: { rollNumber: string; name: string } }>>(
    `/student-fees${status ? `?status=${encodeURIComponent(status)}` : ''}`,
  );

export const assignStudentFeesApi = (payload: { feeStructureId: string; studentIds: string[]; dueDate?: string }) =>
  apiRequest<{ assignedCount: number }>('/student-fees', { method: 'POST', body: JSON.stringify(payload) });

export const adjustStudentFeeApi = (id: string, payload: { assignedPaise?: number; dueDate?: string; reason: string }) =>
  apiRequest(`/student-fees/${id}/adjust`, { method: 'POST', body: JSON.stringify(payload) });

export const recordOfflinePaymentApi = (
  id: string,
  payload: {
    paymentMode: 'CASH' | 'DD' | 'CHALLAN' | 'NEFT' | 'UPI_COUNTER';
    referenceNumber?: string;
    paymentDate?: string;
    amountPaise?: number;
    remarks?: string;
  },
) =>
  apiRequest<{
    transaction: PaymentTransactionApi;
    receipt: { receiptNumber: string; amountPaise: number; feeName: string; category: string };
    studentFeeRecord: StudentFeeDueApi;
  }>(`/student-fees/${id}/offline-payment`, { method: 'POST', body: JSON.stringify(payload) });

export const listFeeTransactionsAdminApi = (status?: string) =>
  apiRequest<PaymentTransactionApi[]>(`/fees/transactions${status ? `?status=${encodeURIComponent(status)}` : ''}`);

export const listRazorpayOrdersAdminApi = (status?: string) =>
  apiRequest<PaymentOrderApi[]>(`/fees/razorpay/orders${status ? `?status=${encodeURIComponent(status)}` : ''}`);

export const refundRazorpayPaymentAdminApi = (payload: { orderId: string; amountPaise?: number; reason?: string }) =>
  apiRequest('/fees/razorpay/refund', { method: 'POST', body: JSON.stringify(payload) });

export const resolveFeeReconciliationAdminApi = (txId: string, resolution: 'RECONCILED' | 'FAILED', reason: string, gatewayReference?: string) =>
  apiRequest(`/fees/reconciliation/${txId}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ resolution, reason, ...(gatewayReference ? { gatewayReference } : {}) }),
  });

export const listAllReceiptsAdminApi = () =>
  apiRequest<Array<ReceiptApi & { student?: { id: string; rollNumber: string; name: string } }>>('/fees/receipts');

export const listAuditLogsApi = (
  filters?:
    | string
    | { module?: string; search?: string; from?: string; to?: string; limit?: number },
) => {
  const opts = typeof filters === 'string' ? { module: filters } : filters ?? {};
  const qs = new URLSearchParams();
  if (opts.module && opts.module !== 'ALL') qs.set('module', opts.module);
  if (opts.search?.trim()) qs.set('search', opts.search.trim());
  if (opts.from) qs.set('from', opts.from);
  if (opts.to) qs.set('to', opts.to);
  if (opts.limit) qs.set('limit', String(opts.limit));
  const query = qs.toString();
  return apiRequest<Array<{ id: string; actorName: string; role: string; action: string; module: string; details: string; timestamp: string }>>(
    `/admin/audit-logs${query ? `?${query}` : ''}`,
  );
};

export const getFeeCollectionReportApi = () =>
  apiRequest<{ totalAssignedPaise: number; totalPaidPaise: number; totalOutstandingPaise: number; count: number }>('/fees/reports/collection');

// MR-P2-01: opt-in paginated variants. The bare-array wrappers above are unchanged
// for existing Admin/Student consumers; these always send page/size and consume
// the {data,total,page,size,totalPages} shape from the same endpoints.
export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
}

export interface AccountsListParams {
  page?: number;
  size?: number;
  search?: string;
  status?: string;
  category?: string;
  dateFrom?: string;
  dateTo?: string;
}

function accountsListQuery(params: AccountsListParams): string {
  const q = new URLSearchParams();
  q.set('page', String(params.page ?? 1));
  q.set('size', String(params.size ?? 25));
  if (params.search) q.set('search', params.search);
  if (params.status) q.set('status', params.status);
  if (params.category) q.set('category', params.category);
  if (params.dateFrom) q.set('dateFrom', params.dateFrom);
  if (params.dateTo) q.set('dateTo', params.dateTo);
  return `?${q.toString()}`;
}

export const listFeeStructuresPageApi = (params: AccountsListParams = {}) =>
  apiRequest<PaginatedResult<{ id: string; name: string; category: string; academicYearId: string; courseId: string; branchId: string; semesterId: string; amountPaise: number; dueDate: string; version: string }>>(
    `/fee-structures${accountsListQuery(params)}`,
  );

export const listStudentFeesPageApi = (params: AccountsListParams = {}) =>
  apiRequest<PaginatedResult<StudentFeeDueApi & { studentId: string; student?: { rollNumber: string; name: string } }>>(
    `/student-fees${accountsListQuery(params)}`,
  );

export const listFeeTransactionsPageApi = (params: AccountsListParams = {}) =>
  apiRequest<PaginatedResult<PaymentTransactionApi>>(`/fees/transactions${accountsListQuery(params)}`);

export const listRazorpayOrdersPageApi = (params: AccountsListParams = {}) =>
  apiRequest<PaginatedResult<PaymentOrderApi>>(`/fees/razorpay/orders${accountsListQuery(params)}`);

export const listAllReceiptsPageApi = (params: AccountsListParams = {}) =>
  apiRequest<PaginatedResult<ReceiptApi & { student?: { id: string; rollNumber: string; name: string } }>>(
    `/fees/receipts${accountsListQuery(params)}`,
  );

export const listAuditLogsPageApi = (moduleName?: string, params: AccountsListParams = {}) => {
  const query = accountsListQuery(params);
  const sep = query.includes('?') ? '&' : '?';
  return apiRequest<PaginatedResult<{ id: string; actorName: string; role: string; action: string; module: string; details: string; timestamp: string }>>(
    `/admin/audit-logs${moduleName ? `?module=${encodeURIComponent(moduleName)}${sep}` : query}${moduleName ? query.slice(1) : ''}`,
  );
};

// ---- Exam Controller Additional Operations ----

export const listExamRegistrationsApi = (examId: string) =>
  apiRequest<
    Array<{
      id: string;
      studentId: string;
      applicationNo: string;
      subjectIds: string[];
      feePaid: boolean;
      status: string;
      verificationStatus?: string | null;
      registeredAt?: string;
      student: { id?: string; rollNumber: string; name: string; status?: string };
    }>
  >(`/examinations/${examId}/registrations`);

export const listExamEligibilityApi = (examId: string) =>
  apiRequest<
    Array<{
      id: string;
      studentId: string;
      subjectId: string;
      attendedClasses?: number;
      conductedClasses?: number;
      attendancePct: number;
      requiredPct?: number;
      outstandingFeePaise?: number;
      feeCleared: boolean;
      status: string;
      reasonCode?: string;
      condonationStatus: string;
      student: { rollNumber: string; name: string };
      subject: { code: string; name: string };
    }>
  >(`/examinations/${examId}/eligibility`);

export const listRevaluationsAdminApi = (examId?: string) =>
  apiRequest<
    Array<{
      id: string;
      studentId: string;
      examId: string;
      subjectId: string;
      marksRecordId?: string;
      type: 'REVALUATION' | 'RECOUNT';
      originalMarks: number;
      revisedMarks?: number | null;
      revisedGrade?: string | null;
      feePaid: boolean;
      status: string;
      reason?: string | null;
      reviewRemarks?: string | null;
      requestedAt?: string;
      student: { rollNumber: string; name: string };
      subject: { code: string; name: string };
      examination: { name: string };
    }>
  >(`/results/revaluation${examId ? `?examId=${encodeURIComponent(examId)}` : ''}`);

export const reviewRevaluationAdminApi = (id: string, decision: 'Approved' | 'Rejected', remarks?: string) =>
  apiRequest(`/results/revaluation/${id}/review`, { method: 'POST', body: JSON.stringify({ decision, remarks }) });

export const completeRevaluationAdminApi = (id: string, revisedMarks: number) =>
  apiRequest(`/results/revaluation/${id}/complete`, { method: 'POST', body: JSON.stringify({ revisedMarks: Math.round(revisedMarks) }) });

export const getMyExamRegistrationsApi = () =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      applicationNo: string;
      subjectIds: string[];
      feePaid: boolean;
      status: string;
      verificationStatus?: string | null;
      registeredAt: string;
    }>
  >('/exam-registrations/me');

export interface StudentSem8OverviewApi {
  semester: { id: string; number: number; label: string };
  majorProject: {
    id: string;
    title: string;
    description: string;
    domain?: string | null;
    status: string;
    marksAwarded?: number | null;
    maxMarks: number;
    supervisors: Array<{ isActive: boolean; faculty: { id: string; name: string } }>;
    submissions: Array<{ id: string; submissionType: string; fileName: string; submittedAt: string }>;
    reviews: Array<{ id: string; reviewDate: string; progressPct: number; status: string; feedback: string; faculty: { name: string } }>;
  } | null;
  internship: {
    id: string;
    organizationName: string;
    roleTitle: string;
    location?: string | null;
    startDate: string;
    endDate: string;
    durationWeeks: number;
    status: string;
    marksAwarded?: number | null;
    maxMarks: number;
    supervisors: Array<{ isActive: boolean; faculty: { id: string; name: string } }>;
    submissions: Array<{ id: string; documentType: string; fileName: string; submittedAt: string }>;
  } | null;
}

export const getMySem8StatusApi = () => apiRequest<StudentSem8OverviewApi>('/students/me/sem8');
export const submitSem8ProjectApi = (payload: { title: string; description: string; domain?: string }) =>
  apiRequest('/sem8/projects', { method: 'POST', body: JSON.stringify(payload) });
export const submitSem8ProjectDeliverableApi = (projectId: string, payload: { submissionType: string; fileName: string }) =>
  apiRequest(`/sem8/projects/${projectId}/submissions`, { method: 'POST', body: JSON.stringify(payload) });
export const submitSem8InternshipApi = (payload: Record<string, unknown>) =>
  apiRequest('/sem8/internships', { method: 'POST', body: JSON.stringify(payload) });
export const submitSem8InternshipDocumentApi = (internshipId: string, payload: { documentType: string; fileName: string }) =>
  apiRequest(`/sem8/internships/${internshipId}/submissions`, { method: 'POST', body: JSON.stringify(payload) });

export const listSupplementaryExamsAdminApi = () =>
  apiRequest<
    Array<
      StudentExaminationItemApi & {
        registrations: Array<{
          id: string;
          applicationNo?: string;
          subjectIds?: string[];
          feePaid?: boolean;
          status: string;
          student: { id: string; rollNumber: string; name: string };
        }>;
      }
    >
  >('/supplementary-examinations');

// ---- Admin Student Lifecycle, Academics, Rooms, Timetables, Attendance, Users & Settings ----

export const updateStudentAdminApi = (
  id: string,
  payload: {
    name?: string;
    mobile?: string;
    institutionalEmail?: string;
    personalEmail?: string;
    emergencyContactName?: string;
    guardianName?: string;
    branchId?: string;
    courseId?: string;
    departmentId?: string;
    semesterId?: string;
    batchId?: string;
  },
) => apiRequest(`/students/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const updateStudentLifecycleStatusApi = (
  id: string,
  payload: { status: 'ACTIVE' | 'DISCONTINUED' | 'PASSED_OUT' | 'SUSPENDED' | 'TRANSFERRED'; reason: string; effectiveDate?: string },
) => apiRequest(`/students/${id}/status`, { method: 'PATCH', body: JSON.stringify(payload) });

export const resetStudentPasswordAdminApi = (id: string) =>
  apiRequest<{ id: string; rollNumber: string; email: string; mustResetPassword: boolean }>(
    `/students/${id}/reset-password`,
    { method: 'POST' },
  );

export const enrolStudentAcademicApi = (
  id: string,
  payload: { academicYearId: string; courseId: string; branchId: string; batchId: string; semesterId: string; subjectIds?: string[] },
) => apiRequest(`/students/${id}/enrolments`, { method: 'POST', body: JSON.stringify(payload) });

export const listRollConfigsApi = () =>
  apiRequest<
    Array<{
      id: string;
      academicYearId: string;
      courseId: string;
      branchId: string;
      prefix: string;
      yearCode: string;
      branchCode: string;
      sequenceLength: number;
      nextSequence: number;
      suffix?: string | null;
    }>
  >('/students/roll-config');

export const upsertRollConfigApi = (payload: {
  academicYearId: string;
  courseId: string;
  branchId: string;
  prefix: string;
  yearCode: string;
  branchCode: string;
  sequenceLength: number;
  nextSequence: number;
  suffix?: string;
}) => apiRequest('/students/roll-config', { method: 'POST', body: JSON.stringify(payload) });

export const validateStudentImportApi = (payload: { fileName: string; rows: Array<Record<string, unknown>> }) =>
  apiRequest<{
    batch: { id: string; fileName: string; totalRows: number; validCount: number; failedCount: number };
    validRows: Array<Record<string, unknown>>;
  }>('/students/import/validate', { method: 'POST', body: JSON.stringify(payload) });

export const confirmStudentImportApi = (batchId: string, rows: Array<Record<string, unknown>>) =>
  apiRequest<{ batch: { id: string; importedCount: number; failedCount: number }; runtimeErrors: Array<{ rowNumber: number; message: string }> }>(
    `/students/import/${batchId}/confirm`,
    { method: 'POST', body: JSON.stringify({ rows }) },
  );

export const listStudentImportBatchesApi = () =>
  apiRequest<
    Array<{
      id: string;
      fileName: string;
      uploadedBy: string;
      uploadedAt: string;
      totalRows: number;
      validCount: number;
      failedCount: number;
      importedCount: number;
      status: string;
      errors: Array<{ rowNumber: number; field: string; message: string }>;
    }>
  >('/students/import/batches');

export const createDepartmentApi = (payload: { code: string; name: string }) =>
  apiRequest<{ id: string; code: string; name: string; status?: string }>('/departments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const updateDepartmentApi = (
  id: string,
  payload: { code?: string; name?: string; status?: 'Active' | 'Inactive'; hodFacultyId?: string | null }
) =>
  apiRequest<{ id: string; code: string; name: string; status: string }>(`/departments/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

export const deleteDepartmentApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/departments/${id}`, { method: 'DELETE' });

export const createSubjectApi = (payload: {
  code: string;
  name: string;
  credits?: number;
  branchId: string;
  semesterId: string;
  isElective?: boolean;
  maxMarks?: number;
}) => apiRequest('/subjects', { method: 'POST', body: JSON.stringify(payload) });

export const updateSubjectApi = (
  id: string,
  payload: {
    code?: string;
    name?: string;
    credits?: number;
    branchId?: string;
    semesterId?: string;
    isElective?: boolean;
    maxMarks?: number;
  }
) => apiRequest(`/subjects/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteSubjectApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/subjects/${id}`, { method: 'DELETE' });

export const listExamRoomsApi = () =>
  apiRequest<
    Array<{
      id: string;
      centreId?: string | null;
      centre?: { id: string; code: string; name: string } | null;
      roomNumber: string;
      building: string;
      floor?: string | null;
      blockCode?: string | null;
      benchCount?: number | null;
      seatsPerBench?: number | null;
      plannedCapacity?: number | null;
      rowsCount: number;
      columnsCount: number;
      capacity: number;
      unavailableSeats?: string[];
      accessible?: boolean;
      status: string;
    }>
  >('/exam-rooms');

export const createExamRoomApi = (payload: {
  centreId?: string | null;
  roomNumber: string;
  building: string;
  floor?: string;
  rowsCount?: number;
  columnsCount?: number;
  capacity: number;
  accessible?: boolean;
  status?: string;
}) => apiRequest('/exam-rooms', { method: 'POST', body: JSON.stringify(payload) });

export const updateExamRoomApi = (
  id: string,
  payload: {
    centreId?: string | null;
    roomNumber?: string;
    building?: string;
    floor?: string;
    rowsCount?: number;
    columnsCount?: number;
    capacity?: number;
    unavailableSeats?: string[];
    accessible?: boolean;
    status?: string;
  },
) => apiRequest(`/exam-rooms/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteExamRoomApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/exam-rooms/${id}`, { method: 'DELETE' });

export const listCurriculumStructuresApi = () =>
  apiRequest<
    Array<{
      id: string;
      name: string;
      regulationName: string;
      academicYearId: string;
      courseId: string;
      branchId?: string | null;
      semesters: Array<{
        id: string;
        semesterId: string;
        semesterNumber: number;
        structureType: 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR';
        hasCoreSubjects: boolean;
        hasElectives: boolean;
        hasMajorProject: boolean;
        hasInternship: boolean;
        minElectives: number;
        maxElectives: number;
        selectionStartDate?: string | null;
        selectionEndDate?: string | null;
        changeDeadlineDate?: string | null;
        notes?: string | null;
        subjects?: Array<{
          id: string;
          subjectId: string;
          category: string;
          electiveGroupId?: string | null;
          credits?: number;
          isMandatory?: boolean;
        }>;
      }>;
    }>
  >('/curriculum/structures');

export const createCurriculumStructureApi = (payload: {
  academicYearId: string;
  courseId: string;
  branchId?: string;
  regulationName?: string;
  name: string;
}) => apiRequest<{ id: string; name: string }>('/curriculum/structures', { method: 'POST', body: JSON.stringify(payload) });

export const updateCurriculumStructureApi = (id: string, payload: { name?: string; regulationName?: string }) =>
  apiRequest(`/curriculum/structures/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteCurriculumStructureApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/curriculum/structures/${id}`, { method: 'DELETE' });

export const updateCurriculumSemesterApi = (id: string, payload: Record<string, unknown>) =>
  apiRequest(`/curriculum/semesters/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const unmapCurriculumSubjectApi = (curriculumSemesterId: string, subjectId: string) =>
  apiRequest<{ deleted: boolean }>(`/curriculum/semesters/${curriculumSemesterId}/subjects/${subjectId}`, { method: 'DELETE' });

export const createElectiveGroupApi = (payload: {
  curriculumSemesterId: string;
  name: string;
  minSelections: number;
  maxSelections: number;
  selectionStartDate?: string;
  selectionEndDate?: string;
  changeDeadlineDate?: string;
}) => apiRequest('/electives/groups', { method: 'POST', body: JSON.stringify(payload) });

export const updateElectiveGroupApi = (
  id: string,
  payload: {
    name?: string;
    minSelections?: number;
    maxSelections?: number;
    selectionStartDate?: string | null;
    selectionEndDate?: string | null;
    changeDeadlineDate?: string | null;
  },
) => apiRequest(`/electives/groups/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteElectiveGroupApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/electives/groups/${id}`, { method: 'DELETE' });

export const addElectiveOptionApi = (
  groupId: string,
  payload: { subjectId: string; facultyId?: string; maxCapacity?: number },
) => apiRequest(`/electives/groups/${groupId}/options`, { method: 'POST', body: JSON.stringify(payload) });

export const updateElectiveOptionApi = (
  id: string,
  payload: { facultyId?: string | null; maxCapacity?: number | null },
) => apiRequest(`/electives/options/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteElectiveOptionApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/electives/options/${id}`, { method: 'DELETE' });

export const listMajorProjectsAdminApi = () =>
  apiRequest<
    Array<{
      id: string;
      title: string;
      domain?: string | null;
      status: string;
      maxMarks?: number;
      marksAwarded?: number | null;
      student: { id: string; rollNumber: string; name: string };
      supervisors: Array<{ isActive: boolean; facultyId: string; faculty: { id: string; name: string } }>;
      milestones?: Array<{ id: string; sortOrder: number; title: string; status: string }>;
      submissions?: Array<{ id: string; submissionType: string; fileName: string }>;
      reviews?: Array<{ id: string; reviewDate: string; feedback: string; progressPct: number }>;
    }>
  >('/sem8/projects');

export const assignProjectSupervisorAdminApi = (projectId: string, facultyId: string) =>
  apiRequest(`/sem8/projects/${projectId}/supervisor`, { method: 'POST', body: JSON.stringify({ facultyId }) });

export const listInternshipsAdminApi = () =>
  apiRequest<
    Array<{
      id: string;
      organizationName: string;
      roleTitle: string;
      durationWeeks: number;
      status: string;
      maxMarks?: number;
      student: { id: string; rollNumber: string; name: string };
      supervisors: Array<{ isActive: boolean; facultyId: string; faculty: { id: string; name: string } }>;
      submissions?: Array<{ id: string; documentType: string; fileName: string }>;
    }>
  >('/sem8/internships');

export const verifyInternshipAdminApi = (internshipId: string, verified: boolean, facultyId?: string) =>
  apiRequest(`/sem8/internships/${internshipId}/verify`, {
    method: 'POST',
    body: JSON.stringify({ verified, facultyId }),
  });

export const addProjectMilestoneApi = (
  projectId: string,
  payload: { title: string; description?: string; dueDate?: string; sortOrder?: number },
) => apiRequest(`/sem8/projects/${projectId}/milestones`, { method: 'POST', body: JSON.stringify(payload) });

export const addProjectReviewApi = (
  projectId: string,
  payload: { milestoneId?: string; reviewDate: string; feedback: string; progressPct: number; status?: string },
) => apiRequest(`/sem8/projects/${projectId}/reviews`, { method: 'POST', body: JSON.stringify(payload) });

export const evaluateMajorProjectApi = (
  projectId: string,
  payload: { marksAwarded: number; maxMarks?: number; remarks?: string; internalAssessmentComponentId?: string },
) => apiRequest(`/sem8/projects/${projectId}/evaluate`, { method: 'POST', body: JSON.stringify(payload) });

export const evaluateInternshipApi = (
  internshipId: string,
  payload: { supervisorMarks: number; vivaMarks: number; reportMarks: number; maxMarks?: number; feedback?: string; finalized?: boolean; internalAssessmentComponentId?: string },
) => apiRequest(`/sem8/internships/${internshipId}/evaluate`, { method: 'POST', body: JSON.stringify(payload) });

export const autoGenerateClassTimetableApi = (versionId: string) =>
  apiRequest(`/timetables/versions/${versionId}/generate`, { method: 'POST', body: JSON.stringify({}) });

export const removeClassTimetableEntryApi = (entryId: string) =>
  apiRequest(`/timetables/entries/${entryId}`, { method: 'DELETE' });

export const submitClassTimetableApi = (versionId: string) =>
  apiRequest(`/timetables/versions/${versionId}/submit`, { method: 'POST', body: JSON.stringify({}) });

export const approveClassTimetableApi = (versionId: string) =>
  apiRequest(`/timetables/versions/${versionId}/approve`, { method: 'POST', body: JSON.stringify({}) });

export const approveTimetableChangeRequestApi = (id: string, remarks?: string) =>
  apiRequest(`/timetables/change-requests/${id}/approve`, { method: 'POST', body: JSON.stringify({ remarks }) });

export const rejectTimetableChangeRequestApi = (id: string, remarks?: string) =>
  apiRequest(`/timetables/change-requests/${id}/reject`, { method: 'POST', body: JSON.stringify({ remarks }) });

export const autoLockAttendanceSessionsApi = () =>
  apiRequest<{ lockedCount: number; message?: string }>('/attendance/sessions/auto-lock', {
    method: 'POST',
    body: JSON.stringify({}),
  });

export const listAttendanceShortagesAdminApi = () =>
  apiRequest<
    Array<{
      studentId: string;
      rollNumber: string;
      studentName: string;
      batchId?: string;
      batchName?: string;
      subjectId: string;
      subjectCode: string;
      subjectName: string;
      conducted: number;
      attended: number;
      percentage: number;
    }>
  >('/attendance/reports/shortages');

export const listAdminUsersApi = () =>
  apiRequest<Array<{ id: string; email: string; name: string; role: string; active: boolean; permissions: string[] }>>('/admin/users');

export const updateAdminUserApi = (id: string, payload: { active?: boolean; role?: string; permissions?: string[] }) =>
  apiRequest(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const resetAdminUserPasswordApi = (id: string, password: string) =>
  apiRequest<{ reset: boolean; email: string }>(`/admin/users/${id}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ password }),
  });

export const deleteAdminUserApi = (id: string) =>
  apiRequest<{ deleted: boolean }>(`/admin/users/${id}`, { method: 'DELETE' });

export const bulkEnrolStudentsApi = (payload: {
  studentIds: string[];
  academicYearId: string;
  semesterId: string;
  batchId: string;
}) => apiRequest<{ promotedCount: number }>('/students/bulk-enrol', { method: 'POST', body: JSON.stringify(payload) });

export const getAdminAssignmentsOverviewApi = () =>
  apiRequest<
    Array<{
      id: string;
      title: string;
      status: string;
      dueDate: string;
      maxMarks: number;
      recipientCount: number;
      submittedCount: number;
      evaluatedCount: number;
      extensionCount: number;
      subject: { code: string; name: string };
      batch: { name: string };
      faculty: { name: string };
    }>
  >('/admin/assignments/overview');

export const dispatchNotificationApi = (id: string) =>
  apiRequest<{ notificationId: string; recipients: number; delivered: number; skipped: number; idempotent?: boolean }>(`/notifications/${id}/dispatch`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

// ---- Examination Operations (Controller Portal) ----

export const publishExamNotificationApi = (examId: string, title: string, message: string) =>
  apiRequest(`/examinations/${examId}/notifications`, { method: 'POST', body: JSON.stringify({ title, message }) });

export const runEligibilityCheckApi = (examId: string) =>
  apiRequest(`/examinations/${examId}/eligibility/check`, { method: 'POST', body: JSON.stringify({}) });

export const approveExamCondonationApi = (examId: string, eligId: string) =>
  apiRequest(`/examinations/${examId}/eligibility/${eligId}/condonation`, { method: 'POST', body: JSON.stringify({}) });

export const generateExamTimetableSlotsApi = (examId: string) =>
  apiRequest(`/examinations/${examId}/timetable/generate`, { method: 'POST', body: JSON.stringify({}) });

export const listExamTimetableSlotsApi = (examId: string) =>
  apiRequest<
    Array<{ id: string; examId: string; subjectId: string; date: string; shift: string; approved: boolean; published: boolean; subject?: { code: string; name: string } }>
  >(`/examinations/${examId}/timetable-slots`);

export const updateExamTimetableSlotApi = (examId: string, slotId: string, payload: { date?: string; shift?: string }) =>
  apiRequest(`/examinations/${examId}/timetable-slots/${slotId}`, { method: 'PATCH', body: JSON.stringify(payload) });

// ---- P4-03 Malpractice / UFM cases ----

export type MalpracticeCaseStatusApi =
  | 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'INVESTIGATION' | 'DECISION_PENDING' | 'CLOSED';

export interface MalpracticeCaseApi {
  id: string;
  caseReference: string;
  examId: string;
  studentId: string;
  subjectId: string;
  slotId?: string | null;
  roomId?: string | null;
  registrationId?: string | null;
  candidateAttendanceId?: string | null;
  seatNumber?: string | null;
  sessionLabel?: string | null;
  caseCategory: string;
  description: string;
  incidentDate?: string | null;
  status: MalpracticeCaseStatusApi;
  reportedByName: string;
  reportedByRole?: string | null;
  assignedToId?: string | null;
  assignedToName?: string | null;
  assignedAt?: string | null;
  reviewedByName?: string | null;
  studentResponse?: string | null;
  studentResponseAt?: string | null;
  recommendation?: string | null;
  recommendationByName?: string | null;
  findings?: string | null;
  decision?: string | null;
  penaltyOutcome?: string | null;
  decisionRemarks?: string | null;
  decisionByName?: string | null;
  decisionDate?: string | null;
  closedAt?: string | null;
  createdAt: string;
  student?: { id: string; rollNumber: string; name: string } | null;
  subject?: { id: string; code: string; name: string } | null;
  slot?: { id: string; date: string; shift: string; subjectId: string } | null;
  room?: { id: string; roomNumber: string; building: string } | null;
  registration?: { id: string; applicationNo: string; status: string } | null;
  candidateAttendance?: { id: string; status: string; seatNumber: string; incidentNote?: string | null } | null;
  exam?: { id: string; name: string; status: string } | null;
  history?: Array<{
    id: string; action: string; fromStatus?: string | null; toStatus?: string | null;
    actorName: string; actorRole?: string | null; notes?: string | null; createdAt: string;
  }>;
  evidence?: Array<{ id: string; fileName: string; contentType?: string | null; byteLength?: number | null; uploadedByName: string; createdAt: string }>;
}

export const listMalpracticeCasesApi = (examId: string, params?: { status?: string; subjectId?: string; search?: string }) => {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.subjectId) qs.set('subjectId', params.subjectId);
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<MalpracticeCaseApi[]>(`/examinations/${examId}/malpractice-cases${suffix}`);
};

export const getMalpracticeCaseSummaryApi = (examId: string) =>
  apiRequest<{
    total: number; draft: number; submitted: number; underReview: number;
    investigation: number; decisionPending: number; closed: number; open: number;
  }>(`/examinations/${examId}/malpractice-cases/summary`);

export const getMalpracticeCaseApi = (caseId: string) =>
  apiRequest<MalpracticeCaseApi>(`/malpractice-cases/${caseId}`);

export const registerMalpracticeCaseApi = (
  examId: string,
  payload: {
    studentId: string; subjectId?: string; slotId?: string; roomId?: string;
    registrationId?: string; seatNumber?: string; caseCategory: string;
    description: string; incidentDate?: string;
  },
) => apiRequest<MalpracticeCaseApi>(`/examinations/${examId}/malpractice-cases`, { method: 'POST', body: JSON.stringify(payload) });

export const transitionMalpracticeCaseApi = (
  caseId: string,
  payload: {
    toStatus: MalpracticeCaseStatusApi; notes?: string; assignedToId?: string;
    recommendation?: string; findings?: string; decision?: string;
    penaltyOutcome?: string; decisionRemarks?: string;
  },
) => apiRequest<MalpracticeCaseApi>(`/malpractice-cases/${caseId}/transition`, { method: 'POST', body: JSON.stringify(payload) });

export const recordMalpracticeStudentResponseApi = (caseId: string, response: string) =>
  apiRequest<MalpracticeCaseApi>(`/malpractice-cases/${caseId}/student-response`, {
    method: 'POST', body: JSON.stringify({ response }),
  });

export const uploadMalpracticeEvidenceApi = (caseId: string, payload: { fileName: string; contentBase64: string; mimeType?: string }) =>
  apiRequest<{ id: string; fileName: string }>(`/malpractice-cases/${caseId}/evidence`, {
    method: 'POST', body: JSON.stringify(payload),
  });

export const getMalpracticeEvidenceAccessUrlApi = (caseId: string, evidenceId: string) =>
  apiRequest<{ url: string; expiresInSeconds: number; fileName: string }>(
    `/malpractice-cases/${caseId}/evidence/${evidenceId}/access-url`,
  );

// ---- P4-01 Examination Session Master ----

export type ExaminationSessionStatusApi = 'DRAFT' | 'ACTIVE' | 'INACTIVE' | 'LOCKED';

export interface ExaminationSessionApi {
  id: string;
  name: string;
  description?: string | null;
  sessionType: string;
  academicYearId: string;
  semesterId: string;
  startDate: string;
  endDate: string;
  status: ExaminationSessionStatusApi;
  createdByName: string;
  createdAt: string;
  academicYear?: { id: string; label: string } | null;
  semester?: { id: string; number: number; label: string } | null;
  _count?: { examinations: number };
  examinations?: Array<{
    id: string; name: string; type: string; status: string; examStart: string; examEnd: string;
    _count?: { registrations: number; subjects: number };
  }>;
}

export const listExaminationSessionsApi = (params?: { status?: string; academicYearId?: string; semesterId?: string; sessionType?: string; search?: string }) => {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.academicYearId) qs.set('academicYearId', params.academicYearId);
  if (params?.semesterId) qs.set('semesterId', params.semesterId);
  if (params?.sessionType) qs.set('sessionType', params.sessionType);
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<ExaminationSessionApi[]>(`/examinations/sessions${suffix}`);
};

export const getExaminationSessionApi = (sessionId: string) =>
  apiRequest<ExaminationSessionApi>(`/examinations/sessions/${sessionId}`);

export const createExaminationSessionApi = (payload: {
  name: string; description?: string; sessionType?: string;
  academicYearId: string; semesterId: string; startDate: string; endDate: string;
}) => apiRequest<ExaminationSessionApi>('/examinations/sessions', { method: 'POST', body: JSON.stringify(payload) });

export const updateExaminationSessionApi = (sessionId: string, payload: {
  name?: string; description?: string; sessionType?: string; startDate?: string; endDate?: string;
}) => apiRequest<ExaminationSessionApi>(`/examinations/sessions/${sessionId}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteExaminationSessionApi = (sessionId: string) =>
  apiRequest<{ message: string }>(`/examinations/sessions/${sessionId}`, { method: 'DELETE' });

export const activateExaminationSessionApi = (sessionId: string) =>
  apiRequest<ExaminationSessionApi>(`/examinations/sessions/${sessionId}/activate`, { method: 'POST', body: JSON.stringify({}) });

export const deactivateExaminationSessionApi = (sessionId: string) =>
  apiRequest<ExaminationSessionApi>(`/examinations/sessions/${sessionId}/deactivate`, { method: 'POST', body: JSON.stringify({}) });

export const associateExamWithSessionApi = (examId: string, sessionId: string) =>
  apiRequest(`/examinations/${examId}/session`, { method: 'POST', body: JSON.stringify({ sessionId }) });

export const detachExamFromSessionApi = (examId: string) =>
  apiRequest(`/examinations/${examId}/session`, { method: 'DELETE' });

// ---- P5-01 Question Papers ----

export type QuestionPaperStatusApi =
  | 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REVISION_REQUIRED' | 'REJECTED';

export interface QuestionPaperVersionApi {
  id: string;
  paperId: string;
  versionNumber: number;
  fileName: string;
  contentType?: string | null;
  byteLength?: number | null;
  checksumSha256: string;
  status: QuestionPaperStatusApi;
  remarks?: string | null;
  submittedByName?: string | null;
  submittedAt?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  rejectedReason?: string | null;
  blueprint?: Array<{ questionNo: string; marks: number; coCode?: string; bloomLevel?: string; unit?: string }> | null;
  createdByName: string;
  createdAt: string;
}

export interface QuestionPaperApi {
  id: string;
  examId: string;
  subjectId: string;
  slotId?: string | null;
  title?: string | null;
  setterFacultyId?: string | null;
  status: QuestionPaperStatusApi;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  subject?: { id: string; code: string; name: string } | null;
  slot?: { id: string; date: string; shift: string; subjectId: string } | null;
  setterFaculty?: { id: string; name: string; facultyCode: string } | null;
  versions?: QuestionPaperVersionApi[];
  history?: Array<{
    id: string; action: string; fromStatus?: string | null; toStatus?: string | null;
    actorName: string; notes?: string | null; createdAt: string;
  }>;
}

export const listQuestionPapersApi = (examId: string, params?: { status?: string; subjectId?: string; search?: string }) => {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.subjectId) qs.set('subjectId', params.subjectId);
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<QuestionPaperApi[]>(`/examinations/${examId}/question-papers${suffix}`);
};

export const getQuestionPaperApi = (examId: string, paperId: string) =>
  apiRequest<QuestionPaperApi>(`/examinations/${examId}/question-papers/${paperId}`);

export const createQuestionPaperApi = (examId: string, payload: { subjectId: string; slotId?: string; title?: string }) =>
  apiRequest<QuestionPaperApi>(`/examinations/${examId}/question-papers`, { method: 'POST', body: JSON.stringify(payload) });

export const uploadQuestionPaperVersionApi = (examId: string, paperId: string, payload: { fileName: string; contentBase64: string; mimeType?: string; blueprint?: Array<{ questionNo: string | number; marks: number; coCode?: string; bloomLevel?: string; unit?: string }> }) =>
  apiRequest<QuestionPaperVersionApi>(`/examinations/${examId}/question-papers/${paperId}/versions`, {
    method: 'POST', body: JSON.stringify(payload),
  });

export const transitionQuestionPaperApi = (examId: string, paperId: string, payload: { toStatus: QuestionPaperStatusApi; remarks?: string; notes?: string }) =>
  apiRequest<QuestionPaperApi>(`/examinations/${examId}/question-papers/${paperId}/transition`, {
    method: 'POST', body: JSON.stringify(payload),
  });

export const getQuestionPaperAccessUrlApi = (examId: string, paperId: string, versionId: string, disposition: 'view' | 'download' = 'view') =>
  apiRequest<{ url: string; expiresInSeconds: number; fileName: string; versionNumber: number }>(
    `/examinations/${examId}/question-papers/${paperId}/versions/${versionId}/access-url?disposition=${disposition}`,
  );

// ---- P5-02 Practicals & Lab Records ----

export interface PracticalBatchApi {
  id: string;
  examId: string;
  subjectId: string;
  sessionId?: string | null;
  name: string;
  maxStudents: number;
  status: string;
  subject?: { id: string; code: string; name: string } | null;
  session?: { id: string; name: string; status: string } | null;
  students?: Array<{ id: string; studentId: string; active: boolean; student?: { id: string; rollNumber: string; name: string } | null }>;
  sessions?: PracticalSessionApi[];
  _count?: { students: number };
}

export interface PracticalSessionApi {
  id: string;
  batchId: string;
  examId: string;
  subjectId: string;
  roomId: string;
  examinerFacultyId?: string | null;
  externalExaminerFacultyId?: string | null;
  date: string;
  shift: string;
  startTime?: string | null;
  endTime?: string | null;
  submissionDeadline?: string | null;
  status: string;
  batch?: { id: string; name: string; maxStudents: number } | null;
  subject?: { id: string; code: string; name: string } | null;
  room?: { id: string; roomNumber: string; building: string; capacity: number } | null;
  examinerFaculty?: { id: string; name: string; facultyCode: string; isExternalExaminer?: boolean } | null;
  externalExaminerFaculty?: { id: string; name: string; facultyCode: string; isExternalExaminer?: boolean; externalInstitution?: string | null } | null;
}

export interface LabRecordApi {
  id: string;
  examId: string;
  subjectId: string;
  studentId: string;
  practicalBatchId?: string | null;
  sessionId?: string | null;
  fileName: string;
  contentType?: string | null;
  byteLength?: number | null;
  checksumSha256: string;
  version: number;
  status: 'SUBMITTED' | 'VERIFIED' | 'RETURNED';
  deadline?: string | null;
  reviewRemarks?: string | null;
  reviewedByName?: string | null;
  submittedAt: string;
  subject?: { id: string; code: string; name: string } | null;
  student?: { id: string; rollNumber: string; name: string } | null;
  practicalBatch?: { id: string; name: string } | null;
  session?: { id: string; date: string; shift: string } | null;
  history?: Array<{ id: string; action: string; fromStatus?: string | null; toStatus?: string | null; actorName: string; notes?: string | null; createdAt: string }>;
}

export const listPracticalBatchesApi = (examId: string, params?: { subjectId?: string; status?: string; search?: string }) => {
  const qs = new URLSearchParams();
  if (params?.subjectId) qs.set('subjectId', params.subjectId);
  if (params?.status) qs.set('status', params.status);
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<PracticalBatchApi[]>(`/examinations/${examId}/practical-batches${suffix}`);
};

export const getPracticalBatchApi = (examId: string, batchId: string) =>
  apiRequest<PracticalBatchApi>(`/examinations/${examId}/practical-batches/${batchId}`);

export const createPracticalBatchApi = (examId: string, payload: { subjectId: string; sessionId?: string; name: string; maxStudents: number }) =>
  apiRequest<PracticalBatchApi>(`/examinations/${examId}/practical-batches`, { method: 'POST', body: JSON.stringify(payload) });

export const allocatePracticalStudentsApi = (examId: string, batchId: string, studentIds: string[]) =>
  apiRequest<{ allocated: number; studentIds: string[] }>(`/examinations/${examId}/practical-batches/${batchId}/students`, {
    method: 'POST', body: JSON.stringify({ studentIds }),
  });

export const autoAllocatePracticalStudentsApi = (examId: string, batchId: string) =>
  apiRequest<{ allocated: number; skipped: number; studentIds: string[] }>(`/examinations/${examId}/practical-batches/${batchId}/students/auto-allocate`, {
    method: 'POST', body: JSON.stringify({}),
  });

export const removePracticalStudentApi = (examId: string, batchId: string, studentId: string, reason?: string) =>
  apiRequest(`/examinations/${examId}/practical-batches/${batchId}/students/${studentId}/remove`, {
    method: 'POST', body: JSON.stringify({ reason }),
  });

export const listPracticalSessionsApi = (examId: string, params?: { batchId?: string; date?: string; status?: string }) => {
  const qs = new URLSearchParams();
  if (params?.batchId) qs.set('batchId', params.batchId);
  if (params?.date) qs.set('date', params.date);
  if (params?.status) qs.set('status', params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<PracticalSessionApi[]>(`/examinations/${examId}/practical-sessions${suffix}`);
};

export const createPracticalSessionApi = (examId: string, payload: {
  batchId: string; roomId: string; date: string; shift: string;
  startTime?: string; endTime?: string; examinerFacultyId?: string; externalExaminerFacultyId?: string; submissionDeadline?: string; notes?: string;
}) => apiRequest<PracticalSessionApi>(`/examinations/${examId}/practical-sessions`, { method: 'POST', body: JSON.stringify(payload) });

export const completePracticalSessionApi = (examId: string, sessionId: string) =>
  apiRequest<PracticalSessionApi>(`/examinations/${examId}/practical-sessions/${sessionId}/complete`, { method: 'POST', body: JSON.stringify({}) });

export const cancelPracticalSessionApi = (examId: string, sessionId: string) =>
  apiRequest<PracticalSessionApi>(`/examinations/${examId}/practical-sessions/${sessionId}/cancel`, { method: 'POST', body: JSON.stringify({}) });

export const listLabRecordsApi = (examId: string, params?: { subjectId?: string; status?: string; search?: string }) => {
  const qs = new URLSearchParams();
  if (params?.subjectId) qs.set('subjectId', params.subjectId);
  if (params?.status) qs.set('status', params.status);
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<LabRecordApi[]>(`/examinations/${examId}/lab-records${suffix}`);
};

export const getLabRecordApi = (examId: string, recordId: string) =>
  apiRequest<LabRecordApi>(`/examinations/${examId}/lab-records/${recordId}`);

export const submitLabRecordApi = (examId: string, payload: {
  subjectId: string; practicalBatchId?: string; sessionId?: string; deadline?: string;
  fileName: string; contentBase64: string; mimeType?: string;
}) => apiRequest<LabRecordApi>(`/examinations/${examId}/lab-records`, { method: 'POST', body: JSON.stringify(payload) });

export const reviewLabRecordApi = (examId: string, recordId: string, payload: { toStatus: 'VERIFIED' | 'RETURNED'; remarks?: string }) =>
  apiRequest<LabRecordApi>(`/examinations/${examId}/lab-records/${recordId}/review`, { method: 'POST', body: JSON.stringify(payload) });

export const getLabRecordAccessUrlApi = (examId: string, recordId: string, disposition: 'view' | 'download' = 'view') =>
  apiRequest<{ url: string; expiresInSeconds: number; fileName: string }>(
    `/examinations/${examId}/lab-records/${recordId}/access-url?disposition=${disposition}`,
  );

// ---- P5-03 Script Photocopies ----

export type PhotocopyRequestStatusApi =
  | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'READY' | 'RELEASED' | 'REJECTED';

export interface PhotocopyRequestApi {
  id: string;
  requestReference: string;
  examId: string;
  subjectId: string;
  studentId: string;
  scriptEvaluationId?: string | null;
  marksRecordId?: string | null;
  status: PhotocopyRequestStatusApi;
  reason?: string | null;
  scanFileName?: string | null;
  scanByteLength?: number | null;
  scanChecksumSha256?: string | null;
  feeReference?: string | null;
  reviewedByName?: string | null;
  reviewRemarks?: string | null;
  uploadedByName?: string | null;
  releasedByName?: string | null;
  releasedAt?: string | null;
  deliveryNote?: string | null;
  createdAt: string;
  subject?: { id: string; code: string; name: string } | null;
  student?: { id: string; rollNumber: string; name: string } | null;
  scriptEvaluation?: { id: string; barcode: string; status: string; totalMarks?: number | null } | null;
  history?: Array<{ id: string; action: string; fromStatus?: string | null; toStatus?: string | null; actorName: string; notes?: string | null; createdAt: string }>;
}

export const listPhotocopyRequestsApi = (examId: string, params?: { status?: string; subjectId?: string; search?: string }) => {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.subjectId) qs.set('subjectId', params.subjectId);
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<PhotocopyRequestApi[]>(`/examinations/${examId}/photocopy-requests${suffix}`);
};

export const getPhotocopyRequestApi = (examId: string, requestId: string) =>
  apiRequest<PhotocopyRequestApi>(`/examinations/${examId}/photocopy-requests/${requestId}`);

export const createPhotocopyRequestApi = (examId: string, payload: { subjectId: string; scriptEvaluationId?: string; reason?: string }) =>
  apiRequest<PhotocopyRequestApi>(`/examinations/${examId}/photocopy-requests`, { method: 'POST', body: JSON.stringify(payload) });

export const transitionPhotocopyRequestApi = (examId: string, requestId: string, payload: {
  toStatus: PhotocopyRequestStatusApi; remarks?: string; deliveryNote?: string; feeReference?: string;
}) => apiRequest<PhotocopyRequestApi>(`/examinations/${examId}/photocopy-requests/${requestId}/transition`, {
  method: 'POST', body: JSON.stringify(payload),
});

export const uploadPhotocopyScanApi = (examId: string, requestId: string, payload: {
  fileName: string; contentBase64: string; mimeType?: string; feeReference?: string;
}) => apiRequest<PhotocopyRequestApi>(`/examinations/${examId}/photocopy-requests/${requestId}/upload-scan`, {
  method: 'POST', body: JSON.stringify(payload),
});

export const getPhotocopyScanAccessUrlApi = (examId: string, requestId: string, disposition: 'view' | 'download' = 'view') =>
  apiRequest<{ url: string; expiresInSeconds: number; fileName: string }>(
    `/examinations/${examId}/photocopy-requests/${requestId}/scan-access-url?disposition=${disposition}`,
  );

// ---- P5-04 Grace Marks ----

export type GraceMarkRequestStatusApi = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'APPLIED' | 'REVERSED';

export interface GraceMarkRequestApi {
  id: string;
  requestReference: string;
  examId: string;
  subjectId: string;
  studentId: string;
  marksRecordId?: string | null;
  status: GraceMarkRequestStatusApi;
  regulationReference?: string | null;
  passingMarksSnapshot: number;
  originalMarks: number;
  requiredGraceMarks: number;
  requestedGraceMarks: number;
  adjustedMarks?: number | null;
  resultingGrade?: string | null;
  resultingPassed?: boolean | null;
  reason?: string | null;
  reviewRemarks?: string | null;
  reviewedByName?: string | null;
  appliedByName?: string | null;
  reversedByName?: string | null;
  reversalReason?: string | null;
  createdAt: string;
  subject?: { id: string; code: string; name: string } | null;
  student?: { id: string; rollNumber: string; name: string } | null;
  history?: Array<{ id: string; action: string; fromStatus?: string | null; toStatus?: string | null; actorName: string; notes?: string | null; createdAt: string }>;
}

export interface GraceEligibilityApi {
  examId: string;
  studentId: string;
  subjectId: string;
  eligible: boolean;
  reason: string | null;
  passingMarks: number | null;
  originalMarks: number | null;
  maxMarks: number | null;
  requiredGraceMarks: number | null;
  marksStatus: string | null;
}

export const getGraceEligibilityApi = (examId: string, studentId: string, subjectId: string) =>
  apiRequest<GraceEligibilityApi>(`/examinations/${examId}/grace-marks/eligibility?studentId=${encodeURIComponent(studentId)}&subjectId=${encodeURIComponent(subjectId)}`);

export const listGraceMarkRequestsApi = (examId: string, params?: { status?: string; subjectId?: string; search?: string }) => {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.subjectId) qs.set('subjectId', params.subjectId);
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<GraceMarkRequestApi[]>(`/examinations/${examId}/grace-marks${suffix}`);
};

export const getGraceMarkRequestApi = (examId: string, requestId: string) =>
  apiRequest<GraceMarkRequestApi>(`/examinations/${examId}/grace-marks/${requestId}`);

export const createGraceMarkRequestApi = (examId: string, payload: {
  studentId: string; subjectId: string; requestedGraceMarks?: number; regulationReference?: string; reason?: string;
}) => apiRequest<GraceMarkRequestApi>(`/examinations/${examId}/grace-marks`, { method: 'POST', body: JSON.stringify(payload) });

export const transitionGraceMarkRequestApi = (examId: string, requestId: string, payload: {
  toStatus: GraceMarkRequestStatusApi; remarks?: string;
}) => apiRequest<GraceMarkRequestApi>(`/examinations/${examId}/grace-marks/${requestId}/transition`, {
  method: 'POST', body: JSON.stringify(payload),
});

// ---- P5-05 Examiner Remuneration ----

export type RemunerationDutyTypeApi = 'INVIGILATION' | 'EVALUATION' | 'PRACTICAL_EXAMINER';
export type RemunerationClaimStatusApi = 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'REVERSED';
export type RemunerationBasisApi = 'RATE_CONFIGURED' | 'MANUAL';

export interface RemunerationClaimApi {
  id: string;
  claimReference: string;
  examId: string;
  facultyId: string;
  subjectId?: string | null;
  dutyType: RemunerationDutyTypeApi;
  dutyId: string;
  dutyRole: string;
  dutyDate?: string | null;
  status: RemunerationClaimStatusApi;
  quantity: number;
  unitPaiseSnapshot?: number | null;
  amountPaise: number;
  calculationBasis: RemunerationBasisApi;
  rateReference?: string | null;
  claimNotes?: string | null;
  reviewRemarks?: string | null;
  reviewedByName?: string | null;
  reversedByName?: string | null;
  reversalReason?: string | null;
  createdAt: string;
  subject?: { id: string; code: string; name: string } | null;
  faculty?: { id: string; facultyCode: string; name: string } | null;
  history?: Array<{ id: string; action: string; fromStatus?: string | null; toStatus?: string | null; actorName: string; notes?: string | null; createdAt: string }>;
}

export interface RemunerationEligibilityApi {
  examId: string;
  facultyId: string;
  dutyType: RemunerationDutyTypeApi;
  dutyId: string;
  eligible: boolean;
  reason: string | null;
  subjectId: string | null;
  dutyRole: string | null;
  dutyDate: string | null;
  quantity: number | null;
  sourceStatus: string | null;
  configuredRatePaise: number | null;
  suggestedAmountPaise: number | null;
}

export interface RemunerationSummaryApi {
  examId: string;
  totalClaims: number;
  approvedTotalPaise: number;
  byStatus: Record<string, { count: number; amountPaise: number }>;
  byDutyType: Record<string, { count: number; amountPaise: number }>;
}

export const getRemunerationEligibilityApi = (examId: string, dutyType: RemunerationDutyTypeApi, dutyId: string, facultyId?: string) => {
  const qs = new URLSearchParams({ dutyType, dutyId });
  if (facultyId) qs.set('facultyId', facultyId);
  return apiRequest<RemunerationEligibilityApi>(`/examinations/${examId}/remuneration/eligibility?${qs.toString()}`);
};

export const listRemunerationClaimsApi = (examId: string, params?: { status?: string; dutyType?: string; facultyId?: string; search?: string }) => {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.dutyType) qs.set('dutyType', params.dutyType);
  if (params?.facultyId) qs.set('facultyId', params.facultyId);
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<RemunerationClaimApi[]>(`/examinations/${examId}/remuneration-claims${suffix}`);
};

export const getRemunerationClaimApi = (examId: string, claimId: string) =>
  apiRequest<RemunerationClaimApi>(`/examinations/${examId}/remuneration-claims/${claimId}`);

export const createRemunerationClaimApi = (examId: string, payload: {
  facultyId?: string; dutyType: RemunerationDutyTypeApi; dutyId: string;
  amountPaise?: number; rateReference?: string; notes?: string;
}) => apiRequest<RemunerationClaimApi>(`/examinations/${examId}/remuneration-claims`, { method: 'POST', body: JSON.stringify(payload) });

export const transitionRemunerationClaimApi = (examId: string, claimId: string, payload: {
  toStatus: RemunerationClaimStatusApi; remarks?: string;
}) => apiRequest<RemunerationClaimApi>(`/examinations/${examId}/remuneration-claims/${claimId}/transition`, {
  method: 'POST', body: JSON.stringify(payload),
});

export const getRemunerationSummaryApi = (examId: string, facultyId?: string) => {
  const suffix = facultyId ? `?facultyId=${encodeURIComponent(facultyId)}` : '';
  return apiRequest<RemunerationSummaryApi>(`/examinations/${examId}/remuneration-summary${suffix}`);
};

export const approveExamTimetableSlotsApi = (examId: string) =>
  apiRequest<{ approved: number }>(`/examinations/${examId}/timetable/approve`, { method: 'POST', body: JSON.stringify({}) });

export const generateExamSeatingApi = (examId: string, payload: { slotId?: string; policy?: string }) =>
  apiRequest(`/examinations/${examId}/seating/generate`, { method: 'POST', body: JSON.stringify(payload) });

export const listExamSeatingApi = (examId: string) =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      slotId: string;
      roomId: string;
      studentId: string;
      seatNumber: string;
      rowLabel?: string | null;
      colNumber?: number | null;
      benchNumber?: string | null;
      approved: boolean;
      student?: { id: string; rollNumber: string; name: string };
      room?: {
        id: string;
        roomNumber: string;
        building: string;
        floor?: string | null;
        blockCode?: string | null;
        benchCount?: number | null;
        seatsPerBench?: number | null;
        columnsCount: number;
        capacity: number;
      };
      slot?: { id: string; date: string; shift: string; subject?: { id: string; code: string; name: string } };
    }>
  >(`/examinations/${examId}/seating`);

export type SeatingInfrastructureRow = {
  sheet: string;
  row: number;
  block: string;
  floor: string;
  roomNumber: string;
  benches: number;
  seatsPerBench: number;
  plannedCapacity?: number | null;
};

export const importSeatingInfrastructureApi = (examId: string, rows: SeatingInfrastructureRow[]) =>
  apiRequest<{ imported: number; rooms: number; errors: Array<{ sheet: string; row: number; message: string }> }>(
    `/examinations/${examId}/seating/infrastructure/import`,
    { method: 'POST', body: JSON.stringify({ rows }) },
  );

export const reassignExamSeatApi = (examId: string, allocationId: string, payload: { roomId: string; seatNumber: string }) =>
  apiRequest(`/examinations/${examId}/seating/allocations/${allocationId}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const approveExamSeatingApi = (examId: string) =>
  apiRequest(`/examinations/${examId}/seating/approve`, { method: 'POST', body: JSON.stringify({}) });

export const generateOneClickScheduleApi = (examId: string, policy: string) =>
  apiRequest(`/examinations/${examId}/schedule/generate`, { method: 'POST', body: JSON.stringify({ policy }) });

export const listExamDayAttendanceApi = (examId: string) =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      slotId: string;
      roomId: string;
      studentId: string;
      seatNumber: string;
      status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE';
      incidentNote?: string | null;
      recordedBy: string;
      recordedAt: string;
      student?: { rollNumber: string; name: string };
      room?: { roomNumber: string };
    }>
  >(`/examinations/${examId}/exam-day-attendance`);

export const recordExamDayAttendanceApi = (
  examId: string,
  payload: { slotId: string; roomId: string; studentId: string; seatNumber: string; status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'; incidentNote?: string },
) => apiRequest(`/examinations/${examId}/exam-day-attendance`, { method: 'POST', body: JSON.stringify(payload) });

export const listExamHallTicketsApi = (examId: string) =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      studentId: string;
      ticketNumber: string;
      version?: number;
      status: string;
      verifiedBy?: string | null;
      revokeReason?: string | null;
      generatedAt: string;
      student?: { id: string; rollNumber: string; name: string };
    }>
  >(`/examinations/${examId}/hall-tickets`);

export const generateHallTicketsLegacyApi = (
  examId: string,
  payload?: { branchId?: string; semesterId?: string; batchId?: string; studentId?: string; registerIfMissing?: boolean },
) =>
  apiRequest<{
    generated?: number;
    blocked?: number;
    skippedExisting?: number;
    blockedReasons?: Array<{ studentId: string; summary: string; reasonCodes: string[] }>;
    ticketNumber?: string | null;
  }>(`/examinations/${examId}/hall-tickets/generate`, {
    method: 'POST',
    body: JSON.stringify(payload ?? {}),
  });

export const verifyHallTicketApi = (examId: string, ticketId: string) =>
  apiRequest(`/examinations/${examId}/hall-tickets/${ticketId}/verify`, { method: 'POST', body: JSON.stringify({}) });

export const revokeHallTicketApi = (examId: string, ticketId: string, reason: string) =>
  apiRequest(`/examinations/${examId}/hall-tickets/${ticketId}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) });

export const listExamMarksApi = (examId: string) =>
  apiRequest<
    Array<{
      id: string;
      examId: string;
      studentId: string;
      subjectId: string;
      internalMarks?: number | null;
      externalMarks?: number | null;
      marksObtained: number;
      maxMarks: number;
      grade: string;
      resultCase: string;
      status: string;
      originalMarks?: number | null;
      correctionReason?: string | null;
      memoVersion?: number;
      student: { id: string; rollNumber: string; name: string };
      subject: { id: string; code: string; name: string };
    }>
  >(`/examinations/${examId}/results`);

export const upsertExamMarkApi = (
  examId: string,
  payload: { studentId: string; subjectId: string; marksObtained?: number; externalMarks?: number; maxMarks?: number; resultCase?: string; remarks?: string },
) => apiRequest(`/examinations/${examId}/marks`, { method: 'POST', body: JSON.stringify(payload) });

export const bulkImportExamMarksApi = (examId: string, rows: Array<{ rollNumber: string; subjectCode: string; marksObtained: number }>) =>
  apiRequest<{ batchId: string; imported: number; errors: Array<{ reason: string }> }>(`/examinations/${examId}/marks/import`, {
    method: 'POST',
    body: JSON.stringify({ rows }),
  });

export const submitExamMarksBatchApi = (examId: string) =>
  apiRequest(`/examinations/${examId}/results/submit`, { method: 'POST', body: JSON.stringify({}) });

export const reviewExamMarksBatchApi = (examId: string) =>
  apiRequest(`/examinations/${examId}/results/review`, { method: 'POST', body: JSON.stringify({}) });

export const correctPublishedMarkApi = (
  examId: string,
  payload: { studentId: string; subjectId: string; correctedMarks: number; reason: string },
) => apiRequest(`/examinations/${examId}/results/correct-published`, { method: 'POST', body: JSON.stringify(payload) });

export const createIaComponentApi = (payload: {
  subjectId: string;
  semesterId: string;
  academicYearId: string;
  name: string;
  componentType: string;
  maxMarks: number;
  weightagePct?: number;
}) => apiRequest('/internal-assessment/components', { method: 'POST', body: JSON.stringify(payload) });

export const importIaAssignmentMarkApi = (payload: {
  componentId: string;
  studentId: string;
  subjectId: string;
  semesterId: string;
  marksAwarded: number;
  maxMarks: number;
  remarks?: string;
}) => apiRequest('/internal-assessment/entries/import-assignment-marks', { method: 'POST', body: JSON.stringify(payload) });

export const getSubjectIaResultsApi = (subjectId: string, semesterId?: string) =>
  apiRequest<
    Array<{
      id: string;
      studentId: string;
      subjectId: string;
      semesterId: string;
      totalMarks: number;
      maxMarks: number;
      breakdown: Array<{ componentId?: string; name: string; componentType?: string; marksAwarded: number; maxMarks: number }>;
      calculatedAt: string;
      student?: { id: string; rollNumber: string; name: string };
      subject?: { id: string; code: string; name: string };
    }>
  >(`/internal-assessment/subjects/${subjectId}/results${semesterId ? `?semesterId=${encodeURIComponent(semesterId)}` : ''}`);

// ---- Admin Completeness Helpers (Users, Master Config, Docs, Deliveries, Queries, Reports) ----

export const createAdminUserApi = (payload: {
  email: string;
  password: string;
  name: string;
  role: string;
  permissions?: string[];
  rollNumber?: string;
  departmentId?: string;
  courseId?: string;
  branchId?: string;
  academicYearId?: string;
  semesterId?: string;
  batchId?: string;
}) =>
  apiRequest<{ id: string; email: string; name: string; role: string; active: boolean; permissions: string[] }>('/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export interface AcademicYearPayload {
  label?: string;
  isCurrent?: boolean;
  startDate?: string;
  endDate?: string;
  applicableDepartmentIds?: string[];
  applicableCourseIds?: string[];
  applicableRegulations?: string[];
  semesterMapping?: Record<string, unknown>;
  calendarTemplate?: Record<string, unknown>;
}

export const createAcademicYearApi = (payload: AcademicYearPayload & { label: string }) =>
  apiRequest('/academic-years', { method: 'POST', body: JSON.stringify(payload) });

export const updateAcademicYearApi = (id: string, payload: AcademicYearPayload) =>
  apiRequest(`/academic-years/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteAcademicYearApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/academic-years/${id}`, { method: 'DELETE' });

export const createCourseApi = (payload: { code: string; name: string; departmentId: string }) =>
  apiRequest('/courses', { method: 'POST', body: JSON.stringify(payload) });

export const updateCourseApi = (id: string, payload: { code?: string; name?: string; departmentId?: string }) =>
  apiRequest(`/courses/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteCourseApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/courses/${id}`, { method: 'DELETE' });

export const createBranchApi = (payload: { code: string; name: string; courseId: string; departmentId: string }) =>
  apiRequest('/branches', { method: 'POST', body: JSON.stringify(payload) });

export const updateBranchApi = (
  id: string,
  payload: { code?: string; name?: string; courseId?: string; departmentId?: string }
) => apiRequest(`/branches/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteBranchApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/branches/${id}`, { method: 'DELETE' });

export const createSemesterApi = (payload: { number: number; label: string }) =>
  apiRequest('/semesters', { method: 'POST', body: JSON.stringify(payload) });

export const updateSemesterApi = (id: string, payload: { label: string }) =>
  apiRequest(`/semesters/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteSemesterApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/semesters/${id}`, { method: 'DELETE' });

export const createBatchApi = (payload: {
  name?: string;
  names?: string[];
  branchId: string;
  semesterId: string;
  academicYearId: string;
}) => apiRequest('/batches', { method: 'POST', body: JSON.stringify(payload) });

export const updateBatchApi = (
  id: string,
  payload: { name?: string; branchId?: string; semesterId?: string; academicYearId?: string }
) => apiRequest(`/batches/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteBatchApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/batches/${id}`, { method: 'DELETE' });

export const listRegulationsApi = () =>
  apiRequest<Array<{ code: string; label: string; source: string }>>('/regulations');

export const deleteRegulationApi = (code: string) =>
  apiRequest<{ deleted: boolean; code: string }>(`/regulations/${encodeURIComponent(code)}`, { method: 'DELETE' });

export const createTimetablePeriodApi = (payload: {
  periodNumber: number;
  name: string;
  startTime: string;
  endTime: string;
  periodType: 'CLASS' | 'BREAK';
}) => apiRequest('/timetables/periods', { method: 'POST', body: JSON.stringify(payload) });

export const updateClassTimetableEntryApi = (
  entryId: string,
  payload: { subjectId?: string; facultyId?: string; roomLabel?: string; dayOfWeek?: string; periodNumbers?: number[]; startTime?: string; endTime?: string; classType?: string },
) => apiRequest(`/timetables/entries/${entryId}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const listExamCentresApi = () =>
  apiRequest<Array<{ id: string; code: string; name: string; address: string; rooms?: Array<{ id: string }> }>>('/exam-centres');

export const createExamCentreApi = (payload: { code: string; name: string; address: string }) =>
  apiRequest('/exam-centres', { method: 'POST', body: JSON.stringify(payload) });

export const updateExamCentreApi = (id: string, payload: { code?: string; name?: string; address?: string }) =>
  apiRequest(`/exam-centres/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const deleteExamCentreApi = (id: string) =>
  apiRequest<{ deleted: boolean; id: string }>(`/exam-centres/${id}`, { method: 'DELETE' });

export const listDocumentRequestsAdminApi = () =>
  apiRequest<
    Array<{
      id: string;
      title: string;
      description: string;
      category: string;
      deadline: string;
      allowedFormats: string;
      maxSizeMb: number;
      subjectId?: string | null;
      targetBatchId?: string | null;
      createdBy: string;
      createdAt: string;
    }>
  >('/document-requests');

export const listStudentDocumentsAdminApi = () =>
  apiRequest<
    Array<{
      id: string;
      requestId: string;
      documentRequestId?: string;
      studentId: string;
      fileName: string;
      fileSizeKb?: number;
      fileType?: string;
      status: string;
      submittedAt: string;
      remarks?: string | null;
      signedUrl?: string | null;
      student?: { id: string; rollNumber: string; name: string };
      request?: { id: string; title: string; category: string };
      documentRequest?: { id: string; title: string; category: string };
    }>
  >('/student-documents');

export type NotificationDeliveryRowApi = {
  id: string;
  notificationId: string;
  channel: 'IN_APP' | 'EMAIL' | 'SMS' | 'PUSH';
  status: string;
  recipient?: string | null;
  error?: string | null;
  sentAt?: string | null;
  createdAt?: string | null;
  targetRole?: string | null;
  recipientAddress?: string | null;
  failureReason?: string | null;
  attemptedAt?: string;
};

export const listNotificationDeliveriesApi = (notificationId: string) =>
  apiRequest<{
    notificationId: string;
    deliveries: NotificationDeliveryRowApi[];
  }>(`/notifications/${notificationId}/deliveries`);

export const listBatchNotificationDeliveriesApi = (notificationIds: string[]) => {
  const clean = notificationIds.filter(Boolean).slice(0, 20);
  if (clean.length === 0) return Promise.resolve([] as NotificationDeliveryRowApi[]);
  return apiRequest<NotificationDeliveryRowApi[]>(
    `/notifications/deliveries/batch?ids=${encodeURIComponent(clean.join(','))}`,
  );
};

export const deleteRollConfigApi = (id: string) =>
  apiRequest<{ deleted: boolean }>(`/students/roll-config/${id}`, { method: 'DELETE' });

export const deleteDocumentRequestAdminApi = (id: string) =>
  apiRequest<{ deleted: boolean }>(`/document-requests/${id}`, { method: 'DELETE' });

export const listAdminQueriesApi = (status?: string) =>
  apiRequest<
    Array<{
      id: string;
      title: string;
      category: string;
      priority: string;
      status: string;
      escalatedNote?: string | null;
      lastUpdatedAt: string;
      student?: { id: string; rollNumber: string; name: string };
      subject?: { id: string; code: string; name: string } | null;
      replies?: Array<{ id: string; senderName: string; senderRole: string; message: string; createdAt: string }>;
    }>
  >(`/queries${status ? `?status=${encodeURIComponent(status)}` : ''}`);

export const updateAdminQueryStatusApi = (id: string, status: string, escalatedNote?: string) =>
  apiRequest(`/queries/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, escalatedNote }) });

export const replyAdminQueryApi = (id: string, message: string) =>
  apiRequest(`/queries/${id}/reply`, { method: 'POST', body: JSON.stringify({ message }) });

export async function downloadAdminReportCsvApi(reportPath: string, fileName: string): Promise<void> {
  const token = getStoredApiToken();
  const sep = reportPath.includes('?') ? '&' : '?';
  const res = await fetch(`${API_BASE_URL}${reportPath}${sep}format=csv`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(`Report download failed (${res.status})`);
  }
  const csvText = await res.text();
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

// ---- Examiner Workflow Enhancement (Workspace, Packets, Practical Marks) ----

export interface ExaminerWorkspaceApi {
  mode: 'EXAMINER' | 'ALL_EXAMINERS';
  generatedAt: string;
  faculty?: {
    id: string; name: string; facultyCode: string; designation?: string;
    isExternalExaminer?: boolean; externalInstitution?: string | null; status?: string;
  } | null;
  examiners?: Array<{
    faculty: { id: string; name: string; facultyCode: string; designation?: string; isExternalExaminer?: boolean; externalInstitution?: string | null };
    facultyId: string; pendingScripts: number; overdueBatches: number;
    upcomingDuties: number; practicalSessions: number; questionPapers: number;
    remunerationClaimsByStatus: Record<string, number>;
  }>;
  totals?: { examinersWithAssignments: number; pendingScripts: number; overdueBatches: number; upcomingDuties: number };
  kpis?: Record<string, number>;
  assignedExaminations?: Array<{ id: string; name: string; examinationCode?: string | null; status?: string; roles: string[] }>;
  assignedSubjects?: Array<{ id: string; code: string; name: string; roles: string[] }>;
  pendingTasks?: Array<{ kind: string; title: string; detail: string; deadline?: string | null; examId?: string | null; refId?: string | null; overdue?: boolean }>;
  upcomingSchedule?: Array<{ kind: string; date: string; shift: string; title: string; examId?: string | null; refId?: string | null }>;
  deadlines?: Array<{ kind: string; label: string; date: string; refId?: string | null }>;
  workload?: Record<string, unknown>;
  evaluationBatches?: Array<Record<string, unknown>>;
  invigilationDuties?: Array<Record<string, unknown>>;
  practicalSessions?: Array<Record<string, unknown>>;
  questionPapers?: Array<Record<string, unknown>>;
  examAuthorizations?: Array<Record<string, unknown>>;
  revaluations?: Array<Record<string, unknown>>;
  labReviewQueue?: Array<Record<string, unknown>>;
  remunerationClaims?: Array<Record<string, unknown>>;
  expertise?: Array<Record<string, unknown>>;
  availability?: Array<Record<string, unknown>>;
  notifications?: Array<{ id: string; title: string; message: string; type?: string; targetExamId?: string | null; createdAt: string }>;
}

export const getExaminerWorkspaceApi = (facultyId?: string) =>
  apiRequest<ExaminerWorkspaceApi>(`/faculty/examiner-workspace${facultyId ? `?facultyId=${encodeURIComponent(facultyId)}` : ''}`);

export interface ExaminerReportsApi {
  exam: { id: string; name: string; examinationCode?: string | null; status?: string };
  generatedAt: string;
  note: string;
  examinerWorkload: Record<string, unknown>;
  subjectWiseAllocation: Array<Record<string, unknown>>;
  pendingMarksSubmissions: Array<{ facultyId: string | null; draft: number; submitted: number }>;
  scriptPackets: { byStatus: Record<string, number>; totalScriptsInPackets: number; packets: Array<Record<string, unknown>> };
  remunerationClaims: { byStatus: Record<string, { count: number; amountPaise: number }>; claims: Array<Record<string, unknown>> };
}

export const getExaminerReportsApi = (examId: string) =>
  apiRequest<ExaminerReportsApi>(`/examinations/${examId}/examiner-reports`);

export interface ScriptPacketApi {
  id: string;
  examId: string;
  batchId: string;
  packetReference: string;
  scriptCount: number;
  status: string;
  notes?: string | null;
  flagReason?: string | null;
  dispatchedByName?: string | null;
  dispatchedAt?: string | null;
  receivedByName?: string | null;
  receivedAt?: string | null;
  returnedByName?: string | null;
  returnedAt?: string | null;
  batch?: { id: string; facultyId: string; subjectId: string; subject?: { id: string; code: string; name: string } | null; faculty?: { id: string; name: string; facultyCode: string } | null } | null;
  history?: Array<{ id: string; action: string; fromStatus?: string | null; toStatus?: string | null; actorName: string; notes?: string | null; createdAt: string }>;
}

export const listScriptPacketsApi = (batchId: string) =>
  apiRequest<ScriptPacketApi[]>(`/evaluation/batches/${batchId}/packets`);

export const createScriptPacketApi = (batchId: string, payload: { packetReference: string; scriptCount: number; notes?: string }) =>
  apiRequest<ScriptPacketApi>(`/evaluation/batches/${batchId}/packets`, { method: 'POST', body: JSON.stringify(payload) });

export const transitionScriptPacketApi = (packetId: string, payload: { toStatus: string; notes?: string; flagReason?: string }) =>
  apiRequest<ScriptPacketApi>(`/evaluation/packets/${packetId}/transition`, { method: 'POST', body: JSON.stringify(payload) });

export const reassignEvaluationBatchApi = (batchId: string, payload: { facultyId: string; reason?: string }) =>
  apiRequest<Record<string, unknown>>(`/evaluation/batches/${batchId}/reassign`, { method: 'POST', body: JSON.stringify(payload) });

export const assignQuestionSetterApi = (examId: string, paperId: string, facultyId: string) =>
  apiRequest<QuestionPaperApi>(`/examinations/${examId}/question-papers/${paperId}/assign-setter`, {
    method: 'POST', body: JSON.stringify({ facultyId }),
  });

export const assignPracticalExaminersApi = (examId: string, sessionId: string, payload: { examinerFacultyId?: string; externalExaminerFacultyId?: string }) =>
  apiRequest<PracticalSessionApi>(`/examinations/${examId}/practical-sessions/${sessionId}/examiner`, {
    method: 'PATCH', body: JSON.stringify(payload),
  });

export interface PracticalEvaluationRecordApi {
  id: string;
  examId: string;
  subjectId: string;
  studentId: string;
  practicalSessionId?: string | null;
  examinerFacultyId?: string | null;
  attendanceStatus: string;
  practicalMaxMarks?: number | null;
  practicalMarks?: number | null;
  vivaMaxMarks?: number | null;
  vivaMarks?: number | null;
  remarks?: string | null;
  status: string;
  returnRemarks?: string | null;
  student?: { id: string; rollNumber: string; name: string } | null;
  examinerFaculty?: { id: string; name: string; facultyCode: string; isExternalExaminer?: boolean } | null;
  subject?: { id: string; code: string; name: string } | null;
}

export interface PracticalEvaluationsApi {
  session: Record<string, unknown>;
  roster: Array<{ id: string; rollNumber: string; name: string }>;
  records: PracticalEvaluationRecordApi[];
  summaryByStatus: Record<string, number>;
}

export const listPracticalEvaluationsApi = (examId: string, sessionId: string) =>
  apiRequest<PracticalEvaluationsApi>(`/examinations/${examId}/practical-sessions/${sessionId}/evaluations`);

export const upsertPracticalEvaluationApi = (examId: string, sessionId: string, studentId: string, payload: {
  attendanceStatus?: string; practicalMaxMarks?: number; practicalMarks?: number; vivaMaxMarks?: number; vivaMarks?: number; remarks?: string;
}) => apiRequest<PracticalEvaluationRecordApi>(
  `/examinations/${examId}/practical-sessions/${sessionId}/evaluations/${studentId}`,
  { method: 'PUT', body: JSON.stringify(payload) },
);

export const submitPracticalEvaluationApi = (examId: string, sessionId: string, studentId: string) =>
  apiRequest<PracticalEvaluationRecordApi>(
    `/examinations/${examId}/practical-sessions/${sessionId}/evaluations/${studentId}/submit`,
    { method: 'POST', body: JSON.stringify({}) },
  );

export const verifyPracticalEvaluationApi = (examId: string, sessionId: string, studentId: string, payload: { toStatus: 'VERIFIED' | 'RETURNED'; remarks?: string }) =>
  apiRequest<PracticalEvaluationRecordApi>(
    `/examinations/${examId}/practical-sessions/${sessionId}/evaluations/${studentId}/verify`,
    { method: 'POST', body: JSON.stringify(payload) },
  );

export const getMyExpertiseApi = (facultyId?: string) =>
  apiRequest<Array<Record<string, unknown>>>(`/faculty/me/expertise${facultyId ? `?facultyId=${encodeURIComponent(facultyId)}` : ''}`);

export const upsertExpertiseApi = (examId: string, payload: { facultyId: string; subjectId: string; level?: string; areas?: string[]; isPreferred?: boolean }) =>
  apiRequest<Record<string, unknown>>(`/examinations/${examId}/faculty-expertise`, { method: 'POST', body: JSON.stringify(payload) });

export const upsertMyAvailabilityApi = (payload: { examId: string; date: string; shift: string; available?: boolean; notes?: string }) =>
  apiRequest<Record<string, unknown>>(`/faculty/me/availability`, { method: 'POST', body: JSON.stringify(payload) });

export const listExaminerAvailabilityApi = (examId: string, facultyId?: string) =>
  apiRequest<Array<Record<string, unknown>>>(`/examinations/${examId}/examiner-availability${facultyId ? `?facultyId=${encodeURIComponent(facultyId)}` : ''}`);

export const importTimetableEntriesApi = (
  versionId: string,
  payload: {
    rows: Array<{
      dayOfWeek: string;
      periodNumber: number;
      subjectCode: string;
      facultyEmail: string;
      roomLabel: string;
      classType?: string;
    }>;
    confirm?: boolean;
  },
) =>
  apiRequest<{
    validCount: number;
    errorCount: number;
    errors: Array<{ row: number; field: string; message: string }>;
    imported: boolean;
    validation?: unknown;
  }>(`/timetables/versions/${versionId}/import-entries`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const duplicateTimetableVersionApi = (
  versionId: string,
  targetBatchId?: string,
) =>
  apiRequest<{ id: string; versionNumber: number; status: string }>(
    `/timetables/versions/${versionId}/duplicate`,
    { method: 'POST', body: JSON.stringify({ targetBatchId }) },
  );
