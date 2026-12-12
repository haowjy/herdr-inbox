/**
 * Deterministic network model for local runs and the benchmark.
 *
 * Stores call `roundTrip(backend)` once per query/command they send. Instead
 * of sleeping, each call adds a seeded latency sample to a virtual clock, so
 * `npm run bench` measures exactly the store calls the code makes and still
 * finishes in a few milliseconds.
 */
const PROFILES = {
  // Legacy Postgres: pooled connection, cross-AZ, row lock on user_sessions.
  postgres: { baseMs: 60, jitterMs: 34, tailRate: 0.03, tailMs: 30 },
  // Redis: same-AZ, single GET/SET.
  redis: { baseMs: 0.6, jitterMs: 0.8, tailRate: 0.05, tailMs: 2 },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SimulatedNetwork {
  constructor({ seed = 7 } = {}) {
    this.random = mulberry32(seed);
    this.elapsedMs = 0;
    this.calls = { postgres: 0, redis: 0 };
  }

  /** Spend modeled CPU time in the handler itself (no I/O). */
  compute(ms, jitterMs = 0) {
    this.elapsedMs += ms + this.random() * jitterMs;
  }

  async roundTrip(backend) {
    const p = PROFILES[backend];
    if (!p) throw new Error(`unknown backend ${backend}`);
    let ms = p.baseMs + this.random() * p.jitterMs;
    if (this.random() < p.tailRate) ms += p.tailMs;
    this.elapsedMs += ms;
    this.calls[backend] += 1;
  }
}

/** Used when no network model is injected (tests, plain construction). */
export const noNetwork = { compute() {}, async roundTrip() {} };
