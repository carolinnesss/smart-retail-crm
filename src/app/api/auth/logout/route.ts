import { NextRequest, NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  SESSION_COOKIE_NAME,
  KASIR_SESSION_COOKIE_NAME,
  CUSTOMER_SESSION_COOKIE_NAME,
} from '@/lib/auth/session';
import { createServerClient, type CookieOptions } from '@supabase/ssr';

export async function POST(request: NextRequest) {
  try {
    const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];

    // 1. Supabase Mode Logout
    if (isSupabaseConfigured()) {
      const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          cookies: {
            getAll() {
              return request.cookies.getAll();
            },
            setAll(cookiesToSet) {
              cookiesToSet.forEach(({ name, value, options }) => {
                pendingCookies.push({ name, value, options });
              });
            },
          },
        }
      );
      await supabase.auth.signOut();
    }

    const response = NextResponse.json({
      success: true,
      message: 'Berhasil keluar (logout).',
    });

    pendingCookies.forEach(({ name, value, options }) => {
      response.cookies.set({
        name,
        value,
        ...options,
        path: options?.path ?? '/',
        sameSite: options?.sameSite ?? 'lax',
        secure: options?.secure ?? process.env.NODE_ENV === 'production',
      });
    });

    // 2. Clear Mock & Legacy Session Cookies
    [SESSION_COOKIE_NAME, KASIR_SESSION_COOKIE_NAME, CUSTOMER_SESSION_COOKIE_NAME].forEach(
      (cookieName) => {
        response.cookies.set({
          name: cookieName,
          value: '',
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: 0,
        });
      }
    );

    return response;
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Gagal memproses logout.' },
      { status: 500 }
    );
  }
}
