// Requires a running database (pnpm db:up && pnpm db:deploy).
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

describe('FuelRadar API (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/fuel-types returns every fuel type', async () => {
    const res = await request(app.getHttpServer()).get('/api/fuel-types').expect(200);
    expect(res.body).toHaveLength(8);
  });

  it('GET /api/fuel-types/:code rejects an unknown code', () => {
    return request(app.getHttpServer()).get('/api/fuel-types/NOPE').expect(400);
  });

  it('GET /api/stations is public', () => {
    return request(app.getHttpServer()).get('/api/stations').expect(200);
  });

  it('POST /api/stations requires a token', () => {
    return request(app.getHttpServer()).post('/api/stations').send({}).expect(401);
  });

  it('POST /api/auth/register validates the body', () => {
    return request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: 'not-an-email', password: '123' })
      .expect(400);
  });

  it('register → me → refresh → logout', async () => {
    const server = app.getHttpServer();
    const email = `e2e-${Date.now()}@example.com`;

    const registered = await request(server)
      .post('/api/auth/register')
      .send({ email, password: 'password123' })
      .expect(201);

    const { accessToken, refreshToken } = registered.body as {
      accessToken: string;
      refreshToken: string;
    };

    const me = await request(server)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(me.body.email).toBe(email);
    expect(me.body.role).toBe('USER');

    // Regular users cannot create stations.
    await request(server)
      .post('/api/stations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({})
      .expect(403);

    const refreshed = await request(server)
      .post('/api/auth/refresh')
      .send({ refreshToken })
      .expect(200);
    expect(refreshed.body.refreshToken).not.toBe(refreshToken);

    // The old refresh token is rotated out.
    await request(server).post('/api/auth/refresh').send({ refreshToken }).expect(401);

    await request(server)
      .post('/api/auth/logout')
      .send({ refreshToken: refreshed.body.refreshToken })
      .expect(200);
  });

  it('GET /api/stations is paginated', async () => {
    const res = await request(app.getHttpServer()).get('/api/stations?limit=2').expect(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeLessThanOrEqual(2);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 2 });

    await request(app.getHttpServer()).get('/api/stations?limit=10000').expect(400);
  });

  it('only one of two concurrent refreshes with the same token succeeds', async () => {
    const server = app.getHttpServer();
    const registered = await request(server)
      .post('/api/auth/register')
      .send({ email: `e2e-race-${Date.now()}@example.com`, password: 'password123' })
      .expect(201);
    const { refreshToken } = registered.body as { refreshToken: string };

    const [a, b] = await Promise.all([
      request(server).post('/api/auth/refresh').send({ refreshToken }),
      request(server).post('/api/auth/refresh').send({ refreshToken }),
    ]);

    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 401]);
  });

  // Last: it uses up this IP's login quota.
  it('rate-limits login attempts', async () => {
    const server = app.getHttpServer();
    const attempt = () =>
      request(server)
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: 'wrong-password' });

    for (let i = 0; i < 10; i++) {
      await attempt().expect(401);
    }
    await attempt().expect(429);
  });
});
