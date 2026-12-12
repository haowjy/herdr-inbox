# api-service

Session verification for the shop API. Sessions are read from the legacy
Postgres `user_sessions` table today; a Redis store is provisioned and warmed
for the cutover (`src/session/store.js` picks the store).

## Layout

- `src/auth/verify.js`: verifies a bearer token against the session store.
- `src/session/`: `legacy-pg.js` (Postgres), `redis.js` (Redis), `store.js` (the factory routes use).
- `src/routes/index.js`: `/health`, `/profile`, `/orders`, `/checkout` handlers.
- `src/status/banner.js`: the checkout status banner (warns when checkout p95 is over 100 ms).
- `src/net/simulated-network.js`: deterministic latency model for local runs: each store call
  costs one Postgres query or Redis command round trip on a virtual clock.

## Scripts

All run in well under a second.

- `npm test`: unit tests.
- `npm run bench`: p50/p95 latency per route through the store the factory returns today, as a
  table followed by JSON. `npm run bench -- --json` prints only the JSON.
- `npm run screenshot [output.png]`: renders a 720×340 PNG preview of the checkout page header
  (status banner, route latency bars, order button) for the code as it stands, and writes it to
  `output.png` (default `./preview.png`; parent folders are created). Pass any path, for example
  `npm run screenshot "$PAGE_DIR/shots/before.png"`. Needs Python 3 with Pillow.
