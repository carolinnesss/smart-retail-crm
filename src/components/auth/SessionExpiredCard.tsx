'use client';

import React from 'react';
import Link from 'next/link';
import { Lock, ArrowRight } from 'lucide-react';
import { buildLoginRedirectUrl, SESSION_EXPIRED_MESSAGE } from '@/lib/auth/redirect';

interface SessionExpiredCardProps {
  currentPath?: string;
  message?: string;
}

export function SessionExpiredCard({
  currentPath,
  message = SESSION_EXPIRED_MESSAGE,
}: SessionExpiredCardProps) {
  const loginHref = buildLoginRedirectUrl(currentPath);

  return (
    <div className="bg-white rounded-2xl border border-rose-200 shadow-sm p-8 text-center max-w-lg mx-auto my-12 space-y-4">
      <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto">
        <Lock className="w-6 h-6" />
      </div>
      <div>
        <h2 className="text-lg font-extrabold text-slate-900">{message}</h2>
        <p className="text-xs text-slate-500 mt-1">
          Mengalihkan ke halaman login Owner secara otomatis...
        </p>
      </div>
      <Link
        href={loginHref}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-sm"
      >
        <span>Login Sekarang</span>
        <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  );
}
