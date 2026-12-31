import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';
import { newDesign, addItem } from '../public/design.js';

let server, base, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mnss-acct-'));
  server = createApp({ dataDir: dir, writesPerMinute: 1000, apiPerMinute: 10000, authPerMinute: 1000 });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });

/** A tiny browser: keeps its own cookie. */
function agent() {
  let cookie = '';
  const call = async (method, path, body, { header = true } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(header ? { 'X-MNSS': '1' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    let data = null; try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, data, setCookie: set };
  };
  return { call, get cookie() { return cookie; } };
}

const design = (room = 'kitchen') => { const d = newDesign(room); addItem(d, room === 'kitchen' ? 'sink-90' : 'door'); return d; };

test('sign up, stay logged in, log out, log in again', async () => {
  const a = agent();
  let r = await a.call('POST', '/api/auth/signup', { name: 'Ada Obi', email: 'ada@example.com', password: 'kitchen-plans-2027', company: 'Obi Kitchens' });
  assert.equal(r.status, 201);
  assert.match(r.setCookie, /HttpOnly/);
  assert.match(r.setCookie, /SameSite=Lax/);
  r = await a.call('GET', '/api/auth/me');
  assert.equal(r.data.user.email, 'ada@example.com');
  assert.equal(r.data.company.name, 'Obi Kitchens');
  assert.equal(r.data.role, 'owner');
  r = await a.call('POST', '/api/auth/logout');
  assert.equal((await a.call('GET', '/api/auth/me')).data.user, null);
  r = await a.call('POST', '/api/auth/login', { email: 'ADA@example.com', password: 'kitchen-plans-2027' });
  assert.equal(r.status, 200);
  assert.equal((await a.call('GET', '/api/auth/me')).data.user.name, 'Ada Obi');
});

test('bad sign-ups and wrong passwords are refused, and repeated guessing locks the account', async () => {
  const a = agent();
  assert.equal((await a.call('POST', '/api/auth/signup', { name: 'X', email: 'not-an-email', password: 'kitchen-plans-2027' })).status, 400);
  assert.equal((await a.call('POST', '/api/auth/signup', { name: 'X', email: 'x@example.com', password: 'short' })).status, 400);
  assert.equal((await a.call('POST', '/api/auth/signup', { name: 'X', email: 'x@example.com', password: 'aaaaaaaaaaaa' })).status, 400);
  assert.equal((await a.call('POST', '/api/auth/signup', { name: 'Ada', email: 'ada@example.com', password: 'another-long-pass' })).status, 409);
  const r = await a.call('POST', '/api/auth/login', { email: 'nobody@example.com', password: 'whatever-whatever' });
  assert.equal(r.status, 401);
  assert.equal(r.data.error, 'Email or password is wrong.');
  await agent().call('POST', '/api/auth/signup', { name: 'Ben', email: 'ben@example.com', password: 'bens-secret-plans' });
  for (let i = 0; i < 8; i++) assert.equal((await a.call('POST', '/api/auth/login', { email: 'ben@example.com', password: 'wrong-wrong-wrong' })).status, 401);
  assert.equal((await a.call('POST', '/api/auth/login', { email: 'ben@example.com', password: 'bens-secret-plans' })).status, 429);
});

test('changes without our header, or from another site, are refused', async () => {
  const a = agent();
  assert.equal((await a.call('POST', '/api/auth/signup', { name: 'Cy', email: 'cy@example.com', password: 'cys-long-password' }, { header: false })).status, 403);
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MNSS': '1', Origin: 'https://evil.example' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('projects: create, list, save, conflict, restore, duplicate, delete', async () => {
  const a = agent();
  await a.call('POST', '/api/auth/signup', { name: 'Dee', email: 'dee@example.com', password: 'dees-long-password' });
  let r = await a.call('POST', '/api/projects', { design: design(), mode: 'jay' });
  assert.equal(r.status, 201);
  const id = r.data.id;
  assert.equal(r.data.version, 1);
  assert.equal((await a.call('GET', '/api/projects')).data.projects.length, 1);
  const d = r.data.design; d.name = 'Renamed kitchen';
  r = await a.call('PUT', `/api/projects/${id}`, { design: d, version: 1 });
  assert.equal(r.status, 200); assert.equal(r.data.version, 2);
  r = await a.call('PUT', `/api/projects/${id}`, { design: d, version: 1 });
  assert.equal(r.status, 409); assert.equal(r.data.latestVersion, 2);
  assert.equal((await a.call('PUT', `/api/projects/${id}`, { design: { ...d, roomType: 'garage' }, version: 2 })).status, 400);
  r = await a.call('GET', `/api/projects/${id}/versions`);
  assert.deepEqual(r.data.versions.map(v => v.version), [2, 1]);
  r = await a.call('POST', `/api/projects/${id}/restore`, { version: 1 });
  assert.equal(r.data.version, 3);
  assert.equal((await a.call('GET', `/api/projects/${id}`)).data.name, 'My kitchen');
  r = await a.call('POST', `/api/projects/${id}/duplicate`);
  assert.equal(r.status, 201); assert.match(r.data.name, /copy/);
  assert.equal((await a.call('DELETE', `/api/projects/${id}`)).status, 200);
  assert.equal((await a.call('GET', `/api/projects/${id}`)).status, 404);
  assert.equal((await a.call('GET', '/api/projects')).data.projects.length, 1);
});

test("one company can never see another company's projects", async () => {
  const a = agent(), b = agent();
  await a.call('POST', '/api/auth/signup', { name: 'Eve', email: 'eve@example.com', password: 'eves-long-password', company: 'Eve Co' });
  await b.call('POST', '/api/auth/signup', { name: 'Fay', email: 'fay@example.com', password: 'fays-long-password', company: 'Fay Co' });
  const { data } = await a.call('POST', '/api/projects', { design: design(), mode: 'blank' });
  assert.equal((await b.call('GET', `/api/projects/${data.id}`)).status, 404);
  assert.equal((await b.call('PUT', `/api/projects/${data.id}`, { design: design(), version: 1 })).status, 404);
  assert.equal((await b.call('DELETE', `/api/projects/${data.id}`)).status, 404);
  assert.equal((await b.call('GET', '/api/projects')).data.projects.length, 0);
  assert.equal((await agent().call('GET', '/api/projects')).status, 401);
});

test('team: owner invites, only the invited email can join, roles are respected', async () => {
  const owner = agent(), sam = agent(), mallory = agent();
  await owner.call('POST', '/api/auth/signup', { name: 'Gus', email: 'gus@example.com', password: 'gus-long-password', company: 'Gus Kitchens' });
  let r = await owner.call('POST', '/api/team/invites', { email: 'sam@example.com', role: 'sales' });
  assert.equal(r.status, 201);
  const token = new URL(r.data.link).searchParams.get('token');
  assert.equal((await owner.call('POST', '/api/team/invites', { email: 'sam@example.com', role: 'boss' })).status, 400);
  r = await agent().call('POST', '/api/invites/info', { token });
  assert.deepEqual(r.data, { email: 'sam@example.com', role: 'sales', company: 'Gus Kitchens' });
  await mallory.call('POST', '/api/auth/signup', { name: 'Mal', email: 'mal@example.com', password: 'mals-long-password' });
  assert.equal((await mallory.call('POST', '/api/invites/accept', { token })).status, 403);
  await sam.call('POST', '/api/auth/signup', { name: 'Sam', email: 'sam@example.com', password: 'sams-long-password' });
  assert.equal((await sam.call('POST', '/api/invites/accept', { token })).status, 200);
  r = await sam.call('GET', '/api/auth/me');
  assert.equal(r.data.company.name, 'Gus Kitchens'); assert.equal(r.data.role, 'sales');
  assert.equal(r.data.companies.length, 2);
  assert.equal((await sam.call('POST', '/api/invites/accept', { token })).status, 404);
  assert.equal((await sam.call('POST', '/api/team/invites', { email: 'x@example.com', role: 'sales' })).status, 403);
  const { data: p } = await owner.call('POST', '/api/projects', { design: design(), mode: 'guided' });
  assert.equal((await sam.call('GET', `/api/projects/${p.id}`)).status, 200);
  assert.equal((await sam.call('DELETE', `/api/projects/${p.id}`)).status, 403);
  r = await owner.call('GET', '/api/team');
  const samId = r.data.members.find(m => m.email === 'sam@example.com').id;
  assert.equal((await owner.call('DELETE', `/api/team/members/${samId}`)).status, 200);
  assert.equal((await sam.call('GET', `/api/projects/${p.id}`)).status, 401);
});
