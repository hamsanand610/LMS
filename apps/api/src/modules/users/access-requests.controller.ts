import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  approveAccessRequestSchema,
  createAccessRequestSchema,
  rejectAccessRequestSchema,
  type ApproveAccessRequestInput,
  type CreateAccessRequestInput,
  type RejectAccessRequestInput,
} from '@lms/shared';
import type { AuthUser } from '../../core/auth/auth-user.js';
import {
  CurrentUser,
  DisallowInDemo,
  ModuleScope,
  Public,
  RequirePermission,
} from '../../core/auth/decorators.js';
import { RateLimit } from '../../core/rate-limit/rate-limit.decorator.js';
import { AccessRequestsService } from './access-requests.service.js';

const listQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
});
const idSchema = z.uuid();

@ApiTags('users')
@Controller('access-requests')
@ModuleScope('users')
export class AccessRequestsController {
  constructor(private readonly requests: AccessRequestsService) {}

  @Public()
  @RateLimit({ points: 10, durationSec: 600, keyBy: 'ip' })
  @Post()
  create(@Body({ schema: createAccessRequestSchema }) body: CreateAccessRequestInput) {
    return this.requests.create(body);
  }

  @RequirePermission('users:read')
  @Get()
  list(@Query({ schema: listQuerySchema }) query: z.infer<typeof listQuerySchema>) {
    return this.requests.list(query.status);
  }

  @RequirePermission('users:manage')
  @DisallowInDemo('Approving real access requests is unavailable in demo mode.')
  @Post(':id/approve')
  @HttpCode(200)
  approve(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: approveAccessRequestSchema }) body: ApproveAccessRequestInput,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.requests.approve(id, body, actor);
  }

  @RequirePermission('users:manage')
  @DisallowInDemo('Rejecting real access requests is unavailable in demo mode.')
  @Post(':id/reject')
  @HttpCode(200)
  reject(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: rejectAccessRequestSchema }) body: RejectAccessRequestInput,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.requests.reject(id, body, actor);
  }
}
