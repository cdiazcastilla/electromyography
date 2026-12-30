// Causal IIR filters. Everything here runs sample by sample so that the code
// validated offline is exactly the code that runs live in the demo.
//
// Butterworth sections come from the bilinear transform with frequency
// pre-warping. test/fixtures/scipy.json holds the same designs computed by
// SciPy; the test suite requires both to agree to 1e-9.

/** One second-order section, transposed direct form II. */
export class Biquad {
  constructor([b0, b1, b2, a1, a2]) {
    Object.assign(this, { b0, b1, b2, a1, a2, z1: 0, z2: 0 });
  }
  step(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  /** Load the steady state for a constant input, to avoid a start-up step. */
  settle(x) {
    const y = (x * (this.b0 + this.b1 + this.b2)) / (1 + this.a1 + this.a2);
    this.z2 = this.b2 * x - this.a2 * y;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    return y;
  }
}

const checkFrequency = (fc, fs) => {
  if (!(fc > 0 && fc < fs / 2)) throw new RangeError(`cut-off ${fc} Hz must lie in (0, ${fs / 2}) Hz`);
};

export function lowpass(fc, fs, q = Math.SQRT1_2) {
  checkFrequency(fc, fs);
  const k = Math.tan((Math.PI * fc) / fs), n = 1 / (1 + k / q + k * k);
  return [k * k * n, 2 * k * k * n, k * k * n, 2 * (k * k - 1) * n, (1 - k / q + k * k) * n];
}

export function highpass(fc, fs, q = Math.SQRT1_2) {
  checkFrequency(fc, fs);
  const k = Math.tan((Math.PI * fc) / fs), n = 1 / (1 + k / q + k * k);
  return [n, -2 * n, n, 2 * (k * k - 1) * n, (1 - k / q + k * k) * n];
}

export function notch(f0, fs, q = 30) {
  checkFrequency(f0, fs);
  // Same parametrisation as scipy.signal.iirnotch (-3 dB bandwidth = f0 / q).
  const w0 = (2 * Math.PI * f0) / fs, g = 1 / (1 + Math.tan(w0 / q / 2));
  return [g, -2 * g * Math.cos(w0), g, -2 * g * Math.cos(w0), 2 * g - 1];
}

export class Cascade {
  constructor(sections) {
    this.sections = sections.map((s) => new Biquad(s));
    this.started = false;
  }
  step(x) {
    if (!this.started) {
      this.started = true;
      let v = x;
      for (const s of this.sections) v = s.settle(v);
      return v;
    }
    let y = x;
    for (const s of this.sections) y = s.step(y);
    return y;
  }
}

/** |H(f)| of a cascade of sections. */
export function magnitude(sections, f, fs) {
  const w = (2 * Math.PI * f) / fs;
  let m = 1;
  for (const [b0, b1, b2, a1, a2] of sections) {
    const re = (c0, c1, c2) => c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w);
    const im = (c1, c2) => -c1 * Math.sin(w) - c2 * Math.sin(2 * w);
    m *= Math.hypot(re(b0, b1, b2), im(b1, b2)) / Math.hypot(re(1, a1, a2), im(a1, a2));
  }
  return m;
}
