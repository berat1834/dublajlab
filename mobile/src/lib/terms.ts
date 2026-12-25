import type { User } from '@/types';

/** backend/models_db.py ve frontend/src/lib/terms.ts ile aynı değer. Değişince herkese yeniden sorulur. */
export const TERMS_VERSION = '2026-12-25';

/** Giriş yapanın onayı sunucuda, misafirinki bu telefonda tutulur. */
export function needsTerms(user: Pick<User, 'terms_accepted'> | null, guestVersion: string | null): boolean {
  // Eski bir sunucu bu alanı göndermez; kimse engellenmemeli.
  if (user) return user.terms_accepted === false;
  return guestVersion !== TERMS_VERSION;
}
