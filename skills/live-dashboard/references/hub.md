# Hub pages: when you coordinate other agents

Read this when you start, track or hand work to other agents that keep their own dashboards. Your page becomes the hub the user opens first; theirs stay their own.

## Every agent keeps its own page

Answers go to the agent whose page they were sent from: in Herdr, Send pastes them into that page's terminal. So don't make another agent's page a sub-dashboard of yours: its questions would reach your terminal, not its. A sub-dashboard (`$PAGE_DIR--<name>`) is only ever your own detail.

## What the hub holds

- **Where things stand overall:** one header with the state of the whole effort, and the decisions that belong to it as a whole: ones that span several agents, or set direction for all of them.
- **One line per agent you coordinate:** what it's doing and what waits on the user there ("Reviewer: 2 questions waiting", "Migration: tests passing, ready to merge"), with a button to its page: `Button("Reviewer", @OpenUrl("dashboard://<pageId>"), "tertiary")`. Link every agent that keeps a page. Write the line from what the agent last told you and from its page: the page index (below) gives its page title and waiting count, and its `page.oui` holds the rest.
- **Agents with no page of their own** (a headless helper whose result comes back to you) don't get a line with a link; put what they found, and any decision it raises, on your page.

A question about one agent's work belongs on that agent's page, where the answer reaches it directly. You may relay one onto the hub instead, for example to batch several agents' questions in one place. Then label it with the agent it's for; the answer comes to your terminal, and passing it on to that agent is your job. Either way the hub links the agent's page.

## Finding their pages

A page id is the agent's terminal id in Herdr, or the slug it chose in the browser backend. List the pages with their titles, waiting counts, sub-dashboards and links:

- Herdr: `node "$MOD_DIR/pages.mjs"` (your space; `--all` for every space, `--json` to parse).
- Browser: `npx -y github:haowjy/openui-dashboard --pages`.

When you start an agent, give it your page id so its page can link back to the hub: `Button("Hub", @OpenUrl("dashboard://<your pageId>"), "tertiary")`.

Run the list again before each hub update: the waiting counts tell you which lines changed, and it flags links to pages that no longer exist.

## How links open (Herdr)

A link to another agent's page focuses it where it's already open, or opens it beside that agent's terminal, so the user answers next to the agent that receives the answer. A link to one of your own sub-dashboards opens in the popped-out page window and reuses it, so your main page and terminal stay where they are.
