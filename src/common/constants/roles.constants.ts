export const ROLES = {
  SEEKER: 'seeker',
  OWNER: 'owner',
  ADMIN: 'admin',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ROLES_KEY = 'roles';

/**
 * Legacy accounts were created with role 'user' before the seeker/owner
 * split. Treat them as seekers everywhere they are read.
 */
export function normalizeRole(role: string | undefined): Role {
  if (role === ROLES.OWNER || role === ROLES.ADMIN) {
    return role;
  }
  return ROLES.SEEKER;
}
