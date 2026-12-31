// Product catalog: each company's own products, platform products everyone sees, and PDF documents.
// Every permission check happens here, on the server.
import { randomBytes, createHash } from 'node:crypto';
import { writeFileSync, renameSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { cleanProduct, ProductError } from '../public/product.js';
import { HttpError } from './accounts.mjs';
import { tx } from './db.mjs';

const fail = (status, message) => { throw new HttpError(status, message); };
const now = () => new Date().toISOString();
const newId = () => randomBytes(12).toString('base64url'); // 16 characters
const ID = /^[A-Za-z0-9_-]{16}$/;

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const LIMITS = { companyProducts: 2000, platformProducts: 5000, filesPerProduct: 10, companyFiles: 300 };
const EDIT_ROLES = ['owner', 'designer'];

/** A file name that is safe to show and to put in a download header. */
export function safeFileName(name) {
  const base = String(name || '').normalize('NFKC').replace(/\.pdf$/i, '')
    .replace(/[^\p{L}\p{N} ._()-]+/gu, '_').replace(/\.{2,}/g, '.').replace(/^[ ._-]+|[ ._-]+$/g, '').slice(0, 80);
  return `${base || 'document'}.pdf`;
}

export function createCatalog(db, filesDir) {
  const q = sql => db.prepare(sql);
  mkdirSync(filesDir, { recursive: true });

  const isAdminMode = s => !!(s?.isAdmin && s.adminUntil);
  function audit(s, action, target, ip) {
    q('INSERT INTO admin_audit (at, admin_id, action, target, ip) VALUES (?,?,?,?,?)').run(now(), s.user.id, action, target ?? null, ip ?? null);
  }
  function check(input) {
    try { return cleanProduct(input); } catch (e) { if (e instanceof ProductError) fail(400, e.message); throw e; }
  }
  const filesOf = id => q('SELECT id, name, size, created_at FROM product_files WHERE product_id = ? ORDER BY created_at').all(id).map(f => ({ id: f.id, name: f.name, size: f.size, createdAt: f.created_at }));
  const view = (r, s) => ({
    id: r.id, ref: `c:${r.id}`, scope: r.company_id ? 'company' : 'platform',
    canEdit: r.company_id ? !!s && s.company.id === r.company_id && EDIT_ROLES.includes(s.role) : isAdminMode(s),
    product: JSON.parse(r.data), files: filesOf(r.id), updatedAt: r.updated_at,
  });

  /** A product this visitor may see, or 404 (the same answer whether it exists elsewhere or not). */
  function visible(s, id) {
    if (!ID.test(String(id || ''))) fail(404, 'Product not found.');
    const r = q('SELECT * FROM products WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!r || (r.company_id && r.company_id !== s?.company.id)) fail(404, 'Product not found.');
    return r;
  }
  function editable(s, id) {
    if (!s) fail(401, 'Please log in.');
    const r = visible(s, id);
    if (r.company_id ? !EDIT_ROLES.includes(s.role) : !isAdminMode(s)) fail(403, "You can't change this product.");
    return r;
  }

  function list(s, { room } = {}) {
    const rows = q(`SELECT * FROM products WHERE deleted_at IS NULL AND (company_id IS NULL OR company_id = ?)
                    ${room ? 'AND room_type = ?' : ''} ORDER BY company_id IS NULL, brand, name LIMIT 7000`)
      .all(...[s?.company.id ?? '', ...(room ? [room] : [])]);
    return rows.map(r => view(r, s));
  }
  function get(s, id) { return view(visible(s, id), s); }

  function create(s, input, ip) {
    if (!s) fail(401, 'Please log in.');
    const platform = input?.scope === 'platform';
    if (platform ? !isAdminMode(s) : !EDIT_ROLES.includes(s.role)) fail(403, platform ? 'Only platform admins in admin mode can publish to everyone.' : "Sales members can't add products.");
    const p = check(input?.product);
    const count = platform
      ? q('SELECT COUNT(*) AS n FROM products WHERE company_id IS NULL AND deleted_at IS NULL').get().n
      : q('SELECT COUNT(*) AS n FROM products WHERE company_id = ? AND deleted_at IS NULL').get(s.company.id).n;
    if (count >= (platform ? LIMITS.platformProducts : LIMITS.companyProducts)) fail(429, 'The catalog is full. Remove old products first.');
    const id = newId(), t = now();
    q(`INSERT INTO products (id, company_id, name, brand, room_type, category, data, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, platform ? null : s.company.id, p.identity.name, p.identity.brand, p.identity.roomType, p.identity.category, JSON.stringify(p), s.user.id, t, t);
    if (platform) audit(s, 'platform_product_add', `${p.identity.name} (${id})`, ip);
    return get(s, id);
  }
  function update(s, id, input, ip) {
    const r = editable(s, id);
    const p = check(input?.product);
    q('UPDATE products SET name = ?, brand = ?, room_type = ?, category = ?, data = ?, updated_at = ? WHERE id = ?')
      .run(p.identity.name, p.identity.brand, p.identity.roomType, p.identity.category, JSON.stringify(p), now(), r.id);
    if (!r.company_id) audit(s, 'platform_product_edit', `${p.identity.name} (${id})`, ip);
    return get(s, id);
  }
  function remove(s, id, ip) {
    const r = editable(s, id);
    q('UPDATE products SET deleted_at = ? WHERE id = ?').run(now(), r.id);
    if (!r.company_id) audit(s, 'platform_product_remove', `${r.name} (${id})`, ip);
  }

  /** Store a PDF for a product. The bytes are checked: it must really be a PDF, not just named like one. */
  function addFile(s, productId, name, data, ip) {
    const r = editable(s, productId);
    if (!Buffer.isBuffer(data) || data.length < 8) fail(400, 'The file is empty.');
    if (data.length > MAX_PDF_BYTES) fail(413, 'PDFs can be up to 10 MB.');
    if (!data.subarray(0, 1024).includes('%PDF-')) fail(400, 'Only PDF files can be uploaded.');
    if (q('SELECT COUNT(*) AS n FROM product_files WHERE product_id = ?').get(r.id).n >= LIMITS.filesPerProduct) fail(429, `Up to ${LIMITS.filesPerProduct} files per product.`);
    if (r.company_id && q('SELECT COUNT(*) AS n FROM product_files WHERE company_id = ?').get(r.company_id).n >= LIMITS.companyFiles) fail(429, 'Your workspace has reached its file limit.');
    const id = newId(), clean = safeFileName(name);
    const sha = createHash('sha256').update(data).digest('hex');
    const path = join(filesDir, `${id}.pdf`), tmp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(tmp, data, { mode: 0o640 });
    renameSync(tmp, path);
    try {
      tx(db, () => q('INSERT INTO product_files (id, product_id, company_id, name, size, sha256, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(id, r.id, r.company_id, clean, data.length, sha, s.user.id, now()));
    } catch (e) { rmSync(path, { force: true }); throw e; }
    if (!r.company_id) audit(s, 'platform_file_add', `${clean} (${id})`, ip);
    return { id, name: clean, size: data.length };
  }
  /** Where a file lives on disk, if this visitor may download it. */
  function fileFor(s, fileId) {
    if (!ID.test(String(fileId || ''))) fail(404, 'File not found.');
    const f = q(`SELECT f.*, p.deleted_at FROM product_files f JOIN products p ON p.id = f.product_id WHERE f.id = ?`).get(fileId);
    if (!f || f.deleted_at || (f.company_id && f.company_id !== s?.company.id)) fail(404, 'File not found.');
    return { name: f.name, size: f.size, path: join(filesDir, `${f.id}.pdf`) };
  }
  function removeFile(s, fileId, ip) {
    if (!ID.test(String(fileId || ''))) fail(404, 'File not found.');
    const f = q('SELECT * FROM product_files WHERE id = ?').get(fileId);
    if (!f) fail(404, 'File not found.');
    editable(s, f.product_id);
    q('DELETE FROM product_files WHERE id = ?').run(f.id);
    rmSync(join(filesDir, `${f.id}.pdf`), { force: true });
    if (!f.company_id) audit(s, 'platform_file_remove', `${f.name} (${f.id})`, ip);
  }

  return { list, get, create, update, remove, addFile, fileFor, removeFile };
}
