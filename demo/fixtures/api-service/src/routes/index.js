import { verifySession } from "../auth/verify.js";

/**
 * Route handlers. Each takes the bearer token plus the session store and the
 * network model, and returns { status, body }. Session-backed routes verify
 * the token and then touch the session again (activity stamp, cart lock).
 */
export const routes = {
  async "/health"(_token, { net }) {
    net.compute(8, 4);
    return { status: 200, body: { ok: true } };
  },

  async "/profile"(token, { store, net }) {
    const auth = await verifySession(token, store);
    if (!auth.valid) return { status: 401, body: auth };
    const session = await store.get(token); // profile prefs live on the session
    net.compute(9, 4);
    return { status: 200, body: { userId: auth.userId, prefs: session.prefs ?? {} } };
  },

  async "/orders"(token, { store, net }) {
    const auth = await verifySession(token, store);
    if (!auth.valid) return { status: 401, body: auth };
    const session = await store.get(token);
    await store.set(token, { ...session, lastSeenAt: Date.now() });
    net.compute(11, 4);
    return { status: 200, body: { userId: auth.userId, orders: [] } };
  },

  async "/checkout"(token, { store, net }) {
    const auth = await verifySession(token, store);
    if (!auth.valid) return { status: 401, body: auth };
    const session = await store.get(token);
    await store.set(token, { ...session, cartLock: true });
    await store.get(token); // confirm the cart lock landed before charging
    await store.set(token, { ...session, cartLock: false, lastSeenAt: Date.now() });
    net.compute(12, 5);
    return { status: 200, body: { userId: auth.userId, charged: true } };
  },
};
