-- ============================================================================
-- SMART RETAIL CRM & POS — SEED DATA PRODUK & STORE SETTINGS (30 SKU)
-- Target Path: supabase/seed_produk.sql
-- Idempoten: Menggunakan ON CONFLICT DO NOTHING, aman dijalankan berulang kali
-- Bersih: Tanpa data pelanggan contoh dan TANPA DISABLE TRIGGER
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. IDENTITAS TOKO & METADATA (store_settings)
-- ----------------------------------------------------------------------------
INSERT INTO public.store_settings (
    id,
    store_name,
    owner_name,
    phone,
    address,
    header_note,
    footer_note,
    low_stock_threshold_default,
    created_at,
    updated_at
) VALUES (
    '00000000-0000-0000-0000-000000000001',
    'Toko Sembako Berkah Mandiri',
    'Oline',
    '0812-3456-7890',
    'Jl. Raya Pasar Minggu No. 45, Jakarta Selatan',
    'Pusat Grosir & Eceran Sembako Murah Berkualitas',
    'Barang yang sudah dibeli dapat ditukar jika kemasan rusak saat diterima. Terima kasih atas kunjungan Anda!',
    10,
    timezone('utc', now() - INTERVAL '30 days'),
    timezone('utc', now())
) ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. MASTER PRODUK SEMBAKO (30 SKU Lengkap dengan Barcode EAN-13)
-- ----------------------------------------------------------------------------
INSERT INTO public.products (
    id,
    sku,
    name,
    category,
    unit,
    retail_price,
    wholesale_price,
    stock_quantity,
    min_stock_alert,
    is_active,
    created_at,
    updated_at
) VALUES
-- Kategori: Beras (5 SKU)
('20000000-0000-0000-0000-000000000001', '8991001100011', 'Beras Setra Ramos Cap Bunga 5kg', 'Beras', 'sak 5kg', 74000.00, 69000.00, 45, 10, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000002', '8991001100028', 'Beras Setra Ramos Cap Bunga Karung 25kg', 'Beras', 'karung 25kg', 360000.00, 340000.00, 20, 5, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000003', '8991001100035', 'Beras Pandan Wangi Cianjur Premium 5kg', 'Beras', 'sak 5kg', 85000.00, 79000.00, 30, 8, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000004', '8991001100042', 'Beras Rojo Lele Super 5kg', 'Beras', 'sak 5kg', 72000.00, 67500.00, 40, 10, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000005', '8991001100059', 'Beras Ketan Putih Super 1kg', 'Beras', 'kg', 18000.00, 16500.00, 25, 5, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),

-- Kategori: Minyak Goreng (6 SKU)
('20000000-0000-0000-0000-000000000006', '8991002200010', 'Minyak Goreng Bimoli Klasik Pouch 2L', 'Minyak Goreng', 'pouch 2L', 38500.00, 35500.00, 60, 15, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000007', '8991002200027', 'Minyak Goreng Bimoli Karton (6 x 2L)', 'Minyak Goreng', 'karton (6 pouch)', 228000.00, 212000.00, 15, 3, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000008', '8991002200034', 'Minyak Goreng Filma Pouch 2L', 'Minyak Goreng', 'pouch 2L', 37000.00, 34000.00, 50, 12, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000009', '8991002200041', 'Minyak Goreng SunCo Pouch 2L', 'Minyak Goreng', 'pouch 2L', 38000.00, 35000.00, 45, 10, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000010', '8991002200058', 'Minyakita Bantal 1 Liter', 'Minyak Goreng', 'bantal 1L', 16000.00, 14500.00, 80, 20, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000011', '8991002200065', 'Minyakita Karton (12 x 1L)', 'Minyak Goreng', 'karton (12 pcs)', 190000.00, 174000.00, 25, 5, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),

-- Kategori: Gula Pasir (4 SKU)
('20000000-0000-0000-0000-000000000012', '8991003300019', 'Gula Pasir Gulaku Kuning Premium 1kg', 'Gula Pasir', 'pack 1kg', 18000.00, 16500.00, 90, 20, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000013', '8991003300026', 'Gulaku Kuning Karton (24 x 1kg)', 'Gula Pasir', 'karton (24 pack)', 425000.00, 395000.00, 12, 3, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000014', '8991003300033', 'Gula Pasir Gulaku Putih Premium 1kg', 'Gula Pasir', 'pack 1kg', 18500.00, 17000.00, 65, 15, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000015', '8991003300040', 'Gula Merah Kelapa Cetak Super 1kg', 'Gula Pasir', 'kg', 22000.00, 19500.00, 35, 8, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),

-- Kategori: Telur Ayam (3 SKU)
('20000000-0000-0000-0000-000000000016', '8991004400018', 'Telur Ayam Negeri Fresh 1kg', 'Telur Ayam', 'kg', 29000.00, 27000.00, 50, 10, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000017', '8991004400025', 'Telur Ayam Tray Karton (30 butir / ~1.8kg)', 'Telur Ayam', 'tray (30 butir)', 51000.00, 47500.00, 30, 5, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000018', '8991004400032', 'Telur Bebek Asin Asli Brebes', 'Telur Ayam', 'butir', 4500.00, 3800.00, 120, 20, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),

-- Kategori: Tepung Terigu (5 SKU)
('20000000-0000-0000-0000-000000000019', '8991005500017', 'Tepung Terigu Segitiga Biru Bogasari 1kg', 'Tepung Terigu', 'pack 1kg', 14000.00, 12500.00, 75, 15, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000020', '8991005500024', 'Segitiga Biru Karton (12 x 1kg)', 'Tepung Terigu', 'karton (12 pack)', 165000.00, 149000.00, 18, 4, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000021', '8991005500031', 'Tepung Terigu Cakra Kembar Bogasari 1kg', 'Tepung Terigu', 'pack 1kg', 15000.00, 13500.00, 50, 10, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000022', '8991005500048', 'Tepung Beras Putih Rose Brand 500g', 'Tepung Terigu', 'pack 500g', 9000.00, 8000.00, 60, 15, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000023', '8991005500055', 'Tepung Tapioka Cap Pak Tani Gunung 500g', 'Tepung Terigu', 'pack 500g', 10500.00, 9200.00, 40, 10, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),

-- Kategori: Mie Instan (5 SKU)
('20000000-0000-0000-0000-000000000024', '8998866200225', 'Indomie Goreng Spesial 85g (Pcs)', 'Mie Instan', 'pcs', 3200.00, 2900.00, 200, 40, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000025', '8998866200232', 'Indomie Goreng Karton (40 pcs)', 'Mie Instan', 'karton (40 pcs)', 125000.00, 115000.00, 20, 5, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000026', '8998866200119', 'Indomie Kuah Ayam Bawang 75g (Pcs)', 'Mie Instan', 'pcs', 3000.00, 2750.00, 180, 40, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000027', '8998866200126', 'Indomie Kuah Soto Mie 70g (Pcs)', 'Mie Instan', 'pcs', 3000.00, 2750.00, 150, 30, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000028', '8998866200133', 'Mie Sedaap Goreng Krispi 90g (Pcs)', 'Mie Instan', 'pcs', 3200.00, 2900.00, 160, 35, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),

-- Kategori: Bumbu Dapur & Minuman (2 SKU)
('20000000-0000-0000-0000-000000000029', '8991006600016', 'Kecap Manis Bango Botol 275ml', 'Bumbu Dapur', 'botol 275ml', 16500.00, 14000.00, 40, 10, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now())),
('20000000-0000-0000-0000-000000000030', '8991006600023', 'Kopi Kapal Api Spesial Mix Renceng (10 sachet)', 'Susu & Minuman', 'renceng (10 sachet)', 14000.00, 12500.00, 60, 15, true, timezone('utc', now() - INTERVAL '30 days'), timezone('utc', now()))
ON CONFLICT DO NOTHING;
