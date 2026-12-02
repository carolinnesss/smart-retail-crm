import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getRepository } from '@/lib/repository';
import { requireOwner, handleAuthError, AuthError } from '@/lib/auth/guards';
import {
  processAndCompleteCustomerOrder,
  rejectCustomerOrder,
} from '@/lib/owner-orders';

export const dynamic = 'force-dynamic';

const PatchOrderSchema = z.object({
  action: z.enum(['complete', 'reject']).optional(),
  status: z.enum(['SELESAI', 'DIBATALKAN']).optional(),
  reason: z.string().max(300, 'Alasan penolakan maksimal 300 karakter.').optional(),
});

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireOwner();
    const repo = getRepository();
    const order = await repo.getOrderById(params.id);

    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Pesanan tidak ditemukan.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: order,
    });
  } catch (error) {
    if (error instanceof AuthError) return handleAuthError(error);
    return NextResponse.json(
      {
        success: false,
        error: (error as { message?: string })?.message || 'Gagal memuat detail pesanan.',
      },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await requireOwner();

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Format body request tidak valid.' },
        { status: 400 }
      );
    }

    const parsed = PatchOrderSchema.safeParse(rawBody);
    if (!parsed.success) {
      const errorMessage = parsed.error.issues.map((i) => i.message).join(', ');
      return NextResponse.json(
        { success: false, error: errorMessage },
        { status: 400 }
      );
    }

    const { action, status, reason } = parsed.data;
    const resolvedAction =
      action ||
      (status === 'SELESAI'
        ? 'complete'
        : status === 'DIBATALKAN'
        ? 'reject'
        : undefined);

    if (!resolvedAction) {
      return NextResponse.json(
        {
          success: false,
          error: "Aksi tidak valid. Gunakan action 'complete' atau 'reject'.",
        },
        { status: 400 }
      );
    }

    const repo = getRepository();

    if (resolvedAction === 'complete') {
      const result = await processAndCompleteCustomerOrder({
        repo,
        orderId: params.id,
        ownerId: session.profile.id,
        ownerName: session.profile.full_name,
      });

      return NextResponse.json({
        success: true,
        already_processed: result.alreadyProcessed,
        data: result.order,
        transaction: result.transaction,
        message: result.alreadyProcessed
          ? `Pesanan ${result.order.order_number} sudah selesai diproses sebelumnya.`
          : `Pesanan ${result.order.order_number} berhasil diproses menjadi transaksi ${result.transaction?.invoice_number || ''}.`,
      });
    }

    const rejected = await rejectCustomerOrder({
      repo,
      orderId: params.id,
      ownerId: session.profile.id,
      ownerName: session.profile.full_name,
      reason,
    });

    return NextResponse.json({
      success: true,
      data: rejected,
      message: `Pesanan ${rejected.order_number} telah ditolak dan dibatalkan.`,
    });
  } catch (error) {
    if (error instanceof AuthError) return handleAuthError(error);
    return NextResponse.json(
      {
        success: false,
        error: (error as { message?: string })?.message || 'Gagal memperbarui pesanan.',
      },
      { status: 400 }
    );
  }
}
