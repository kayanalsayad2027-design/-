export const APP_OWNER_EMAILS = [
  'kayanalsayad2027@gmail.com',
  'www.majdalsayad2018@gmail.com',
] as const;

export function normalizeEmail(email?: string | null): string {
  return (email ?? '').trim().toLowerCase();
}

export function isAppOwnerEmail(email?: string | null): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  return (APP_OWNER_EMAILS as readonly string[]).includes(normalized);
}
