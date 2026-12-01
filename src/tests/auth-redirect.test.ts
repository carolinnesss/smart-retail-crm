import { describe, it, expect } from 'vitest';
import {
  sanitizeNextPath,
  buildLoginRedirectUrl,
  isKnownOwnerRoute,
  SESSION_EXPIRED_MESSAGE,
} from '@/lib/auth/redirect';

describe('Auth Redirect & Shell Route Guards', () => {
  it('allows valid internal paths starting with single slash', () => {
    expect(sanitizeNextPath('/dashboard')).toBe('/dashboard');
    expect(sanitizeNextPath('/inventory?lowStock=true')).toBe('/inventory?lowStock=true');
    expect(sanitizeNextPath('/crm/123')).toBe('/crm/123');
  });

  it('rejects external URLs, protocol-relative URLs, backslashes, and login loops', () => {
    expect(sanitizeNextPath('https://evil.com')).toBeNull();
    expect(sanitizeNextPath('http://evil.com/dashboard')).toBeNull();
    expect(sanitizeNextPath('//evil.com')).toBeNull();
    expect(sanitizeNextPath('/\\evil.com')).toBeNull();
    expect(sanitizeNextPath('javascript:alert(1)')).toBeNull();
    expect(sanitizeNextPath('/login')).toBeNull();
    expect(sanitizeNextPath('/login?next=/dashboard')).toBeNull();
    expect(sanitizeNextPath('/kasir/login')).toBeNull();
    expect(sanitizeNextPath('')).toBeNull();
    expect(sanitizeNextPath(null)).toBeNull();
  });

  it('builds /login redirect URL cleanly', () => {
    expect(buildLoginRedirectUrl('/inventory')).toBe('/login?next=%2Finventory');
    expect(buildLoginRedirectUrl('https://evil.com')).toBe('/login');
    expect(buildLoginRedirectUrl(undefined)).toBe('/login');
  });

  it('identifies known owner routes vs unknown 404 or public routes', () => {
    expect(isKnownOwnerRoute('/dashboard')).toBe(true);
    expect(isKnownOwnerRoute('/pos')).toBe(true);
    expect(isKnownOwnerRoute('/crm/abc-123')).toBe(true);
    expect(isKnownOwnerRoute('/inventory')).toBe(true);
    expect(isKnownOwnerRoute('/radar')).toBe(true);
    expect(isKnownOwnerRoute('/audit')).toBe(true);
    expect(isKnownOwnerRoute('/persetujuan')).toBe(true);
    expect(isKnownOwnerRoute('/change-password')).toBe(true);

    expect(isKnownOwnerRoute('/')).toBe(false);
    expect(isKnownOwnerRoute('/login')).toBe(false);
    expect(isKnownOwnerRoute('/kasir/login')).toBe(false);
    expect(isKnownOwnerRoute('/pelanggan/portal')).toBe(false);
    expect(isKnownOwnerRoute('/halaman-tidak-ada-404')).toBe(false);
  });

  it('uses clear Indonesian session expired message', () => {
    expect(SESSION_EXPIRED_MESSAGE).toBe('Sesi berakhir, silakan login lagi');
  });
});
