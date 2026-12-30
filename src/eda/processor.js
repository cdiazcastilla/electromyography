import { Cascade, lowpass } from '../dsp/filters.js';
import { median, quantile } from '../dsp/stats.js';

// Electrodermal safety layer. EDA is slow and involuntary, so nothing in this
// file can select, confirm or authorise anything. It only reports a state.
//
// 1. Quality: valid range and maximum slope (rules of Kleckner et al. 2018).
// 2. Deconvolution: the biexponential SCR shape has an exact three-tap causal
//    inverse, which turns skin conductance into a sudomotor "driver" signal
//    (the idea of Benedek & Kaernbach 2010, here in causal real-time form).
// 3. SCRs: compact driver bursts whose area is the response amplitude in uS.
// 4. Arousal: is the SCR rate of the last minute surprising GIVEN THIS PERSON'S
//    OWN baseline? Answered with an exact Gamma-Poisson predictive probability.

export const EDA_DEFAULTS = {
  fs: 8,
  rise: 0.75, decay: 2.0,          // s, SCR time constants
  range: [0.05, 60],               // uS
  maxSlope: 10,                    // uS/s
  settleS: 5,                      // discard this long after invalid data
  smoothHz: 0.5,
  maxNoise: 0.02,                  // uS RMS; above this, noise could imitate SCRs
  minScr: 0.05,                    // uS, conventional minimum amplitude
  driverThreshold: 0.015,          // uS per sample, start/end of a burst
  tonicWindowS: 20,
  windowS: 60,                     // arousal window
  minBaselineS: 120,
  minBaselineScrs: 2,              // fewer than this: EDA is not informative for this person
  alpha: 0.01,                     // predictive probability that counts as "elevated"
};

/** P(X >= k) for a rate learned from K events in T0, observed over T (Jeffreys prior). */
export function predictiveTail(k, T, K, T0) {
  const r = K + 0.5, q = T / (T0 + T);
  let term = Math.pow(1 - q, r), below = 0;
  for (let j = 0; j < k; j++) { below += term; term *= ((r + j) / (j + 1)) * q; }
  return Math.max(0, 1 - below);
}

export class EdaProcessor {
  constructor(options = {}) {
    const o = (this.o = { ...EDA_DEFAULTS, ...options });
    const dt = 1 / o.fs;
    this.a = Math.exp(-dt / o.decay); this.b = Math.exp(-dt / o.rise);
    const peakT = (Math.log(o.decay / o.rise) * o.rise * o.decay) / (o.decay - o.rise);
    this.unitPeak = Math.exp(-peakT / o.decay) - Math.exp(-peakT / o.rise);
    this.n = 0;
    this.scrs = [];             // { t, amplitude }
    this.validS = [];           // rolling validity flags, for exposure time
    this.baseline = null;
    this.badUntil = -1;
    this.wasBad = true;
    this.previous = null;
    this.x1 = this.x2 = null;
    this.curvature = [];        // |second differences|, for the noise estimate
  }

  #reset(x) {
    const { o } = this;
    // 4th-order Butterworth. Deconvolution differentiates twice, so sensor noise
    // must be removed first or it turns into false SCRs.
    this.smooth = new Cascade([lowpass(o.smoothHz, o.fs, 0.541196), lowpass(o.smoothHz, o.fs, 1.306563)]);
    this.y1 = this.y2 = this.smooth.step(x);
    this.history = [];
    this.burst = null;
  }

  /** Push one sample (uS). Returns the derived signals for plotting. */
  step(x) {
    const { o } = this, t = this.n++ / o.fs;
    const slope = this.previous === null ? 0 : (x - this.previous) * o.fs;
    this.previous = x;
    // White noise of SD s gives second differences of SD s * sqrt(6); the median
    // ignores the few samples where a real SCR bends the curve.
    if (this.x2 !== null) this.curvature.push(Math.abs(x - 2 * this.x1 + this.x2));
    if (this.curvature.length > 20 * o.fs) this.curvature.shift();
    this.x2 = this.x1; this.x1 = x;
    const broken = !(x >= o.range[0] && x <= o.range[1]) || Math.abs(slope) > o.maxSlope;
    if (broken) {
      this.badUntil = t + o.settleS;
      // An SCR measured across an artefact is not trustworthy either.
      while (this.scrs.length && this.scrs.at(-1).t > t - o.settleS) this.scrs.pop();
    }
    const valid = t > this.badUntil || this.badUntil < 0;
    this.validS.push(valid ? 1 : 0);
    if (this.validS.length > o.windowS * o.fs) this.validS.shift();
    this.t = t; this.valid = valid;
    if (!valid) { this.wasBad = true; return { t, valid, tonic: NaN, driver: NaN }; }
    if (this.wasBad) { this.#reset(x); this.wasBad = false; }

    const y = this.smooth.step(x), { a, b } = this;
    const d = (y - (a + b) * this.y1 + a * b * this.y2) / (a - b);
    this.y2 = this.y1; this.y1 = y;
    this.history.push(d);
    if (this.history.length > o.tonicWindowS * o.fs) this.history.shift();
    const floor = quantile(this.history, 0.2);
    const phasic = d - floor;

    if (phasic > o.driverThreshold) {
      this.burst ??= { start: t, area: 0, peak: 0, t };
      this.burst.area += phasic;
      if (phasic > this.burst.peak) { this.burst.peak = phasic; this.burst.t = t; }
    } else if (this.burst) {
      const amplitude = this.burst.area * this.unitPeak;
      if (amplitude >= o.minScr && this.history.length > 3 * o.fs) this.scrs.push({ t: this.burst.t, amplitude });
      this.burst = null;
    }
    return { t, valid, driver: phasic, tonic: (floor * (a - b)) / ((1 - a) * (1 - b)) };
  }

  /** Sensor noise over the last 20 s, uS RMS. */
  get noise() { return this.curvature.length ? median(this.curvature) / (0.6745 * Math.sqrt(6)) : 0; }

  /** Freeze the recording so far as this person's resting reference. */
  setBaseline() {
    const seconds = this.t;
    const count = this.scrs.length;
    this.baseline = { seconds, count, informative:
      seconds >= this.o.minBaselineS && count >= this.o.minBaselineScrs && this.noise <= this.o.maxNoise };
    return this.baseline;
  }

  /**
   * state: 'unavailable' this person's EDA carries no usable information
   *        'invalid'     sensor problem or not enough clean data right now
   *        'typical'     compatible with the person's own baseline
   *        'elevated'    SCR rate surprisingly high for this person
   * 'unavailable' and 'invalid' must never be read as calm.
   */
  assess() {
    const { o, baseline } = this;
    if (!baseline || !baseline.informative) return { state: 'unavailable', index: null };
    const exposure = this.validS.reduce((s, v) => s + v, 0) / o.fs;
    if (!this.valid || exposure < o.windowS / 2 || this.noise > o.maxNoise) return { state: 'invalid', index: null };
    const count = this.scrs.filter((s) => s.t > this.t - o.windowS).length;
    const p = predictiveTail(count, exposure, baseline.count, baseline.seconds);
    return {
      state: p < o.alpha ? 'elevated' : 'typical',
      p, count, exposure,
      ratePerMin: (60 * count) / exposure,
      baselinePerMin: (60 * baseline.count) / baseline.seconds,
      index: Math.min(100, Math.round((-Math.log10(Math.max(p, 1e-9)) / 3) * 100)), // 67 = threshold
    };
  }
}
