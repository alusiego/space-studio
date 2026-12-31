# Security — My Next Space Studio

How we protect accounts, designs and companies, and how to report a problem.

**Report a security problem:** email security@getmynextspace.com. Please don't post it publicly first.

## Attack tests (run on every change)

`npm test` runs `test/security.test.mjs`: 30 attack tests that play an attacker. If a change reopens a hole, the tests fail and the change must not ship.

| # | Attack | Defence |
|---|--------|---------|
| 1–2 | SQL injection in login, names, ids | Every query is parameterised; ids are checked |
| 3 | Stored script (XSS) in names and projects | All user text is escaped; CSP `script-src 'self'` blocks inline scripts. A browser check confirms no script runs on 7 pages, including admin |
| 4 | Prototype pollution (`__proto__`) | Only known fields are copied; designs are cleaned |
| 5 | Hidden control and direction-flipping characters | Refused in names and emails |
| 6 | Cross-site request forgery | Every change needs the `X-MNSS` header and our own Origin; this is checked before anything else |
| 7 | Cookie theft through scripts or other sites | Cookie is HttpOnly, SameSite=Lax, and Secure on HTTPS |
| 8 | Session fixation / made-up tokens | Tokens are 32 random bytes, stored only as a hash; every login creates a new one |
| 9 | Copied cookie after logout | Logout deletes the session on the server |
| 10 | Open redirect after login | Only paths on our own site are allowed |
| 11 | Reading or changing another company's project (IDOR) | Every project query is limited to the user's own company |
| 12 | Switching into someone else's workspace | Membership is checked |
| 13 | Making yourself admin through request fields | Admin can only be set by a server command |
| 14 | Sales or designer acting as owner | Roles are checked on every team action; invites can't create owners |
| 15 | Stealing or guessing invite links | Long random tokens, tied to the invited email, used once, expire in 7 days |
| 16 | Admin abuse | Needs the password again; lasts 60 minutes; every action is logged; admins can't open customers' designs |
| 17 | Password guessing | Account locks for 15 minutes after 8 wrong tries |
| 18 | Finding which emails have accounts | Same answer for "no such email" and "wrong password" |
| 19 | Flooding login | 10 logins per minute per address, plus limits on writes and API calls |
| 20 | Weak or huge passwords | At least 10 characters, common or repeated passwords refused, 200-character limit |
| 21 | Oversized, broken or deeply nested bodies | 256 KB limit, clean 400 or 413 answers |
| 22 | Poisoned design data | Item, size, number and colour checks |
| 23 | Path traversal (`../`) | Only files inside `public/` are served |
| 24 | Clickjacking and content sniffing | Frame-ancestors none, nosniff, referrer policy, permissions policy, HSTS on HTTPS |
| 25 | Strange HTTP methods | Unknown routes and methods are refused |
| 26 | Forged Host header in invite links | Links use the fixed `PUBLIC_ORIGIN` |
| 27 | Slow-loris (keeping connections hanging) | Header, request and keep-alive timeouts |
| 28 | Removed or disabled users keeping access | Their sessions end immediately |
| 29 | Replaying an old save over newer work | Version check (409 conflict) |
| 30 | Reusing an invite link | Each invite works once |

| 31 | Room type named `__proto__` or `constructor` | Room and floor lists have no hidden built-in names (found by these tests and fixed) |

### Smart fitting attack tests (`test/fit-security.test.mjs`, 22 tests)

Designs can arrive from shared links, files or the API, so the fitting code treats every design as hostile:
unknown fix operations, missing items, NaN/Infinity/huge coordinates, path-like or cross-room item names,
strange rotations, prototype pollution, floods of 100,000 operations, the 300-item limit, 300 stacked copies,
loops that never settle, extra fields trying to change an item's size, and markup in names. None of them can
crash the checker, freeze the browser, break the plan or inject code.

### Product catalog and PDF upload attack tests (`test/catalog-security.test.mjs`, 24 tests)

| Attack | Defence |
|--------|---------|
| Reading, changing or deleting another company's products or PDFs | Every query is limited to the visitor's company; others get "not found" |
| Sales members or visitors adding products or uploading | Only owners and designers; uploads need a login |
| Forged requests from other sites, uploads included | Same `X-MNSS` + Origin check as everything else |
| Publishing to every customer without permission | Only platform admins in admin mode; logged in the activity log |
| A web page, script or program named `.pdf` | The bytes must really start like a PDF; anything else is refused |
| A file that is both a PDF and a web page | Downloads only as an attachment, with `nosniff` and a sandbox policy, so it can never run in our site |
| Uploads over 10 MB, announced or streamed | Cut off at 10 MB |
| File names with folders (`../`), line breaks or hidden characters | Names are cleaned; files are stored under random ids, never the given name |
| Filling the server | 10 files per product, 300 per workspace, 2,000 products per workspace |
| `javascript:`, `data:`, `http:`, local or password links | Only plain `https://` links to public websites |
| Scripts in names, unknown shapes/rooms, silly numbers, giant lists, prototype pollution | One shared rule set (`public/product.js`) checks every field on the server and in the browser |
| Designs carrying fake product copies | Product copies inside designs are re-checked with the same rules on every save and load |

### Finishes, floors, lighting and real-life access attack tests (`test/realism-security.test.mjs`, 20 tests)

Unknown or hidden-name finishes (`__proto__`, `constructor`), finishes that aren't text, unknown room finish slots,
unknown floors, extra fields on items, products pretending to be special units, broken colour temperatures
(found by these tests and fixed), unknown lighting names (fixed: the lighting list has no hidden names),
300-item designs, items far outside the room, and "move it out of the way" fixes that might push things outside the room.

### Extras, hoods, aquariums and opening doors (`test/extras-security.test.mjs`, 21 tests)

Unknown or hidden-name extras, extras that aren't simple on/off switches, fake backsplash finishes, products
pretending to be special units, many hoods or aquariums at once (speed), hoods hidden inside cabinets, cabinets
low over a hob, keyword tricks in JAY descriptions, page code in descriptions, open-door state never saved,
and caps on the number of lights so a big design can't overload a visitor's graphics card.

### Electrical planner (`test/electrical-security.test.mjs`, 20 tests)

Spreadsheet formula injection in the electrician's CSV (`=`, `+`, `-`, `@` at the start of a cell, from design
names or custom product names), line breaks and quotes in cells, huge designs (points are capped at 400),
broken positions and rotations, unknown items, markup in names, phantom circuits, products claiming special
volts or amps, and a check that every plan says a licensed electrician must do the work.

## Social engineering (tricking people instead of computers)

Code can't stop every trick, so these are our rules:

1. **We never ask for passwords.** Not by email, phone, chat or WhatsApp. The login page says so.
2. **Staff can't see passwords.** We only store a scrypt hash. Nobody, including admins, can read or "look up" a password.
3. **Admin power can't be talked into existence.** Only someone with server access can make an admin account (`scripts/make-admin.mjs`). No form, email or support request can do it.
4. **Admin actions need the password again** and are written to the activity log with time, person and address.
5. **Invites are tied to one email.** A forwarded or stolen link doesn't work for anyone else.
6. **Account recovery** (coming with email) will only send links to the email on the account. Support will never change an email or password because someone asks by phone or chat.
7. **Payments** (coming with Stripe) are handled by Stripe. We never ask for card numbers.

### Staff checklist

- Someone asks for a password, a code, or to "verify your account": **say no and report it.**
- Someone says they're the owner or the CEO and needs access urgently: **check through a known channel** (call the number already on file), never the one in the message.
- A request to change an email, a payout or an admin role: **needs written confirmation from the account owner's existing email.**
- A link to log in sent to you: **don't click it.** Type getmynextspace.com yourself.
- Keep the server SSH key on one laptop, use a password manager, and turn on two-factor login for GitHub, DigitalOcean, Cloudflare and Stripe.

## Server

- Ubuntu 24.04, firewall allowing only SSH, 80 and 443; SSH with a key only.
- The app runs as its own `mnss` user with no login, behind Caddy (automatic HTTPS).
- Daily DigitalOcean backups; the database lives in `/opt/mnss/data`.
- Secrets live in the server's environment, never in the code or the repo.
