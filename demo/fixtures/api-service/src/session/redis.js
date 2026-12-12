import { noNetwork } from "../net/simulated-network.js";

/**
 * New Redis-backed session store.
 * Stores active sessions with TTL for low-latency auth verification.
 * Every call is one command round trip.
 */
export class RedisSessionStore {
  constructor({ seed = {}, net = noNetwork } = {}) {
    this.entries = new Map(Object.entries(seed));
    this.net = net;
  }

  async get(token) {
    await this.net.roundTrip("redis");
    const entry = this.entries.get(token);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(token);
      return null;
    }
    return entry;
  }

  async set(token, session, { ttlSec = 3600 } = {}) {
    await this.net.roundTrip("redis");
    const expiresAt = session.expiresAt ?? Date.now() + ttlSec * 1000;
    this.entries.set(token, { ...session, expiresAt });
  }

  async delete(token) {
    await this.net.roundTrip("redis");
    return this.entries.delete(token);
  }

  size() {
    return this.entries.size;
  }
}
