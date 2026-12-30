import { EmgClickDetector } from './emg/detector.js';
import { FatigueMonitor } from './emg/fatigue.js';
import { RhythmReader } from './emg/rhythm.js';
import { GazeBinder } from './security/gaze.js';

/** Wires the sensors together. The demo uses it unchanged. */
export class Engine {
  constructor({ emgCalibration, eda, emgOptions } = {}) {
    this.emg = new EmgClickDetector(emgCalibration, emgOptions);
    this.eda = eda;                       // a calibrated EdaProcessor
    this.gaze = new GazeBinder();
    this.fatigue = new FatigueMonitor();
    this.reader = new RhythmReader();
    this.target = null;                   // what was looked at when the rhythm began
    this.t = 0;                           // ms on the EMG clock
  }
  look(id) { this.gaze.look(id, this.t); }
  clear() { this.reader.clear(); this.gaze.clear(); this.target = null; }

  /** Push one EMG sample. Returns { event, rhythm }; each is null most of the time. */
  pushEmg(raw) {
    const { emg, reader } = this, event = emg.step(raw);
    if (event && event.type !== 'onset') {
      if (event.type !== 'rejected') this.fatigue.add(event.samples);
      if (reader.lastEnd === null) this.target = this.gaze.targetAt(event.onset);
      reader.push(event);
    }
    const done = reader.tick(this.t, emg.active), rhythm = done && { ...done, target: this.target };
    this.t += 1000 / emg.o.fs;
    return { event, rhythm };
  }
  pushEda(x) { return this.eda.step(x); }
}
