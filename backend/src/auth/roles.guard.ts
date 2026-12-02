import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AuthUser, PERMISSIONS_KEY, ROLES_KEY } from './decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPerms = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles?.length && !requiredPerms?.length) return true;

    const { user }: { user?: AuthUser } = context.switchToHttp().getRequest();
    if (!user) throw new ForbiddenException('Missing user context');

    if (requiredRoles?.length && !requiredRoles.includes(user.role)) {
      throw new ForbiddenException(`Role ${user.role} is not permitted for this operation`);
    }

    if (
      requiredPerms?.length &&
      user.role !== UserRole.SUPER_ADMIN &&
      user.role !== UserRole.COLLEGE_ADMIN
    ) {
      const hasAll = requiredPerms.every((p) => user.permissions.includes(p));
      if (!hasAll) {
        throw new ForbiddenException('Missing required granular permission');
      }
    }

    return true;
  }
}
