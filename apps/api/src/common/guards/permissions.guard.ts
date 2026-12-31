import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedUser, PERMISSIONS_KEY, ROLES_KEY } from '../decorators/auth.decorators';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPerms = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredPerms?.length && !requiredRoles?.length) return true;

    const req = context.switchToHttp().getRequest();
    const user: AuthenticatedUser | undefined = req.user;
    if (!user) {
      throw new ForbiddenException('Usuário não autenticado');
    }

    if (user.roles.includes('SUPER_ADMIN')) return true;

    if (requiredRoles?.length) {
      const hasRole = requiredRoles.some((r) => user.roles.includes(r));
      if (!hasRole) {
        throw new ForbiddenException(`Perfil necessário: ${requiredRoles.join(' ou ')}`);
      }
    }

    if (requiredPerms?.length) {
      const hasAll = requiredPerms.every((p) => user.permissions.includes(p));
      if (!hasAll) {
        throw new ForbiddenException(`Permissão insuficiente: ${requiredPerms.join(', ')}`);
      }
    }

    return true;
  }
}
