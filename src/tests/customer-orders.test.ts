import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { MockDataRepository } from '@/lib/repository/mock-repo';
import * as sessionModule from '@/lib/auth/session';
import { GET as getOrdersRoute, POST as postOrdersRoute } from '@/app/api/pelanggan/orders/route';
import {
  buildCustomerEstimateMessage,
  buildCustomerEstimateWhatsAppLink,
} from '@/lib/customer-catalog';

describe('Customer Portal Orders (POST & GET /api/pelanggan/orders)', () => {
  let repo: MockDataRepository;

  beforeEach(async () => {
    repo = MockDataRepository.getInstance();
    await repo.resetMockData();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects unauthenticated requests with 401', async () => {
    vi.spyOn(sessionModule, 'getCustomerServerSession').mockResolvedValue(null);

    const getRes = await getOrdersRoute();
    expect(getRes.status).toBe(401);

    const postReq = new NextRequest('http://localhost/api/pelanggan/orders', {
      method: 'POST',
      body: JSON.stringify({
        payment_method: 'TUNAI',
        items: [{ product_id: 'any', qty: 1 }],
      }),
    });
    const postRes = await postOrdersRoute(postReq);
    expect(postRes.status).toBe(401);
  });

  it('uses customerId from session (ignoring spoofed customer_id), recalculates tier prices, generates PSN-YYYYMMDD-nnn, and does NOT touch stock or debt', async () => {
    const customers = await repo.getCustomers();
    const buSiti = customers.find((c) => c.customer_type === 'Warung / Grosir')!;
    const eceranCust = customers.find((c) => c.customer_type === 'Eceran' && c.name !== 'Pelanggan Umum (Walk-in)')!;
    const products = await repo.getProducts();
    const beras = products[0];
    const initialStock = beras.stock_quantity;
    const initialDebt = buSiti.current_debt;

    vi.spyOn(sessionModule, 'getCustomerServerSession').mockResolvedValue({
      accountId: 'acc-bu-siti',
      customerId: buSiti.id,
      role: 'CUSTOMER',
      name: buSiti.name,
      whatsapp_number: buSiti.phone,
      createdAt: Date.now(),
    });

    // Browser attempts to spoof customer_id, unit_price, total, and status
    const postReq = new NextRequest('http://localhost/api/pelanggan/orders', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: eceranCust.id,
        status: 'SELESAI',
        total: 1,
        payment_method: 'TUNAI',
        catatan: 'Ambil jam 4 sore',
        items: [{ product_id: beras.id, qty: 2, unit_price: 100 }],
      }),
    });

    const postRes = await postOrdersRoute(postReq);
    expect(postRes.status).toBe(201);
    const json = await postRes.json();
    expect(json.success).toBe(true);

    const order = json.data;
    expect(order.customer_id).toBe(buSiti.id);
    expect(order.status).toBe('BARU');
    expect(order.order_number).toMatch(/^PSN-\d{8}-001$/);
    expect(order.catatan).toBe('Ambil jam 4 sore');
    expect(order.items).toHaveLength(1);
    expect(order.items[0].unit_price).toBe(beras.wholesale_price);
    expect(order.total).toBe(2 * beras.wholesale_price);

    // Stock and debt MUST remain unchanged
    const updatedBeras = await repo.getProductById(beras.id);
    const updatedBuSiti = await repo.getCustomerById(buSiti.id);
    expect(updatedBeras?.stock_quantity).toBe(initialStock);
    expect(updatedBuSiti?.current_debt).toBe(initialDebt);
  });

  it('rejects order when qty exceeds available stock', async () => {
    const customers = await repo.getCustomers();
    const buSiti = customers.find((c) => c.customer_type === 'Warung / Grosir')!;
    const products = await repo.getProducts();
    const prod = products[0];

    vi.spyOn(sessionModule, 'getCustomerServerSession').mockResolvedValue({
      accountId: 'acc-bu-siti',
      customerId: buSiti.id,
      role: 'CUSTOMER',
      name: buSiti.name,
      whatsapp_number: buSiti.phone,
      createdAt: Date.now(),
    });

    const postReq = new NextRequest('http://localhost/api/pelanggan/orders', {
      method: 'POST',
      body: JSON.stringify({
        payment_method: 'TUNAI',
        items: [{ product_id: prod.id, qty: prod.stock_quantity + 10 }],
      }),
    });

    const postRes = await postOrdersRoute(postReq);
    expect(postRes.status).toBe(400);
    const json = await postRes.json();
    expect(json.success).toBe(false);
    expect(json.error).toContain('melebihi stok');
  });

  it('rejects KASBON when plafon is 0 or order + active debt exceeds plafon, showing sisa plafon', async () => {
    const customers = await repo.getCustomers();
    const buSiti = customers.find((c) => c.customer_type === 'Warung / Grosir')!;
    // Create a zero-limit customer
    const zeroLimitCust = await repo.createCustomer({
      name: 'Pelanggan Tanpa Plafon',
      phone: '081200001111',
      address: '-',
      customer_type: 'Eceran',
      max_credit_limit: 0,
      is_active: true,
    });
    const products = await repo.getProducts();
    const prod = products[0];

    // Case 1: max_credit_limit = 0
    vi.spyOn(sessionModule, 'getCustomerServerSession').mockResolvedValue({
      accountId: 'acc-zero',
      customerId: zeroLimitCust.id,
      role: 'CUSTOMER',
      name: zeroLimitCust.name,
      whatsapp_number: zeroLimitCust.phone,
      createdAt: Date.now(),
    });

    const resZero = await postOrdersRoute(
      new NextRequest('http://localhost/api/pelanggan/orders', {
        method: 'POST',
        body: JSON.stringify({
          payment_method: 'KASBON',
          items: [{ product_id: prod.id, qty: 1 }],
        }),
      })
    );
    expect(resZero.status).toBe(400);
    const jsonZero = await resZero.json();
    expect(jsonZero.error).toContain('Sisa plafon');

    // Case 2: exceeds remaining credit
    const remaining = Math.max(0, buSiti.max_credit_limit - buSiti.current_debt);
    // Find expensive product + qty exceeding remaining
    const karungBeras = products.find((p) => p.wholesale_price >= 200000) || prod;
    const qtyExceed = Math.ceil((remaining + 100000) / karungBeras.wholesale_price);
    // Clamp below stock by setting lower max_credit_limit for test
    await repo.updateCustomer(buSiti.id, {
      max_credit_limit: buSiti.current_debt + 50000,
    });

    vi.spyOn(sessionModule, 'getCustomerServerSession').mockResolvedValue({
      accountId: 'acc-bu-siti',
      customerId: buSiti.id,
      role: 'CUSTOMER',
      name: buSiti.name,
      whatsapp_number: buSiti.phone,
      createdAt: Date.now(),
    });

    const resExceed = await postOrdersRoute(
      new NextRequest('http://localhost/api/pelanggan/orders', {
        method: 'POST',
        body: JSON.stringify({
          payment_method: 'KASBON',
          items: [{ product_id: karungBeras.id, qty: Math.min(karungBeras.stock_quantity, Math.max(1, qtyExceed > 0 ? 1 : 1)) }],
        }),
      })
    );
    expect(resExceed.status).toBe(400);
    const jsonExceed = await resExceed.json();
    expect(jsonExceed.error).toContain('Sisa plafon');
    expect(jsonExceed.error).toContain('50.000');
  });

  it('enforces maximum 5 BARU orders per customer and isolates GET /api/pelanggan/orders per customer', async () => {
    const customers = await repo.getCustomers();
    const custA = customers[1];
    const custB = customers[2];
    const products = await repo.getProducts();
    const prod = products[0];

    vi.spyOn(sessionModule, 'getCustomerServerSession').mockResolvedValue({
      accountId: 'acc-a',
      customerId: custA.id,
      role: 'CUSTOMER',
      name: custA.name,
      whatsapp_number: custA.phone,
      createdAt: Date.now(),
    });

    // Create 5 BARU orders -> all succeed
    for (let i = 1; i <= 5; i++) {
      const res = await postOrdersRoute(
        new NextRequest('http://localhost/api/pelanggan/orders', {
          method: 'POST',
          body: JSON.stringify({
            payment_method: 'TUNAI',
            items: [{ product_id: prod.id, qty: 1 }],
          }),
        })
      );
      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.data.order_number).toMatch(new RegExp(`^PSN-\\d{8}-00${i}$`));
    }

    // 6th BARU order -> rejected
    const res6 = await postOrdersRoute(
      new NextRequest('http://localhost/api/pelanggan/orders', {
        method: 'POST',
        body: JSON.stringify({
          payment_method: 'TUNAI',
          items: [{ product_id: prod.id, qty: 1 }],
        }),
      })
    );
    expect(res6.status).toBe(400);
    const json6 = await res6.json();
    expect(json6.error).toContain('5 pesanan berstatus BARU');

    // Switch session to Customer B -> GET returns 0 orders (IDOR isolation)
    vi.spyOn(sessionModule, 'getCustomerServerSession').mockResolvedValue({
      accountId: 'acc-b',
      customerId: custB.id,
      role: 'CUSTOMER',
      name: custB.name,
      whatsapp_number: custB.phone,
      createdAt: Date.now(),
    });

    const getResB = await getOrdersRoute();
    expect(getResB.status).toBe(200);
    const getJsonB = await getResB.json();
    expect(getJsonB.data).toEqual([]);
  });

  it('includes order number, customer name, items, total, method, and notes in WhatsApp message link', () => {
    const link = buildCustomerEstimateWhatsAppLink({
      orderNumber: 'PSN-20261201-001',
      storePhone: '6288972527210',
      storeName: 'Toko Sembako Berkah Mandiri',
      ownerName: 'Oline',
      customerName: 'Warung Bu Siti',
      customerWhatsapp: '0812-9876-5432',
      customerType: 'Warung / Grosir',
      items: [
        {
          product: {
            id: 'p1',
            sku: '8991',
            name: 'Beras Setra Ramos 5kg',
            category: 'Beras',
            unit: 'sak 5kg',
            stock_quantity: 20,
            min_stock_alert: 5,
            stock_status: 'TERSEDIA',
            applied_price: 69000,
            retail_price: 74000,
            price_type: 'wholesale',
            unit_savings: 5000,
          },
          quantity: 2,
          line_subtotal: 138000,
          line_savings: 10000,
        },
      ],
      paymentPlan: 'KASBON',
      remainingCredit: 500000,
      notes: 'Diantar sore ya Bu',
    });

    expect(link).toContain('https://wa.me/6288972527210?text=');
    const decoded = decodeURIComponent(link.split('?text=')[1]);
    expect(decoded).toContain('PSN-20261201-001');
    expect(decoded).toContain('Warung Bu Siti');
    expect(decoded).toContain('Beras Setra Ramos 5kg');
    expect(decoded).toContain('138.000');
    expect(decoded).toContain('Kasbon');
    expect(decoded).toContain('Diantar sore ya Bu');
  });
});
