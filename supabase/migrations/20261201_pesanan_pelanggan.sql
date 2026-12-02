-- ============================================================================
-- MIGRATION: PESANAN PELANGGAN (ORDERS & ORDER_ITEMS)
-- Target Path: supabase/migrations/20261201_pesanan_pelanggan.sql
-- Idempoten: Aman dijalankan berulang kali (IF NOT EXISTS / Non-Destructive)
-- Keamanan: RLS aktif tanpa policy untuk anon/authenticated, REVOKE ALL.
--           Semua akses lewat server menggunakan SUPABASE_SERVICE_ROLE_KEY.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TABEL ORDERS (Pesanan dari Portal Pelanggan sebelum dikonfirmasi Owner)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number VARCHAR(60) NOT NULL UNIQUE,
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'BARU',
    payment_method VARCHAR(20) NOT NULL DEFAULT 'TUNAI',
    total NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    catatan TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),

    CONSTRAINT chk_order_status CHECK (status IN ('BARU', 'DIPROSES', 'SELESAI', 'DIBATALKAN')),
    CONSTRAINT chk_order_payment_method CHECK (payment_method IN ('TUNAI', 'KASBON')),
    CONSTRAINT chk_order_total_non_negative CHECK (total >= 0)
);

CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON public.orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_order_number ON public.orders(order_number);

-- Trigger updated_at otomatis untuk orders
CREATE OR REPLACE FUNCTION public.set_orders_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = timezone('utc', now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
    BEFORE UPDATE ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.set_orders_updated_at();

-- ----------------------------------------------------------------------------
-- 2. TABEL ORDER_ITEMS (Rincian Produk pada Pesanan Pelanggan)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    product_name VARCHAR(200) NOT NULL,
    unit VARCHAR(30) NOT NULL DEFAULT 'pcs',
    qty NUMERIC(12, 3) NOT NULL,
    unit_price NUMERIC(15, 2) NOT NULL,
    subtotal NUMERIC(15, 2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),

    CONSTRAINT chk_order_item_qty_positive CHECK (qty > 0),
    CONSTRAINT chk_order_item_unit_price_non_negative CHECK (unit_price >= 0),
    CONSTRAINT chk_order_item_subtotal_non_negative CHECK (subtotal >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON public.order_items(product_id);

-- ----------------------------------------------------------------------------
-- 3. KEAMANAN RLS & PENGUNCIAN AKSES ANON / AUTHENTICATED
-- ----------------------------------------------------------------------------
-- Aktifkan RLS tanpa policy untuk anon dan authenticated
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

-- Hapus policy jika pernah ada untuk memastikan tidak ada akses langsung
DO $$
DECLARE
    pol RECORD;
BEGIN
    FOR pol IN
        SELECT policyname, tablename
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename IN ('orders', 'order_items')
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
    END LOOP;
END $$;

-- Cabut seluruh hak akses dari anon dan authenticated
REVOKE ALL ON public.orders FROM anon, authenticated;
REVOKE ALL ON public.order_items FROM anon, authenticated;
