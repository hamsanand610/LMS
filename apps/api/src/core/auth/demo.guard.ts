import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ForbiddenError } from '../http/errors.js';
import type { AuthUser } from './auth-user.js';
import { DISALLOW_IN_DEMO_KEY } from './decorators.js';

/**
 * Blocks demo sessions from executing operations with real-world, external, or global side effects
 * (email delivery, S3 uploads, account invitations, external integrations, global settings).
 */
@Injectable()
export class DemoGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    if (!req.user?.isDemo) return true;

    const reason = this.reflector.getAllAndOverride<string | undefined>(DISALLOW_IN_DEMO_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (reason) {
      throw new ForbiddenError(reason, 'demo_restricted');
    }
    return true;
  }
}
