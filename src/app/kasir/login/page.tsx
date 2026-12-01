import { redirect } from 'next/navigation';
import { buildLoginRedirectUrl } from '@/lib/auth/redirect';

export default function LegacyKasirLoginRedirectPage({
  searchParams,
}: {
  searchParams?: { next?: string };
}) {
  redirect(buildLoginRedirectUrl(searchParams?.next));
}
