import { EmgConditioner, calibrateEmg } from './emg/detector.js';
import { EdaProcessor } from './eda/processor.js';
import { EDA_FS } from './sim/eda.js';

/** Scripted calibration on simulated signals: 5 s rest, then three 0.8 s squeezes. */
export function calibrateEmgFromSimulator(sim, effort = 0.4, options = {}) {
  const c = new EmgConditioner(options), rest = [], active = [];
  for (let i = 0; i < 6000; i++) { const e = c.step(sim.step(0)).envelope; if (i >= 1000) rest.push(e); }
  for (let rep = 0; rep < 3; rep++) {
    for (let i = 0; i < 800; i++) { const e = c.step(sim.step(effort)).envelope; if (i >= 200) active.push(e); }
    for (let i = 0; i < 800; i++) c.step(sim.step(0));
  }
  return calibrateEmg(rest, active, options);
}

/** Resting EDA reference, `seconds` long. */
export function calibrateEdaFromSimulator(sim, seconds = 180, options = {}) {
  const p = new EdaProcessor(options);
  for (let i = 0; i < seconds * EDA_FS; i++) p.step(sim.step(0));
  p.setBaseline();
  return p;
}
