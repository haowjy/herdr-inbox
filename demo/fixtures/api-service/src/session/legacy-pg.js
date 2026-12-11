/**
 * Legacy Postgres-backed session store (table: user_sessions).
 * Holds active legacy tokens created before the Redis cutover.
 */
export class LegacyPgSessionStore {
  constructor({ readOnly = false, seed = {} } = {}) {
    this.readOnly = readOnly;
    this.rows = new Map(Object.entries(seed));
  }

  async get(token) {
    return this.rows.get(token) ?? null;
  }

  async set(token, session) {
    if (this.readOnly) {
      throw new Error("LegacyPgSessionStore is read-only");
    }
    this.rows.set(token, session);
  }

  async delete(token) {
    if (this.readOnly) {
      throw new Error("LegacyPgSessionStore is read-only");
    }
    return this.rows.delete(token);
  }

  size() {
    return this.rows.size;
  }
}
