# My Next Space Studio

Design any room before you buy a thing. My Next Space Studio is a free browser room planner for **kitchens, bathrooms, baby nurseries and home offices**.

- **JAY, the design assistant:** describe your room in plain words and JAY builds a full, editable layout. It respects your size, style, wishes and budget, and leaves out anything that won't fit safely.
- **Real-brand catalog** (Panasonic, Samsung, IKEA and more to come) with sizes from each maker's published specs and links to the source. 3D models are drawn at the real size.
- **Lighting modes:** daylight, golden hour, evening and night, with real ceiling lights.
- **Settings:** units (cm, or feet and inches), currency, theme (light or dark), text size, reduced motion, snapping, labels, default room and view, 3D quality, JAY behaviour, autosave, data export and "forget this device".
- **Accounts and company mode:**
  - sign up and log in;
  - company workspaces with owner, designer and sales roles;
  - team invites by link;
  - each company only ever sees its own projects.
- **Three ways to start:** guided design (step by step), Ask JAY (describe it) or blank slate.
- **Projects saved to your account:** auto-save, restore points for every save, duplicate, and a warning when a teammate saved at the same time.
- **2D floor plan + live 3D view.** Drag furniture in either view; wall pieces snap flat to the nearest wall.
- **Smart design checks** for each room:
  - clashes;
  - door swing;
  - the kitchen work triangle and island walkways;
  - toilet and vanity clearances;
  - nursery safety (crib away from windows, no shelves over the crib);
  - desk chair space.
- **Cost estimate** that updates as you design.
- **Save and share** with a link. Only the person who saved a design (who holds its private edit key) can change it; anyone else saves their own copy.
- **Picture export** of the 3D view, plus undo/redo, keyboard nudging and a phone layout.

The checks use common planning rules of thumb. They are guidance, not building codes.

## Run it

You need Node.js 20 or newer. There are no packages to install.

```sh
npm start        # http://127.0.0.1:3000
npm test         # 28 tests: room logic, JAY, server, accounts and security
```

Settings (environment variables):

| Name | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Use `0.0.0.0` inside Docker |
| `DATA_DIR` | `./data` | Where saved designs are kept |
| `HTTPS` | (off) | Set to `1` behind HTTPS to send the HSTS header |

## How it's built

- `server.mjs`: plain Node HTTP server. It serves `public/`, has a small JSON API (`/api/designs`), sets security headers (CSP, no framing, nosniff), limits saves per minute, and checks every design before storing it. Edit keys are stored only as hashes.
- `public/catalog.js`: rooms and furniture (sizes in cm, guide prices).
- `public/design.js`: room logic with no browser code: placing, snapping, turning, checks, estimate, validation. Shared by the browser, the server and the tests.
- `public/plan2d.js`: the SVG floor plan.
- `public/view3d.js`: the 3D view, using [three.js](https://threejs.org) (bundled in `public/vendor/`, MIT licence).
- `public/planner.js`: the planner page: undo, save, share, picture.
- `public/jay.js`: JAY. Reads a description into a brief, lays out the room, then tidies it until it passes the checks. Rule-based for now; a language model can be added behind the same `read()` brief.
- `lib/db.mjs`, `lib/accounts.mjs`: the SQLite database (built into Node 22+) and all account, team and project rules. Passwords are hashed with scrypt, logins use HttpOnly cookies, changes must carry the `X-MNSS` header from our own pages, and repeated wrong passwords lock the account for 15 minutes.
- `public/settings.js`: settings, units and currency helpers.
- `public/catalog-page.js`: the catalog page.

## Roadmap

- More rooms: bedroom, living room, kids' room, laundry.
- Accounts and design history (PostgreSQL).
- L-shaped rooms and angled walls.
- Real product catalogues and supplier prices.
- PDF export with plan, 3D picture and shopping list.

© CJ Tech. All rights reserved.
