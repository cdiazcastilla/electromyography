/** In-place radix-2 FFT. */
export function fft(re, im) {
  const n = re.length;
  if (n & (n - 1)) throw new RangeError('FFT length must be a power of two');
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const j = i + half, tr = re[j] * c - im[j] * s, ti = re[j] * s + im[j] * c;
        re[j] = re[i] - tr; im[j] = im[i] - ti; re[i] += tr; im[i] += ti;
      }
    }
  }
}

/** Hann-windowed power spectrum of one segment, zero-padded to a power of 2. */
export function powerSpectrum(x, fs) {
  let n = 1;
  while (n < x.length) n <<= 1;
  const re = new Float64Array(n), im = new Float64Array(n);
  const m = x.reduce((s, v) => s + v, 0) / x.length;
  for (let i = 0; i < x.length; i++) re[i] = (x[i] - m) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length));
  fft(re, im);
  return { power: Float64Array.from({ length: n / 2 }, (_, k) => re[k] ** 2 + im[k] ** 2), df: fs / n };
}

/** Frequency that splits the spectral power in [lo, hi] into equal halves. */
export function medianFrequency({ power, df }, lo = 20, hi = 450) {
  const a = Math.ceil(lo / df), b = Math.min(power.length - 1, Math.floor(hi / df));
  let total = 0;
  for (let k = a; k <= b; k++) total += power[k];
  if (!(total > 0)) return NaN;
  let acc = 0;
  for (let k = a; k <= b; k++) {
    if (acc + power[k] >= total / 2) return (k + (total / 2 - acc) / power[k] - 0.5) * df;
    acc += power[k];
  }
  return NaN;
}
