import { NextResponse, type NextRequest } from 'next/server';

// The backend sets the httpOnly `access_token` cookie on same-origin login,
// while the frontend sets `ashoka_session` for cross-origin deployments (e.g.
// Vercel + separate API host). This is a first gate only: every API call is
// still checked by the backend guards.
const DASHBOARD_COOKIE = 'access_token';
const FRONTEND_SESSION_COOKIE = 'ashoka_session';

export function proxy(request: NextRequest) {
  const hasSession = Boolean(
    request.cookies.get(DASHBOARD_COOKIE)?.value ||
      request.cookies.get(FRONTEND_SESSION_COOKIE)?.value,
  );

  if (!hasSession) {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/examination/:path*', '/accounts/:path*', '/faculty/:path*', '/student/:path*'],
};
