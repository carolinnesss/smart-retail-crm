import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import {
  SESSION_COOKIE_NAME,
  KASIR_SESSION_COOKIE_NAME,
  CUSTOMER_SESSION_COOKIE_NAME,
} from './src/lib/auth/session';
import { buildLoginRedirectUrl, sanitizeNextPath } from './src/lib/auth/redirect';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Skip static assets, Next internal files, and diagnostic test-runner
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/static') ||
    pathname === '/favicon.ico' ||
    pathname === '/api/test-runner'
  ) {
    return NextResponse.next();
  }

  // 2. Redirect legacy /kasir or /kasir/* to /login or /persetujuan
  if (pathname.startsWith('/kasir/persetujuan')) {
    return NextResponse.redirect(new URL('/persetujuan', request.url));
  }
  if (pathname === '/kasir' || pathname.startsWith('/kasir/')) {
    const loginUrl = new URL('/login', request.url);
    const safeNext = sanitizeNextPath(request.nextUrl.searchParams.get('next'));
    if (safeNext) {
      loginUrl.searchParams.set('next', safeNext);
    }
    return NextResponse.redirect(loginUrl);
  }

  // 3. Define public auth endpoints
  const isPublicAuthRoute =
    pathname === '/login' ||
    pathname === '/pelanggan/login' ||
    pathname === '/pelanggan/register' ||
    pathname === '/api/auth/login' ||
    pathname === '/api/auth/logout' ||
    pathname === '/api/auth/me' ||
    pathname === '/api/pelanggan/login' ||
    pathname === '/api/pelanggan/logout' ||
    pathname === '/api/pelanggan/register';

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const isSupabase = Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      supabaseUrl.trim().length > 0 &&
      supabaseAnonKey.trim().length > 0 &&
      !supabaseUrl.includes('placeholder') &&
      !supabaseAnonKey.includes('placeholder') &&
      supabaseUrl.startsWith('http')
  );

  let isOwnerAuthenticated = false;
  let isOwnerActive = true;

  let isCustomerAuthenticated = false;

  let response = NextResponse.next({
    request,
  });

  // 4. Resolve Owner Session (and refresh Supabase session cookies cleanly via getAll/setAll)
  if (isSupabase) {
    const supabase = createServerClient(supabaseUrl!, supabaseAnonKey!, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });
          response = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set({
              name,
              value,
              ...options,
              path: options?.path ?? '/',
              sameSite: options?.sameSite ?? 'lax',
              secure: options?.secure ?? process.env.NODE_ENV === 'production',
            });
          });
        },
      },
    });

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (!userError && user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, is_active')
        .eq('id', user.id)
        .single();

      if (profile) {
        if (profile.is_active === false) {
          isOwnerAuthenticated = true;
          isOwnerActive = false;
        } else {
          isOwnerAuthenticated = true;
          isOwnerActive = true;
        }
      }
    }
  } else {
    // Zero-Config Mock Auth for Owner
    const staffCookie =
      request.cookies.get(SESSION_COOKIE_NAME) ||
      request.cookies.get(KASIR_SESSION_COOKIE_NAME);

    if (staffCookie?.value) {
      try {
        const decoded = JSON.parse(
          Buffer.from(staffCookie.value, 'base64').toString('utf-8')
        );
        if (decoded?.userId) {
          isOwnerAuthenticated = true;
          if (decoded.isActive === false) {
            isOwnerActive = false;
          }
        }
      } catch {
        isOwnerAuthenticated = false;
      }
    }
  }

  // 5. Resolve Customer Session
  const customerCookie = request.cookies.get(CUSTOMER_SESSION_COOKIE_NAME);
  if (customerCookie?.value) {
    try {
      const decodedCust = JSON.parse(
        Buffer.from(customerCookie.value, 'base64').toString('utf-8')
      );
      if (decodedCust?.accountId && decodedCust.role === 'CUSTOMER') {
        isCustomerAuthenticated = true;
      }
    } catch {
      isCustomerAuthenticated = false;
    }
  }

  // 6. Handle Public Auth Routes Redirection if already authenticated
  if (isPublicAuthRoute) {
    if (pathname === '/login' && isOwnerAuthenticated && isOwnerActive) {
      const safeNext = sanitizeNextPath(request.nextUrl.searchParams.get('next'));
      return NextResponse.redirect(new URL(safeNext || '/dashboard', request.url));
    }
    if (
      (pathname === '/pelanggan/login' || pathname === '/pelanggan/register') &&
      isCustomerAuthenticated
    ) {
      return NextResponse.redirect(new URL('/pelanggan/portal', request.url));
    }
    return response;
  }

  // 7. Route Guard for Customer Portal (/pelanggan/*)
  if (pathname.startsWith('/pelanggan/')) {
    if (!isCustomerAuthenticated) {
      const custLoginUrl = new URL('/pelanggan/login', request.url);
      custLoginUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(custLoginUrl);
    }
    return response;
  }

  // 8. Route Guard for Customer API (/api/pelanggan/*)
  if (pathname.startsWith('/api/pelanggan/')) {
    if (!isCustomerAuthenticated) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Sesi pelanggan tidak valid atau belum login.' },
        { status: 401 }
      );
    }
    return response;
  }

  // 9. Strict Isolation: If user is authenticated as CUSTOMER only, BLOCK from owner pages & owner APIs
  if (isCustomerAuthenticated && !isOwnerAuthenticated) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        {
          success: false,
          error: `Akses ditolak: Peran Pelanggan (CUSTOMER) dilarang mengakses fungsi Owner (${pathname}).`,
        },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL('/pelanggan/portal', request.url));
  }

  // 10. Public Landing Page (/) is accessible to all
  if (pathname === '/') {
    return response;
  }

  // 11. Owner Route Protection (/dashboard, /pos, /crm, /inventory, /radar, /audit, /persetujuan, /api/*)
  if (!isOwnerAuthenticated) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { success: false, error: 'Sesi berakhir, silakan login lagi.' },
        { status: 401 }
      );
    }
    const target = `${pathname}${request.nextUrl.search || ''}`;
    return NextResponse.redirect(new URL(buildLoginRedirectUrl(target), request.url));
  }

  // 12. Inactive Owner Protection
  if (!isOwnerActive) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { success: false, error: 'Akses ditolak: Akun Anda telah dinonaktifkan.' },
        { status: 403 }
      );
    }
    const kickUrl = new URL('/login', request.url);
    kickUrl.searchParams.set('error', 'inactive');
    const kickResponse = NextResponse.redirect(kickUrl);
    kickResponse.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: '',
      maxAge: 0,
      path: '/',
    });
    return kickResponse;
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
