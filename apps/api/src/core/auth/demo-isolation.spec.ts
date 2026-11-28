import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DEMO_ADMIN_EMAIL, DEMO_ORG_KEY } from './auth-user.js';
import { DISALLOW_IN_DEMO_KEY } from './decorators.js';
import { DemoGuard } from './demo.guard.js';
import { ForbiddenError } from '../http/errors.js';
import { runWithRequestContext } from '../http/request-context.js';
import { TenantService } from '../tenant/tenant.service.js';
import { EmailService } from '../email/email.service.js';

function makeContext(isDemo: boolean, disallowReason?: string): ExecutionContext {
  const handler = () => undefined;
  const cls = class {};
  if (disallowReason) {
    Reflect.defineMetadata(DISALLOW_IN_DEMO_KEY, disallowReason, handler);
  }
  return {
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({
      getRequest: () => ({ user: { id: 'u1', isDemo } }),
    }),
  } as unknown as ExecutionContext;
}

describe('Demo isolation guards and services', () => {
  it('DemoGuard blocks restricted endpoints for demo sessions and allows normal sessions', () => {
    const guard = new DemoGuard(new Reflector());

    expect(guard.canActivate(makeContext(false, 'Blocked in demo'))).toBe(true);
    expect(guard.canActivate(makeContext(true))).toBe(true);
    expect(() => guard.canActivate(makeContext(true, 'Blocked in demo'))).toThrow(ForbiddenError);
  });

  it('TenantService isolates demo and production organisations and rejects mismatches', async () => {
    const prodOrg = {
      id: 'org-prod',
      key: 'si-academy',
      name: 'SI Academy',
      timezone: 'Asia/Kolkata',
      locale: 'en-IN',
    };
    const demoOrg = {
      id: 'org-demo',
      key: DEMO_ORG_KEY,
      name: 'SI Academy (Demo)',
      timezone: 'Asia/Kolkata',
      locale: 'en-IN',
    };

    const prisma = {
      organization: {
        findUnique: vi.fn(({ where }: { where: { id?: string; key?: string } }) => {
          if (where.id === prodOrg.id || where.key === prodOrg.key) return Promise.resolve(prodOrg);
          if (where.id === demoOrg.id || where.key === demoOrg.key) return Promise.resolve(demoOrg);
          return Promise.resolve(null);
        }),
      },
    };
    const tenant = new TenantService(prisma as never, { CLIENT_KEY: 'si-academy' } as never);

    // Background / unauthenticated falls back to CLIENT_KEY
    await expect(tenant.getOrganization()).resolves.toMatchObject({ key: 'si-academy' });

    // Demo request resolves demo org
    await runWithRequestContext(
      {
        requestId: 'r1',
        ip: null,
        userAgent: null,
        userId: 'demo-1',
        organizationId: demoOrg.id,
        isDemo: true,
        cookieAuth: false,
      },
      async () => {
        await expect(tenant.getOrganization()).resolves.toMatchObject({ key: DEMO_ORG_KEY });
      },
    );

    // Demo request with production orgId is rejected
    await runWithRequestContext(
      {
        requestId: 'r2',
        ip: null,
        userAgent: null,
        userId: 'demo-1',
        organizationId: prodOrg.id,
        isDemo: true,
        cookieAuth: false,
      },
      async () => {
        await expect(tenant.getOrganization()).rejects.toThrow(ForbiddenError);
      },
    );

    // Normal request with demo orgId is rejected
    await runWithRequestContext(
      {
        requestId: 'r3',
        ip: null,
        userAgent: null,
        userId: 'user-1',
        organizationId: demoOrg.id,
        isDemo: false,
        cookieAuth: false,
      },
      async () => {
        await expect(tenant.getOrganization()).rejects.toThrow(ForbiddenError);
      },
    );
  });

  it('EmailService suppresses email queueing and sending in demo mode', async () => {
    const driver = { send: vi.fn().mockResolvedValue({ id: 'msg-1' }), healthCheck: vi.fn() };
    const jobs = { register: vi.fn(), enqueue: vi.fn().mockResolvedValue('job-1') };
    const email = new EmailService(driver as never, jobs as never);

    await runWithRequestContext(
      {
        requestId: 'r4',
        ip: null,
        userAgent: null,
        userId: 'demo-1',
        organizationId: 'org-demo',
        isDemo: true,
        cookieAuth: false,
      },
      async () => {
        await email.queue({ to: DEMO_ADMIN_EMAIL, subject: 'Test', html: '<p>Hi</p>', text: 'Hi' });
        await email.sendNow({
          to: DEMO_ADMIN_EMAIL,
          subject: 'Test',
          html: '<p>Hi</p>',
          text: 'Hi',
        });
      },
    );

    expect(jobs.enqueue).not.toHaveBeenCalled();
    expect(driver.send).not.toHaveBeenCalled();

    await runWithRequestContext(
      {
        requestId: 'r5',
        ip: null,
        userAgent: null,
        userId: 'user-1',
        organizationId: 'org-prod',
        isDemo: false,
        cookieAuth: false,
      },
      async () => {
        await email.queue({
          to: 'user@example.com',
          subject: 'Real',
          html: '<p>Hi</p>',
          text: 'Hi',
        });
      },
    );

    expect(jobs.enqueue).toHaveBeenCalledTimes(1);
  });
});
