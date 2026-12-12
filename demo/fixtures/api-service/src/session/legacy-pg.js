import { noNetwork } from "../net/simulated-network.js";

/**
 * Legacy Postgres-backed session store (table: user_sessions).
 * Holds active legacy tokens created before the Redis cutover.
 * Every call is one query round trip.
 */
export class LegacyPgSessionStore {
  constructor({ readOnly = false, seed = {}, net = noNetwork } = {}) {
    this.readOnly = readOnly;
    this.rows = new Map(Object.entries(seed));
    this.net = net;
  }

  async get(token) {
    await this.net.roundTrip("postgres");
    return this.rows.get(token) ?? null;
  }

  async set(token, session) {
    if (this.readOnly) {
      throw new Error("LegacyPgSessionStore is read-only");
    }
    await this.net.roundTrip("postgres");
    this.rows.set(token, session);
  }

  async delete(token) {
    if (this.readOnly) {
      throw new Error("LegacyPgSessionStore is read-only");
    }
    await this.net.roundTrip("postgres");
    return this.rows.delete(token);
  }

  size() {
    return this.rows.size;
  }
}
