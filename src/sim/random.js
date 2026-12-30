/** Seeded generator (mulberry32) so that every simulated result can be reproduced. */
export class Random {
  constructor(seed = 1) { this.s = seed >>> 0; this.spare = null; }
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  uniform(a, b) { return a + (b - a) * this.next(); }
  integer(n) { return Math.floor(this.next() * n); }
  normal(m = 0, sd = 1) {
    if (this.spare !== null) { const v = this.spare; this.spare = null; return m + sd * v; }
    const r = Math.sqrt(-2 * Math.log(1 - this.next())), a = 2 * Math.PI * this.next();
    this.spare = r * Math.sin(a);
    return m + sd * r * Math.cos(a);
  }
  exponential(mean) { return -mean * Math.log(1 - this.next()); }
}
