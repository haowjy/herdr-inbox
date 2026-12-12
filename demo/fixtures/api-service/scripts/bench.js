#!/usr/bin/env node
/**
 * Latency benchmark: p50/p95 per route through the store `createSessionStore`
 * returns today, under the simulated network model (src/net). Deterministic
 * and fast: no sleeping, the model adds each store call's latency to a
 * virtual clock.
 *
 *   npm run bench            table + JSON
 *   npm run bench -- --json  JSON only
 */
import { pathToFileURL } from "node:url";

import { SimulatedNetwork } from "../src/net/simulated-network.js";
import { routes } from "../src/routes/index.js";
import { LegacyPgSessionStore } from "../src/session/legacy-pg.js";
import { RedisSessionStore } from "../src/session/redis.js";
import { createSessionStore } from "../src/session/store.js";

const REQUESTS_PER_ROUTE = 400;
const SESSIONS = 50;

function percentile(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

export async function runBench() {
  const net = new SimulatedNetwork({ seed: 42 });
  const seed = {};
  for (let i = 0; i < SESSIONS; i++) {
    seed[`tok_bench_${i}`] = { userId: `usr_${i}`, role: "member", expiresAt: Date.now() + 3_600_000 };
  }
  // Both stores hold the same live sessions (Redis is provisioned and warmed).
  const pg = new LegacyPgSessionStore({ seed: structuredClone(seed), net });
  const redis = new RedisSessionStore({ seed: structuredClone(seed), net });
  const store = createSessionStore({ pg, redis });

  const results = [];
  for (const [route, handler] of Object.entries(routes)) {
    const samples = [];
    for (let i = 0; i < REQUESTS_PER_ROUTE; i++) {
      net.elapsedMs = 0;
      const res = await handler(`tok_bench_${i % SESSIONS}`, { store, net });
      if (res.status !== 200) throw new Error(`${route} returned ${res.status}: ${JSON.stringify(res.body)}`);
      samples.push(net.elapsedMs);
    }
    samples.sort((a, b) => a - b);
    results.push({
      route,
      p50: Math.round(percentile(samples, 50)),
      p95: Math.round(percentile(samples, 95)),
    });
  }
  const backend = net.calls.redis > net.calls.postgres ? "redis" : "postgres";
  return { backend, requestsPerRoute: REQUESTS_PER_ROUTE, unit: "ms", routes: results };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runBench();
  if (!process.argv.includes("--json")) {
    console.log(`Session store: ${result.backend} · ${result.requestsPerRoute} requests per route\n`);
    console.log("route        p50 ms   p95 ms");
    console.log("-----------  -------  -------");
    for (const r of result.routes) {
      console.log(`${r.route.padEnd(11)}  ${String(r.p50).padStart(7)}  ${String(r.p95).padStart(7)}`);
    }
    console.log("");
  }
  console.log(JSON.stringify(result, null, 2));
}
