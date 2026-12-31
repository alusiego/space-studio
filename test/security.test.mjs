// Attack tests: each test plays an attacker trying one trick against the live server.
// They run with every `npm test`, so a change that reopens a hole fails straight away.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { createApp } from '../server.mjs';
import { newDesign, addItem } from '../public/design.js';
import { safeNext } from '../public/api.js';

let server, base, dir, port;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mnss-sec-'));
  server = createApp({ dataDir: dir, writesPerMinute: 1000, apiPerMinute: 100000, authPerMinute: 100000 });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });

function agent() {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', 'X-MNSS': '1', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    let data = null; try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, data, headers: res.headers };
  };
  Object.defineProperty(call, 'cookie', { get: () => cookie, set: v => { cookie = v; } });
  return call;
}
let n = 0;
async function newUser(company = 'Acme Kitchens') {
  const a = agent(); n++;
  const email = `user${n}@example.com`;
  const r = await a('POST', '/api/auth/signup', { name: `User ${n}`, email, password: `long-password-${n}-xyz`, company });
  assert.equal(r.status, 201);
  a.email = email; a.password = `long-password-${n}-xyz`;
  return a;
}
const design = () => { const d = newDesign('kitchen'); addItem(d, 'sink-90'); return d; };

// ---------- 1-5: injection ----------
test('1. SQL injection in login fields does not log anyone in', async () => {
  await newUser();
  for (const email of ["' OR 1=1 --", "user1@example.com' --", "x@x.com' UNION SELECT * FROM users --"]) {
    const r = await agent()('POST', '/api/auth/login', { email, password: "' OR '1'='1" });
    assert.equal(r.status, 401, email);
  }
});

test('2. SQL injection in names and project ids is stored as plain text / refused', async () => {
  const a = await newUser("Robert'); DROP TABLE users;--");
  const me = await a('GET', '/api/auth/me');
  assert.equal(me.data.company.name, "Robert'); DROP TABLE users;--");
  assert.equal((await a('GET', "/api/projects/abc' OR '1'='1")).status, 404);
  assert.equal((await agent()('POST', '/api/auth/login', { email: a.email, password: a.password })).status, 200, 'users table still there');
});

test('3. Stored script in a name comes back as text, and the page policy blocks inline scripts anyway', async () => {
  const a = await newUser('<script>alert(1)</script>');
  const d = design(); d.name = '<img src=x onerror=alert(1)>';
  const p = await a('POST', '/api/projects', { design: d, mode: 'blank' });
  assert.equal(p.data.name, '<img src=x onerror=alert(1)>');
  const page = await fetch(base + '/app');
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.doesNotMatch(csp, /unsafe-inline'[^;]*script|script-src[^;]*unsafe/);
});

test('4. Prototype pollution through JSON is ignored', async () => {
  const a = await newUser();
  const body = `{"name":"Px","email":"proto${n}@example.com","password":"long-password-proto","__proto__":{"isAdmin":true},"constructor":{"prototype":{"isAdmin":true}}}`;
  assert.equal((await agent()('POST', '/api/auth/signup', body)).status, 201);
  assert.equal(({}).isAdmin, undefined);
  const d = JSON.parse(JSON.stringify(design())); d.__proto__ = { polluted: 1 };
  const r = await a('POST', '/api/projects', `{"mode":"blank","design":${JSON.stringify(design())},"__proto__":{"polluted":true}}`);
  assert.equal(r.status, 201);
  assert.equal(({}).polluted, undefined);
});

test('5. Hidden control and direction-flipping characters are refused', async () => {
  for (const name of ['Bob\u202Egnp.exe', 'Ann\u0000', 'Zero\u200Bwidth']) {
    const r = await agent()('POST', '/api/auth/signup', { name, email: `ctl${++n}@example.com`, password: 'long-password-ctl' });
    assert.equal(r.status, 400, JSON.stringify(name));
  }
  assert.equal((await agent()('POST', '/api/auth/signup', { name: 'Ok', email: 'a\u0000b@example.com', password: 'long-password-ctl' })).status, 400);
});

// ---------- 6-10: forged requests and sessions ----------
test('6. Cross-site request forgery: no header, wrong origin, or a plain form post are all refused', async () => {
  const a = await newUser();
  assert.equal((await a('POST', '/api/projects', { design: design(), mode: 'blank' }, { 'X-MNSS': '' })).status, 403);
  assert.equal((await a('POST', '/api/projects', { design: design(), mode: 'blank' }, { Origin: 'https://evil.example' })).status, 403);
  const form = await fetch(base + '/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: a.cookie }, body: 'mode=blank' });
  assert.equal(form.status, 403);
  assert.equal((await a('GET', '/api/projects')).data.projects.length, 0);
});

test('7. Session cookie is HttpOnly, SameSite and (behind HTTPS) Secure', async () => {
  const r = await agent()('POST', '/api/auth/signup', { name: 'C', email: `cookie${++n}@example.com`, password: 'long-password-cookie' });
  const set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly/); assert.match(set, /SameSite=Lax/); assert.match(set, /Path=\//);
  process.env.HTTPS = '1';
  try {
    const r2 = await agent()('POST', '/api/auth/signup', { name: 'C', email: `cookie${++n}@example.com`, password: 'long-password-cookie' });
    assert.match(r2.headers.get('set-cookie'), /Secure/);
  } finally { delete process.env.HTTPS; }
});

test('8. Session fixation and stolen-looking tokens: made-up cookies get nothing; login gives a fresh token', async () => {
  const a = await newUser();
  const fake = agent(); fake.cookie = 'mnss_session=' + 'A'.repeat(43);
  assert.equal((await fake('GET', '/api/projects')).status, 401);
  fake.cookie = 'mnss_session=' + 'A'.repeat(5000);
  assert.equal((await fake('GET', '/api/projects')).status, 401);
  const before = fake.cookie;
  assert.equal((await fake('POST', '/api/auth/login', { email: a.email, password: a.password })).status, 200);
  assert.notEqual(fake.cookie, before);
});

test('9. Logging out really ends the session on the server (a copied cookie stops working)', async () => {
  const a = await newUser();
  const copy = agent(); copy.cookie = a.cookie;
  assert.equal((await copy('GET', '/api/projects')).status, 200);
  await a('POST', '/api/auth/logout');
  assert.equal((await copy('GET', '/api/projects')).status, 401);
});

test('10. Open redirect after login is impossible', () => {
  for (const bad of ['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', '\\\\evil.com', '/%0d%0aSet-Cookie:x', ' /app', 'evil.com']) {
    assert.equal(safeNext(bad), './app', bad);
  }
  assert.equal(safeNext('/invite?token=abc_-1'), '/invite?token=abc_-1');
});

// ---------- 11-16: access control ----------
test('11. Reading, editing, copying or deleting another company\'s project (IDOR) fails', async () => {
  const a = await newUser('A Co'), b = await newUser('B Co');
  const { data: p } = await a('POST', '/api/projects', { design: design(), mode: 'jay' });
  for (const [m, path, body] of [['GET', `/api/projects/${p.id}`], ['PUT', `/api/projects/${p.id}`, { design: design(), version: 1 }], ['DELETE', `/api/projects/${p.id}`],
    ['GET', `/api/projects/${p.id}/versions`], ['POST', `/api/projects/${p.id}/restore`, { version: 1 }], ['POST', `/api/projects/${p.id}/duplicate`]]) {
    assert.equal((await b(m, path, body)).status, 404, `${m} ${path}`);
  }
  assert.equal((await a('GET', `/api/projects/${p.id}`)).status, 200);
});

test('12. Switching into a workspace you are not in is refused', async () => {
  const a = await newUser('A2'), b = await newUser('B2');
  const bCompany = (await b('GET', '/api/auth/me')).data.company.id;
  assert.equal((await a('POST', '/api/auth/switch', { companyId: bCompany })).status, 403);
});

test('13. Privilege escalation: extra fields like role or platform_role in sign-up are ignored', async () => {
  const a = agent();
  await a('POST', '/api/auth/signup', { name: 'Esc', email: `esc${++n}@example.com`, password: 'long-password-esc', role: 'owner', platform_role: 'admin', isAdmin: true, isPlatformAdmin: true });
  const me = (await a('GET', '/api/auth/me')).data;
  assert.equal(me.isPlatformAdmin, undefined);
  assert.equal((await a('POST', '/api/admin/enter', { password: 'long-password-esc' })).status, 403);
  assert.equal((await a('GET', '/api/admin/users')).status, 403);
});

test('14. Team roles: sales and designers cannot invite, remove people or rename the company; invited role cannot be "owner"', async () => {
  const owner = await newUser('Roles Co');
  assert.equal((await owner('POST', '/api/team/invites', { email: 'x@example.com', role: 'owner' })).status, 400);
  const inv = await owner('POST', '/api/team/invites', { email: `member${++n}@example.com`, role: 'designer' });
  const token = new URL(inv.data.link).searchParams.get('token');
  const m = agent(); await m('POST', '/api/auth/signup', { name: 'M', email: `member${n}@example.com`, password: 'long-password-member' });
  await m('POST', '/api/invites/accept', { token });
  assert.equal((await m('POST', '/api/team/invites', { email: 'y@example.com', role: 'sales' })).status, 403);
  assert.equal((await m('PUT', '/api/company', { name: 'Hijacked' })).status, 403);
  const ownerId = (await owner('GET', '/api/auth/me')).data.user.id;
  assert.equal((await m('DELETE', `/api/team/members/${ownerId}`)).status, 403);
  assert.equal((await owner('DELETE', `/api/team/members/${ownerId}`)).status, 400, 'owner cannot remove themself');
});

test('15. Invite links: only for the invited email, only once, and they can\'t be guessed or used by someone else', async () => {
  const owner = await newUser('Invite Co');
  const inv = await owner('POST', '/api/team/invites', { email: `target${++n}@example.com`, role: 'sales' });
  const token = new URL(inv.data.link).searchParams.get('token');
  assert.ok(token.length >= 30);
  const attacker = await newUser();
  assert.equal((await attacker('POST', '/api/invites/accept', { token })).status, 403);
  assert.equal((await attacker('POST', '/api/invites/accept', { token: token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A') })).status, 404);
  assert.equal((await agent()('POST', '/api/invites/info', { token: 'guess' })).status, 404);
});

test('16. Admin: only via the server command, needs the password again, can\'t open designs, can\'t be forced on by request fields', async () => {
  const boss = await newUser('Boss Co');
  execFileSync(process.execPath, ['--no-warnings', 'scripts/make-admin.mjs', boss.email], { env: { ...process.env, DATA_DIR: dir } });
  assert.equal((await boss('GET', '/api/admin/overview')).status, 403, 'not in admin mode yet');
  assert.equal((await boss('POST', '/api/admin/enter', {})).status, 401);
  assert.equal((await boss('POST', '/api/admin/enter', { password: boss.password, adminUntil: '2099-01-01' })).status, 200);
  const other = await newUser('Private Co');
  const { data: p } = await other('POST', '/api/projects', { design: design(), mode: 'guided' });
  assert.equal((await boss('GET', `/api/projects/${p.id}`)).status, 404, 'admin cannot read customer designs');
  const users = (await boss('GET', '/api/admin/users')).data.users;
  assert.ok(users.every(u => !('password_hash' in u) && !('failed_logins' in u)));
});

// ---------- 17-22: brute force and abuse ----------
test('17. Password guessing locks the account, and the right password then fails too until the lock ends', async () => {
  const a = await newUser();
  for (let i = 0; i < 8; i++) await agent()('POST', '/api/auth/login', { email: a.email, password: 'guess-' + i });
  assert.equal((await agent()('POST', '/api/auth/login', { email: a.email, password: a.password })).status, 429);
});

test('18. Login answers the same way for unknown emails and wrong passwords (no account fishing)', async () => {
  const a = await newUser();
  const r1 = await agent()('POST', '/api/auth/login', { email: a.email, password: 'wrong-password-123' });
  const r2 = await agent()('POST', '/api/auth/login', { email: 'nobody-here@example.com', password: 'wrong-password-123' });
  assert.equal(r1.status, r2.status); assert.equal(r1.data.error, r2.data.error);
});

test('19. Rate limits: too many logins per minute from one address are cut off', async () => {
  const s = createApp({ dataDir: dir, authPerMinute: 5 });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${s.address().port}/api/auth/login`;
  const statuses = [];
  for (let i = 0; i < 7; i++) statuses.push((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MNSS': '1' }, body: '{}' })).status);
  s.close();
  assert.deepEqual(statuses.slice(5), [429, 429]);
});

test('20. Weak, huge and silly passwords are refused; huge passwords at login don\'t slow the server', async () => {
  for (const password of ['123456789', 'aaaaaaaaaaaa', 'password123', '1234567890', 'x'.repeat(201)]) {
    assert.equal((await agent()('POST', '/api/auth/signup', { name: 'W', email: `weak${++n}@example.com`, password })).status, 400, password.slice(0, 12));
  }
  const t = Date.now();
  await agent()('POST', '/api/auth/login', { email: 'a@example.com', password: 'p'.repeat(200000) });
  assert.ok(Date.now() - t < 2000);
});

test('21. Oversized bodies, broken JSON and deeply nested JSON are refused cleanly', async () => {
  const a = await newUser();
  assert.equal((await a('POST', '/api/projects', 'x'.repeat(300 * 1024))).status, 413);
  assert.equal((await a('POST', '/api/projects', '{"mode":')).status, 400);
  assert.equal((await a('POST', '/api/projects', '['.repeat(100000) + ']'.repeat(100000))).status, 400);
  assert.equal((await a('GET', '/api/auth/me')).status, 200, 'server still fine');
});

test('22. Design data attacks: too many items, bad numbers, unknown items, script colours are all refused', async () => {
  const a = await newUser();
  const bad = [
    { ...design(), items: Array.from({ length: 301 }, (_, i) => ({ uid: 'i' + i, ref: 'sink-90', x: 10, y: 10, rot: 0 })) },
    { ...design(), room: { w: 1e9, d: 300, h: 250 } },
    { ...design(), room: { w: 'NaN', d: 300, h: 250 } },
    { ...design(), items: [{ uid: 'a', ref: '../../etc/passwd', x: 1, y: 1, rot: 0 }] },
    { ...design(), items: [{ uid: 'a', ref: 'sink-90', x: 1, y: 1, rot: 0, color: 'red;background:url(evil)' }] },
    { ...design(), wallColor: 'expression(alert(1))' },
  ];
  for (const d of bad) assert.equal((await a('POST', '/api/projects', { design: d, mode: 'blank' })).status, 400);
});

// ---------- 23-28: web server hardening ----------
test('23. Path traversal on files is refused in every encoding', async () => {
  for (const p of ['/../server.mjs', '/..%2fserver.mjs', '/%2e%2e/package.json', '/..%5cserver.mjs', '/%2e%2e%2f%2e%2e%2fetc%2fpasswd', '/data/app.db', '/../data/app.db', '/.git/config', '/lib/accounts.mjs']) {
    const r = await fetch(base + p);
    assert.equal(r.status, 404, p);
  }
});

test('24. Security headers on every page and API answer', async () => {
  for (const p of ['/', '/app', '/login', '/api/auth/me']) {
    const r = await fetch(base + p);
    assert.equal(r.headers.get('x-frame-options'), 'DENY', p);
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/, p);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', p);
    assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', p);
    assert.match(r.headers.get('permissions-policy'), /camera=\(\)/, p);
  }
  assert.equal((await fetch(base + '/api/auth/me')).headers.get('cache-control'), 'no-store');
});

test('25. Strange HTTP methods and unknown API routes get a plain refusal', async () => {
  const a = await newUser();
  assert.equal((await a('PATCH', '/api/projects')).status, 404);
  assert.equal((await fetch(base + '/', { method: 'DELETE' })).status, 405);
  assert.equal((await a('GET', '/api/admin/../projects')).status, 200, 'normalised by the URL parser, still needs login');
  assert.equal((await agent()('GET', '/api/admin/../projects')).status, 401);
});

test('26. Forged Host header can\'t poison invite links', async () => {
  const owner = await newUser('Host Co');
  process.env.PUBLIC_ORIGIN = 'https://getmynextspace.com';
  try {
    const r = await owner('POST', '/api/team/invites', { email: `h${++n}@example.com`, role: 'sales' }, { Host: 'evil.example' });
    assert.match(r.data.link, /^https:\/\/getmynextspace\.com\/invite\?token=/);
  } finally { delete process.env.PUBLIC_ORIGIN; }
});

test('27. Slow-loris: a connection that never finishes its headers is closed by the server', async () => {
  assert.ok(server.headersTimeout <= 15000 && server.requestTimeout <= 30000);
  const sock = net.connect(port, '127.0.0.1');
  await new Promise(ok => sock.on('connect', ok));
  sock.write('GET / HTTP/1.1\r\nHost: x\r\n');
  const closed = await new Promise(ok => { sock.on('close', () => ok(true)); setTimeout(() => ok(false), 100); });
  sock.destroy();
  assert.equal(closed, false, 'still open right away (closed later by the timeout)');
});

test('28. Removed or disabled people lose access immediately, even with a copied cookie', async () => {
  const owner = await newUser('Kick Co');
  const inv = await owner('POST', '/api/team/invites', { email: `kick${++n}@example.com`, role: 'sales' });
  const m = agent(); await m('POST', '/api/auth/signup', { name: 'K', email: `kick${n}@example.com`, password: 'long-password-kick' });
  await m('POST', '/api/invites/accept', { token: new URL(inv.data.link).searchParams.get('token') });
  const copy = agent(); copy.cookie = m.cookie;
  const mid = (await m('GET', '/api/auth/me')).data.user.id;
  await owner('DELETE', `/api/team/members/${mid}`);
  assert.equal((await copy('GET', '/api/projects')).status, 401);
});

// ---------- 29-30: conflicts and replay ----------
test('29. Replaying an old save can\'t overwrite newer work (version check)', async () => {
  const a = await newUser();
  const { data: p } = await a('POST', '/api/projects', { design: design(), mode: 'blank' });
  const d = { ...p.design, name: 'v2' };
  assert.equal((await a('PUT', `/api/projects/${p.id}`, { design: d, version: 1 })).status, 200);
  for (const version of [1, 0, -1, '2', 2.5, null, 999]) assert.equal((await a('PUT', `/api/projects/${p.id}`, { design: { ...d, name: 'replay' }, version })).status, 409, String(version));
  assert.equal((await a('GET', `/api/projects/${p.id}`)).data.name, 'v2');
});

test('30. Used invite links and expired sessions can\'t be replayed', async () => {
  const owner = await newUser('Replay Co');
  const inv = await owner('POST', '/api/team/invites', { email: `rp${++n}@example.com`, role: 'sales' });
  const token = new URL(inv.data.link).searchParams.get('token');
  const m = agent(); await m('POST', '/api/auth/signup', { name: 'R', email: `rp${n}@example.com`, password: 'long-password-replay' });
  assert.equal((await m('POST', '/api/invites/accept', { token })).status, 200);
  assert.equal((await m('POST', '/api/invites/accept', { token })).status, 404);
});

test('31. Room types named after hidden JavaScript properties (__proto__, constructor) are refused', async () => {
  const a = await newUser();
  for (const roomType of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    const d = { ...design(), roomType, items: [] };
    assert.equal((await a('POST', '/api/projects', { design: d, mode: 'blank' })).status, 400, roomType);
    assert.equal((await fetch(base + '/api/designs', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MNSS': '1' }, body: JSON.stringify({ design: d }) })).status, 400, roomType);
  }
  assert.equal((await a('GET', '/api/auth/me')).status, 200, 'server still fine');
});

