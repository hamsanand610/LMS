import { Injectable } from '@nestjs/common';
import type {
  AccessRequestSummary,
  ApproveAccessRequestInput,
  CreateAccessRequestInput,
  RejectAccessRequestInput,
} from '@lms/shared';
import { AuditService } from '../../core/audit/audit.service.js';
import type { AuthUser } from '../../core/auth/auth-user.js';
import { ConflictError, DomainRuleError, NotFoundError } from '../../core/http/errors.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { TenantService } from '../../core/tenant/tenant.service.js';
import { UsersService } from './users.service.js';

@Injectable()
export class AccessRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
  ) {}

  async create(input: CreateAccessRequestInput): Promise<AccessRequestSummary> {
    const org = await this.tenant.getOrganization();
    const email = input.email.toLowerCase().trim();

    const existingUser = await this.prisma.user.findFirst({
      where: { email },
      select: { id: true },
    });
    if (existingUser) {
      throw new ConflictError(
        'An account with this email already exists. Please sign in or use Forgot password.',
        'email_taken',
      );
    }

    const existingPending = await this.prisma.accessRequest.findFirst({
      where: { organizationId: org.id, email, status: 'pending' },
      select: { id: true },
    });
    if (existingPending) {
      throw new ConflictError(
        'A request with this email is already waiting for administrator approval.',
        'request_pending',
      );
    }

    const created = await this.prisma.accessRequest.create({
      data: {
        organizationId: org.id,
        name: input.name.trim(),
        email,
        requestedRole: input.requestedRole,
        note: input.note?.trim() || null,
        status: 'pending',
      },
    });

    await this.audit.record({
      action: 'access_requests.submitted',
      resourceType: 'access_request',
      resourceId: created.id,
      after: { email, name: created.name, requestedRole: created.requestedRole },
    });

    return toSummary(created);
  }

  async list(status?: 'pending' | 'approved' | 'rejected'): Promise<AccessRequestSummary[]> {
    const org = await this.tenant.getOrganization();
    const rows = await this.prisma.accessRequest.findMany({
      where: {
        organizationId: org.id,
        ...(status ? { status } : {}),
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return rows.map(toSummary);
  }

  async approve(
    id: string,
    input: ApproveAccessRequestInput,
    actor: AuthUser,
  ): Promise<AccessRequestSummary> {
    const request = await this.findOrThrow(id);
    if (request.status !== 'pending') {
      throw new DomainRuleError(
        'This access request has already been reviewed.',
        'already_reviewed',
      );
    }
    const roleKeys = input.roleKeys?.length ? input.roleKeys : [request.requestedRole];
    const invitedUser = await this.users.invite(
      {
        name: request.name,
        email: request.email,
        roleKeys,
      },
      actor,
    );

    const updated = await this.prisma.accessRequest.update({
      where: { id: request.id },
      data: {
        status: 'approved',
        reviewedById: actor.id,
        reviewedAt: new Date(),
        createdUserId: invitedUser.id,
      },
    });

    await this.audit.record({
      action: 'access_requests.approved',
      resourceType: 'access_request',
      resourceId: updated.id,
      after: { email: updated.email, roleKeys, createdUserId: invitedUser.id },
    });

    return toSummary(updated);
  }

  async reject(
    id: string,
    input: RejectAccessRequestInput,
    actor: AuthUser,
  ): Promise<AccessRequestSummary> {
    const request = await this.findOrThrow(id);
    if (request.status !== 'pending') {
      throw new DomainRuleError(
        'This access request has already been reviewed.',
        'already_reviewed',
      );
    }

    const updated = await this.prisma.accessRequest.update({
      where: { id: request.id },
      data: {
        status: 'rejected',
        reviewedById: actor.id,
        reviewedAt: new Date(),
        reviewNote: input.reviewNote?.trim() || null,
      },
    });

    await this.audit.record({
      action: 'access_requests.rejected',
      resourceType: 'access_request',
      resourceId: updated.id,
      after: { email: updated.email, reviewNote: updated.reviewNote },
    });

    return toSummary(updated);
  }

  private async findOrThrow(id: string) {
    const org = await this.tenant.getOrganization();
    const row = await this.prisma.accessRequest.findFirst({
      where: { id, organizationId: org.id },
    });
    if (!row) throw new NotFoundError('Access request not found');
    return row;
  }
}

function toSummary(row: {
  id: string;
  name: string;
  email: string;
  requestedRole: string;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewedAt: Date | null;
  reviewNote: string | null;
  createdUserId: string | null;
  createdAt: Date;
}): AccessRequestSummary {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    requestedRole: row.requestedRole,
    note: row.note,
    status: row.status,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewNote: row.reviewNote,
    createdUserId: row.createdUserId,
    createdAt: row.createdAt.toISOString(),
  };
}
