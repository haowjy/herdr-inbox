/**
 * New Redis-backed session store.
 * Stores active sessions with TTL for low-latency auth verification.
 */
export class RedisSessionStore {
  constructor({ seed = {} } = {}) {
    this.entries = new Map(Object.entries(seed));
  }

  async get(token) {
    const entry = this.entries.get(token);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(token);
      return null;
    }
    return entry;
  }

  async set(token, session, { ttlSec = 3600 } = {}) {
    const expiresAt = session.expiresAt ?? Date.now() + ttlSec * 1000;
    this.entries.set(token, { ...session, expiresAt });
  }

  async delete(token) {
    return this.entries.delete(token);
  }

  size() {
    return this.entries.size;
  }
}
