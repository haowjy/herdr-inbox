# Browser UI

`openui-dashboard-serve.mjs` is a Node server; `browser-app.jsx` is the page it serves. The page renders with OpenUI's own React renderer (`@openuidev/react-lang` and `@openuidev/react-ui`) and answers pages the way the herdr mod does. The owner keeps both front ends, so a change to how the user answers a page goes into both.

## Built at serve start

The server bundles `browser-app.jsx` in memory with esbuild when it starts (`buildClientAssets`) and serves it as `/app.js`, with react-ui's CSS as `/openui-styles.css`. Nothing is written to disk and there is no build step for the browser. That makes `esbuild` a runtime dependency: an `npm ci --omit=dev` install has to be able to serve.

## Trust boundary

Any web page open in the user's browser can send requests to `127.0.0.1`. The server runs commands and has no authentication, so it trusts only files on disk, never what the browser sends.

- **Queries name a statement, not a command.** `POST /api/query` takes only `{ pageId, statementId }`. The server reads `page.oui` and `meta.json` from disk, finds that `Query` statement, and requires its tool name and arguments to be literals (`literalQueryCall`). It applies the same `liveTools` and `agentCommands` rules as herdr (`mods/openui-dashboard/.context/live-queries.md`) and runs the command with `execFile`, no shell, in the page's absolute `meta.cwd`. An ended page runs nothing. The cost: a query whose arguments depend on browser state (a form value, a selected row) doesn't run in the browser.
- **Same origin only.** The query endpoint requires both the `Host` and `Origin` headers to match the server's own address, and a JSON content type, which blocks cross-site form posts. On a loopback bind, every request with a non-loopback `Host` is refused, which blocks DNS rebinding.
- **Page files stay in the page folder.** `/files/<pageId>/<path>` resolves real paths, so a symlink pointing outside the page folder returns 404. Files are served with `Content-Security-Policy: sandbox` and `nosniff`, so an SVG or HTML file an agent drops in the folder can't run script in the dashboard's origin and call the query endpoint.
- **Mermaid output is an image.** Diagrams render client-side and display as a `data:` SVG `<img>`, so generated markup never enters the dashboard DOM (`mods/openui-dashboard/.context/mermaid.md`).

`/api/pages` and `/events` have no origin check; on loopback the `Host` check is what protects them. Binding with `--host` to another address prints a warning, and the README tells users to expose it only on a trusted network.
