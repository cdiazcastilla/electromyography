import { EmgClickDetector } from './emg/detector.js';
import { FatigueMonitor } from './emg/fatigue.js';
import { GazeBinder } from './security/gaze.js';
import { BankSession } from './bank/session.js';

/** Wires sensors to the bank session. Used unchanged by the demo and by the validation. */
export class Engine {
  constructor({ emgCalibration, eda, emgOptions, sessionOptions } = {}) {
    this.emg = new EmgClickDetector(emgCalibration, emgOptions);
    this.eda = eda;                       // a calibrated EdaProcessor
    this.gaze = new GazeBinder();
    this.fatigue = new FatigueMonitor();
    this.session = new BankSession(sessionOptions);
    this.t = 0;                           // ms on the EMG clock
  }
  look(id) { this.gaze.look(id, this.t); }

  /** Push one EMG sample. Returns the detector event, annotated with what it did. */
  pushEmg(raw) {
    const event = this.emg.step(raw);
    const { session } = this, before = session.screen;
    if (event?.type === 'onset') session.onset(event.t);
    if (event?.type === 'click' || event?.type === 'long') {
      this.fatigue.add(event.samples);
      // A squeeze that began before this screen appeared cannot act on it.
      const target = event.onset > session.since ? this.gaze.targetAt(event.onset) : null;
      event.target = target;
      event.used = target !== null && session.select(target, this.t, {
        kind: event.type, eda: this.eda.assess().state, emgQuality: this.emg.quality,
      });
    }
    session.tick(this.t);
    if (session.screen !== before) this.gaze.clear();
    this.t += 1000 / this.emg.o.fs;
    return event;
  }
  pushEda(x) { return this.eda.step(x); }
}
