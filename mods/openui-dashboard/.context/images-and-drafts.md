# Remote images and field drafts

Two pieces of coordinator state (`coordinator.js`) that pages share or keep across patches. In both, the obvious design failed review.

## Remote images

GPUI in herdr has no HTTP client, so `image()` can't load an `http(s)` URL. `resolveImageSrc` fetches the URL with `curl` (http and https only, no globbing) on the page's machine into `data/image-cache/`, then gives `image()` the file path.

One cache entry per (machine, URL) owns a remote image's fetch state, failure count and next-retry time. Pages only read it. This entry used to be invalidated by each page's `updated_at`. Two pages showing the same failing URL then reset each other's backoff: a URL returning 503 got 38 requests in two seconds. A cache per page would avoid that but would download and store the same file once per page.

- **Generations:** each attempt bumps the entry's generation and writes to a file named after it. A fetch that finishes after a newer one started deletes its own file and publishes nothing.
- **Backoff:** failures back off exponentially (`IMAGE_RETRY_BASE_MS` up to `IMAGE_RETRY_MAX_MS`). The first `IMAGE_RETRY_AUTO_MAX` retries are scheduled automatically. After that, the next retry waits for something else to redraw the page.

Local file paths keep a separate entry per page, and are copied again when the page changes.

## Field drafts across page patches

When the agent patches a page, what the user typed into a text field survives if the field keeps its name and its owner can still be identified. For a standalone `Input` or `TextArea`, the owner is its statement. For a field in a `Form`, it is the same statement plus a non-empty form name that is unique there. The widget may change, for example from `Input` to `TextArea` or from text to password.

A staged form answer survives only an unchanged form. Answers (`page.staged`, `page.details`, `page.sentMap`) are keyed by the full control key `stmt#place@hash`, and the hash covers the whole form. Any change to the form therefore unstages it, so an answer staged against an older form is never sent for a different one.

- **Standalone keys:** standalone fields are keyed `stmt:<statementId>` (`renderer.js` `getActiveStmtId`), not by their position.
- **Text only:** only string values carry over. Select, CheckBoxGroup and other values reset when their form changes, because carrying them over could submit an option the agent removed.
- **Forms match by name:** position in the statement can't identify a form. Removing an earlier inline form shifts `root#1` to `root#0`, which would move one form's text into another.
- **Where it lives:** `core.js` `analyzeControls` records which text fields each statement and form has (`standaloneTextFields`, and `textFields` per form). `coordinator.js` `syncPage` keeps drafts that match. `main.js` releases native editor handles for fields that no longer exist.

## Mermaid diagrams

A Mermaid cache entry belongs to the coordinator, not to the view that asked
for it. The key is the exact diagram source and theme palette. Node reads the
source from a temporary file on Herdr’s machine. At most two jobs run at a
time. A job finishing redraws open views, so only diagrams they still ask for
take the next slots.

GPUI caches images by path, so each render uses a new SVG filename. The
coordinator removes entries and their SVGs after 30 minutes without a draw,
including theme variants and old edits. The zoom window counts as a draw.
The first render after startup clears files left by the last run.
