import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { MockDataRepository } from '@/lib/repository/mock-repo';
import * as sessionModule from '@/lib/auth/session';
import { getMockAuditLogs } from '@/lib/auth/mock-auth';
import { GET as getOrdersOwnerRoute } from '@/app/api/orders/route';
import {
  GET as getOrderDetailRoute,
  PATCH as patchOrderRoute,
} from '@/app/api/orders/[id]/route';
import { isKnownOwnerRoute } from '@/lib/auth/redirect';

describe('Owner Incoming Orders (/api/orders & /api/orders/[id])', () => {
  let repo: MockDataRepository;

  beforeEach(async () => {
    repo = MockDataRepository.getInstance();
    await repo.resetMockData();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mockOwnerSession = () => {
    vi.spyOn(sessionModule, 'getServerSession').mockResolvedValue({
      user: { id: '11111111-1111-1111-1111-111111111111', email: 'owner@demo.local' },
      profile: {
        id: '11111111-1111-1111-1111-111111111111',
        email: 'owner@demo.local',
        full_name: 'Oline (Pemilik)',
        role: 'OWNER',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    });
  };

  it('registers /pesanan as a known owner route', () => {
    expect(isKnownOwnerRoute('/pesanan')).toBe(true);
  });

  it('rejects CUSTOMER role with 403 on GET/PATCH /api/orders endpoints', async () => {
    vi.spyOn(sessionModule, 'getServerSession').mockResolvedValue({
      user: { id: 'cust-acc-1', email: '081298765432' },
      profile: {
        id: 'cust-acc-1',
        email: '081298765432',
        full_name: 'Warung Bu Siti',
        role: 'CUSTOMER',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    });

    const resList = await getOrdersOwnerRoute(
      new NextRequest('http://localhost/api/orders')
    );
    expect(resList.status).toBe(403);

    const resDetail = await getOrderDetailRoute(
      new NextRequest('http://localhost/api/orders/ord-1'),
      { params: { id: 'ord-1' } }
    );
    expect(resDetail.status).toBe(403);

    const resPatch = await patchOrderRoute(
      new NextRequest('http://localhost/api/orders/ord-1', {
        method: 'PATCH',
        body: JSON.stringify({ action: 'complete' }),
      }),
      { params: { id: 'ord-1' } }
    );
    expect(resPatch.status).toBe(403);
  });

  it('completes order via POS createTransaction (deducts stock, enforces idempotency, saves transaction_id & audit log)', async () => {
    mockOwnerSession();

    const customers = await repo.getCustomers();
    const buSiti = customers.find((c) => c.customer_type === 'Warung / Grosir')!;
    const products = await repo.getProducts();
    const prod = products[0];
    const initialStock = prod.stock_quantity;

    const order = await repo.createCustomerOrder({
      customer_id: buSiti.id,
      payment_method: 'TUNAI',
      catatan: 'Ambil sore',
      items: [{ product_id: prod.id, qty: 3 }],
    });

    // First completion succeeds
    const resComplete1 = await patchOrderRoute(
      new NextRequest(`http://localhost/api/orders/${order.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'complete' }),
      }),
      { params: { id: order.id } }
    );
    expect(resComplete1.status).toBe(200);
    const json1 = await resComplete1.json();
    expect(json1.success).toBe(true);
    expect(json1.already_processed).toBe(false);
    expect(json1.data.status).toBe('SELESAI');
    expect(json1.data.transaction_id).toBeTruthy();
    expect(json1.data.processed_at).toBeTruthy();
    expect(json1.transaction.final_amount).toBe(3 * prod.wholesale_price);

    // Stock deducted once
    const prodAfter1 = await repo.getProductById(prod.id);
    expect(prodAfter1?.stock_quantity).toBe(initialStock - 3);

    // Second completion is idempotent: returns already_processed=true and does NOT deduct stock again
    const resComplete2 = await patchOrderRoute(
      new NextRequest(`http://localhost/api/orders/${order.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'complete' }),
      }),
      { params: { id: order.id } }
    );
    expect(resComplete2.status).toBe(200);
    const json2 = await resComplete2.json();
    expect(json2.success).toBe(true);
    expect(json2.already_processed).toBe(true);
    expect(json2.data.transaction_id).toBe(json1.data.transaction_id);

    const prodAfter2 = await repo.getProductById(prod.id);
    expect(prodAfter2?.stock_quantity).toBe(initialStock - 3);

    // Audit log recorded
    const logs = getMockAuditLogs({ entity: 'order', action: 'ORDER_COMPLETE' });
    expect(logs.some((l) => l.entity_id === order.id)).toBe(true);
  });

  it('keeps order status BARU if stock is insufficient or Kasbon Guard rejects when completing', async () => {
    mockOwnerSession();

    const customers = await repo.getCustomers();
    const buSiti = customers.find((c) => c.customer_type === 'Warung / Grosir')!;
    const products = await repo.getProducts();
    const prod = products[0];

    // 1. Order created while stock is enough, then stock drops before owner processes
    const orderStock = await repo.createCustomerOrder({
      customer_id: buSiti.id,
      payment_method: 'TUNAI',
      items: [{ product_id: prod.id, qty: 5 }],
    });
    await repo.updateProduct(prod.id, { stock_quantity: 2 });

    const resFailStock = await patchOrderRoute(
      new NextRequest(`http://localhost/api/orders/${orderStock.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'complete' }),
      }),
      { params: { id: orderStock.id } }
    );
    expect(resFailStock.status).toBe(400);
    const jsonFailStock = await resFailStock.json();
    expect(jsonFailStock.error).toContain('tidak mencukupi');

    const checkOrderStock = await repo.getOrderById(orderStock.id);
    expect(checkOrderStock?.status).toBe('BARU');
    expect(checkOrderStock?.transaction_id).toBeUndefined();

    // 2. KASBON order created, then plafon lowered before owner processes -> Kasbon Guard rejects & keeps BARU
    const orderKasbon = await repo.createCustomerOrder({
      customer_id: buSiti.id,
      payment_method: 'KASBON',
      items: [{ product_id: prod.id, qty: 2 }],
    });
    await repo.updateCustomer(buSiti.id, {
      max_credit_limit: buSiti.current_debt + 1000,
    });

    const resFailKasbon = await patchOrderRoute(
      new NextRequest(`http://localhost/api/orders/${orderKasbon.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'complete' }),
      }),
      { params: { id: orderKasbon.id } }
    );
    expect(resFailKasbon.status).toBe(400);
    const jsonFailKasbon = await resFailKasbon.json();
    expect(jsonFailKasbon.error).toContain('Kasbon ditolak');

    const checkOrderKasbon = await repo.getOrderById(orderKasbon.id);
    expect(checkOrderKasbon?.status).toBe('BARU');
  });

  it('rejects order to status DIBATALKAN with optional reason and records audit log', async () => {
    mockOwnerSession();

    const customers = await repo.getCustomers();
    const buSiti = customers.find((c) => c.customer_type === 'Warung / Grosir')!;
    const products = await repo.getProducts();
    const prod = products[0];

    const order = await repo.createCustomerOrder({
      customer_id: buSiti.id,
      payment_method: 'TUNAI',
      items: [{ product_id: prod.id, qty: 1 }],
    });

    const resReject = await patchOrderRoute(
      new NextRequest(`http://localhost/api/orders/${order.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'reject', reason: 'Gudang tutup hari ini' }),
      }),
      { params: { id: order.id } }
    );
    expect(resReject.status).toBe(200);
    const jsonReject = await resReject.json();
    expect(jsonReject.data.status).toBe('DIBATALKAN');
    expect(jsonReject.data.catatan).toContain('Gudang tutup hari ini');

    const logs = getMockAuditLogs({ entity: 'order', action: 'ORDER_REJECT' });
    expect(logs.some((l) => l.entity_id === order.id)).toBe(true);
  });
});
