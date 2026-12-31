// My Next Space Studio server: serves the site and stores designs.
// Designs are saved as JSON files in DATA_DIR. Anyone with the link can view a design;
// only someone with its edit key (kept in their browser) can change it.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rename, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { invalid, cleanDesign } from './public/design.js';
import { openDb } from './lib/db.mjs';
import { createAccounts, HttpError, SESSION_DAYS } from './lib/accounts.mjs';
import { createCatalog, MAX_PDF_BYTES } from './lib/catalog.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const MAX_BODY = 256 * 1024;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

function headers(extra = {}) {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': CSP,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    ...(process.env.HTTPS === '1' ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
    ...extra,
  };
}

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, headers({ 'Content-Type': type, 'Cache-Control': 'no-store', ...extra }));
  res.end(data);
}

/**
 * The visitor's address. Behind our own web server (Caddy) every request comes from 127.0.0.1,
 * so with TRUST_PROXY=1 we use the last address the proxy added to X-Forwarded-For.
 * Only the last entry is trusted: earlier ones can be faked by the visitor.
 */
export function clientIp(req) {
  const direct = req.socket.remoteAddress || '?';
  if (process.env.TRUST_PROXY !== '1') return direct;
  const list = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  return list.at(-1) || direct;
}

const hash = s => createHash('sha256').update(s).digest();
const ID = /^[a-z0-9]{10}$/;

/** Small in-memory rate limit: max `limit` writes per minute per address. */
function limiter(limit) {
  const hits = new Map();
  return ip => {
    const now = Date.now();
    const list = (hits.get(ip) || []).filter(t => now - t < 60_000);
    list.push(now); hits.set(ip, list);
    if (hits.size > 10_000) hits.clear();
    return list.length <= limit;
  };
}

function readBody(req) {
  return new Promise((ok, fail) => {
    let size = 0; const parts = [];
    let tooBig = false;
    req.on('data', c => {
      if (tooBig) return; // keep reading so the reply can be sent, but drop the data
      size += c.length;
      if (size > MAX_BODY) { tooBig = true; parts.length = 0; fail(Object.assign(new Error('Design too large'), { status: 413 })); }
      else parts.push(c);
    });
    req.on('end', () => {
      if (tooBig) return;
      try { ok(JSON.parse(Buffer.concat(parts).toString('utf8') || 'null')); }
      catch { fail(Object.assign(new Error('Body must be JSON'), { status: 400 })); }
    });
    req.on('error', fail);
  });
}

/** Read a raw upload (a PDF), refusing anything over `max` bytes as early as possible. */
function readRaw(req, max) {
  return new Promise((ok, fail) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > max) { req.resume(); return fail(Object.assign(new Error('PDFs can be up to 10 MB.'), { status: 413 })); }
    let size = 0, tooBig = false; const parts = [];
    req.on('data', c => {
      if (tooBig) return;
      size += c.length;
      if (size > max) { tooBig = true; parts.length = 0; fail(Object.assign(new Error('PDFs can be up to 10 MB.'), { status: 413 })); }
      else parts.push(c);
    });
    req.on('end', () => { if (!tooBig) ok(Buffer.concat(parts)); });
    req.on('error', fail);
  });
}

const COOKIE = 'mnss_session';
function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}
function sessionCookie(token, maxAge) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.HTTPS === '1' ? '; Secure' : ''}`;
}
/** Changes must come from our own pages: a custom header (other sites can't send it without our permission) and, when sent, our own Origin. */
function sameSite(req) {
  if (req.headers['x-mnss'] !== '1') return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

export function createApp({ dataDir = process.env.DATA_DIR || join(ROOT, 'data'), writesPerMinute = 30, apiPerMinute = 300, authPerMinute = 10, dbFile } = {}) {
  const designsDir = join(dataDir, 'designs');
  const allowWrite = limiter(writesPerMinute);
  const allowApi = limiter(apiPerMinute);
  const allowAuth = limiter(authPerMinute);
  const db = openDb(dbFile || join(dataDir, 'app.db'));
  const accounts = createAccounts(db);
  const catalog = createCatalog(db, join(dataDir, 'files'));
  const purge = setInterval(() => accounts.purgeExpired(), 3_600_000);
  purge.unref();

  async function accountApi(req, res, path, ip) {
    const method = req.method;
    // Check where the request came from before reading anything else.
    if (method !== 'GET' && !sameSite(req)) return send(res, 403, { error: 'This request did not come from our site.' });
    const me = accounts.session(readCookie(req, COOKIE));
    let m;

    // PDF upload: raw bytes, not JSON, so it is handled before the JSON body is read.
    if ((m = path.match(/^\/api\/catalog\/([\w-]{1,32})\/files$/)) && method === 'POST') {
      if (!me) throw new HttpError(401, 'Please log in.');
      if (!allowWrite(ip)) return send(res, 429, { error: 'Too many uploads. Wait a minute.' });
      if (!/^application\/pdf\b/i.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'Only PDF files can be uploaded.' });
      const data = await readRaw(req, MAX_PDF_BYTES);
      let name = 'document.pdf';
      try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')).slice(0, 300) || name; } catch { /* keep default */ }
      return send(res, 201, catalog.addFile(me, m[1], name, data, ip));
    }
    if ((m = path.match(/^\/api\/files\/([\w-]{1,32})$/)) && method === 'GET') {
      const f = catalog.fileFor(me, m[1]);
      const ascii = f.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
      res.writeHead(200, headers({
        'Content-Type': 'application/pdf', 'Content-Length': String(f.size), 'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        'Content-Security-Policy': "sandbox; default-src 'none'",
      }));
      createReadStream(f.path).on('error', () => res.destroy()).pipe(res);
      return true;
    }

    const body = method === 'GET' || method === 'DELETE' ? null : await readBody(req);
    const need = () => { if (!me) throw new HttpError(401, 'Please log in.'); return me; };
    const setSession = token => ({ 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });

    if (path === '/api/auth/signup' && method === 'POST') {
      if (!allowAuth(ip)) return send(res, 429, { error: 'Too many tries. Wait a minute.' }, undefined, { 'Retry-After': '60' });
      const { token } = accounts.signup(body || {});
      return send(res, 201, { ok: true }, undefined, setSession(token));
    }
    if (path === '/api/auth/login' && method === 'POST') {
      if (!allowAuth(ip)) return send(res, 429, { error: 'Too many tries. Wait a minute.' }, undefined, { 'Retry-After': '60' });
      const { token } = accounts.login(body || {});
      return send(res, 200, { ok: true }, undefined, setSession(token));
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      accounts.logout(me);
      return send(res, 200, { ok: true }, undefined, { 'Set-Cookie': sessionCookie('', 0) });
    }
    if (path === '/api/auth/me' && method === 'GET') return me ? send(res, 200, accounts.me(me)) : send(res, 200, { user: null });
    if (path === '/api/auth/switch' && method === 'POST') { accounts.switchCompany(need(), body?.companyId); return send(res, 200, { ok: true }); }
    if (path === '/api/company' && method === 'PUT') { accounts.renameCompany(need(), body?.name); return send(res, 200, { ok: true }); }

    if (path === '/api/team' && method === 'GET') return send(res, 200, accounts.team(need()));
    if (path === '/api/team/invites' && method === 'POST') {
      const { token } = accounts.invite(need(), body || {});
      // Build the link from our configured address, never from the request (a forged Host header could point it at a fake site).
      const origin = process.env.PUBLIC_ORIGIN || `${process.env.HTTPS === '1' ? 'https' : 'http'}://${req.headers.host}`;
      return send(res, 201, { link: `${origin}/invite?token=${token}` });
    }
    if ((m = path.match(/^\/api\/team\/members\/([\w-]{1,64})$/)) && method === 'DELETE') { accounts.removeMember(need(), m[1]); return send(res, 200, { ok: true }); }
    if (path === '/api/invites/info' && method === 'POST') return send(res, 200, accounts.inviteInfo(body?.token));
    if (path === '/api/invites/accept' && method === 'POST') { accounts.acceptInvite(need(), body?.token); return send(res, 200, { ok: true }); }

    if (path === '/api/admin/enter' && method === 'POST') {
      if (!allowAuth(ip)) return send(res, 429, { error: 'Too many tries. Wait a minute.' });
      return send(res, 200, accounts.enterAdmin(need(), body?.password, ip));
    }
    if (path === '/api/admin/exit' && method === 'POST') { accounts.exitAdmin(need(), ip); return send(res, 200, { ok: true }); }
    if (path === '/api/admin/overview' && method === 'GET') return send(res, 200, accounts.adminOverview(need()));
    if (path === '/api/admin/companies' && method === 'GET') return send(res, 200, { companies: accounts.adminCompanies(need()) });
    if (path === '/api/admin/users' && method === 'GET') return send(res, 200, { users: accounts.adminUsers(need()) });
    if (path === '/api/admin/audit' && method === 'GET') return send(res, 200, { audit: accounts.adminAudit(need()) });
    if ((m = path.match(/^\/api\/admin\/users\/([\w-]{1,64})\/(unlock|disable|enable)$/)) && method === 'POST') {
      accounts.adminUserAction(need(), m[1], m[2], ip); return send(res, 200, { ok: true });
    }

    if (path === '/api/catalog' && method === 'GET') {
      const room = new URL(req.url, 'http://local').searchParams.get('room');
      return send(res, 200, { products: catalog.list(me, { room: /^[a-z]{1,20}$/.test(room || '') ? room : null }) });
    }
    if (path === '/api/catalog' && method === 'POST') {
      if (!allowWrite(ip)) return send(res, 429, { error: 'Too many saves. Wait a minute.' });
      return send(res, 201, catalog.create(me, body || {}, ip));
    }
    if ((m = path.match(/^\/api\/catalog\/([\w-]{1,32})$/))) {
      if (method === 'GET') return send(res, 200, catalog.get(me, m[1]));
      if (method === 'PUT') {
        if (!allowWrite(ip)) return send(res, 429, { error: 'Too many saves. Wait a minute.' });
        return send(res, 200, catalog.update(me, m[1], body || {}, ip));
      }
      if (method === 'DELETE') { catalog.remove(me, m[1], ip); return send(res, 200, { ok: true }); }
    }
    if ((m = path.match(/^\/api\/files\/([\w-]{1,32})$/)) && method === 'DELETE') { catalog.removeFile(me, m[1], ip); return send(res, 200, { ok: true }); }

    if (path === '/api/projects' && method === 'GET') return send(res, 200, { projects: accounts.listProjects(need()) });
    if (path === '/api/projects' && method === 'POST') {
      if (!allowWrite(ip)) return send(res, 429, { error: 'Too many saves. Wait a minute.' });
      return send(res, 201, accounts.createProject(need(), body || {}));
    }
    if ((m = path.match(/^\/api\/projects\/([\w-]{6,20})(\/[a-z]+)?$/))) {
      const [, id, sub] = m;
      if (!sub && method === 'GET') return send(res, 200, accounts.getProject(need(), id));
      if (!sub && method === 'PUT') {
        if (!allowWrite(ip)) return send(res, 429, { error: 'Too many saves. Wait a minute.' });
        return send(res, 200, accounts.saveProject(need(), id, body || {}));
      }
      if (!sub && method === 'DELETE') { accounts.deleteProject(need(), id); return send(res, 200, { ok: true }); }
      if (sub === '/versions' && method === 'GET') return send(res, 200, { versions: accounts.versions(need(), id) });
      if (sub === '/restore' && method === 'POST') return send(res, 200, accounts.restore(need(), id, body?.version));
      if (sub === '/duplicate' && method === 'POST') return send(res, 201, accounts.duplicate(need(), id));
    }
    return null;
  }
  const ready = mkdir(designsDir, { recursive: true });

  async function load(id) {
    try { return JSON.parse(await readFile(join(designsDir, `${id}.json`), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  async function save(id, record) {
    const file = join(designsDir, `${id}.json`), tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(tmp, JSON.stringify(record));
    await rename(tmp, file);
  }
  const clean = cleanDesign;

  async function api(req, res, path) {
    await ready;
    const ip = clientIp(req);
    if (path === '/api/health') return send(res, 200, { ok: true });
    if (!allowApi(ip)) return send(res, 429, { error: 'Too many requests. Wait a minute.' }, undefined, { 'Retry-After': '60' });
    if (/^\/api\/(auth|team|invites|projects|company|admin|catalog|files)(\/|$)/.test(path)) {
      try {
        const handled = await accountApi(req, res, path, ip);
        if (handled !== null) return handled;
        return send(res, 404, { error: 'Not found.' });
      } catch (e) {
        if (e instanceof HttpError) return send(res, e.status, { error: e.message, ...e.extra });
        throw e;
      }
    }

    if (path === '/api/designs' && req.method === 'POST') {
      if (!allowWrite(ip)) return send(res, 429, { error: 'Too many saves. Wait a minute.' });
      const body = await readBody(req);
      const problem = invalid(body);
      if (problem) return send(res, 400, { error: problem });
      const id = randomBytes(8).toString('hex').replace(/[^a-z0-9]/g, '').slice(0, 10).padEnd(10, '0');
      const key = randomBytes(24).toString('base64url');
      const now = new Date().toISOString();
      await save(id, { id, keyHash: hash(key).toString('hex'), created: now, updated: now, design: clean(body) });
      return send(res, 201, { id, key, updated: now });
    }

    const m = path.match(/^\/api\/designs\/([^/]+)$/);
    if (m) {
      const id = m[1];
      if (!ID.test(id)) return send(res, 404, { error: 'Design not found.' });
      const record = await load(id);
      if (!record) return send(res, 404, { error: 'Design not found.' });
      if (req.method === 'GET') return send(res, 200, { id, updated: record.updated, design: record.design });
      if (req.method === 'PUT') {
        if (!allowWrite(ip)) return send(res, 429, { error: 'Too many saves. Wait a minute.' }, undefined, { 'Retry-After': '60' });
        const key = String(req.headers['x-edit-key'] || '');
        const ok = key && timingSafeEqual(hash(key), Buffer.from(record.keyHash, 'hex'));
        if (!ok) return send(res, 403, { error: 'You can view this design but not change it. Save a copy instead.' });
        const body = await readBody(req);
        const problem = invalid(body);
        if (problem) return send(res, 400, { error: problem });
        record.design = clean(body); record.updated = new Date().toISOString();
        await save(id, record);
        return send(res, 200, { id, updated: record.updated });
      }
      return send(res, 405, { error: 'Method not allowed.' }, undefined, { Allow: 'GET, PUT' });
    }
    return send(res, 404, { error: 'Not found.' });
  }

  const fileCache = new Map();
  async function serveFile(req, res, path) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
    let rel = decodeURIComponent(path);
    if (rel === '/') rel = '/index.html';
    if (!extname(rel)) rel += '.html';
    const file = resolve(PUBLIC, '.' + normalize(rel));
    if (!file.startsWith(PUBLIC + '/') && file !== PUBLIC) return send(res, 404, 'Not found', 'text/plain');
    try {
      // Files are kept in memory with a fingerprint (ETag). A browser that already has the file gets a tiny
      // "304 not changed" instead of the whole file again. The 3D library rarely changes, so it may be kept a week.
      const st = await stat(file);
      if (!st.isFile()) throw new Error('not a file');
      let hit = fileCache.get(file);
      if (!hit || hit.mtime !== st.mtimeMs || hit.size !== st.size) {
        const data = await readFile(file);
        hit = { data, mtime: st.mtimeMs, size: st.size, etag: `"${createHash('sha1').update(data).digest('base64url').slice(0, 22)}"` };
        if (data.length <= 4 * 1024 * 1024) fileCache.set(file, hit);
      }
      const type = TYPES[extname(file)] || 'application/octet-stream';
      const cache = rel.startsWith('/vendor/') ? 'public, max-age=604800' : 'no-cache';
      if (req.headers['if-none-match'] === hit.etag) { res.writeHead(304, headers({ ETag: hit.etag, 'Cache-Control': cache })); return res.end(); }
      res.writeHead(200, headers({ 'Content-Type': type, 'Cache-Control': cache, ETag: hit.etag }));
      res.end(req.method === 'HEAD' ? undefined : hit.data);
    } catch {
      const page = await readFile(join(PUBLIC, '404.html')).catch(() => 'Not found');
      send(res, 404, page, 'text/html; charset=utf-8');
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    try {
      if (url.pathname.startsWith('/api/')) await api(req, res, url.pathname);
      else await serveFile(req, res, url.pathname);
    } catch (e) {
      if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong.' });
      if (!e.status) console.error(e);
    }
  });
  server.headersTimeout = 15_000;   // slow-header attacks
  server.requestTimeout = 30_000;   // slow-body attacks
  server.keepAliveTimeout = 5_000;
  server.on('close', () => { clearInterval(purge); try { db.close(); } catch { /* already closed */ } });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  createApp().listen(port, host, () => console.log(`My Next Space Studio on http://${host}:${port}`));
}
