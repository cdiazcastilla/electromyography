// Check on two openly published recordings of volunteers (no patient data).
// Downloads to data/ (ignored by git); nothing is redistributed or uploaded.
//   - EMG and its licence: BioSPPy examples (Instituto de Telecomunicacoes, BSD)
//   - EDA with 4 timed stimuli: NeuroKit2 bio_eventrelated_100hz (MIT)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { EmgClickDetector, EmgConditioner, calibrateEmg } from '../src/emg/detector.js';
import { EdaProcessor } from '../src/eda/processor.js';

const FILES = {
  'emg.txt': 'https://raw.githubusercontent.com/PIA-Group/BioSPPy/master/examples/emg.txt',
  'eda.csv': 'https://raw.githubusercontent.com/neuropsychology/NeuroKit/master/data/bio_eventrelated_100hz.csv',
};
const dir = new URL('../data/', import.meta.url);
mkdirSync(dir, { recursive: true });
const load = async (name) => {
  const path = new URL(name, dir);
  if (!existsSync(path)) {
    const r = await fetch(FILES[name]);
    if (!r.ok) throw new Error(`${FILES[name]}: HTTP ${r.status}`);
    writeFileSync(path, Buffer.from(await r.arrayBuffer()));
  }
  const text = readFileSync(path, 'utf8');
  return { text, sha256: createHash('sha256').update(text).digest('hex') };
};

const report = {};
{
  // 12-bit converter counts, 1000 Hz, mains 50 Hz (Portugal). Thresholds come
  // from the first 10 s (rest) and the strongest 2 % of the envelope.
  const { text, sha256 } = await load('emg.txt');
  const x = text.split('\n').filter((l) => l && !l.startsWith('#')).map(Number);
  const options = { mainsHz: 50, minSnr: 0, effortFraction: 0 };
  const c = new EmgConditioner(options), env = x.map((v) => c.step(v).envelope);
  const sorted = [...env.slice(1500)].sort((a, b) => a - b), top = sorted.slice(Math.floor(0.98 * sorted.length));
  const cal = calibrateEmg(env.slice(1500, 11500), top, options);
  const det = new EmgClickDetector(cal, options), bursts = [];
  for (const v of x) { const e = det.step(v); if (e && e.type !== 'onset') bursts.push({ onset: e.onset / 1000, duration: e.duration / 1000, type: e.reason ?? e.type }); }
  report.emg = { source: FILES['emg.txt'], sha256, seconds: x.length / 1000, snr: cal.snr, bursts };
}
{
  const { text, sha256 } = await load('eda.csv');
  const rows = text.trim().split('\n').slice(1).map((l) => l.split(',').map(Number));
  const stimuli = [];
  rows.forEach((r, i) => { if (i && r[2] < 2.5 && rows[i - 1][2] >= 2.5) stimuli.push(i / 100); });
  const p = new EdaProcessor(), fs = p.o.fs;
  // 100 Hz -> 8 Hz: average the samples that fall in each 125 ms bin.
  for (let k = 0; ; k++) {
    const a = Math.round((k * 100) / fs), b = Math.round(((k + 1) * 100) / fs);
    if (b > rows.length) break;
    p.step(rows.slice(a, b).reduce((s, r) => s + r[1], 0) / (b - a));
  }
  // Electrodermal latency is about 1-4 s; the driver peaks up to ~1 s after onset.
  const [lo, hi] = [1, 5];
  const answered = stimuli.map((t) => { const s = p.scrs.find((q) => q.t >= t + lo && q.t <= t + hi); return s ? { latency: s.t - t, amplitude: s.amplitude } : null; });
  // Spontaneous responses can fall in the window by luck: exact chance level by
  // sliding all stimuli together around the recording.
  const total = rows.length / 100, count = (shift) => stimuli.filter((t) => { const u = (t + shift) % total; return p.scrs.some((q) => q.t >= u + lo && q.t <= u + hi); }).length;
  const observed = count(0);
  let atLeast = 0;
  for (let k = 0; k < 1000; k++) if (count((k / 1000) * total) >= observed) atLeast++;
  report.eda = {
    source: FILES['eda.csv'], sha256, seconds: rows.length / 100, stimuli, scrs: p.scrs,
    windowS: [lo, hi], answered, chanceP: atLeast / 1000,
  };
}
mkdirSync(new URL('../results/', import.meta.url), { recursive: true });
writeFileSync(new URL('../results/real.json', import.meta.url), JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify(report, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v), 1));
