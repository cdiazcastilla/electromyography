import { Random } from './random.js';

// Surface-EMG simulator: a motor-unit pool in the spirit of Fuglevand, Winter &
// Patla (1993). Excitation recruits units in order of size (exponentially
// distributed thresholds), firing rate rises linearly with excitation, and
// inter-spike intervals are a Gaussian renewal process. The surface signal is
// the sum of all motor-unit action potentials (MUAPs).
//
// Simplification: instead of a fibre-level volume conductor, each surface MUAP
// is a first-derivative-of-Gaussian wave whose duration scales inversely with
// conduction velocity and whose amplitude scales with unit size and depth.

export const EMG_FS = 1000; // Hz

export class EmgSimulator {
  /**
   * @param {object} o
   * @param {number} o.units            motor units still available (120 = intact pool)
   * @param {number} o.noiseUv          electrode + amplifier noise, uV RMS
   * @param {number} o.mainsUv          mains pickup amplitude, uV
   * @param {number} o.mainsHz          60 Hz in Saudi Arabia, 50 Hz in Europe
   * @param {number} o.ecgUv            cardiac crosstalk, uV peak
   */
  constructor({ seed = 1, units = 120, noiseUv = 2.5, mainsUv = 3, mainsHz = 60, ecgUv = 0, gainUv = 7 } = {}) {
    this.rng = new Random(seed);
    Object.assign(this, { noiseUv, mainsUv, mainsHz, ecgUv });
    this.n = 0;
    this.velocity = 1;       // conduction velocity relative to rest
    this.excitation = 0;
    this.pool = Array.from({ length: units }, (_, i) => {
      const rank = (i + 1) / units;
      const size = Math.exp(Math.log(30) * rank);            // 30-fold size range
      const depth = this.rng.uniform(0.35, 1);                // tissue attenuation
      return {
        threshold: 0.6 * Math.exp(Math.log(30) * (rank - 1)), // recruited by 60 % drive
        peakRate: 35 - 10 * rank,
        amplitude: gainUv * depth * Math.sqrt(size) * (this.rng.next() < 0.5 ? -1 : 1),
        sigma: this.rng.uniform(0.9, 1.5),                    // ms
        next: 0, active: false,
      };
    });
    this.length = 64;
    this.ring = new Float64Array(this.length);
    this.artefact = 0;
    this.nextBeat = 0;
  }

  #emit(amplitude, sigmaMs) {
    const s = sigmaMs / this.velocity, c = 4 * s, end = Math.min(this.length - 1, Math.ceil(2 * c));
    for (let k = 0; k <= end; k++) {
      const u = (k - c) / s;
      this.ring[(this.n + k) % this.length] += -amplitude * u * Math.exp(0.5 - 0.5 * u * u);
    }
  }

  /** Electrode movement: a sudden offset that decays, mostly below 20 Hz. */
  bump(uv) { this.artefact += uv; }

  /** Advance one sample (1 ms). `drive` is the excitation, 0..1. Returns uV. */
  step(drive = 0) {
    const r = this.rng, t = this.n;
    // Motoneuron drive cannot jump: 25 ms first-order activation.
    this.excitation += (Math.max(0, Math.min(1, drive)) - this.excitation) / 25;
    const e = this.excitation;
    for (const u of this.pool) {
      if (e < u.threshold) {           // thresholds ascend: the rest are silent too
        if (!u.active) break;
        u.active = false;
        continue;
      }
      const rate = Math.min(u.peakRate, 8 + 45 * (e - u.threshold));
      const isi = 1000 / rate;
      if (!u.active) { u.active = true; u.next = t + r.uniform(0, isi); }
      if (t >= u.next) {
        this.#emit(u.amplitude, u.sigma);
        u.next = t + Math.max(5, r.normal(isi, 0.2 * isi));   // ISI CoV = 0.2
      }
    }
    // Slow conduction in sustained work compresses the spectrum (fatigue);
    // it recovers with a longer time constant at rest.
    this.velocity += e > 0.05 ? -(this.velocity - 0.6) * e * 2.5e-5 : (1 - this.velocity) * 1.5e-5;
    if (this.ecgUv && t >= this.nextBeat) {
      this.#emit(this.ecgUv, 7);
      this.nextBeat = t + Math.max(400, r.normal(830, 40));
    }
    const i = t % this.length, muaps = this.ring[i];
    this.ring[i] = 0;
    this.artefact *= Math.exp(-1 / 80);
    this.n++;
    return muaps + r.normal(0, this.noiseUv) + this.artefact +
      this.mainsUv * Math.sin((2 * Math.PI * this.mainsHz * t) / EMG_FS);
  }
}
