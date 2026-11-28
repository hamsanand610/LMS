import { Inject, Injectable } from '@nestjs/common';
import { DEMO_ORG_KEY } from '../auth/auth-user.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import { ForbiddenError } from '../http/errors.js';
import { getRequestContext } from '../http/request-context.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface OrganizationContext {
  id: string;
  key: string;
  name: string;
  timezone: string;
  locale: string;
}

/**
 * Resolves the active organisation for the current request (primary deployment tenant by default,
 * or the isolated demo organisation when the request is authenticated in demo mode).
 */
@Injectable()
export class TenantService {
  private readonly byId = new Map<string, OrganizationContext>();
  private defaultOrgId: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async getOrganization(): Promise<OrganizationContext> {
    const reqCtx = getRequestContext();
    if (reqCtx?.organizationId) {
      let org = this.byId.get(reqCtx.organizationId);
      if (!org) {
        const row = await this.prisma.organization.findUnique({
          where: { id: reqCtx.organizationId },
        });
        if (!row) {
          throw new Error(`Organisation "${reqCtx.organizationId}" does not exist.`);
        }
        org = {
          id: row.id,
          key: row.key,
          name: row.name,
          timezone: row.timezone,
          locale: row.locale,
        };
        this.byId.set(org.id, org);
      }
      if (reqCtx.isDemo && org.key !== DEMO_ORG_KEY) {
        throw new ForbiddenError('Demo sessions cannot access production organisation data.');
      }
      if (!reqCtx.isDemo && org.key === DEMO_ORG_KEY) {
        throw new ForbiddenError('Standard sessions cannot access the demo organisation.');
      }
      return org;
    }

    if (this.defaultOrgId) {
      const cached = this.byId.get(this.defaultOrgId);
      if (cached) return cached;
    }
    const org = await this.prisma.organization.findUnique({
      where: { key: this.config.CLIENT_KEY },
    });
    if (!org) {
      throw new Error(
        `Organisation "${this.config.CLIENT_KEY}" does not exist. Run "pnpm db:seed" to create it (CLIENT_KEY selects the client overlay).`,
      );
    }
    const context: OrganizationContext = {
      id: org.id,
      key: org.key,
      name: org.name,
      timezone: org.timezone,
      locale: org.locale,
    };
    this.defaultOrgId = context.id;
    this.byId.set(context.id, context);
    return context;
  }

  invalidate(): void {
    this.byId.clear();
    this.defaultOrgId = null;
  }
}
