-- ============================================================================
-- MIGRATION: LENGKAPI SKEMA (CUSTOMER ACCOUNTS, TRANSAKSI MULTI-TENDER, RPC FIX)
-- Target Path: supabase/migrations/20261127_lengkapi_skema.sql
-- Idempoten: Aman dijalankan berulang kali (Safe & Non-Destructive)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TABEL CUSTOMER ACCOUNTS (Pendaftaran Mandiri & Login Portal Pelanggan)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    name VARCHAR(150) NOT NULL,
    whatsapp_number VARCHAR(30) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    rejection_reason TEXT,
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    rejected_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    rejected_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),

    CONSTRAINT chk_customer_account_status CHECK (status IN ('PENDING', 'AKTIF', 'DITOLAK'))
);

CREATE INDEX IF NOT EXISTS idx_customer_accounts_phone ON public.customer_accounts(whatsapp_number);
CREATE INDEX IF NOT EXISTS idx_customer_accounts_status ON public.customer_accounts(status);
CREATE INDEX IF NOT EXISTS idx_customer_accounts_customer_id ON public.customer_accounts(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_accounts_created ON public.customer_accounts(created_at DESC);

-- Trigger updated_at otomatis untuk customer_accounts
CREATE OR REPLACE FUNCTION public.set_customer_accounts_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = timezone('utc', now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_customer_accounts_updated_at ON public.customer_accounts;
CREATE TRIGGER trg_customer_accounts_updated_at
    BEFORE UPDATE ON public.customer_accounts
    FOR EACH ROW
    EXECUTE FUNCTION public.set_customer_accounts_updated_at();

-- ----------------------------------------------------------------------------
-- 2. PENAMBAHAN KOLOM TRANSAKSI (Tender Tunai, Kembalian, & Jatuh Tempo Kasbon)
-- ----------------------------------------------------------------------------
ALTER TABLE public.transactions
ADD COLUMN IF NOT EXISTS cash_tendered NUMERIC(15, 2) DEFAULT NULL,
ADD COLUMN IF NOT EXISTS change_amount NUMERIC(15, 2) DEFAULT NULL,
ADD COLUMN IF NOT EXISTS due_date TIMESTAMPTZ DEFAULT NULL;

-- Perbarui constraint chk_payment_method agar mendukung seluruh metode pembayaran aplikasi
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_payment_method'
          AND conrelid = 'public.transactions'::regclass
    ) THEN
        ALTER TABLE public.transactions DROP CONSTRAINT chk_payment_method;
    END IF;

    ALTER TABLE public.transactions
    ADD CONSTRAINT chk_payment_method
    CHECK (payment_method IN ('TUNAI', 'KASBON', 'TABUNGAN', 'SPLIT', 'cash', 'savings', 'debt', 'split'));
END $$;

-- ----------------------------------------------------------------------------
-- 3. PERBAIKAN RPC EXECUTE_CHECKOUT (Default Argument & Sinkronisasi Repo)
-- ----------------------------------------------------------------------------
-- Memastikan p_savings_amount dan argumen opsional lainnya memiliki DEFAULT 0.00 / NULL
-- agar pemanggilan dari SupabaseDataRepository (yang tidak mengirim p_savings_amount) tidak error.
CREATE OR REPLACE FUNCTION public.execute_checkout(
    p_customer_id UUID,
    p_items JSONB,
    p_discount_amount NUMERIC(15, 2) DEFAULT 0.00,
    p_payment_method VARCHAR(30) DEFAULT 'TUNAI',
    p_cash_amount NUMERIC(15, 2) DEFAULT 0.00,
    p_savings_amount NUMERIC(15, 2) DEFAULT 0.00,
    p_debt_amount NUMERIC(15, 2) DEFAULT 0.00,
    p_notes TEXT DEFAULT NULL,
    p_cash_tendered NUMERIC(15, 2) DEFAULT NULL,
    p_change_amount NUMERIC(15, 2) DEFAULT NULL,
    p_due_date TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_cashier_id UUID := auth.uid();
    v_customer_name VARCHAR(150);
    v_current_debt NUMERIC(15, 2) := 0.00;
    v_max_credit_limit NUMERIC(15, 2) := 0.00;
    v_savings_balance NUMERIC(15, 2) := 0.00;
    v_new_debt NUMERIC(15, 2) := 0.00;
    v_new_savings NUMERIC(15, 2) := 0.00;
    v_calculated_total NUMERIC(15, 2) := 0.00;
    v_final_amount NUMERIC(15, 2) := 0.00;
    v_discount NUMERIC(15, 2) := 0.00;
    v_transaction_id UUID;
    v_invoice_number VARCHAR(60);
    v_item JSONB;
    v_prod_id UUID;
    v_prod_name VARCHAR(200);
    v_prod_stock NUMERIC(12, 3);
    v_prod_unit VARCHAR(30);
    v_item_qty NUMERIC(12, 3);
    v_item_price NUMERIC(15, 2);
    v_item_subtotal NUMERIC(15, 2);
    v_item_price_type VARCHAR(20);
    v_now TIMESTAMPTZ := timezone('utc', now());
    v_date_str VARCHAR(10);
    v_rand_seq INT;
BEGIN
    -- 1. Guard Autentikasi Staf (Kecuali service_role backend)
    IF NOT public.is_active_user() AND current_setting('role', true) != 'service_role' THEN
        RAISE EXCEPTION 'Akses ditolak: Pengguna tidak aktif atau sesi login kasir/owner tidak valid.';
    END IF;

    -- 2. Validasi nominal non-negatif
    IF COALESCE(p_cash_amount, 0) < 0 OR COALESCE(p_savings_amount, 0) < 0 OR
       COALESCE(p_debt_amount, 0) < 0 OR COALESCE(p_discount_amount, 0) < 0 THEN
        RAISE EXCEPTION 'Nominal pembayaran dan diskon tidak boleh bernilai negatif.';
    END IF;

    -- 3. Row locking dan validasi pelanggan (Walk-in vs Terdaftar)
    IF p_customer_id IS NULL THEN
        IF COALESCE(p_debt_amount, 0) > 0 THEN
            RAISE EXCEPTION 'Pelanggan non-member/umum tidak diperkenankan kasbon.';
        END IF;
        IF COALESCE(p_savings_amount, 0) > 0 THEN
            RAISE EXCEPTION 'Pelanggan non-member/umum tidak memiliki akun tabungan.';
        END IF;
    ELSE
        SELECT name, current_debt, max_credit_limit, savings_balance
        INTO v_customer_name, v_current_debt, v_max_credit_limit, v_savings_balance
        FROM public.customers
        WHERE id = p_customer_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Data pelanggan dengan ID % tidak ditemukan.', p_customer_id;
        END IF;

        -- Hard Block Limit Kasbon
        IF COALESCE(p_debt_amount, 0) > 0 THEN
            IF (v_current_debt + p_debt_amount) > v_max_credit_limit THEN
                RAISE EXCEPTION 'Kasbon ditolak: Total kasbon akan menjadi Rp %, melebihi batas limit kredit pelanggan (%) sebesar Rp % (Utang saat ini: Rp %, Tambahan kasbon: Rp %). Sisa plafon: Rp %.',
                    (v_current_debt + p_debt_amount),
                    v_customer_name,
                    v_max_credit_limit,
                    v_current_debt,
                    p_debt_amount,
                    GREATEST(0.00, v_max_credit_limit - v_current_debt);
            END IF;
        END IF;

        -- Validasi saldo tabungan cukup
        IF COALESCE(p_savings_amount, 0) > 0 THEN
            IF v_savings_balance < p_savings_amount THEN
                RAISE EXCEPTION 'Saldo tabungan tidak mencukupi (Tersedia: Rp %, Dibutuhkan: Rp %).',
                    v_savings_balance, p_savings_amount;
            END IF;
        END IF;
    END IF;

    -- 4. Validasi items & kalkulasi total dengan row-lock stok produk
    IF jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Transaksi gagal: Keranjang belanja tidak boleh kosong.';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_prod_id := (v_item->>'product_id')::UUID;
        v_item_qty := (v_item->>'quantity')::NUMERIC(12, 3);
        v_item_price := (v_item->>'unit_price')::NUMERIC(15, 2);

        IF v_item_qty <= 0 THEN
            RAISE EXCEPTION 'Kuantitas produk harus lebih besar dari 0.';
        END IF;
        IF v_item_price <= 0 THEN
            RAISE EXCEPTION 'Harga satuan produk harus lebih besar dari 0.';
        END IF;

        SELECT name, stock_quantity, unit
        INTO v_prod_name, v_prod_stock, v_prod_unit
        FROM public.products
        WHERE id = v_prod_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Produk dengan ID % tidak ditemukan.', v_prod_id;
        END IF;

        IF v_prod_stock < v_item_qty THEN
            RAISE EXCEPTION 'Stok produk "%" tidak mencukupi (Tersedia: % %, Diminta: % %).',
                v_prod_name, v_prod_stock, v_prod_unit, v_item_qty, v_prod_unit;
        END IF;

        v_item_subtotal := v_item_qty * v_item_price;
        v_calculated_total := v_calculated_total + v_item_subtotal;
    END LOOP;

    -- 5. Clamping diskon
    v_discount := LEAST(v_calculated_total, COALESCE(p_discount_amount, 0));
    v_final_amount := GREATEST(0.00, v_calculated_total - v_discount);

    -- 6. Validasi pembayaran seimbang
    IF ABS((COALESCE(p_cash_amount, 0) + COALESCE(p_savings_amount, 0) + COALESCE(p_debt_amount, 0)) - v_final_amount) > 0.01 THEN
        RAISE EXCEPTION 'Pembayaran tidak seimbang! Total akhir: Rp %, Jumlah dibayar: Rp % (Tunai: Rp %, Tabungan: Rp %, Kasbon: Rp %).',
            v_final_amount,
            (COALESCE(p_cash_amount, 0) + COALESCE(p_savings_amount, 0) + COALESCE(p_debt_amount, 0)),
            COALESCE(p_cash_amount, 0),
            COALESCE(p_savings_amount, 0),
            COALESCE(p_debt_amount, 0);
    END IF;

    -- 7. Generate invoice & IDs
    v_date_str := to_char(v_now, 'YYYYMMDD');
    v_rand_seq := FLOOR(1000 + random() * 9000)::INT;
    v_invoice_number := 'INV-' || v_date_str || '-' || v_rand_seq::TEXT;
    v_transaction_id := gen_random_uuid();

    -- 8. Insert header transaksi
    INSERT INTO public.transactions (
        id,
        invoice_number,
        customer_id,
        cashier_id,
        total_amount,
        discount_amount,
        final_amount,
        payment_method,
        cash_amount,
        savings_amount,
        debt_amount,
        cash_tendered,
        change_amount,
        due_date,
        status,
        notes,
        created_at,
        updated_at
    ) VALUES (
        v_transaction_id,
        v_invoice_number,
        p_customer_id,
        v_cashier_id,
        v_calculated_total,
        v_discount,
        v_final_amount,
        p_payment_method,
        COALESCE(p_cash_amount, 0),
        COALESCE(p_savings_amount, 0),
        COALESCE(p_debt_amount, 0),
        p_cash_tendered,
        p_change_amount,
        p_due_date,
        'completed',
        p_notes,
        v_now,
        v_now
    );

    -- 9. Insert item & potong stok
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_prod_id := (v_item->>'product_id')::UUID;
        v_item_qty := (v_item->>'quantity')::NUMERIC(12, 3);
        v_item_price := (v_item->>'unit_price')::NUMERIC(15, 2);
        v_item_price_type := COALESCE(v_item->>'price_type', 'retail');
        v_item_subtotal := v_item_qty * v_item_price;

        INSERT INTO public.transaction_items (
            id,
            transaction_id,
            product_id,
            quantity,
            unit_price,
            price_type,
            subtotal,
            created_at
        ) VALUES (
            gen_random_uuid(),
            v_transaction_id,
            v_prod_id,
            v_item_qty,
            v_item_price,
            v_item_price_type,
            v_item_subtotal,
            v_now
        );

        UPDATE public.products
        SET stock_quantity = stock_quantity - v_item_qty,
            updated_at = v_now
        WHERE id = v_prod_id;
    END LOOP;

    -- 10. Update saldo kasbon & mutasi debt_ledger
    IF COALESCE(p_debt_amount, 0) > 0 THEN
        v_new_debt := v_current_debt + p_debt_amount;

        UPDATE public.customers
        SET current_debt = v_new_debt,
            updated_at = v_now
        WHERE id = p_customer_id;

        INSERT INTO public.debt_ledger (
            id,
            customer_id,
            cashier_id,
            entry_type,
            amount,
            debt_before,
            debt_after,
            reference_id,
            due_date,
            notes,
            created_at
        ) VALUES (
            gen_random_uuid(),
            p_customer_id,
            v_cashier_id,
            'charge',
            p_debt_amount,
            v_current_debt,
            v_new_debt,
            v_transaction_id,
            p_due_date,
            'Kasbon POS Transaksi ' || v_invoice_number,
            v_now
        );
    END IF;

    -- 11. Update saldo tabungan & mutasi savings_ledger
    IF COALESCE(p_savings_amount, 0) > 0 THEN
        v_new_savings := v_savings_balance - p_savings_amount;

        UPDATE public.customers
        SET savings_balance = v_new_savings,
            updated_at = v_now
        WHERE id = p_customer_id;

        INSERT INTO public.savings_ledger (
            id,
            customer_id,
            cashier_id,
            mutation_type,
            amount,
            balance_before,
            balance_after,
            reference_id,
            notes,
            created_at
        ) VALUES (
            gen_random_uuid(),
            p_customer_id,
            v_cashier_id,
            'purchase_debit',
            p_savings_amount,
            v_savings_balance,
            v_new_savings,
            v_transaction_id,
            'Pembayaran POS via Tabungan ' || v_invoice_number,
            v_now
        );
    END IF;

    RETURN jsonb_build_object(
        'id', v_transaction_id,
        'invoice_number', v_invoice_number,
        'customer_id', p_customer_id,
        'cashier_id', v_cashier_id,
        'total_amount', v_calculated_total,
        'discount_amount', v_discount,
        'final_amount', v_final_amount,
        'payment_method', p_payment_method,
        'cash_amount', COALESCE(p_cash_amount, 0),
        'savings_amount', COALESCE(p_savings_amount, 0),
        'debt_amount', COALESCE(p_debt_amount, 0),
        'cash_tendered', p_cash_tendered,
        'change_amount', p_change_amount,
        'due_date', p_due_date,
        'status', 'completed',
        'notes', p_notes,
        'created_at', v_now
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

-- ----------------------------------------------------------------------------
-- 4. PERBAIKAN RPC RECORD_DEBT_PAYMENT (Kembalikan Field Sesuai IDebtLedger)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_debt_payment(
    p_customer_id UUID,
    p_payment_amount NUMERIC(15, 2),
    p_transaction_id UUID DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_cashier_id UUID := auth.uid();
    v_debt_before NUMERIC(15, 2);
    v_debt_after NUMERIC(15, 2);
    v_payment_id UUID := gen_random_uuid();
    v_now TIMESTAMPTZ := timezone('utc', now());
    v_cust_name VARCHAR(150);
BEGIN
    IF NOT public.is_active_user() AND current_setting('role', true) != 'service_role' THEN
        RAISE EXCEPTION 'Akses ditolak: Pengguna tidak aktif atau sesi login tidak valid.';
    END IF;

    IF p_payment_amount <= 0 THEN
        RAISE EXCEPTION 'Nominal pembayaran cicilan harus lebih besar dari 0.';
    END IF;

    SELECT name, current_debt INTO v_cust_name, v_debt_before
    FROM public.customers
    WHERE id = p_customer_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Data pelanggan dengan ID % tidak ditemukan.', p_customer_id;
    END IF;

    IF v_debt_before <= 0 THEN
        RAISE EXCEPTION 'Pelanggan % tidak memiliki utang kasbon aktif.', v_cust_name;
    END IF;

    v_debt_after := GREATEST(0.00, v_debt_before - p_payment_amount);

    UPDATE public.customers
    SET current_debt = v_debt_after,
        updated_at = v_now
    WHERE id = p_customer_id;

    INSERT INTO public.debt_ledger (
        id,
        customer_id,
        cashier_id,
        entry_type,
        amount,
        debt_before,
        debt_after,
        reference_id,
        notes,
        created_at
    ) VALUES (
        v_payment_id,
        p_customer_id,
        v_cashier_id,
        'payment',
        p_payment_amount,
        v_debt_before,
        v_debt_after,
        p_transaction_id,
        p_notes,
        v_now
    );

    RETURN jsonb_build_object(
        'id', v_payment_id,
        'customer_id', p_customer_id,
        'cashier_id', v_cashier_id,
        'entry_type', 'payment',
        'amount', p_payment_amount,
        'payment_amount', p_payment_amount,
        'debt_before', v_debt_before,
        'debt_after', v_debt_after,
        'reference_id', p_transaction_id,
        'transaction_id', p_transaction_id,
        'notes', p_notes,
        'created_at', v_now
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

-- ----------------------------------------------------------------------------
-- 5. VIEW DEBT_PAYMENTS (Security Invoker, Tanpa Akses Anon)
-- ----------------------------------------------------------------------------
-- Memastikan view debt_payments menggunakan security_invoker = true
-- agar mematuhi RLS tabel dasar debt_ledger dan tidak dapat diakses anon.
CREATE OR REPLACE VIEW public.debt_payments
WITH (security_invoker = true) AS
SELECT
    id,
    customer_id,
    reference_id AS transaction_id,
    amount AS payment_amount,
    created_at AS payment_date,
    notes,
    created_at
FROM public.debt_ledger
WHERE entry_type = 'payment';

-- Cabut seluruh hak akses pada view debt_payments dari role anon
REVOKE ALL ON public.debt_payments FROM anon;

-- ----------------------------------------------------------------------------
-- 6. KEAMANAN RLS & ISOLASI CUSTOMER ACCOUNTS (Server-Side Service Role Only)
-- ----------------------------------------------------------------------------
ALTER TABLE public.customer_accounts ENABLE ROW LEVEL SECURITY;

-- Cabut seluruh hak akses dari role anon dan authenticated pada customer_accounts.
-- Semua operasi data aplikasi dijalankan aman melalui server backend via SUPABASE_SERVICE_ROLE_KEY.
-- Dengan ini, kolom password_hash maupun data akun pelanggan tidak dapat diakses langsung oleh anon key.
REVOKE ALL ON public.customer_accounts FROM anon, authenticated;

-- Bersihkan policy lama jika pernah dibuat
DROP POLICY IF EXISTS "customer_accounts_select_policy" ON public.customer_accounts;
DROP POLICY IF EXISTS "customer_accounts_insert_policy" ON public.customer_accounts;
DROP POLICY IF EXISTS "customer_accounts_update_policy" ON public.customer_accounts;
DROP POLICY IF EXISTS "customer_accounts_no_delete" ON public.customer_accounts;

-- Pastikan operasi DELETE tetap ditolak secara eksplisit
CREATE POLICY "customer_accounts_no_delete"
ON public.customer_accounts
FOR DELETE
USING (false);

-- ----------------------------------------------------------------------------
-- 7. PENGUNCIAN TOTAL AKSES SCHEMA PUBLIC UNTUK ROLE ANON
-- ----------------------------------------------------------------------------
-- Memastikan tidak ada tabel, view, sequence, atau fungsi di schema public yang dapat diakses oleh anon
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM anon;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ROUTINES FROM anon;

-- ============================================================================
-- VERIFIKASI KEAMANAN PRIVILEGE ROLE ANON
-- Jalankan query berikut di Supabase SQL Editor untuk memverifikasi bahwa
-- role 'anon' tidak lagi memiliki hak akses apa pun pada tabel/view di schema public:
--
-- SELECT grantee, table_name, privilege_type
-- FROM information_schema.role_table_grants
-- WHERE grantee = 'anon' AND table_schema = 'public';
--
-- (Hasil yang diharapkan: 0 rows / kosong)
-- ============================================================================
