import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Cascade, highpass, lowpass, notch, magnitude } from '../src/dsp/filters.js';
import { powerSpectrum, medianFrequency } from '../src/dsp/spectrum.js';
import { poissonUpper, wilson } from '../src/dsp/stats.js';

const ref = JSON.parse(readFileSync(new URL('./fixtures/scipy.json', import.meta.url)));
const close = (a, b, tol, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < tol, `${msg}[${i}]: ${v} vs ${b[i]}`));

test('filter designs equal SciPy', () => {
  close(highpass(20, 1000), ref.highpass20, 1e-9, 'highpass');
  close(lowpass(450, 1000), ref.lowpass450, 1e-9, 'lowpass');
  close(notch(60, 1000), ref.notch60, 1e-9, 'notch');
});

test('streaming output equals SciPy sosfilt', () => {
  const c = new Cascade([highpass(20, 1000), notch(60, 1000), lowpass(450, 1000)]);
  close(ref.input.map((x) => c.step(x)), ref.output, 1e-9, 'output');
});

test('EDA smoothing filter equals a SciPy 4th-order Butterworth', () => {
  const s = [lowpass(0.5, 8, 0.541196), lowpass(0.5, 8, 1.306563)];
  close(ref.eda_freqs.map((f) => magnitude(s, f, 8)), ref.eda_gain, 1e-5, 'gain');
});

test('power spectrum equals SciPy periodogram', () => {
  const { power } = powerSpectrum(ref.input.slice(0, 256), 1000);
  const p = Array.from(power.slice(1)), total = p.reduce((a, b) => a + b, 0);
  const expected = ref.spectrum, sum = expected.reduce((a, b) => a + b, 0);
  close(p.map((v) => v / total), expected.map((v) => v / sum), 1e-9, 'power');
});

test('the 20 Hz high-pass is -3 dB at its corner and 12 dB/octave below', () => {
  const db = (f) => 20 * Math.log10(magnitude([highpass(20, 1000)], f, 1000));
  assert.ok(Math.abs(db(20) + 3.01) < 0.01);
  assert.ok(Math.abs(db(5) - db(2.5) - 12) < 0.2);
});

test('median frequency of a pure tone is that tone', () => {
  const x = Array.from({ length: 1024 }, (_, i) => Math.sin((2 * Math.PI * 125 * i) / 1000));
  assert.ok(Math.abs(medianFrequency(powerSpectrum(x, 1000)) - 125) < 1);
});

test('confidence bounds', () => {
  assert.ok(Math.abs(poissonUpper(0, 1) - 2.9957) < 1e-3); // rule of three
  assert.ok(Math.abs(poissonUpper(3, 1) - 7.7537) < 1e-3); // chi-square table
  const [lo, hi] = wilson(5, 10);
  assert.ok(Math.abs(lo - 0.2366) < 1e-3 && Math.abs(hi - 0.7634) < 1e-3);
});
