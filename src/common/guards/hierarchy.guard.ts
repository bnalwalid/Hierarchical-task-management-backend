import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { AccessControlService } from '../access-control/access-control.service';
import { RESOURCE_KEY, ResourceMeta } from '../decorators/resource.decorator';
import { AuthenticatedUser } from '../../auth/jwt.strategy';

@Injectable()
export class HierarchyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessControl: AccessControlService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.get<ResourceMeta | undefined>(RESOURCE_KEY, ctx.getHandler());
    if (!meta) {
      return true;
    }

    const req = ctx.switchToHttp().getRequest();
    const user = req.user as AuthenticatedUser;

    if (user.role === Role.ADMIN) {
      return true;
    }

    // Route param covers read/update/delete on the resource itself; body
    // fallback covers create endpoints where the parent id (e.g. the
    // departmentId a new project hangs off) travels in the payload.
    const resourceId = req.params[meta.param] ?? req.body?.[meta.param];
    if (!resourceId) {
      throw new ForbiddenException(`Missing ${meta.param} for ${meta.type} access check`);
    }

    const allowed = await this.accessControl.canAccess(meta.type, user.id, resourceId);

    if (!allowed) {
      throw new ForbiddenException(
        `You do not have access to this ${meta.type} through the organization hierarchy`,
      );
    }

    return true;
  }
}
