// Presence check by challenge and response. The screen shows a random sequence
// of "squeeze" and "rest" slots; the EMG must follow it. A recording replayed
// into the sensor input cannot know the sequence.
//
// With 5 slots and 2 squeezes there are 10 sequences, so a blind attempt passes
// 1 time in 10. This proves presence and cooperation, not identity.

export class LivenessChallenge {
  /** @param random function returning [0, 1); use a cryptographic source in production */
  constructor({ slots = 5, squeezes = 2, slotMs = 2000, graceMs = 200, random = Math.random } = {}) {
    Object.assign(this, { slotMs, graceMs });
    this.sequence = Array.from({ length: slots }, (_, i) => i < squeezes);
    for (let i = slots - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [this.sequence[i], this.sequence[j]] = [this.sequence[j], this.sequence[i]];
    }
    this.hits = new Array(slots).fill(0);
    this.start = null;
  }
  begin(t) { this.start = t; }
  slotAt(t) { return this.start === null ? -1 : Math.floor((t - this.start) / this.slotMs); }
  /** Report a contraction onset. The grace period absorbs human reaction time. */
  onset(t) {
    const i = this.slotAt(t - this.graceMs);
    if (i >= 0 && i < this.hits.length) this.hits[i]++;
  }
  finished(t) { return this.start !== null && t - this.start >= this.hits.length * this.slotMs + this.graceMs; }
  get passed() { return this.sequence.every((want, i) => want === this.hits[i] > 0); }
}
