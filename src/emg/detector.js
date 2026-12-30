import { Cascade, highpass, lowpass, notch } from '../dsp/filters.js';
import { median, robustSd, quantile } from '../dsp/stats.js';

// Voluntary-contraction detector.
//
//   raw -> high-pass 20 Hz (12 dB/oct, De Luca et al. 2010) -> mains notch(es)
//       -> low-pass 450 Hz -> Teager-Kaiser energy (Li 2007, Solnik 2010)
//       -> low-pass envelope -> personal double threshold with minimum
//       duration (the Hodges & Bui 1996 family of methods)
//
// A click is emitted on RELEASE, because only then is the duration known. That
// is what separates a deliberate short squeeze from a spasm or raised tone.

export const EMG_DEFAULTS = {
  fs: 1000,
  mainsHz: 60,
  envelopeHz: 5,
  kSd: 4,              // on-threshold: at least rest + kSd * SD ...
  minSnr: 8,           // calibration below this is refused: move the electrode or change muscle
  effortFraction: 0.3, // ... and at least this fraction of the person's own effort
  offFraction: 0.5,    // hysteresis: off-threshold as a fraction of the on-threshold
  onMs: 80,            // must stay above threshold this long to count as an onset
  offMs: 60,           // must stay below this long to count as a release
  clickMs: [120, 1000],
  longMs: [1300, 3000],
  refractoryMs: 300,
  warmupMs: 1500,      // ignore start-up: a sharp notch rings when mains hum appears
  artefactRatio: 3,    // sub-10 Hz activity larger than this x EMG = movement artefact
};

export class EmgConditioner {
  constructor(options = {}) {
    const o = (this.o = { ...EMG_DEFAULTS, ...options });
    const band = [highpass(20, o.fs)];
    for (let f = o.mainsHz; f < 200; f += o.mainsHz * 2) band.push(notch(f, o.fs, 30)); // odd harmonics
    band.push(lowpass(450, o.fs));
    this.band = new Cascade(band);
    this.low = new Cascade([highpass(1, o.fs), lowpass(10, o.fs)]);
    this.envelope = new Cascade([lowpass(o.envelopeHz, o.fs)]);
    this.x1 = 0; this.x2 = 0;
  }
  step(raw) {
    const x = this.band.step(raw);
    const energy = this.x1 * this.x1 - this.x2 * x; // Teager-Kaiser, one sample late
    this.x2 = this.x1; this.x1 = x;
    const e = this.envelope.step(energy);
    return { filtered: x, envelope: Math.sqrt(Math.max(0, e)), low: this.low.step(raw) };
  }
}

/** Turn a rest recording and a few practice squeezes into personal thresholds. */
export function calibrateEmg(restEnvelope, effortEnvelope, options = {}) {
  const o = { ...EMG_DEFAULTS, ...options };
  const rest = median(restEnvelope), spread = Math.max(1e-6, robustSd(restEnvelope));
  const effort = quantile(effortEnvelope, 0.9);
  const snr = (effort - rest) / spread;
  const on = rest + Math.max(o.kSd * spread, o.effortFraction * (effort - rest));
  // Refuse rather than guess when the practice effort is not clearly above rest.
  const usable = effort > on && snr >= o.minSnr;
  return { rest, spread, effort, snr, on, off: rest + o.offFraction * (on - rest), usable };
}

export class EmgClickDetector {
  constructor(calibration, options = {}) {
    if (!calibration.usable) throw new Error('EMG calibration not usable: effort is not separable from rest');
    this.o = { ...EMG_DEFAULTS, ...options };
    this.c = calibration;
    this.conditioner = new EmgConditioner(this.o);
    this.k = 0;
    this.above = 0; this.below = 0;
    this.burst = null;
    this.quietUntil = this.o.warmupMs;
    this.hf = calibration.rest;   // slow average of envelope, for lead-off detection
    this.clipped = 0;
    this.lowPeak = 0;             // recent sub-10 Hz peak, forgotten over 200 ms
  }

  get active() { return this.burst !== null; }

  /** 'ok' | 'lead-off' | 'saturated' */
  get quality() {
    if (this.clipped > 50) return 'saturated';
    return this.hf < 0.25 * this.c.rest ? 'lead-off' : 'ok';
  }

  /**
   * Push one raw sample (uV). Returns null or one event:
   *   { type: 'onset',  t }                 as soon as the contraction is confirmed
   *   { type: 'click' | 'long' | 'rejected', onset, duration, reason?, samples }
   * Times are ms since the first sample; `onset` is back-dated to the crossing.
   */
  step(raw, limitUv = Infinity) {
    const { o, c } = this, t = (this.k++ * 1000) / o.fs;
    const s = (this.last = this.conditioner.step(raw));
    this.hf += (s.envelope - this.hf) / (0.5 * o.fs);
    this.clipped = Math.abs(raw) >= limitUv ? this.clipped + 1 : Math.max(0, this.clipped - 1);

    if (s.envelope > c.on) this.above++; else if (!this.burst) this.above = 0;
    this.below = s.envelope < c.off ? this.below + 1 : 0;
    const ms = 1000 / o.fs;
    // Held from BEFORE the onset is confirmed: a bump peaks in its first instants.
    this.lowPeak = Math.max(Math.abs(s.low), this.lowPeak * Math.exp(-ms / 200));

    if (!this.burst) {
      if (this.above * ms < o.onMs || t < this.quietUntil) return null;
      this.burst = { onset: t - o.onMs, low: this.lowPeak, peak: s.envelope, samples: [] };
      return { type: 'onset', t: this.burst.onset };
    }
    const b = this.burst;
    b.low = Math.max(b.low, this.lowPeak);
    b.peak = Math.max(b.peak, s.envelope);
    if (b.samples.length < 4096) b.samples.push(s.filtered);
    if (this.below * ms < o.offMs) return null;

    const duration = t - o.offMs - b.onset;
    this.burst = null; this.above = 0;
    this.quietUntil = t + o.refractoryMs;
    const event = { onset: b.onset, duration, samples: b.samples };
    const within = ([lo, hi]) => duration >= lo && duration <= hi;
    if (this.quality !== 'ok') return { ...event, type: 'rejected', reason: this.quality };
    if (b.low > o.artefactRatio * b.peak) return { ...event, type: 'rejected', reason: 'movement' };
    if (within(o.clickMs)) return { ...event, type: 'click' };
    if (within(o.longMs)) return { ...event, type: 'long' };
    return { ...event, type: 'rejected', reason: duration < o.clickMs[0] ? 'too-short' : duration > o.longMs[1] ? 'sustained' : 'ambiguous' };
  }
}
