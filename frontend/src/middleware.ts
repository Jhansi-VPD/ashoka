import { NextResponse, type NextRequest } from 'next/server';

// The backend sets this httpOnly cookie on a successful login. It is a first
// gate only: every API call is still checked by the backend guards.
const DASHBOARD_COOKIE = 'access_token';

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = Boolean(
    request.cookies.get(DASHBOARD_COOKIE)?.value ||
      request.cookies.get('ashoka_session')?.value,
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
