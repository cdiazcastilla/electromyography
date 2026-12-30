// Detector on public EMG of people with spinal cord injury (see export-sci.py).
//
// Rules fixed on participant S1 before S2-S8 were opened:
//  - detector parameters are the shipped defaults; only mains is set to 50 Hz
//  - for each block, the first CAL trials choose ONE of the 32 channels (the one
//    whose WEAKEST calibration attempt stands out most from rest) and set its thresholds; every later trial is test data
//  - after the release cue people actively move the hand back, so the quiet
//    window runs from 2.5 s after a trial ends to 1 s before the next cue
//  - detected: a burst begins from 1 s before the cue (anticipation, seen in S1)
//    to the release cue. Quiet: no burst is active in the quiet window before it
//  - an attempt is SEPARATED when it is both detected and preceded by quiet
//  - bursts the detector itself rejects as movement or sensor fault do not count
// Attempts last about 5 s, so this tests onset detection, NOT the short click.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EmgClickDetector, EmgConditioner, calibrateEmg } from '../src/emg/detector.js';
import { median } from '../src/dsp/stats.js';

const [folder, ...only] = process.argv.slice(2);
if (!folder) throw new Error('usage: node tools/validate-sci.mjs EXPORTED_FOLDER [S1 ...]');
const CAL = 4, QUIET = 2500, EARLY = 1000, OPTIONS = { mainsHz: 50 }, BAD = new Set(['movement', 'lead-off', 'saturated']);

function evaluate(block) {
  const buffer = readFileSync(join(folder, block.file));
  const all = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4), C = block.channels, { trials } = block;
  const channel = (c) => Float64Array.from({ length: block.samples }, (_, i) => all[i * C + c]);
  const calEnd = trials[CAL - 1].end;
  let best = null;
  for (let c = 0; c < C; c++) {
    const x = channel(c), cond = new EmgConditioner(OPTIONS), env = new Float64Array(calEnd);
    for (let i = 0; i < calEnd; i++) env[i] = cond.step(x[i]).envelope;
    const rest = [], effort = [], each = [];
    trials.slice(0, CAL).forEach((t, k) => {
      const from = k ? trials[k - 1].end + QUIET : Math.max(1500, t.start - 4000);
      for (let i = from; i < t.start - EARLY; i++) rest.push(env[i]);
      const own = env.subarray(t.start + 500, t.released);
      for (const v of own) effort.push(v);
      each.push(median(own));
    });
    const cal = calibrateEmg(rest, effort, OPTIONS);
    // A dead channel has no spread, so its SNR would be meaningless.
    if (cal.rest > 0 && cal.spread > 1e-3) {
      const score = (Math.min(...each) - cal.rest) / cal.spread;
      if (!best || score > best.score) best = { c, x, cal, score };
    }
  }
  const out = { task: block.task, session: block.session, channel: best.c, score: best.score, snr: best.cal.snr, usable: best.cal.usable, attempts: trials.length - CAL, detected: 0, quiet: 0, separated: 0, delays: [] };
  if (!best.cal.usable) return out;
  const det = new EmgClickDetector(best.cal, OPTIONS), bursts = [];
  for (const v of best.x) { const e = det.step(v); if (e && e.type !== 'onset' && !BAD.has(e.reason)) bursts.push([e.onset, e.onset + e.duration]); }
  if (det.burst) bursts.push([det.burst.onset, Infinity]);
  for (let k = CAL; k < trials.length; k++) {
    const t = trials[k], from = trials[k - 1].end + QUIET, cue = t.start - EARLY;
    const first = bursts.find(([a]) => a >= cue && a < t.released), quiet = !bursts.some(([a, b]) => a < cue && b > from);
    if (first) { out.detected++; out.delays.push(first[0] - t.start); }
    if (quiet) out.quiet++;
    if (first && quiet) out.separated++;
  }
  return out;
}

const people = readdirSync(folder).filter((f) => /^S\d\.json$/.test(f)).map((f) => f.slice(0, 2)).filter((p) => !only.length || only.includes(p)).sort();
const results = people.map((person) => ({ person, blocks: JSON.parse(readFileSync(join(folder, `${person}.json`))).blocks.map(evaluate) }));
for (const r of results) for (const b of r.blocks) console.log(r.person, b.task, `s${b.session}`, `ch${b.channel}`, `score ${b.score.toFixed(1)}`, `snr ${b.snr.toFixed(1)}`, b.usable ? '' : 'REFUSED', `separated ${b.separated}/${b.attempts}`, `detected ${b.detected}`, `quiet ${b.quiet}`, `delay ${b.delays.sort((x, y) => x - y)[b.delays.length >> 1] ?? '-'} ms`);
if (!only.length) writeFileSync(new URL('../results/sci.json', import.meta.url), JSON.stringify(results, null, 1) + '\n');
