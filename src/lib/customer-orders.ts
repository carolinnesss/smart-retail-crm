import {
  CreateCustomerOrderInput,
  ICustomer,
  IProduct,
  OrderPaymentMethod,
} from './types';
import {
  computeEstimationLineSubtotal,
  projectProductForCustomer,
} from './customer-catalog';
import { formatDecimalQty, formatIDR } from './formatters';
import { roundQuantity } from './pricing';

export const MAX_PENDING_NEW_ORDERS = 5;

export interface PreparedOrderItem {
  product_id: string;
  product_name: string;
  unit: string;
  qty: number;
  unit_price: number;
  subtotal: number;
}

export interface PreparedCustomerOrder {
  payment_method: OrderPaymentMethod;
  total: number;
  catatan: string | null;
  items: PreparedOrderItem[];
}

/**
 * Returns YYYYMMDD in Asia/Jakarta timezone for PSN-YYYYMMDD-nnn order numbering.
 */
export function getOrderDateStamp(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(date)
    .replace(/-/g, '');
}

/**
 * Formats an order number as PSN-YYYYMMDD-nnn.
 */
export function formatCustomerOrderNumber(
  dateStamp: string,
  sequence: number
): string {
  return `PSN-${dateStamp}-${String(Math.max(1, sequence)).padStart(3, '0')}`;
}

/**
 * Computes the next sequential order number suffix for a given YYYYMMDD date stamp.
 */
export function computeNextOrderSequence(
  existingOrderNumbers: string[],
  dateStamp: string
): number {
  const prefix = `PSN-${dateStamp}-`;
  let maxSeq = 0;

  for (const num of existingOrderNumbers) {
    if (typeof num !== 'string' || !num.startsWith(prefix)) continue;
    const suffix = num.slice(prefix.length);
    const parsed = parseInt(suffix, 10);
    if (!isNaN(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }

  return maxSeq + 1;
}

/**
 * Validates and recalculates a customer portal order purely on the server:
 * - Enforces maximum 5 BARU orders per customer
 * - Aggregates duplicate product rows and checks live stock ceiling
 * - Recomputes unit prices strictly from database product & customer tier
 * - Validates KASBON credit limit (without recording debt or decrementing stock)
 */
export function prepareCustomerOrder(params: {
  customer: ICustomer | null;
  products: IProduct[];
  activeNewOrdersCount: number;
  input: CreateCustomerOrderInput;
}): PreparedCustomerOrder {
  const { customer, products, activeNewOrdersCount, input } = params;

  if (!customer || !customer.is_active) {
    throw new Error('Profil pelanggan aktif tidak ditemukan.');
  }

  if (activeNewOrdersCount >= MAX_PENDING_NEW_ORDERS) {
    throw new Error(
      `Anda sudah memiliki ${MAX_PENDING_NEW_ORDERS} pesanan berstatus BARU yang menunggu konfirmasi pemilik toko. Harap tunggu diproses sebelum membuat pesanan baru.`
    );
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Daftar barang pesanan tidak boleh kosong.');
  }

  // Aggregate quantities by product_id in case browser payload has duplicate entries
  const aggregatedQty = new Map<string, number>();
  for (const rawItem of input.items) {
    const prodId = (rawItem.product_id || '').trim();
    if (!prodId) {
      throw new Error('ID produk pesanan tidak valid.');
    }
    const cleanQty = roundQuantity(Number(rawItem.qty));
    if (cleanQty <= 0) {
      throw new Error('Jumlah setiap barang harus lebih besar dari 0.');
    }
    const prevQty = aggregatedQty.get(prodId) || 0;
    aggregatedQty.set(prodId, roundQuantity(prevQty + cleanQty));
  }

  const productById = new Map<string, IProduct>();
  for (const prod of products) {
    productById.set(prod.id, prod);
  }

  const preparedItems: PreparedOrderItem[] = [];
  let orderTotal = 0;

  for (const [productId, qty] of Array.from(aggregatedQty.entries())) {
    const product = productById.get(productId);
    if (!product || !product.is_active) {
      throw new Error('Salah satu produk pada pesanan tidak tersedia atau sudah nonaktif.');
    }

    if (product.stock_quantity <= 0) {
      throw new Error(`Stok "${product.name}" sedang habis.`);
    }

    if (qty > product.stock_quantity) {
      throw new Error(
        `Jumlah "${product.name}" (${formatDecimalQty(qty, product.unit)}) melebihi stok toko yang tersedia (${formatDecimalQty(product.stock_quantity, product.unit)}).`
      );
    }

    const projected = projectProductForCustomer(product, customer.customer_type);
    const unitPrice = projected.applied_price;
    const subtotal = computeEstimationLineSubtotal(qty, unitPrice);

    orderTotal += subtotal;
    preparedItems.push({
      product_id: product.id,
      product_name: product.name,
      unit: product.unit,
      qty,
      unit_price: unitPrice,
      subtotal,
    });
  }

  const paymentMethod: OrderPaymentMethod =
    input.payment_method === 'KASBON' ? 'KASBON' : 'TUNAI';

  if (paymentMethod === 'KASBON') {
    const maxLimit = Math.max(0, Number(customer.max_credit_limit) || 0);
    const currentDebt = Math.max(0, Number(customer.current_debt) || 0);
    const remainingCredit = Math.max(0, maxLimit - currentDebt);

    if (maxLimit <= 0) {
      throw new Error(
        `Pengajuan kasbon ditolak karena akun Anda belum memiliki plafon kredit. Sisa plafon kasbon Anda: ${formatIDR(0)}.`
      );
    }

    if (currentDebt + orderTotal > maxLimit) {
      throw new Error(
        `Total pesanan (${formatIDR(orderTotal)}) ditambah kasbon aktif melebihi plafon kredit Anda. Sisa plafon kasbon saat ini: ${formatIDR(remainingCredit)}.`
      );
    }
  }

  const trimmedNotes =
    typeof input.catatan === 'string' && input.catatan.trim().length > 0
      ? input.catatan.trim().slice(0, 500)
      : null;

  return {
    payment_method: paymentMethod,
    total: orderTotal,
    catatan: trimmedNotes,
    items: preparedItems,
  };
}
