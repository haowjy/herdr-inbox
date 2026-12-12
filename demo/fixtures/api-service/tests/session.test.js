import test from "node:test";
import assert from "node:assert/strict";

import { verifySession } from "../src/auth/verify.js";
import { LegacyPgSessionStore } from "../src/session/legacy-pg.js";
import { RedisSessionStore } from "../src/session/redis.js";
import { createSessionStore } from "../src/session/store.js";
import { checkoutBanner } from "../src/status/banner.js";

const future = () => Date.now() + 60_000;

test("verifySession accepts a valid session from the store", async () => {
  const pg = new LegacyPgSessionStore({
    seed: {
      tok_legacy_1: { userId: "usr_42", role: "admin", expiresAt: future() },
    },
  });
  const store = createSessionStore({ pg });
  const res = await verifySession("tok_legacy_1", store);
  assert.deepEqual(res, { valid: true, userId: "usr_42", role: "admin" });
});

test("verifySession rejects malformed and expired tokens", async () => {
  const pg = new LegacyPgSessionStore({
    seed: {
      tok_old: { userId: "usr_99", role: "member", expiresAt: Date.now() - 1000 },
    },
  });
  const store = createSessionStore({ pg });
  assert.deepEqual(await verifySession("bad_token", store), {
    valid: false,
    reason: "malformed_token",
  });
  assert.deepEqual(await verifySession("tok_old", store), {
    valid: false,
    reason: "expired",
  });
});

test("RedisSessionStore stores and retrieves active sessions", async () => {
  const redis = new RedisSessionStore();
  await redis.set("tok_redis_1", { userId: "usr_7", role: "member", expiresAt: future() });
  const found = await redis.get("tok_redis_1");
  assert.equal(found?.userId, "usr_7");
});

test("LegacyPgSessionStore enforces readOnly mode on writes", async () => {
  const pg = new LegacyPgSessionStore({ readOnly: true });
  await assert.rejects(
    () => pg.set("tok_x", { userId: "usr_1", expiresAt: future() }),
    /read-only/,
  );
});

test("checkoutBanner warns when checkout p95 is over budget", () => {
  const routes = [{ route: "/checkout", p50: 300, p95: 412 }];
  assert.deepEqual(checkoutBanner({ backend: "postgres", routes }), {
    tone: "warning",
    title: "Slow session auth",
    detail: "Legacy Postgres · 412ms p95",
  });
  assert.equal(checkoutBanner({ backend: "redis", routes: [{ route: "/checkout", p50: 18, p95: 22 }] }).tone, "ok");
});
