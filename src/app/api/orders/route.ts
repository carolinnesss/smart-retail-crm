import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/repository';
import { requireOwner, handleAuthError, AuthError } from '@/lib/auth/guards';
import { OrderStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const VALID_STATUSES: OrderStatus[] = ['BARU', 'DIPROSES', 'SELESAI', 'DIBATALKAN'];

export async function GET(request: NextRequest) {
  try {
    await requireOwner();

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get('status') as OrderStatus | null;
    const statusFilter =
      statusParam && VALID_STATUSES.includes(statusParam) ? statusParam : undefined;

    const repo = getRepository();
    const allOrders = await repo.getAllOrders();

    const counts = {
      ALL: allOrders.length,
      BARU: allOrders.filter((o) => o.status === 'BARU').length,
      DIPROSES: allOrders.filter((o) => o.status === 'DIPROSES').length,
      SELESAI: allOrders.filter((o) => o.status === 'SELESAI').length,
      DIBATALKAN: allOrders.filter((o) => o.status === 'DIBATALKAN').length,
    };

    const filteredOrders = statusFilter
      ? allOrders.filter((o) => o.status === statusFilter)
      : allOrders;

    return NextResponse.json({
      success: true,
      data: filteredOrders,
      counts,
    });
  } catch (error) {
    if (error instanceof AuthError) return handleAuthError(error);
    return NextResponse.json(
      {
        success: false,
        error: (error as { message?: string })?.message || 'Gagal memuat daftar pesanan masuk.',
      },
      { status: 500 }
    );
  }
}
