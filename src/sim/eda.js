import { Random } from './random.js';

// Skin-conductance simulator, exosomatic DC convention, in microsiemens.
// Sudomotor nerve bursts arrive as a Poisson process; each one produces a skin
// conductance response (SCR) shaped by a biexponential (Bateman) function, the
// response model used by Benedek & Kaernbach (2010) and Greco et al. (2016).
// The burst rate and size depend on a simulated arousal level (0..1).

export const EDA_FS = 8; // Hz: SCRs unfold over seconds, so 8 Hz is ample
export const TAU = { rise: 0.75, decay: 2.0 }; // s

/** Peak of exp(-t/decay) - exp(-t/rise), used to express amplitude in uS. */
export const BATEMAN_PEAK = (() => {
  const { rise: a, decay: b } = TAU, t = (Math.log(b / a) * a * b) / (b - a);
  return Math.exp(-t / b) - Math.exp(-t / a);
})();

export class EdaSimulator {
  /** @param {boolean} o.responsive false models absent sudomotor output, e.g. complete high SCI */
  constructor({ seed = 1, level = 6, noise = 0.008, responsive = true, restRate = 3, stressRate = 14 } = {}) {
    this.rng = new Random(seed);
    Object.assign(this, { base: responsive ? level : level * 0.25, noise, responsive, restRate, stressRate });
    this.level = this.base;
    this.fast = 0; this.slow = 0;
    this.attached = true;
    this.artefact = 0;
    this.bursts = [];        // ground truth: { t, amplitude }
    this.n = 0;
  }
  bump(us) { this.artefact += us; }
  evoke(amplitude) {
    if (!this.responsive) return;
    this.fast += amplitude / BATEMAN_PEAK;
    this.slow += amplitude / BATEMAN_PEAK;
    this.bursts.push({ t: this.n / EDA_FS, amplitude });
  }
  /** Advance one sample; `arousal` in 0..1. Returns uS. */
  step(arousal = 0) {
    const r = this.rng, dt = 1 / EDA_FS;
    const rate = this.restRate + (this.stressRate - this.restRate) * arousal; // per minute
    if (this.responsive && r.next() < (rate / 60) * dt) {
      this.evoke(Math.max(0.05, Math.exp(r.normal(Math.log(0.18 + 0.3 * arousal), 0.5))));
    }
    const target = this.base * (this.responsive ? 1 + 0.35 * arousal : 1);
    this.level += ((target - this.level) * dt) / 30 + r.normal(0, 0.002);
    this.fast *= Math.exp(-dt / TAU.rise);
    this.slow *= Math.exp(-dt / TAU.decay);
    this.artefact *= Math.exp(-dt / 0.4);
    this.n++;
    if (!this.attached) return Math.max(0, r.normal(0.005, 0.003));
    return Math.max(0, this.level + this.slow - this.fast + this.artefact + r.normal(0, this.noise));
  }
}
