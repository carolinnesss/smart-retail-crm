-- ============================================================================
-- MIGRATION: PESANAN MASUK OWNER (TRANSACTION LINK & PROCESSED TIMESTAMP)
-- Target Path: supabase/migrations/20261202_pesanan_masuk.sql
-- Idempoten: Aman dijalankan berulang kali (IF NOT EXISTS / Non-Destructive)
-- Keamanan: RLS tetap aktif tanpa akses anon & authenticated.
-- ============================================================================

-- 1. Tambah kolom transaction_id (nullable FK -> transactions.id) dan processed_at
ALTER TABLE public.orders
ADD COLUMN IF NOT EXISTS transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_orders_transaction_id ON public.orders(transaction_id);

-- 2. Pertahankan keamanan RLS tanpa akses langsung untuk anon & authenticated
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.orders FROM anon, authenticated;
REVOKE ALL ON public.order_items FROM anon, authenticated;
