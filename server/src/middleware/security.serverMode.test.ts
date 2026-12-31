import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'http';
import type { AddressInfo } from 'net';

// Server mode + an allowlist are read from the environment when modules load
process.env.FLYBUDGET_SERVER_MODE = 'true';
process.env.FLYBUDGET_ALLOWED_HOSTS = 'budget.example.com, 192.168.1.20:3001';

const express = (await import('express')).default;
const { hostGuard, originGuard } = await import('./security.js');

let server: http.Server;
let port: number;

beforeAll(async () => {
  const app = express();
  app.use(hostGuard, originGuard);
  app.all('/api/thing', (_req, res) => res.json({ ok: true }));
  // Stands in for the client's pages (index.html and its routes)
  app.all(['/', '/transactions'], (_req, res) => res.send('page'));
  server = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  port = (server.address() as AddressInfo).port;
});
afterAll(() => server.close());

function request(
  host: string,
  headers: Record<string, string> = {},
  method = 'GET',
  path = '/api/thing',
) {
  return new Promise<number>((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path, headers: { host, ...headers } },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('request guards in server mode', () => {
  it('accepts the configured hosts (with or without port entries)', async () => {
    expect(await request('budget.example.com')).toBe(200);
    expect(await request('budget.example.com:8443')).toBe(200);
    expect(await request('192.168.1.20:3001')).toBe(200);
  });

  it('always accepts localhost (container health checks)', async () => {
    expect(await request(`localhost:${port}`)).toBe(200);
    expect(await request(`127.0.0.1:${port}`)).toBe(200);
  });

  it('rejects hosts that are not on the allowlist', async () => {
    expect(await request('evil.example')).toBe(403);
    expect(await request('192.168.1.20:9999')).toBe(403);
  });

  it("accepts requests from the server's own address (same origin)", async () => {
    const status = await request(
      'budget.example.com',
      { origin: 'http://budget.example.com', 'sec-fetch-site': 'same-origin' },
      'POST',
    );
    expect(status).toBe(200);
  });

  it('still rejects other websites', async () => {
    for (const origin of [
      'https://evil.example',
      'null',
      'http://budget.example.com.evil.example',
    ]) {
      const status = await request(
        'budget.example.com',
        { origin, 'sec-fetch-site': 'cross-site' },
        'POST',
      );
      expect(status, origin).toBe(403);
    }
  });

  it('opens the app from a link or a home-screen shortcut on another site', async () => {
    for (const site of ['cross-site', 'same-site']) {
      for (const path of ['/', '/transactions']) {
        const status = await request(
          'budget.example.com',
          { 'sec-fetch-site': site, 'sec-fetch-mode': 'navigate' },
          'GET',
          path,
        );
        expect(status, `${site} ${path}`).toBe(200);
      }
    }
  });

  it('still rejects cross-site API calls and form posts, even as navigations', async () => {
    const navigate = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' };
    for (const path of ['/api/thing', '/API/thing', '/api']) {
      expect(await request('budget.example.com', navigate, 'GET', path), path).toBe(403);
    }
    expect(await request('budget.example.com', navigate, 'POST', '/')).toBe(403);
    const embedded = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' };
    expect(await request('budget.example.com', embedded, 'GET', '/')).toBe(403);
  });
});
