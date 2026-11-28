import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { MeResponse } from '@lms/shared';
import { DEMO_ADMIN_EMAIL, DEMO_ORG_KEY } from '../src/core/auth/auth-user.js';
import { createTestApp } from './setup/app.js';
import { Session } from './setup/http.js';
import { TEST_ACCOUNTS } from './setup/seed-users.js';

function extractCsrf(headers: Record<string, unknown>): string {
  const cookies = headers['set-cookie'];
  if (!Array.isArray(cookies)) return '';
  const csrf = cookies.find((c): c is string => typeof c === 'string' && c.startsWith('lms_csrf='));
  return csrf?.split(';')[0]?.split('=')[1] ?? '';
}

describe('Dedicated Demo Super Admin & isolation (e2e)', () => {
  let app: INestApplication;
  const password = inject('password');

  beforeAll(async () => {
    app = await createTestApp();
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  it('establishes an isolated Demo Super Admin session without credentials and is idempotent', async () => {
    const server = app.getHttpServer();
    const agent = request.agent(server);
    const res = await agent.post('/api/v1/auth/demo').expect(200);
    expect(res.body.isDemo).toBe(true);
    expect(res.body.user.email).toBe(DEMO_ADMIN_EMAIL);

    // Repeated demo login works cleanly without duplicating seeded records
    const repeat = await agent.post('/api/v1/auth/demo').expect(200);
    const repeatCsrf = extractCsrf(repeat.headers);

    // Refreshing a demo session preserves the isolated demo identity and organisation
    await agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', repeatCsrf).expect(200);

    const me = await agent.get('/api/v1/me').expect(200);
    const body = me.body as MeResponse;
    expect(body.isDemo).toBe(true);
    expect(body.homePortal).toBe('admin');
    expect(body.organization.key).toBe(DEMO_ORG_KEY);
    expect(body.user.email).toBe(DEMO_ADMIN_EMAIL);

    const students = await agent.get('/api/v1/students').expect(200);
    expect(students.body.data.length).toBe(12);
    expect(students.body.meta.total).toBe(12);
  });

  it('isolates demo data from production data and blocks cross-tenant ID access', async () => {
    const server = app.getHttpServer();
    const demoAgent = request.agent(server);
    const demoLogin = await demoAgent.post('/api/v1/auth/demo').expect(200);
    const demoCsrf = extractCsrf(demoLogin.headers);

    const prodSession = new Session(app);
    await prodSession.login(TEST_ACCOUNTS.superAdmin.email, password);

    const demoStudents = await demoAgent.get('/api/v1/students').expect(200);
    expect(demoStudents.body.data.length).toBeGreaterThanOrEqual(12);
    expect(
      demoStudents.body.data.every((s: { email: string }) => s.email.endsWith('.invalid')),
    ).toBe(true);

    const created = await demoAgent
      .post('/api/v1/students')
      .set('X-CSRF-Token', demoCsrf)
      .send({
        name: 'Temporary Demo Learner',
        email: 'temp.demo.learner@demo.siacademy.invalid',
      })
      .expect(201);
    const demoStudentId = created.body.id as string;

    // Production Super Admin cannot read the demo student by ID
    const prodCrossRead = await prodSession.get(`/students/${demoStudentId}`);
    expect(prodCrossRead.status).toBe(404);

    // Demo Super Admin cannot read production batches by ID
    const prodBatches = await prodSession.get('/batches');
    expect(prodBatches.status).toBe(200);
    if (prodBatches.body.data.length > 0) {
      const prodBatchId = prodBatches.body.data[0].id as string;
      await demoAgent.get(`/api/v1/batches/${prodBatchId}`).expect(404);
    }

    // Reset demo data removes temporary demo student without touching production
    await demoAgent.post('/api/v1/auth/demo/reset').set('X-CSRF-Token', demoCsrf).expect(200);
    await demoAgent.get(`/api/v1/students/${demoStudentId}`).expect(404);

    // Logout terminates demo session
    await demoAgent.post('/api/v1/auth/logout').set('X-CSRF-Token', demoCsrf).expect(204);
    await demoAgent.get('/api/v1/me').expect(401);
  });

  it('blocks unsafe/external operations in demo mode', async () => {
    const server = app.getHttpServer();
    const demoAgent = request.agent(server);
    const demoLogin = await demoAgent.post('/api/v1/auth/demo').expect(200);
    const demoCsrf = extractCsrf(demoLogin.headers);

    await demoAgent
      .post('/api/v1/files/uploads')
      .set('X-CSRF-Token', demoCsrf)
      .send({ context: 'avatar', filename: 'test.png', mime: 'image/png', size: 128 })
      .expect(403);

    await demoAgent
      .post('/api/v1/users')
      .set('X-CSRF-Token', demoCsrf)
      .send({ name: 'Real Staff', email: 'staff@example.com', roleKeys: ['trainer'] })
      .expect(403);

    await demoAgent
      .post('/api/v1/exports')
      .set('X-CSRF-Token', demoCsrf)
      .send({ report: 'attendance', format: 'csv', params: {} })
      .expect(403);

    await demoAgent.get('/api/v1/auth/sessions').expect(403);
    await demoAgent.get('/api/v1/admin/jobs/failed').expect(403);

    await demoAgent
      .patch('/api/v1/settings')
      .set('X-CSRF-Token', demoCsrf)
      .send({ general: { instituteName: 'Tampered' } })
      .expect(403);

    await demoAgent
      .patch('/api/v1/ai/admin/settings')
      .set('X-CSRF-Token', demoCsrf)
      .send({ userDailyRequests: 50 })
      .expect(403);

    await demoAgent
      .post('/api/v1/ai/knowledge/sources')
      .set('X-CSRF-Token', demoCsrf)
      .send({ title: 'Blocked', kind: 'general' })
      .expect(403);

    await demoAgent
      .post('/api/v1/auth/password/change')
      .set('X-CSRF-Token', demoCsrf)
      .send({ currentPassword: 'x', newPassword: 'LongEnoughPassword123!' })
      .expect(403);
  });

  it('keeps normal login working after demo exit and vice versa', async () => {
    const server = app.getHttpServer();
    const agent = request.agent(server);

    const demoLogin = await agent.post('/api/v1/auth/demo').expect(200);
    const demoCsrf = extractCsrf(demoLogin.headers);
    await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', demoCsrf).expect(204);

    // Normal Super Admin sign-in still succeeds cleanly after exiting demo
    const prodSession = new Session(app);
    const prodRes = await prodSession.login(TEST_ACCOUNTS.superAdmin.email, password);
    expect(prodRes.status).toBe(200);
    const prodMe = await prodSession.get('/me');
    expect(prodMe.status).toBe(200);
    expect((prodMe.body as MeResponse).isDemo).toBe(false);
  });
});
