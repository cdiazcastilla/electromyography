import test from 'node:test';
import assert from 'node:assert/strict';
import { EmgSimulator } from '../src/sim/emg.js';
import { EdaSimulator, EDA_FS } from '../src/sim/eda.js';
import { EmgClickDetector, calibrateEmg } from '../src/emg/detector.js';
import { EdaProcessor, predictiveTail } from '../src/eda/processor.js';
import { calibrateEmgFromSimulator, calibrateEdaFromSimulator } from '../src/calibration.js';

const detectorFor = (seed = 7) => {
  const sim = new EmgSimulator({ seed });
  return { sim, det: new EmgClickDetector(calibrateEmgFromSimulator(sim)) };
};
const run = ({ sim, det }, plan) => {
  const events = [];
  for (const [ms, drive] of plan) for (let i = 0; i < ms; i++) { const e = det.step(sim.step(drive)); if (e && e.type !== 'onset') events.push(e); }
  return events.map((e) => e.reason ?? e.type);
};

test('the simulator is reproducible and grows with drive', () => {
  const rms = (seed, d) => { const s = new EmgSimulator({ seed }); let p = 0; for (let i = 0; i < 4000; i++) p += s.step(d) ** 2; return Math.sqrt(p / 4000); };
  assert.equal(rms(1, 0.3), rms(1, 0.3));
  assert.notEqual(rms(1, 0.3), rms(2, 0.3));
  assert.ok(rms(1, 0.1) < rms(1, 0.3) && rms(1, 0.3) < rms(1, 0.8));
});

test('contraction length decides its meaning', () => {
  assert.deepEqual(run(detectorFor(), [[1000, 0], [450, 0.4], [1000, 0]]), ['click']);
  assert.deepEqual(run(detectorFor(), [[1000, 0], [2000, 0.4], [1000, 0]]), ['long']);
  assert.deepEqual(run(detectorFor(), [[1000, 0], [6000, 0.4], [1000, 0]]), ['sustained']);
});

test('rest and mains hum do not click', () => {
  const sim = new EmgSimulator({ seed: 8, mainsUv: 40 });
  const det = new EmgClickDetector(calibrateEmgFromSimulator(sim));
  assert.deepEqual(run({ sim, det }, [[60000, 0]]), []);
});

test('an electrode bump is not a click', () => {
  const d = detectorFor(9), events = [];
  for (let i = 0; i < 20000; i++) {
    if (i % 2000 === 1000) d.sim.bump(400);
    const e = d.det.step(d.sim.step(0));
    if (e && e.type !== 'onset') events.push(e.type);
  }
  assert.ok(!events.includes('click') && !events.includes('long'));
});

test('lead-off is reported', () => {
  const { det } = detectorFor();
  for (let i = 0; i < 5000; i++) det.step(0);
  assert.equal(det.quality, 'lead-off');
});

test('calibration refuses effort that cannot be told apart from rest', () => {
  const noise = Array.from({ length: 500 }, (_, i) => 5 + Math.sin(i));
  const c = calibrateEmg(noise, noise);
  assert.equal(c.usable, false);
  assert.throws(() => new EmgClickDetector(c));
});

test('deconvolution recovers the time and size of one SCR', () => {
  const sim = new EdaSimulator({ seed: 3, restRate: 0, noise: 0.003 });
  const p = new EdaProcessor();
  for (let i = 0; i < 60 * EDA_FS; i++) { if (i === 30 * EDA_FS) sim.evoke(0.5); p.step(sim.step(0)); }
  assert.equal(p.scrs.length, 1);
  assert.ok(Math.abs(p.scrs[0].t - 30) < 1.5);
  assert.ok(Math.abs(p.scrs[0].amplitude - 0.5) < 0.1, `amplitude ${p.scrs[0].amplitude}`);
});

test('SAFETY: a person without electrodermal responses is "unavailable", never calm', () => {
  for (const noise of [0.003, 0.008, 0.02, 0.05]) {
    const sim = new EdaSimulator({ seed: 4, responsive: false, noise });
    const p = calibrateEdaFromSimulator(sim);
    for (let i = 0; i < 60 * EDA_FS; i++) p.step(sim.step(1));
    assert.equal(p.assess().state, 'unavailable', `noise ${noise}`);
  }
});

test('SAFETY: a detached or missing electrode is "invalid", never calm', () => {
  const sim = new EdaSimulator({ seed: 5 });
  const p = calibrateEdaFromSimulator(sim);
  assert.equal(p.baseline.informative, true);
  sim.attached = false;
  for (let i = 0; i < 40; i++) p.step(sim.step(0));
  assert.equal(p.assess().state, 'invalid');
  p.step(NaN);
  assert.equal(p.assess().state, 'invalid');
});

test('predictive tail is a valid probability and falls with the count', () => {
  assert.equal(predictiveTail(0, 60, 9, 180), 1);
  let last = 1;
  for (let k = 1; k < 30; k++) { const p = predictiveTail(k, 60, 9, 180); assert.ok(p < last && p >= 0); last = p; }
});
