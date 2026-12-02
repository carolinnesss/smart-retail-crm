import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getRepository } from '@/lib/repository';
import { requireCustomer, handleAuthError, AuthError } from '@/lib/auth/guards';

export const dynamic = 'force-dynamic';

const CreateCustomerOrderSchema = z.object({
  payment_method: z.enum(['TUNAI', 'KASBON'], {
    errorMap: () => ({ message: 'Metode pembayaran harus TUNAI atau KASBON.' }),
  }),
  catatan: z.string().max(500, 'Catatan maksimal 500 karakter.').optional().nullable(),
  items: z
    .array(
      z.object({
        product_id: z.string().min(1, 'ID produk wajib diisi.'),
        qty: z.coerce.number().positive('Jumlah barang harus lebih dari 0.'),
      })
    )
    .min(1, 'Daftar barang pesanan tidak boleh kosong.'),
});

export async function GET() {
  try {
    const session = await requireCustomer();

    if (!session.customerId) {
      return NextResponse.json({
        success: true,
        data: [],
      });
    }

    const repo = getRepository();
    // Strictly scoped to authenticated session customerId (IDOR guard)
    const orders = await repo.getCustomerOrders(session.customerId);

    return NextResponse.json({
      success: true,
      data: orders,
    });
  } catch (error) {
    if (error instanceof AuthError) return handleAuthError(error);
    return NextResponse.json(
      {
        success: false,
        error:
          (error as { message?: string })?.message || 'Gagal memuat daftar pesanan.',
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireCustomer();

    if (!session.customerId) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Profil pelanggan toko belum terhubung. Silakan hubungi pemilik toko.',
        },
        { status: 403 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Format data pesanan tidak valid.' },
        { status: 400 }
      );
    }

    const parsed = CreateCustomerOrderSchema.safeParse(rawBody);
    if (!parsed.success) {
      const errorMessage = parsed.error.issues.map((i) => i.message).join(', ');
      return NextResponse.json(
        { success: false, error: errorMessage },
        { status: 400 }
      );
    }

    const repo = getRepository();
    // customer_id strictly derived from verified server session, NEVER request body
    const order = await repo.createCustomerOrder({
      customer_id: session.customerId,
      payment_method: parsed.data.payment_method,
      catatan: parsed.data.catatan ?? null,
      items: parsed.data.items,
    });

    return NextResponse.json(
      {
        success: true,
        data: order,
        message: `Pesanan ${order.order_number} berhasil disimpan.`,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof AuthError) return handleAuthError(error);
    return NextResponse.json(
      {
        success: false,
        error:
          (error as { message?: string })?.message || 'Gagal menyimpan pesanan.',
      },
      { status: 400 }
    );
  }
}
