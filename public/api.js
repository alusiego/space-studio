// Talking to our server. Every change carries the X-MNSS header, which other websites can't send.
export async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-MNSS': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  if (!res.ok) {
    const err = new Error(data?.error || 'Something went wrong. Please try again.');
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}

let cached;
/** The logged-in person, or null. */
export async function whoAmI(fresh = false) {
  if (!cached || fresh) cached = api('GET', '/api/auth/me').then(d => (d.user ? d : null)).catch(() => null);
  return cached;
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Only allow going back to a page on our own site after logging in. */
export function safeNext(v, fallback = './app') {
  return typeof v === 'string' && /^\/(?!\/)[\w\-./?=&%]*$/.test(v) ? v : fallback;
}
