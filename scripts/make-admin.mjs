// Make an existing account a platform admin (or remove it with --remove).
// Run on the server:  sudo -u mnss node scripts/make-admin.mjs you@example.com
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../lib/db.mjs';
import { createAccounts } from '../lib/accounts.mjs';

const args = process.argv.slice(2);
const email = args.find(a => !a.startsWith('--'));
if (!email) { console.error('Usage: node scripts/make-admin.mjs you@example.com [--remove]'); process.exit(1); }
const root = fileURLToPath(new URL('..', import.meta.url));
const db = openDb(join(process.env.DATA_DIR || join(root, 'data'), 'app.db'));
try {
  createAccounts(db).setPlatformAdmin(email, !args.includes('--remove'));
  console.log(args.includes('--remove') ? `${email} is no longer an admin.` : `${email} is now a platform admin. Log in, then use "Enter admin mode".`);
} catch (e) { console.error(e.message); process.exit(1); } finally { db.close(); }
