import type { ArgumentsHost } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaExceptionFilter } from './prisma-exception.filter.js';

function run(code: string, meta?: Record<string, unknown>) {
  const error = new Prisma.PrismaClientKnownRequestError('boom', {
    code,
    clientVersion: 'test',
    meta,
  });

  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const host = {
    switchToHttp: () => ({ getResponse: () => res }),
  } as unknown as ArgumentsHost;

  new PrismaExceptionFilter().catch(error, host);
  return { status: res.status.mock.calls[0][0] as number, body: res.json.mock.calls[0][0] };
}

describe('PrismaExceptionFilter', () => {
  it('unique violation → 409 naming the field', () => {
    const { status, body } = run('P2002', { target: ['userId', 'stationId'] });
    expect(status).toBe(409);
    expect(body.message).toBe('A record with this userId, stationId already exists');
  });

  it('record not found → 404', () => {
    expect(run('P2025').status).toBe(404);
  });

  it('foreign key violation → 400', () => {
    expect(run('P2003').status).toBe(400);
  });

  it('anything else → 500 without leaking the database message', () => {
    const { status, body } = run('P1001');
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain('boom');
  });
});
