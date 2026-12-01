import React from 'react';
import Link from 'next/link';
import { Lock, ArrowRight } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-slate-800/90 border border-slate-700 rounded-2xl p-8 text-center shadow-2xl space-y-5">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 font-black text-xl">
          404
        </div>
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            Halaman Tidak Ditemukan
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Halaman yang Anda cari tidak tersedia atau alamat URL salah.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Link
            href="/"
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold transition"
          >
            <span>Ke Beranda</span>
          </Link>
          <Link
            href="/login"
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Login Owner</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
