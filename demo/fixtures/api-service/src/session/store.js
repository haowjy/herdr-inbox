import { LegacyPgSessionStore } from "./legacy-pg.js";
import { RedisSessionStore } from "./redis.js";

/**
 * Session store factory.
 * Currently reads and writes only legacy Postgres; Redis is provisioned
 * and ready for cutover.
 */
export function createSessionStore({ pg = new LegacyPgSessionStore(), redis = new RedisSessionStore() } = {}) {
  void redis;
  return {
    async get(token) {
      return pg.get(token);
    },
    async set(token, session) {
      return pg.set(token, session);
    },
    async delete(token) {
      return pg.delete(token);
    },
  };
}
