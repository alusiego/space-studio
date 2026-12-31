import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../server.mjs';

let server, base, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mnss-admin-'));
  server = createApp({ dataDir: dir, writesPerMinute: 1000, apiPerMinute: 10000, authPerMinute: 1000 });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });

function agent() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-MNSS': '1', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    let data = null; try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, data };
  };
}

test('only an admin, in admin mode, after re-entering the password, sees the platform; everything is logged', async () => {
  const boss = agent(), user = agent();
  await boss('POST', '/api/auth/signup', { name: 'CJ', email: 'cj@example.com', password: 'cj-admin-password', company: 'CJ Tech' });
  await user('POST', '/api/auth/signup', { name: 'Uma', email: 'uma@example.com', password: 'umas-long-password', company: 'Uma Kitchens' });

  // Not an admin yet: nothing works, and there is no web route to become one.
  assert.equal((await boss('POST', '/api/admin/enter', { password: 'cj-admin-password' })).status, 403);
  assert.equal((await user('GET', '/api/admin/overview')).status, 403);

  const out = execFileSync(process.execPath, ['--no-warnings', 'scripts/make-admin.mjs', 'cj@example.com'], { env: { ...process.env, DATA_DIR: dir } }).toString();
  assert.match(out, /now a platform admin/);
  assert.throws(() => execFileSync(process.execPath, ['--no-warnings', 'scripts/make-admin.mjs', 'nobody@example.com'], { env: { ...process.env, DATA_DIR: dir }, stdio: 'pipe' }));

  let r = await boss('GET', '/api/auth/me');
  assert.equal(r.data.isPlatformAdmin, true); assert.equal(r.data.adminModeUntil, null);
  assert.equal((await user('GET', '/api/auth/me')).data.isPlatformAdmin, undefined);
  assert.equal((await boss('GET', '/api/admin/overview')).status, 403);
  assert.equal((await boss('POST', '/api/admin/enter', { password: 'wrong-password!' })).status, 401);
  r = await boss('POST', '/api/admin/enter', { password: 'cj-admin-password' });
  assert.equal(r.status, 200); assert.ok(r.data.adminModeUntil > new Date().toISOString());

  r = await boss('GET', '/api/admin/overview');
  assert.equal(r.data.users, 2); assert.equal(r.data.companies, 2);
  r = await boss('GET', '/api/admin/companies');
  assert.deepEqual(r.data.companies.map(c => c.owner_email).sort(), ['cj@example.com', 'uma@example.com']);
  r = await boss('GET', '/api/admin/users');
  const uma = r.data.users.find(u => u.email === 'uma@example.com');
  assert.equal(r.data.users.some(u => 'password_hash' in u), false);

  // Disable: Uma is logged out and can't log back in. Enable: she can.
  assert.equal((await boss('POST', `/api/admin/users/${uma.id}/disable`)).status, 200);
  assert.equal((await user('GET', '/api/auth/me')).data.user, null);
  assert.equal((await user('POST', '/api/auth/login', { email: 'uma@example.com', password: 'umas-long-password' })).status, 401);
  assert.equal((await boss('POST', `/api/admin/users/${uma.id}/enable`)).status, 200);
  assert.equal((await user('POST', '/api/auth/login', { email: 'uma@example.com', password: 'umas-long-password' })).status, 200);
  const cjId = r.data.users.find(u => u.email === 'cj@example.com').id;
  assert.equal((await boss('POST', `/api/admin/users/${cjId}/disable`)).status, 400);

  r = await boss('GET', '/api/admin/audit');
  assert.deepEqual(r.data.audit.map(a => a.action).reverse(), ['admin_mode_denied', 'admin_mode_on', 'user_disable', 'user_enable']);

  assert.equal((await boss('POST', '/api/admin/exit')).status, 200);
  assert.equal((await boss('GET', '/api/admin/overview')).status, 403);
  assert.equal((await user('GET', '/api/admin/users')).status, 403);
});
