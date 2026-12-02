export const SESSION_EXPIRED_MESSAGE = 'Sesi berakhir, silakan login lagi';

export const OWNER_ROUTE_PREFIXES = [
  '/dashboard',
  '/pos',
  '/pesanan',
  '/crm',
  '/persetujuan',
  '/radar',
  '/inventory',
  '/audit',
  '/change-password',
];

/**
 * Checks whether a pathname belongs to a known Owner backoffice route.
 */
export function isKnownOwnerRoute(pathname: string): boolean {
  return OWNER_ROUTE_PREFIXES.some(
    (route) => pathname === route || pathname.startsWith(route + '/')
  );
}

/**
 * Sanitizes ?next= redirect parameter so only internal paths starting with '/' are permitted.
 * Prevents open redirects (e.g. 'https://evil.com', '//evil.com', '/\evil.com') and login loops.
 */
export function sanitizeNextPath(nextParam: string | null | undefined): string | null {
  if (!nextParam || typeof nextParam !== 'string') {
    return null;
  }

  const trimmed = nextParam.trim();
  if (!trimmed.startsWith('/')) {
    return null;
  }
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null;
  }
  if (
    trimmed === '/login' ||
    trimmed.startsWith('/login?') ||
    trimmed === '/kasir/login' ||
    trimmed.startsWith('/kasir/login?')
  ) {
    return null;
  }

  return trimmed;
}

/**
 * Builds the /login redirect URL preserving ?next= for valid internal paths.
 */
export function buildLoginRedirectUrl(currentPath?: string | null): string {
  const safeNext = sanitizeNextPath(currentPath);
  return safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : '/login';
}
