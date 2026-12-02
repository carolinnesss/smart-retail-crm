'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  ClipboardList,
  RefreshCw,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  User,
  CreditCard,
  Package,
  ChevronRight,
  X,
} from 'lucide-react';
import { ICustomerOrder, OrderStatus } from '@/lib/types';
import { formatIDR, formatDate, formatDecimalQty } from '@/lib/formatters';
import { buildLoginRedirectUrl, SESSION_EXPIRED_MESSAGE } from '@/lib/auth/redirect';
import { SessionExpiredCard } from '@/components/auth/SessionExpiredCard';

type FilterTab = 'ALL' | OrderStatus;

const STATUS_BADGE_MAP: Record<OrderStatus, { label: string; className: string }> = {
  BARU: {
    label: 'BARU',
    className: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  DIPROSES: {
    label: 'DIPROSES',
    className: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  SELESAI: {
    label: 'SELESAI',
    className: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  DIBATALKAN: {
    label: 'DIBATALKAN',
    className: 'bg-rose-100 text-rose-800 border-rose-200',
  },
};

export default function OwnerPesananMasukPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<ICustomerOrder[]>([]);
  const [counts, setCounts] = useState({
    ALL: 0,
    BARU: 0,
    DIPROSES: 0,
    SELESAI: 0,
    DIBATALKAN: 0,
  });
  const [selectedStatus, setSelectedStatus] = useState<FilterTab>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [processingOrderId, setProcessingOrderId] = useState<string | null>(null);

  // Reject modal state
  const [rejectTargetOrder, setRejectTargetOrder] = useState<ICustomerOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);

  const fetchOrders = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/orders');
      if (res.status === 401) {
        setSessionExpired(true);
        setErrorMessage(SESSION_EXPIRED_MESSAGE);
        router.replace(buildLoginRedirectUrl('/pesanan'));
        return;
      }

      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMessage(json.error || 'Gagal memuat daftar pesanan masuk.');
        return;
      }

      const loaded: ICustomerOrder[] = json.data || [];
      setOrders(loaded);
      if (json.counts) {
        setCounts(json.counts);
      }
      setSelectedOrderId((prev) => {
        if (prev && loaded.some((o) => o.id === prev)) return prev;
        return loaded[0]?.id || null;
      });
    } catch {
      setErrorMessage('Gagal menghubungi server untuk memuat pesanan.');
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((ord) => {
      if (selectedStatus !== 'ALL' && ord.status !== selectedStatus) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchNum = ord.order_number.toLowerCase().includes(q);
        const matchName = (ord.customer_name || '').toLowerCase().includes(q);
        const matchPhone = (ord.customer_phone || '').includes(q);
        if (!matchNum && !matchName && !matchPhone) return false;
      }
      return true;
    });
  }, [orders, selectedStatus, searchQuery]);

  const selectedOrder = useMemo(() => {
    return (
      filteredOrders.find((o) => o.id === selectedOrderId) ||
      orders.find((o) => o.id === selectedOrderId) ||
      null
    );
  }, [filteredOrders, orders, selectedOrderId]);

  const handleCompleteOrder = async (order: ICustomerOrder) => {
    if (processingOrderId) return;
    setProcessingOrderId(order.id);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'complete' }),
      });

      if (res.status === 401) {
        setSessionExpired(true);
        setErrorMessage(SESSION_EXPIRED_MESSAGE);
        router.replace(buildLoginRedirectUrl('/pesanan'));
        return;
      }

      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMessage(
          json.error || `Gagal memproses pesanan ${order.order_number}.`
        );
        return;
      }

      setSuccessMessage(
        json.message || `Pesanan ${order.order_number} berhasil diselesaikan.`
      );
      await fetchOrders();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('orders-updated'));
      }
    } catch {
      setErrorMessage('Terjadi kesalahan jaringan saat memproses pesanan.');
    } finally {
      setProcessingOrderId(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTargetOrder || isRejecting) return;

    setIsRejecting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await fetch(`/api/orders/${rejectTargetOrder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reject',
          reason: rejectReason.trim() || undefined,
        }),
      });

      if (res.status === 401) {
        setRejectTargetOrder(null);
        setSessionExpired(true);
        setErrorMessage(SESSION_EXPIRED_MESSAGE);
        router.replace(buildLoginRedirectUrl('/pesanan'));
        return;
      }

      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMessage(
          json.error || `Gagal menolak pesanan ${rejectTargetOrder.order_number}.`
        );
        return;
      }

      setSuccessMessage(
        json.message || `Pesanan ${rejectTargetOrder.order_number} dibatalkan.`
      );
      setRejectTargetOrder(null);
      setRejectReason('');
      await fetchOrders();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('orders-updated'));
      }
    } catch {
      setErrorMessage('Terjadi kesalahan jaringan saat menolak pesanan.');
    } finally {
      setIsRejecting(false);
    }
  };

  if (sessionExpired) {
    return <SessionExpiredCard currentPath="/pesanan" />;
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-md shadow-emerald-600/20">
            <ClipboardList className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-black text-slate-900 tracking-tight">
                Pesanan Masuk Pelanggan
              </h1>
              {counts.BARU > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-xs font-extrabold">
                  {counts.BARU} BARU
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Proses pesanan dari Portal Pelanggan ke transaksi POS (potong stok &amp; cek Kasbon Guard)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={fetchOrders}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Segarkan</span>
        </button>
      </div>

      {/* Feedback Alerts */}
      {errorMessage && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-rose-600 hover:text-rose-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMessage && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-600 hover:text-emerald-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nomor pesanan (PSN-...) atau nama pelanggan..."
              className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'ALL', label: `Semua (${counts.ALL})` },
                { id: 'BARU', label: `BARU (${counts.BARU})` },
                { id: 'DIPROSES', label: `DIPROSES (${counts.DIPROSES})` },
                { id: 'SELESAI', label: `SELESAI (${counts.SELESAI})` },
                { id: 'DIBATALKAN', label: `DIBATALKAN (${counts.DIBATALKAN})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedStatus(tab.id)}
                className={`px-3 py-1.5 rounded-xl font-bold transition-colors ${
                  selectedStatus === tab.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split View: Orders List + Selected Order Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List (6 cols) */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 text-xs font-bold text-slate-700 flex items-center justify-between">
            <span>Daftar Pesanan ({filteredOrders.length})</span>
            <span className="text-[11px] font-normal text-slate-400">
              Ketuk pesanan untuk melihat detail
            </span>
          </div>

          {isLoading ? (
            <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-emerald-600" />
              <span>Memuat pesanan masuk...</span>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400 px-4">
              Tidak ada pesanan yang cocok dengan filter status saat ini.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredOrders.map((ord) => {
                const isSelected = selectedOrder?.id === ord.id;
                const badge = STATUS_BADGE_MAP[ord.status] || STATUS_BADGE_MAP.BARU;

                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setSelectedOrderId(ord.id)}
                    className={`w-full text-left p-4 transition-colors flex items-center justify-between gap-3 ${
                      isSelected
                        ? 'bg-emerald-50/70 border-l-4 border-l-emerald-600'
                        : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-extrabold text-slate-900 text-xs">
                          {ord.order_number}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {ord.payment_method}
                        </span>
                      </div>

                      <div className="text-sm font-bold text-slate-800 truncate">
                        {ord.customer_name || 'Pelanggan'}
                      </div>

                      <div className="text-[11px] text-slate-400 flex items-center gap-2">
                        <Clock className="w-3 h-3" />
                        <span>{formatDate(ord.created_at)}</span>
                        <span>&bull;</span>
                        <span>{ord.items?.length || 0} item</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <div className="text-sm font-black text-emerald-700">
                          {formatIDR(ord.total)}
                        </div>
                      </div>
                      <ChevronRight
                        className={`w-4 h-4 ${
                          isSelected ? 'text-emerald-600' : 'text-slate-300'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail Panel (6 cols) */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          {!selectedOrder ? (
            <div className="py-16 text-center text-slate-400 text-xs space-y-2">
              <ClipboardList className="w-8 h-8 mx-auto text-slate-300" />
              <p>Pilih salah satu pesanan di sebelah kiri untuk melihat rinciannya.</p>
            </div>
          ) : (
            <>
              {/* Order Header */}
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-black font-mono text-slate-900">
                      {selectedOrder.order_number}
                    </h2>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${
                        STATUS_BADGE_MAP[selectedOrder.status].className
                      }`}
                    >
                      {STATUS_BADGE_MAP[selectedOrder.status].label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Dibuat: {formatDate(selectedOrder.created_at)}
                  </p>
                </div>

                <div className="text-right">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">
                    Metode Bayar
                  </span>
                  <span
                    className={`inline-block mt-0.5 px-2.5 py-0.5 rounded-lg text-xs font-extrabold ${
                      selectedOrder.payment_method === 'KASBON'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {selectedOrder.payment_method}
                  </span>
                </div>
              </div>

              {/* Customer Info & Credit Data */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <User className="w-4 h-4 text-indigo-600" />
                    <span>{selectedOrder.customer_name || 'Pelanggan'}</span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                    {selectedOrder.customer_type || 'Eceran'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">
                  WhatsApp: {selectedOrder.customer_phone || '-'}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/70">
                  <div>
                    <span className="text-[10px] text-slate-400 block">Plafon Kasbon</span>
                    <span className="font-bold text-slate-800">
                      {formatIDR(selectedOrder.customer_max_credit_limit ?? 0)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Utang Berjalan</span>
                    <span className="font-bold text-rose-600">
                      {formatIDR(selectedOrder.customer_current_debt ?? 0)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Sisa Plafon</span>
                    <span className="font-bold text-emerald-700">
                      {formatIDR(
                        Math.max(
                          0,
                          (selectedOrder.customer_max_credit_limit ?? 0) -
                            (selectedOrder.customer_current_debt ?? 0)
                        )
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {/* Items List */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-slate-400" />
                  <span>Rincian Barang ({selectedOrder.items?.length || 0} item)</span>
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl px-3">
                  {(selectedOrder.items || []).map((item) => (
                    <div
                      key={item.id}
                      className="py-2.5 flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900">
                          {item.product_name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatDecimalQty(item.qty, item.unit)} x{' '}
                          {formatIDR(item.unit_price)}
                        </div>
                      </div>
                      <div className="font-extrabold text-slate-900 shrink-0">
                        {formatIDR(item.subtotal)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Customer Notes */}
              {selectedOrder.catatan && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200/80 text-xs text-amber-950">
                  <span className="font-bold block mb-0.5">Catatan Pelanggan:</span>
                  <span>{selectedOrder.catatan}</span>
                </div>
              )}

              {/* Total */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-700">Total Pesanan</span>
                <span className="text-xl font-black text-emerald-700">
                  {formatIDR(selectedOrder.total)}
                </span>
              </div>

              {/* Actions */}
              {selectedOrder.status === 'BARU' || selectedOrder.status === 'DIPROSES' ? (
                <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleCompleteOrder(selectedOrder)}
                    disabled={processingOrderId === selectedOrder.id}
                    className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition-colors"
                  >
                    {processingOrderId === selectedOrder.id ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Memproses Transaksi...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Proses &amp; Selesaikan</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRejectTargetOrder(selectedOrder);
                      setRejectReason('');
                    }}
                    disabled={processingOrderId === selectedOrder.id}
                    className="py-3 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Tolak</span>
                  </button>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-slate-400" />
                    <span>
                      {selectedOrder.status === 'SELESAI'
                        ? 'Pesanan telah selesai diproses menjadi transaksi POS.'
                        : 'Pesanan ini telah ditolak / dibatalkan.'}
                    </span>
                  </div>
                  {selectedOrder.processed_at && (
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {formatDate(selectedOrder.processed_at)}
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Reject Order Modal */}
      {rejectTargetOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-extrabold text-slate-900">
                Tolak Pesanan {rejectTargetOrder.order_number}
              </h3>
              <button
                type="button"
                onClick={() => setRejectTargetOrder(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmReject} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Alasan Penolakan (Opsional)
                </label>
                <textarea
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Contoh: Stok beras karung sedang kosong, silakan ganti ke kemasan 5kg..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRejectTargetOrder(null)}
                  disabled={isRejecting}
                  className="flex-1 py-2.5 px-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isRejecting}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold"
                >
                  {isRejecting ? 'Memproses...' : 'Konfirmasi Tolak'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
