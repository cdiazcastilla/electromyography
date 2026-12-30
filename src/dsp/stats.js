export const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
export const sd = (a) => {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1));
};
export const quantile = (a, q) => {
  const s = Float64Array.from(a).sort();
  const p = (s.length - 1) * q, i = Math.floor(p);
  return i + 1 < s.length ? s[i] + (p - i) * (s[i + 1] - s[i]) : s[i];
};
export const median = (a) => quantile(a, 0.5);
/** Median absolute deviation scaled to estimate a Gaussian SD. */
export const robustSd = (a) => {
  const m = median(a);
  return 1.4826 * median(Array.from(a, (v) => Math.abs(v - m)));
};
/** Wilson score interval for a proportion (95 %). */
export function wilson(k, n, z = 1.959964) {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}
/** Upper 95 % bound of a Poisson rate; the "rule of three" when k = 0. */
export function poissonUpper(k, exposure) {
  if (k > 200) return (k + 1.645 * Math.sqrt(k) + 1) / exposure; // normal approximation
  // One-sided exact bound: solve P(X <= k | lambda) = 0.05 by bisection.
  let lo = 0, hi = 20 + 3 * k;
  for (let i = 0; i < 80; i++) {
    const l = (lo + hi) / 2;
    let term = Math.exp(-l), cdf = term;
    for (let j = 1; j <= k; j++) { term *= l / j; cdf += term; }
    if (cdf > 0.05) lo = l; else hi = l;
  }
  return hi / exposure;
}
