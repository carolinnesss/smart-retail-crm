import { IDataRepository } from './repository/interface';
import {
  CreateTransactionInput,
  ICustomerOrder,
  ITransaction,
  OrderStatus,
} from './types';
import { calculateItemPrice, roundQuantity } from './pricing';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import { recordMockAuditLog } from './auth/mock-auth';

// Serialize concurrent completion attempts on the same order within this process
const inFlightOrderIds = new Set<string>();

/**
 * Records an audit log entry for order status changes across both Supabase and Mock modes.
 */
export async function recordOrderAuditLog(params: {
  actorId: string;
  actorName: string;
  action: 'ORDER_COMPLETE' | 'ORDER_REJECT' | 'ORDER_STATUS_CHANGE';
  orderId: string;
  oldStatus: OrderStatus;
  newStatus: OrderStatus;
  orderNumber: string;
  transactionId?: string | null;
  reason?: string | null;
}): Promise<void> {
  const oldVal = { status: params.oldStatus };
  const newVal: Record<string, any> = {
    order_number: params.orderNumber,
    status: params.newStatus,
  };
  if (params.transactionId) {
    newVal.transaction_id = params.transactionId;
  }
  if (params.reason) {
    newVal.reason = params.reason;
  }

  if (isSupabaseConfigured()) {
    const client = getSupabaseClient();
    if (client) {
      await client.from('audit_log').insert({
        actor_id: params.actorId,
        action: params.action,
        entity: 'order',
        entity_id: params.orderId,
        old_value: oldVal,
        new_value: newVal,
      });
    }
    return;
  }

  recordMockAuditLog({
    actor_id: params.actorId,
    actor_name: params.actorName,
    action: params.action,
    entity: 'order',
    entity_id: params.orderId,
    old_value: oldVal,
    new_value: newVal,
  });
}

/**
 * Processes and completes a customer order by reusing the existing POS createTransaction() flow
 * (deducting stock, applying customer tier pricing, and enforcing Kasbon Guard).
 * Guarantees idempotency: a SELESAI order cannot be processed twice.
 * If stock or credit limit validation fails, status stays unchanged (BARU).
 */
export async function processAndCompleteCustomerOrder(params: {
  repo: IDataRepository;
  orderId: string;
  ownerId: string;
  ownerName: string;
}): Promise<{
  order: ICustomerOrder;
  transaction: ITransaction | null;
  alreadyProcessed: boolean;
}> {
  const { repo, orderId, ownerId, ownerName } = params;

  if (inFlightOrderIds.has(orderId)) {
    throw new Error('Pesanan sedang diproses oleh permintaan lain. Mohon tunggu sebentar.');
  }

  inFlightOrderIds.add(orderId);
  try {
    const order = await repo.getOrderById(orderId);
    if (!order) {
      throw new Error('Pesanan tidak ditemukan.');
    }

    // Idempotency: if already SELESAI, return existing order & transaction without re-running POS checkout
    if (order.status === 'SELESAI') {
      const existingTx = order.transaction_id
        ? await repo.getTransactionById(order.transaction_id)
        : null;
      return {
        order,
        transaction: existingTx,
        alreadyProcessed: true,
      };
    }

    if (order.status === 'DIBATALKAN') {
      throw new Error('Pesanan sudah dibatalkan sehingga tidak dapat diproses.');
    }

    const customer = await repo.getCustomerById(order.customer_id);
    if (!customer || !customer.is_active) {
      throw new Error('Data pelanggan untuk pesanan ini tidak ditemukan atau nonaktif.');
    }

    if (!order.items || order.items.length === 0) {
      throw new Error('Pesanan tidak memiliki rincian barang.');
    }

    // Recompute live unit prices using existing calculateItemPrice helper matching customer tier
    const txItems: CreateTransactionInput['items'] = [];
    let recalculatedTotal = 0;

    for (const item of order.items) {
      const product = await repo.getProductById(item.product_id);
      if (!product || !product.is_active) {
        throw new Error(`Produk "${item.product_name}" tidak tersedia atau sudah nonaktif.`);
      }

      const qty = roundQuantity(item.qty);
      if (qty <= 0) {
        throw new Error(`Kuantitas "${product.name}" tidak valid.`);
      }

      const { unitPrice, priceType } = calculateItemPrice(product, customer.customer_type);
      const subtotal = Number((qty * unitPrice).toFixed(2));
      recalculatedTotal += subtotal;

      txItems.push({
        product_id: product.id,
        quantity: qty,
        unit_price: unitPrice,
        price_type: priceType,
      });
    }

    recalculatedTotal = Number(recalculatedTotal.toFixed(2));

    const txInput: CreateTransactionInput = {
      customer_id: customer.id,
      cashier_id: ownerId,
      items: txItems,
      discount_amount: 0,
      payment_method: order.payment_method,
      cash_amount: order.payment_method === 'TUNAI' ? recalculatedTotal : 0,
      cash_tendered: order.payment_method === 'TUNAI' ? recalculatedTotal : undefined,
      debt_amount: order.payment_method === 'KASBON' ? recalculatedTotal : 0,
      notes: `Pesanan Portal ${order.order_number}${order.catatan ? ` — ${order.catatan}` : ''}`,
    };

    // Execute existing POS atomic checkout (validates stock & Kasbon Guard, deducts stock, records debt)
    const createdTx = await repo.createTransaction(txInput);

    const processedAt = new Date().toISOString();
    const updatedOrder = await repo.updateOrderStatus(order.id, {
      status: 'SELESAI',
      transaction_id: createdTx.id,
      processed_at: processedAt,
    });

    await recordOrderAuditLog({
      actorId: ownerId,
      actorName: ownerName,
      action: 'ORDER_COMPLETE',
      orderId: order.id,
      oldStatus: order.status,
      newStatus: 'SELESAI',
      orderNumber: order.order_number,
      transactionId: createdTx.id,
    });

    return {
      order: updatedOrder,
      transaction: createdTx,
      alreadyProcessed: false,
    };
  } finally {
    inFlightOrderIds.delete(orderId);
  }
}

/**
 * Rejects/cancels a customer order and writes an audit log entry.
 */
export async function rejectCustomerOrder(params: {
  repo: IDataRepository;
  orderId: string;
  ownerId: string;
  ownerName: string;
  reason?: string;
}): Promise<ICustomerOrder> {
  const { repo, orderId, ownerId, ownerName, reason } = params;

  const order = await repo.getOrderById(orderId);
  if (!order) {
    throw new Error('Pesanan tidak ditemukan.');
  }

  if (order.status === 'SELESAI') {
    throw new Error('Pesanan yang sudah selesai diproses tidak dapat ditolak.');
  }

  if (order.status === 'DIBATALKAN') {
    return order;
  }

  const trimmedReason = reason?.trim() || null;
  const updatedCatatan = trimmedReason
    ? order.catatan
      ? `${order.catatan} | Ditolak: ${trimmedReason}`
      : `Ditolak: ${trimmedReason}`
    : order.catatan ?? null;

  const updatedOrder = await repo.updateOrderStatus(order.id, {
    status: 'DIBATALKAN',
    processed_at: new Date().toISOString(),
    catatan: updatedCatatan,
  });

  await recordOrderAuditLog({
    actorId: ownerId,
    actorName: ownerName,
    action: 'ORDER_REJECT',
    orderId: order.id,
    oldStatus: order.status,
    newStatus: 'DIBATALKAN',
    orderNumber: order.order_number,
    reason: trimmedReason,
  });

  return updatedOrder;
}
