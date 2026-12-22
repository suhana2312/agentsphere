import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../src/app';

const RUN_DB_TESTS = process.env.RUN_DB_TESTS === '1';

describe('API Health & Auth Boundary (Supertest)', () => {
  it('GET /health returns 200 ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('GET /api/v1/agents rejects unauthenticated requests with 401', async () => {
    const res = await request(app).get('/api/v1/agents');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('POST /api/v1/auth/login rejects malformed payload with 400', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});

describe.skipIf(!RUN_DB_TESTS)('Capstone & PostgreSQL Integration Tests', () => {
  it('enforces Org A vs Org B tenant isolation, RBAC, and idempotency', async () => {
    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@orga.example.com', password: 'DemoPass123!' });
    expect(loginA.status).toBe(200);
    const tokenA = loginA.body.data.accessToken as string;

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@orgb.example.com', password: 'DemoPass123!' });
    expect(loginB.status).toBe(200);
    const tokenB = loginB.body.data.accessToken as string;

    // Org A cannot read Org B's agent
    const crossAgent = await request(app)
      .get('/api/v1/agents/bbbb3333-3333-3333-3333-333333333331')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(crossAgent.status).toBe(404);

    // Org B cannot read Org A's agent
    const crossAgent2 = await request(app)
      .get('/api/v1/agents/aaaa3333-3333-3333-3333-333333333331')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossAgent2.status).toBe(404);

    // Auditor cannot create an agent (RBAC)
    const loginAud = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'auditor@orga.example.com', password: 'DemoPass123!' });
    const tokenAud = loginAud.body.data.accessToken as string;

    const audCreate = await request(app)
      .post('/api/v1/agents')
      .set('Authorization', `Bearer ${tokenAud}`)
      .send({ name: 'Illegal Agent', systemInstructions: 'test' });
    expect(audCreate.status).toBe(403);

    // Idempotent execution creation
    const idemKey = `test-idem-${Date.now()}`;
    const exec1 = await request(app)
      .post('/api/v1/executions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', idemKey)
      .send({ agentId: 'aaaa3333-3333-3333-3333-333333333331', input: { query: 'SLA check' } });
    expect(exec1.status).toBe(201);

    const exec2 = await request(app)
      .post('/api/v1/executions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', idemKey)
      .send({ agentId: 'aaaa3333-3333-3333-3333-333333333331', input: { query: 'SLA check' } });
    expect(exec2.status).toBe(201);
    expect(exec2.body.data.id).toBe(exec1.body.data.id);

    // Logout revokes session
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(logoutRes.status).toBe(200);

    const afterLogout = await request(app)
      .get('/api/v1/agents')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(afterLogout.status).toBe(401);
  });
});
