import type { UserRole } from '../types';

/** Platform administrator/creator permissions, never inferred from the APK edition. */
export function canCreateSchools(role: UserRole | null | undefined): boolean {
  return role === 'creator' || role === 'admin';
}
