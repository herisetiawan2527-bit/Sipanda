export const NIP_AUTH_EMAIL_DOMAIN = 'nip.sipanda.id';
export const DEFAULT_NIP_PASSWORD = '12345';

export function normalizeNip(rawNip: string): string {
  return (rawNip || '').replace(/\D+/g, '');
}

export function nipToAuthEmail(rawNip: string): string {
  const digits = normalizeNip(rawNip);
  if (!digits) return '';
  return `${digits}@${NIP_AUTH_EMAIL_DOMAIN}`;
}

export function extractNipFromAuthEmail(email?: string | null): string {
  if (!email) return '';
  const lower = email.trim().toLowerCase();
  const suffix = `@${NIP_AUTH_EMAIL_DOMAIN}`;
  if (!lower.endsWith(suffix)) return '';
  return lower.slice(0, -suffix.length);
}

export function isNipAuthEmail(email?: string | null): boolean {
  return extractNipFromAuthEmail(email).length >= 6;
}

/**
 * Firebase Auth Email/Password enforces at least 6 characters.
 * Deterministically maps user-entered passcodes (such as "12345") so Firebase
 * stores a compliant credential while BP/BPP users type "12345" directly.
 */
export function toFirebaseNipPassword(rawPassword: string): string {
  const trimmed = (rawPassword || '').trim();
  return `sipanda#${trimmed}`;
}
