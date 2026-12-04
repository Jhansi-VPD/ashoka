export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://localhost:4000/api/v1';

const JWT_KEY = 'ashoka_jwt_access_v1';
const BACKEND_USER_KEY = 'ashoka_backend_user_v1';

export interface BackendAuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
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

export function getStoredJwt(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return sessionStorage.getItem(JWT_KEY);
  } catch {
    return null;
  }
}

export function setStoredSession(accessToken: string, user: BackendAuthUser) {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(JWT_KEY, accessToken);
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
    sessionStorage.removeItem(JWT_KEY);
    sessionStorage.removeItem(BACKEND_USER_KEY);
  } catch {
    // Ignore
  }
}

let inflightLogin: Promise<BackendAuthUser | null> | null = null;

export async function loginBackend(email: string, password: string): Promise<BackendAuthUser | null> {
  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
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
    await fetch(`${API_BASE}/auth/logout`, {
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
  options: RequestInit & { emailHint?: string } = {}
): Promise<T> {
  const { emailHint, ...fetchOpts } = options;
  await ensureBackendSession(emailHint);
  const token = getStoredJwt();

  const headers = new Headers(fetchOpts.headers);
  if (!headers.has('Content-Type') && fetchOpts.body && !(fetchOpts.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
    ...fetchOpts,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(errBody.message)) msg = errBody.message.join(', ');
      else if (errBody.message) msg = errBody.message;
    } catch {
      // Ignore parse failure
    }
    throw new Error(msg);
  }

  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function downloadBackendFile(path: string, filename: string, emailHint?: string) {
  await ensureBackendSession(emailHint);
  const token = getStoredJwt();
  const res = await fetch(`${API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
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
