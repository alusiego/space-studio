// Accounts, companies, teams and projects. All checks happen here, on the server.
import { randomBytes, scryptSync, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { tx } from './db.mjs';
import { invalid } from '../public/design.js';

export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

const now = () => new Date().toISOString();
const later = ms => new Date(Date.now() + ms).toISOString();
const sha = s => createHash('sha256').update(s).digest('hex');
const DAY = 86_400_000;
export const SESSION_DAYS = 30;
const MAX_FAILED = 8, LOCK_MINUTES = 15, KEEP_VERSIONS = 40;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

// ---------- passwords ----------
export function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export function checkPassword(pw, stored) {
  const [kind, s, k] = String(stored).split('$');
  if (kind !== 'scrypt' || !s || !k) return false;
  const key = scryptSync(pw, Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(k, 'base64');
  return want.length === key.length && timingSafeEqual(want, key);
}
const DUMMY_HASH = hashPassword(randomBytes(12).toString('hex'));

function cleanText(v, field, max) {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (!t) fail(400, `${field} is required.`);
  if (t.length > max) fail(400, `${field} must be ${max} characters or fewer.`);
  return t;
}
function cleanEmail(v) {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!EMAIL.test(e) || e.length > 254) fail(400, 'Enter a valid email address.');
  return e;
}
function checkNewPassword(pw, email) {
  if (typeof pw !== 'string' || pw.length < 10) fail(400, 'Use at least 10 characters for your password.');
  if (pw.length > 200) fail(400, 'That password is too long.');
  if (pw.toLowerCase().includes(email.split('@')[0]) && email.split('@')[0].length >= 4) fail(400, "Don't use your email name in your password.");
  if (/^(.)\1+$/.test(pw) || /^(0123456789|1234567890|password\d*|qwertyuiop)$/i.test(pw)) fail(400, 'That password is too easy to guess.');
}

export const ROLES = ['owner', 'designer', 'sales'];
const can = {
  invite: r => r === 'owner',
  removeMember: r => r === 'owner',
  renameCompany: r => r === 'owner',
  editProjects: r => ROLES.includes(r),
};

export function createAccounts(db) {
  const q = sql => db.prepare(sql);

  function newSession(userId, companyId) {
    const token = randomBytes(32).toString('base64url');
    q('INSERT INTO sessions (token_hash, user_id, company_id, created_at, expires_at) VALUES (?,?,?,?,?)')
      .run(sha(token), userId, companyId, now(), later(SESSION_DAYS * DAY));
    return token;
  }

  function signup({ name, email, password, company }) {
    name = cleanText(name, 'Your name', 80);
    email = cleanEmail(email);
    checkNewPassword(password, email);
    const companyName = typeof company === 'string' && company.trim() ? cleanText(company, 'Company name', 100) : null;
    if (q('SELECT 1 FROM users WHERE email = ?').get(email)) fail(409, 'An account with this email already exists. Log in instead.');
    return tx(db, () => {
      const userId = randomUUID(), companyId = randomUUID(), t = now();
      q('INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)').run(userId, email, name, hashPassword(password), t);
      q('INSERT INTO companies (id, name, kind, created_at) VALUES (?,?,?,?)').run(companyId, companyName || `${name.split(' ')[0]}'s space`, companyName ? 'company' : 'personal', t);
      q('INSERT INTO members (company_id, user_id, role, created_at) VALUES (?,?,?,?)').run(companyId, userId, 'owner', t);
      return { token: newSession(userId, companyId), userId, companyId };
    });
  }

  function login({ email, password }) {
    const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const user = q('SELECT * FROM users WHERE email = ?').get(e);
    if (!user) { checkPassword(String(password || ''), DUMMY_HASH); fail(401, 'Email or password is wrong.'); }
    if (user.locked_until && user.locked_until > now()) fail(429, 'Too many wrong tries. Wait 15 minutes, then try again.');
    if (!checkPassword(String(password || ''), user.password_hash)) {
      const n = user.failed_logins + 1;
      q('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?').run(n >= MAX_FAILED ? 0 : n, n >= MAX_FAILED ? later(LOCK_MINUTES * 60_000) : null, user.id);
      fail(401, 'Email or password is wrong.');
    }
    q('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?').run(user.id);
    const m = q('SELECT company_id FROM members WHERE user_id = ? ORDER BY created_at LIMIT 1').get(user.id);
    if (!m) fail(403, 'This account has no workspace. Contact support.');
    return { token: newSession(user.id, m.company_id) };
  }

  /** Who is logged in, from the session cookie. Returns null if not logged in. */
  function session(token) {
    if (!token || token.length > 100) return null;
    const s = q(`SELECT s.token_hash, s.user_id, s.company_id, s.expires_at, u.name, u.email, m.role, c.name AS company_name, c.kind
                 FROM sessions s JOIN users u ON u.id = s.user_id
                 JOIN members m ON m.user_id = s.user_id AND m.company_id = s.company_id
                 JOIN companies c ON c.id = s.company_id
                 WHERE s.token_hash = ?`).get(sha(token));
    if (!s) return null;
    if (s.expires_at <= now()) { q('DELETE FROM sessions WHERE token_hash = ?').run(s.token_hash); return null; }
    return { tokenHash: s.token_hash, user: { id: s.user_id, name: s.name, email: s.email }, company: { id: s.company_id, name: s.company_name, kind: s.kind }, role: s.role };
  }

  function logout(me) { if (me) q('DELETE FROM sessions WHERE token_hash = ?').run(me.tokenHash); }

  function me(s) {
    const companies = q(`SELECT c.id, c.name, c.kind, m.role FROM members m JOIN companies c ON c.id = m.company_id WHERE m.user_id = ? ORDER BY c.name`).all(s.user.id);
    return { user: s.user, company: s.company, role: s.role, companies: companies.map(c => ({ ...c })) };
  }

  function switchCompany(s, companyId) {
    const m = q('SELECT role FROM members WHERE user_id = ? AND company_id = ?').get(s.user.id, String(companyId || ''));
    if (!m) fail(403, "You're not a member of that workspace.");
    q('UPDATE sessions SET company_id = ? WHERE token_hash = ?').run(companyId, s.tokenHash);
  }

  function renameCompany(s, name) {
    if (!can.renameCompany(s.role)) fail(403, 'Only the owner can rename the workspace.');
    q("UPDATE companies SET name = ?, kind = 'company' WHERE id = ?").run(cleanText(name, 'Company name', 100), s.company.id);
  }

  // ---------- team ----------
  function team(s) {
    const members = q(`SELECT u.id, u.name, u.email, m.role, m.created_at FROM members m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? ORDER BY m.created_at`).all(s.company.id);
    const invites = s.role === 'owner'
      ? q(`SELECT email, role, created_at, expires_at FROM invites WHERE company_id = ? AND accepted_at IS NULL AND expires_at > ? ORDER BY created_at DESC`).all(s.company.id, now())
      : [];
    return { members: members.map(m => ({ ...m })), invites: invites.map(i => ({ ...i })) };
  }

  function invite(s, { email, role }) {
    if (!can.invite(s.role)) fail(403, 'Only the owner can invite people.');
    email = cleanEmail(email);
    if (!['designer', 'sales'].includes(role)) fail(400, 'Choose a role: designer or sales.');
    if (q('SELECT 1 FROM members m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND u.email = ?').get(s.company.id, email)) fail(409, "They're already in your team.");
    const count = q('SELECT COUNT(*) AS n FROM invites WHERE company_id = ? AND created_at > ?').get(s.company.id, later(-DAY)).n;
    if (count >= 50) fail(429, 'Too many invites today. Try again tomorrow.');
    const token = randomBytes(24).toString('base64url');
    q('INSERT INTO invites (token_hash, company_id, email, role, invited_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?)')
      .run(sha(token), s.company.id, email, role, s.user.id, now(), later(7 * DAY));
    return { token };
  }

  function inviteInfo(token) {
    const i = q(`SELECT i.email, i.role, i.expires_at, i.accepted_at, c.name AS company FROM invites i JOIN companies c ON c.id = i.company_id WHERE i.token_hash = ?`).get(sha(String(token || '')));
    if (!i || i.accepted_at || i.expires_at <= now()) fail(404, 'This invite has expired or was already used. Ask for a new one.');
    return { email: i.email, role: i.role, company: i.company };
  }

  function acceptInvite(s, token) {
    const i = q('SELECT * FROM invites WHERE token_hash = ?').get(sha(String(token || '')));
    if (!i || i.accepted_at || i.expires_at <= now()) fail(404, 'This invite has expired or was already used. Ask for a new one.');
    if (i.email !== s.user.email.toLowerCase()) fail(403, `This invite is for ${i.email}. Log in with that email to accept it.`);
    tx(db, () => {
      q('INSERT OR IGNORE INTO members (company_id, user_id, role, created_at) VALUES (?,?,?,?)').run(i.company_id, s.user.id, i.role, now());
      q('UPDATE invites SET accepted_at = ? WHERE token_hash = ?').run(now(), i.token_hash);
      q('UPDATE sessions SET company_id = ? WHERE token_hash = ?').run(i.company_id, s.tokenHash);
    });
  }

  function removeMember(s, userId) {
    if (!can.removeMember(s.role)) fail(403, 'Only the owner can remove people.');
    if (userId === s.user.id) fail(400, "You can't remove yourself.");
    const r = q('DELETE FROM members WHERE company_id = ? AND user_id = ?').run(s.company.id, String(userId || ''));
    if (!r.changes) fail(404, 'That person is not in your team.');
    q('DELETE FROM sessions WHERE user_id = ? AND company_id = ?').run(userId, s.company.id);
  }

  // ---------- projects ----------
  function checkDesign(design) {
    const problem = invalid(design);
    if (problem) fail(400, problem);
    return JSON.stringify(design);
  }
  const summary = r => ({ id: r.id, name: r.name, roomType: r.room_type, mode: r.mode, version: r.version, updatedAt: r.updated_at, createdAt: r.created_at, createdBy: r.creator });

  function listProjects(s) {
    return q(`SELECT p.*, u.name AS creator FROM projects p JOIN users u ON u.id = p.created_by
              WHERE p.company_id = ? AND p.deleted_at IS NULL ORDER BY p.updated_at DESC LIMIT 200`).all(s.company.id).map(summary);
  }

  function getProject(s, id) {
    const p = q('SELECT p.*, u.name AS creator FROM projects p JOIN users u ON u.id = p.created_by WHERE p.id = ? AND p.company_id = ? AND p.deleted_at IS NULL').get(String(id || ''), s.company.id);
    if (!p) fail(404, 'Project not found.');
    return { ...summary(p), design: JSON.parse(p.design) };
  }

  function createProject(s, { design, mode }) {
    if (!can.editProjects(s.role)) fail(403, "You can't create projects.");
    if (!['guided', 'blank', 'jay'].includes(mode)) fail(400, 'Unknown start mode.');
    const json = checkDesign(design);
    const count = q('SELECT COUNT(*) AS n FROM projects WHERE company_id = ? AND deleted_at IS NULL').get(s.company.id).n;
    if (count >= 1000) fail(429, 'This workspace has reached its project limit.');
    const id = randomBytes(9).toString('base64url'), t = now();
    tx(db, () => {
      q('INSERT INTO projects (id, company_id, created_by, name, room_type, mode, design, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,1,?,?)')
        .run(id, s.company.id, s.user.id, design.name.trim() || 'Untitled design', design.roomType, mode, json, t, t);
      q('INSERT INTO project_versions (project_id, version, design, saved_by, saved_at, label) VALUES (?,?,?,?,?,?)').run(id, 1, json, s.user.id, t, 'Created');
    });
    return getProject(s, id);
  }

  function saveProject(s, id, { design, version, label }) {
    if (!can.editProjects(s.role)) fail(403, "You can't edit projects.");
    const p = getProject(s, id);
    if (!Number.isInteger(version) || version !== p.version) fail(409, 'Someone else saved this project in the meantime. Reload to see their changes.', { latestVersion: p.version });
    const json = checkDesign(design), t = now(), v = p.version + 1;
    const cleanLabel = typeof label === 'string' && label.trim() ? label.trim().slice(0, 60) : null;
    tx(db, () => {
      q('UPDATE projects SET design = ?, name = ?, room_type = ?, version = ?, updated_at = ? WHERE id = ?').run(json, design.name.trim() || 'Untitled design', design.roomType, v, t, p.id);
      q('INSERT INTO project_versions (project_id, version, design, saved_by, saved_at, label) VALUES (?,?,?,?,?,?)').run(p.id, v, json, s.user.id, t, cleanLabel);
      q(`DELETE FROM project_versions WHERE project_id = ? AND label IS NULL AND version <= ?`).run(p.id, v - KEEP_VERSIONS);
    });
    return { id: p.id, version: v, updatedAt: t };
  }

  function versions(s, id) {
    const p = getProject(s, id);
    return q(`SELECT v.version, v.saved_at, v.label, u.name AS saved_by FROM project_versions v JOIN users u ON u.id = v.saved_by WHERE v.project_id = ? ORDER BY v.version DESC LIMIT 60`).all(p.id).map(r => ({ ...r }));
  }

  function restore(s, id, version) {
    const p = getProject(s, id);
    const old = q('SELECT design FROM project_versions WHERE project_id = ? AND version = ?').get(p.id, Number(version));
    if (!old) fail(404, 'That saved point is not available any more.');
    return saveProject(s, p.id, { design: JSON.parse(old.design), version: p.version, label: `Restored version ${version}` });
  }

  function duplicate(s, id) {
    const p = getProject(s, id);
    const copy = { ...p.design, name: `${p.design.name} (copy)`.slice(0, 80) };
    return createProject(s, { design: copy, mode: p.mode });
  }

  function deleteProject(s, id) {
    const p = q('SELECT created_by FROM projects WHERE id = ? AND company_id = ? AND deleted_at IS NULL').get(String(id || ''), s.company.id);
    if (!p) fail(404, 'Project not found.');
    if (s.role !== 'owner' && p.created_by !== s.user.id) fail(403, 'Only the owner or the person who made it can delete this project.');
    q('UPDATE projects SET deleted_at = ? WHERE id = ?').run(now(), id);
  }

  function purgeExpired() { q('DELETE FROM sessions WHERE expires_at <= ?').run(now()); }

  return { signup, login, session, logout, me, switchCompany, renameCompany, team, invite, inviteInfo, acceptInvite, removeMember,
    listProjects, getProject, createProject, saveProject, versions, restore, duplicate, deleteProject, purgeExpired };
}
