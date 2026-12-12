const BACKEND_LABEL = { postgres: "Legacy Postgres", redis: "Redis" };

/** Session auth is healthy when checkout p95 stays under this budget. */
export const CHECKOUT_P95_BUDGET_MS = 100;

/**
 * Checkout status banner shown above the order summary: built from a bench
 * result ({ backend, routes: [{ route, p50, p95 }] }).
 */
export function checkoutBanner(result) {
  const checkout = result.routes.find((r) => r.route === "/checkout");
  const backend = BACKEND_LABEL[result.backend] ?? result.backend;
  const p95 = Math.round(checkout.p95);
  if (p95 > CHECKOUT_P95_BUDGET_MS) {
    return { tone: "warning", title: "Slow session auth", detail: `${backend} · ${p95}ms p95` };
  }
  return { tone: "ok", title: "Session auth healthy", detail: `${backend} · ${p95}ms p95` };
}
