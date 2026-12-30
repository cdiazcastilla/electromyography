// Validation on simulated signals. Each part is independent and runs in its own
// process; seeds start at 200000 and were never used while choosing parameters.
//   node tools/validate.mjs            all parts, in parallel
//   node tools/validate.mjs emg        one part
import { fork } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Random } from '../src/sim/random.js';
import { EmgSimulator } from '../src/sim/emg.js';
import { EdaSimulator, EDA_FS } from '../src/sim/eda.js';
import { EmgClickDetector, EmgConditioner } from '../src/emg/detector.js';
import { FatigueMonitor } from '../src/emg/fatigue.js';
import { calibrateEmgFromSimulator, calibrateEdaFromSimulator } from '../src/calibration.js';
import { LivenessChallenge } from '../src/security/liveness.js';
import { BankSession } from '../src/bank/session.js';
import { Engine } from '../src/engine.js';
import { mean, sd, median, quantile, wilson, poissonUpper } from '../src/dsp/stats.js';

const SEED = 200000;
const rate = (k, n) => ({ k, n, p: k / n, ci: wilson(k, n) });

const parts = {
  /** Deliberate squeezes: how many become exactly one click, and how fast. */
  emg() {
    const conditions = [
      ['Intact pool, 40 % effort', {}, 0.4],
      ['Intact pool, 10 % effort', {}, 0.1],
      ['Intact pool, 5 % effort', {}, 0.05],
      ['Intact pool, 3 % effort', {}, 0.03],
      ['30 of 120 units left', { units: 30 }, 0.4],
      ['10 of 120 units left', { units: 10 }, 0.4],
      ['Strong 60 Hz pickup (30 uV)', { mainsUv: 30 }, 0.1],
      ['ECG crosstalk (40 uV)', { ecgUv: 40 }, 0.1],
      ['High electrode noise (8 uV RMS)', { noiseUv: 8 }, 0.1],
    ];
    return conditions.map(([name, options, effort], ci) => {
      let ok = 0, n = 0, refused = 0, extra = 0;
      const errors = [], snrs = [], people = 40, clicks = 25;
      for (let s = 0; s < people; s++) {
        const seed = SEED + ci * 1000 + s, rng = new Random(seed), sim = new EmgSimulator({ seed, ...options });
        const cal = calibrateEmgFromSimulator(sim, effort);
        snrs.push(cal.snr);
        if (!cal.usable) { refused++; continue; }
        const det = new EmgClickDetector(cal);
        for (let i = 0; i < 2000; i++) det.step(sim.step(0)); // documented 1.5 s warm-up
        for (let k = 0; k < clicks; k++) {
          // Effort and duration vary from squeeze to squeeze.
          const length = Math.round(rng.uniform(300, 700)), drive = effort * Math.max(0.6, rng.normal(1, 0.15));
          const start = det.k + 800;
          let found = 0;
          for (let i = 0; i < 2300; i++) {
            const e = det.step(sim.step(i >= 800 && i < 800 + length ? drive : 0));
            if (e?.type !== 'click') continue;
            if (Math.abs(e.onset - start) < 400) { found++; errors.push(e.onset - start); } else extra++;
          }
          n++; if (found === 1) ok++;
        }
      }
      return { name, sensitivity: rate(ok, n), refused, people, extra, medianSnr: median(snrs), onsetMs: errors.length ? { median: median(errors), p95: quantile(errors, 0.95) } : null };
    });
  },

  /** No intention at all: clicks per hour that the detector alone would emit. */
  rest() {
    const conditions = [
      ['Rest', {}, {}], ['Rest, 60 Hz pickup 30 uV', { mainsUv: 30 }, {}],
      ['Rest, ECG crosstalk 40 uV', { ecgUv: 40 }, {}],
      ['Electrode bumps, 4 per min', {}, { bumps: 4 }],
      ['Involuntary spasms, 4 per min', {}, { spasms: 4 }],
    ];
    return conditions.map(([name, options, extra], ci) => {
      const people = 60, minutes = 10;
      let clicks = 0, long = 0, spasms = 0;
      for (let s = 0; s < people; s++) {
        const seed = SEED + 20000 + ci * 1000 + s, rng = new Random(seed), sim = new EmgSimulator({ seed, ...options });
        const det = new EmgClickDetector(calibrateEmgFromSimulator(sim, 0.2));
        let left = 0, drive = 0;
        for (let i = 0; i < minutes * 60000; i++) {
          if (extra.bumps && rng.next() < extra.bumps / 60000) sim.bump(rng.uniform(-600, 600));
          if (extra.spasms && left <= 0 && rng.next() < extra.spasms / 60000) {
            spasms++; left = 1000 * Math.exp(rng.normal(Math.log(1), 0.8)); drive = rng.uniform(0.05, 0.6);
          }
          const e = det.step(sim.step(left-- > 0 ? drive : 0));
          if (e?.type === 'click') clicks++; else if (e?.type === 'long') long++;
        }
      }
      const hours = (people * minutes) / 60;
      return { name, hours, clicks, long, spasms, perHour: clicks / hours, upper95: poissonUpper(clicks, hours) };
    });
  },

  /** EDA layer: skin-response detection and the arousal decision. */
  eda() {
    const people = 200;
    let truth = 0, matched = 0, matchedReal = 0, detected = 0;
    const curve = [0, 0.25, 0.5, 0.75, 1].map((arousal, ai) => {
      const c = { elevated: 0, typical: 0, invalid: 0, unavailable: 0 };
      for (let s = 0; s < people; s++) {
        const sim = new EdaSimulator({ seed: SEED + 40000 + ai * 1000 + s });
        const p = calibrateEdaFromSimulator(sim);
        for (let i = 0; i < 90 * EDA_FS; i++) p.step(sim.step(arousal));
        c[p.assess().state]++;
        if (arousal === 0) {
          const used = new Set();
          for (const b of sim.bursts.filter((x) => x.amplitude >= 0.1 && x.t > 4)) {
            truth++;
            const j = p.scrs.findIndex((x, k) => !used.has(k) && x.t > b.t - 1 && x.t < b.t + 2.5);
            if (j >= 0) { used.add(j); matched++; }
          }
          const real = p.scrs.filter((x) => sim.bursts.some((b) => x.t > b.t - 1 && x.t < b.t + 2.5)).length;
          detected += p.scrs.length;
          matchedReal += real;
        }
      }
      return { arousal, elevated: rate(c.elevated, people), unavailable: c.unavailable };
    });
    // Conditions that must never look calm.
    const faults = [
      ['No electrodermal response', { responsive: false }, null],
      ['No response, noisy sensor', { responsive: false, noise: 0.05 }, null],
      ['Electrode falls off', {}, (sim) => { sim.attached = false; }],
      ['Artefact every 8 s', {}, (sim, i) => { if (i % 64 === 0) sim.bump(6); }],
    ].map(([name, options, fault], fi) => {
      const states = { typical: 0, elevated: 0, invalid: 0, unavailable: 0 };
      for (let s = 0; s < people; s++) {
        const sim = new EdaSimulator({ seed: SEED + 50000 + fi * 1000 + s, ...options });
        const p = calibrateEdaFromSimulator(sim);
        for (let i = 0; i < 90 * EDA_FS; i++) { fault?.(sim, i); p.step(sim.step(1)); }
        states[p.assess().state]++;
      }
      return { name, n: people, states, calmUpper95: wilson(states.typical, people)[1] };
    });
    return { scrRecall: rate(matched, truth), scrPrecision: rate(matchedReal, detected), curve, faults };
  },

  /** Known slowing of conduction velocity versus estimated fall of median frequency. */
  fatigue() {
    return [1, 0.95, 0.9, 0.8, 0.7].map((velocity, vi) => {
      const drops = [];
      let suggest = 0;
      const people = 60;
      for (let s = 0; s < people; s++) {
        const sim = new EmgSimulator({ seed: SEED + 60000 + vi * 1000 + s }), c = new EmgConditioner(), m = new FatigueMonitor();
        for (let k = 0; k < 16; k++) {
          sim.velocity = k < 8 ? 1 : velocity;
          const x = [];
          for (let i = 0; i < 1000; i++) { const f = c.step(sim.step(i < 500 ? 0.3 : 0)).filtered; if (i > 60 && i < 500) x.push(f); }
          m.add(x);
        }
        drops.push(m.drop); if (m.suggestRest) suggest++;
      }
      return { velocity, trueDrop: 1 - velocity, meanDrop: mean(drops), sd: sd(drops), suggestRest: rate(suggest, people) };
    });
  },

  /** Presence check against an attacker and for an honest user. */
  liveness() {
    const n = 20000, rng = new Random(SEED + 70000), random = () => rng.next();
    const attempt = (act) => { const c = new LivenessChallenge({ random }); c.begin(0); act(c); return c.passed; };
    const count = (act) => { let k = 0; for (let i = 0; i < n; i++) if (attempt(act)) k++; return rate(k, n); };
    const answer = (c, seq, rt) => seq.forEach((s, i) => { if (s) { const t = i * c.slotMs + rt(); if (t > 0) c.onset(t); } });
    return [
      ['Honest user, reaction 500 ± 150 ms', count((c) => answer(c, c.sequence, () => rng.normal(500, 150)))],
      ['Honest user, slow reaction 1100 ± 300 ms', count((c) => answer(c, c.sequence, () => rng.normal(1100, 300)))],
      ['Replay of an earlier correct answer', count((c) => answer(c, new LivenessChallenge({ random }).sequence, () => 500))],
      ['Random spasms, 20 per min', count((c) => { for (let t = rng.exponential(3000); t < 10200; t += rng.exponential(3000)) c.onset(t); })],
      ['No activity', count(() => {})],
    ].map(([name, r]) => ({ name, ...r }));
  },

  /**
   * Stress test of the whole flow with NO intention: gaze wanders over the
   * options and click-like spasms arrive at random. Cancel buttons count too.
   * Each layer is then removed to see what it is worth.
   */
  accidental() {
    const variants = [
      ['Full system', {}],
      ['Without presence check', { noPresence: true }],
      ['Without gaze settling (any glance counts)', { settleMs: 0 }],
      ['Without presence check or 2nd confirmation', { noPresence: true, single: true }],
      ['Dwell only: gaze alone selects after 1 s', { dwell: true }],
    ];
    return variants.map(([name, v], vi) => {
      // Event driven: jump from one glance, spasm or deadline to the next.
      const rng = new Random(SEED + 80000 + vi), random = () => rng.next(), hours = Number(process.env.HOURS ?? 1500), end = hours * 3.6e6;
      const settle = v.settleMs ?? 300, ids = {};
      const s = new BankSession({ random, balance: 1e15 });
      let sent = 0, t = 0, look = null, since = 0, nextLook = 0, nextSpasm = rng.exponential(10000);
      const passPresence = () => { s.challenge.sequence.forEach((q, i) => { s.challenge.hits[i] = q ? 1 : 0; }); s.go('final', t); };
      const act = () => {
        s.select(look, t, { eda: 'typical' });
        if (s.screen === 'presence' && (v.noPresence || v.dwell)) passPresence();
        if (v.single && s.screen === 'final') { s.since = -1e9; s.select('send', t, { eda: 'typical' }); }
      };
      while (t < end) {
        const c = s.challenge, deadline = s.screen === 'presence' ? c.start + c.hits.length * c.slotMs + c.graceMs + 1 : Infinity;
        const dwellAt = v.dwell && look ? since + 1000 : Infinity, screen = s.screen;
        t = Math.min(nextLook, nextSpasm, deadline, dwellAt);
        s.tick(t);
        if (s.screen === screen) {
          if (t === dwellAt) { since = t; act(); }
          else if (t === nextSpasm) {
            if (!v.dwell) { s.onset(t); if (look && t - since >= settle) act(); }
          } else if (t === nextLook) {
            const o = (ids[s.screen] ??= s.options.map((x) => x.id)); // 30 % of glances miss every button
            look = o.length && rng.next() > 0.3 ? o[rng.integer(o.length)] : null;
            since = t; nextLook = t + rng.uniform(200, 2500);
          }
        }
        if (t >= nextSpasm) nextSpasm = t + rng.exponential(10000); // 6 click-like spasms per minute
        if (s.screen === 'complete') { sent++; s.go('home', t); }
        if (s.screen !== screen) { look = null; nextLook = t + rng.uniform(0, 500); }
        s.log.length = 0;
      }
      return { name, hours, sent, perHour: sent / hours, upper95: poissonUpper(sent, hours) };
    });
  },

  /** Full stack on raw samples: can a person who wants to pay, pay? */
  task() {
    const groups = [['Intact pool', {}, 0.4, {}, 0], ['30 of 120 units left', { units: 30 }, 0.4, {}, 0], ['No electrodermal response', {}, 0.3, { responsive: false }, 0], ['High arousal', {}, 0.3, {}, 1]];
    return groups.map(([name, emgOptions, effort, edaOptions, arousal], gi) => {
      const people = 40, outcomes = {}, seconds = [];
      for (let s = 0; s < people; s++) {
        const seed = SEED + 90000 + gi * 1000 + s, rng = new Random(seed);
        const emg = new EmgSimulator({ seed, ...emgOptions }), skin = new EdaSimulator({ seed, ...edaOptions });
        const engine = new Engine({ emgCalibration: calibrateEmgFromSimulator(emg, effort), eda: calibrateEdaFromSimulator(skin), sessionOptions: { random: () => rng.next() } });
        for (let i = 0; i < 90 * EDA_FS; i++) engine.pushEda(skin.step(arousal));
        const want = { home: 'transfer', payee: 'family', amount: 'sar-25000', review: 'confirm', final: 'send' };
        const { session } = engine;
        let nextSqueeze = 1500, until = 0, screen = session.screen, slot = -1;
        while (engine.t < 180000 && !['complete', 'review_result', 'stopped'].includes(session.screen)) {
          const t = engine.t;
          if (session.screen !== screen) { screen = session.screen; nextSqueeze = t + rng.uniform(1800, 2800); slot = -1; }
          if (screen === 'presence') {
            const k = session.challenge.slotAt(t);
            if (k !== slot) { slot = k; if (session.challenge.sequence[k]) nextSqueeze = t + Math.max(250, rng.normal(500, 120)); }
          } else if (t % 33 < 1) engine.look(want[screen]);
          if (t >= nextSqueeze) { until = t + rng.uniform(350, 650); nextSqueeze = screen === 'presence' ? Infinity : t + 3500; }
          engine.pushEmg(emg.step(t < until ? effort : 0));
          if (t % 125 < 1) engine.pushEda(skin.step(arousal));
        }
        outcomes[session.screen] = (outcomes[session.screen] ?? 0) + 1;
        seconds.push(engine.t / 1000);
      }
      return { name, people, outcomes, medianSeconds: median(seconds) };
    });
  },
};

const self = fileURLToPath(import.meta.url), out = new URL('../results/', import.meta.url);
const name = process.argv[2];
if (name) {
  if (!Object.hasOwn(parts, name)) throw new Error(`unknown part "${name}"; choose from ${Object.keys(parts).join(', ')}`);
  const started = Date.now(), result = parts[name]();
  mkdirSync(out, { recursive: true });
  writeFileSync(new URL(`${name}.json`, out), JSON.stringify(result, null, 1) + '\n');
  console.log(`${name}: done in ${((Date.now() - started) / 1000).toFixed(1)} s`);
} else {
  const queue = Object.keys(parts);
  const worker = async () => {
    while (queue.length) {
      const part = queue.shift();
      const code = await new Promise((done) => fork(self, [part]).on('exit', done));
      if (code !== 0) process.exitCode = 1;
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}
