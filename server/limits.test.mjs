import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { clientIp, limiter } from './limits.mjs';

describe('visitor address', () => {
  const req = { headers: { 'fly-client-ip': '9.9.9.9', 'cf-connecting-ip': '8.8.8.8', 'x-forwarded-for': '7.7.7.7' }, socket: { remoteAddress: '1.1.1.1' } };
  it('trusts only the header its own host sets', () => {
    expect(clientIp(req, {})).toBe('1.1.1.1');
    expect(clientIp(req, { RENDER: 'true' })).toBe('8.8.8.8');
    expect(clientIp(req, { FLY_APP_NAME: 'lumen' })).toBe('9.9.9.9');
  });
});

describe('limiter', () => {
  it('fills up per key and empties after the window', () => {
    vi.useFakeTimers();
    const l = limiter(2, 1000);
    l.note('a'); l.note('a');
    expect(l.full('a')).toBe(true);
    expect(l.full('b')).toBe(false);
    vi.advanceTimersByTime(1001);
    expect(l.full('a')).toBe(false);
    vi.useRealTimers();
  });
});

describe('the running server', () => {
  const PORT = 4391;
  let server;
  // Raw requests: fetch() would tidy up the bad address before sending it.
  const get = (path, method = 'GET', headers = {}, body = '') => new Promise((resolve, reject) => {
    const r = request({ port: PORT, path, method, headers }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    r.on('error', reject);
    r.end(body);
  });
  beforeAll(async () => {
    server = spawn(process.execPath, ['server/index.mjs'], { env: { ...process.env, PORT: String(PORT), LUMEN_DB: join(tmpdir(), `lumen-limits-${process.pid}.db`), TURSO_DATABASE_URL: '' }, stdio: 'ignore' });
    for (let i = 0; i < 80; i++) { try { await get('/healthz'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    throw new Error('server did not start');
  }, 12_000);
  afterAll(() => server?.kill());

  it('survives a malformed address', async () => {
    expect(await get('/%')).toBe(400);
    expect(await get('/%00')).toBe(400);
    expect(await get('/api/lumo/%')).toBeGreaterThanOrEqual(200);
    expect(await get('/healthz')).toBe(200);
  });
  it('limits wrong passwords even when the address header is faked', async () => {
    const codes = [];
    for (let i = 0; i < 10; i++) codes.push(await get('/api/auth/login', 'POST', { 'x-lumen': '1', 'content-type': 'application/json', 'fly-client-ip': `1.2.3.${i}`, 'x-forwarded-for': `1.2.3.${i}` }, '{"email":"a@b.co","password":"wrongwrong"}'));
    expect(codes.slice(0, 8)).toEqual(Array(8).fill(401));
    expect(codes.slice(8)).toEqual([429, 429]);
  }, 15_000);
});
