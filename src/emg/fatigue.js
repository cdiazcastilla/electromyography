import { powerSpectrum, medianFrequency } from '../dsp/spectrum.js';
import { median } from '../dsp/stats.js';

// Local muscle fatigue slows conduction along the fibres, which compresses the
// EMG spectrum towards low frequencies (reviewed by Cifrek et al. 2009). One
// short squeeze gives a noisy estimate, so medians over several are compared
// with the person's own first squeezes.

export class FatigueMonitor {
  constructor({ fs = 1000, window = 8, dropToSuggestRest = 0.1 } = {}) {
    Object.assign(this, { fs, window, dropToSuggestRest });
    this.values = [];
  }
  /** Add the filtered samples of one contraction. Returns its median frequency. */
  add(samples) {
    if (samples.length < 128) return NaN;
    const f = medianFrequency(powerSpectrum(samples, this.fs));
    if (Number.isFinite(f)) this.values.push(f);
    return f;
  }
  /** Relative fall of median frequency, or null while there is too little data. */
  get drop() {
    if (this.values.length < 2 * this.window) return null;
    return 1 - median(this.values.slice(-this.window)) / median(this.values.slice(0, this.window));
  }
  get suggestRest() { return this.drop !== null && this.drop >= this.dropToSuggestRest; }
}
