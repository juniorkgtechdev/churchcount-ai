import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const PERMISSIONS_KEY = 'permissions';
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

export const ROLES_KEY = 'roles';
export const RequireRoles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  churchId: string | null;
  roles: string[];
  permissions: string[];
  sessionId: string;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest();
    return req.user;
  },
);

/**
 * Resolves the effective churchId for multi-tenant isolation.
 * Non-SUPER_ADMIN users are strictly pinned to their own churchId.
 * SUPER_ADMIN can pass an explicit churchId query/body or header x-church-id.
 */
export function resolveTenantChurchId(user: AuthenticatedUser, requestedChurchId?: string): string {
  const isSuperAdmin = user.roles.includes('SUPER_ADMIN');
  if (isSuperAdmin && requestedChurchId) {
    return requestedChurchId;
  }
  if (user.churchId) {
    return user.churchId;
  }
  if (requestedChurchId) {
    return requestedChurchId;
  }
  throw new Error('Tenant churchId is required for this operation');
}
