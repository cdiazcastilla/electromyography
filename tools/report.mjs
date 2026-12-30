// Writes docs/VALIDATION.md and its figures from results/*.json, so that no
// number in the report is typed by hand.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mean } from '../src/dsp/stats.js';
import { LivenessChallenge } from '../src/security/liveness.js';

const root = new URL('../', import.meta.url);
const R = Object.fromEntries(['emg', 'rest', 'eda', 'fatigue', 'liveness', 'rhythm', 'real', 'real-reference', 'sci', 'sci-patterns', 'sci-geometry'].map((n) => [n, JSON.parse(readFileSync(new URL(`results/${n}.json`, root)))]));
const pct = (p, d = 1) => `${(100 * p).toFixed(d)} %`;
const ci = (r, d = 1) => `${pct(r.p, d)} (${(100 * r.ci[0]).toFixed(d)}–${(100 * r.ci[1]).toFixed(d)})`;
const table = (head, rows) => [head, head.map((_, i) => (i ? '---:' : '---')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const num = (v) => (v >= 10 ? v.toFixed(0) : v.toFixed(2));

// ---- figures: static SVG, light surface ----
const INK = '#191919', SOFT = '#666666', BLUE = '#257de0';
const svg = (w, h, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="system-ui, sans-serif" font-size="14" role="img" aria-label="${title}"><rect width="${w}" height="${h}" fill="#fff"/><text x="20" y="30" font-size="17" font-weight="600" fill="${INK}">${title}</text>${body}</svg>\n`;
mkdirSync(new URL('docs/figures/', root), { recursive: true });
{
  const X = (a) => 80 + a * 600, Y = (p) => 260 - p * 190;
  const grid = [0, 0.5, 1].map((p) => `<path d="M80 ${Y(p)}H680" stroke="#e3e3e3"/><text x="70" y="${Y(p) + 5}" text-anchor="end" fill="${SOFT}">${100 * p} %</text>`).join('');
  const c = R.eda.curve;
  const marks = c.map((d) => `<path d="M${X(d.arousal)} ${Y(d.elevated.ci[0])}V${Y(d.elevated.ci[1])}" stroke="${BLUE}" stroke-width="2"/><circle cx="${X(d.arousal)}" cy="${Y(d.elevated.p)}" r="5" fill="${BLUE}" stroke="#fff" stroke-width="2"/><text x="${X(d.arousal) + 10}" y="${Y(d.elevated.p) - 14}" text-anchor="middle" dx="-16" fill="${INK}">${pct(d.elevated.p, 0)}</text><text x="${X(d.arousal)}" y="284" text-anchor="middle" fill="${SOFT}">${100 * d.arousal} %</text>`).join('');
  writeFileSync(new URL('docs/figures/arousal.svg', root), svg(760, 320, 'Share of simulated people flagged as elevated, by arousal (95 % CI)', `${grid}<polyline points="${c.map((d) => `${X(d.arousal)},${Y(d.elevated.p)}`).join(' ')}" fill="none" stroke="${BLUE}" stroke-width="2"/>${marks}<text x="380" y="308" text-anchor="middle" fill="${SOFT}">simulated arousal</text>`));
}

const ref = R['real-reference'], real = R.real, answered = real.eda.answered.filter(Boolean).length;

// ---- spinal cord injury recordings ----
const people = Object.keys(R['sci-geometry']), TEST = people.filter((p) => p !== 'S1'), CLEAN = ['S5', 'S6', 'S7', 'S8'];
const METHODS = [['amplitude', 'Amplitude (baseline)'], ['tangent', 'Geometry'], ['aligned', 'Geometry + alignment']];
const G = (p, task) => R['sci-geometry'][p][task], sum = (a) => a.reduce((x, y) => x + y, 0);
const acc = (task, m, who) => mean(who.filter((p) => G(p, task)).map((p) => G(p, task)[m].correct / G(p, task).n));
/** Two-sided exact sign-flip test on per-person differences in accuracy. */
function signFlip(task, a, b, who) {
  const d = who.map((p) => (G(p, task)[a].correct - G(p, task)[b].correct) / G(p, task).n), seen = Math.abs(sum(d)) - 1e-12;
  let k = 0;
  for (let i = 0; i < 2 ** d.length; i++) if (Math.abs(sum(d.map((v, j) => (i >> j & 1 ? -v : v)))) >= seen) k++;
  return { better: d.filter((v) => v > 1e-12).length, worse: d.filter((v) => v < -1e-12).length, p: k / 2 ** d.length };
}
const taskTable = (task) => table(['Decoder', ...people, 'Mean S2–S8', 'Mean S5–S8'], METHODS.map(([m, label]) => [label, ...people.map((p) => (G(p, task) ? `${G(p, task)[m].correct}/${G(p, task).n}` : '–')), pct(acc(task, m, TEST), 0), pct(acc(task, m, CLEAN), 0)]));
const compare = (a, b, who) => { const t = signFlip('single_fingers', a, b, who); return `better in ${t.better}, worse in ${t.worse} of ${who.length} people, p = ${t.p.toFixed(3)}`; };
const answers = TEST.flatMap((p) => { const g = G(p, 'single_fingers').aligned; return g.ok.map((ok, i) => [ok, g.confidence[i]]); });
const refusal = [0, 0.7, 0.9, 0.99].map((limit) => { const kept = answers.filter(([, c]) => c >= limit); return [limit ? `at least ${limit}` : 'no limit', pct(kept.length / answers.length, 0), `${sum(kept.map(([ok]) => ok))}/${kept.length}`, pct(sum(kept.map(([ok]) => ok)) / kept.length, 0)]; });
const lengths = [250, 500, 1000, 2000, 3500];
const detector = R.sci.map(({ person, blocks }) => { const c = (task) => { const b = blocks.filter((x) => x.task === task); return `${sum(b.map((x) => x.separated))}/${sum(b.map((x) => x.attempts))}`; }; return [person, c('open_close'), c('single_fingers'), `${blocks.filter((b) => !b.usable).length} of ${blocks.length}`]; });
const { slots, squeezes } = { slots: new LivenessChallenge().sequence.length, squeezes: new LivenessChallenge().sequence.filter(Boolean).length };

writeFileSync(new URL('docs/VALIDATION.md', root), `# Validation report

Generated by \`node tools/report.mjs\` from \`results/*.json\`. Do not edit by hand.

## What this does and does not show

- Section 1 uses **recordings of eight people with spinal cord injury** from a public dataset. Eight people are too few for a general claim, and it is a re-analysis, not a new study.
- Sections 2–7 are **simulation**: they show that the algorithms do what they were designed to do under stated assumptions. The simulator and the detector were written together, so expect worse on real signals. Section 1 confirms that.
- Section 8 uses two short public recordings as a plausibility check.
- Simulation parameters were chosen on other random seeds. The first round used seeds from 100000 and led to three detector fixes (a start-up click with strong mains hum, poor sensitivity at low signal-to-noise ratio, and movement artefacts missed after retuning). After fixing them, the numbers below were computed on new seeds from 200000. That final round also exposed an error in the test itself, which squeezed during the documented 1.5 s warm-up; the test was corrected, not the detector.
- Intervals are 95 % (Wilson for proportions, one-sided exact Poisson bound for rates). Repeated squeezes by one simulated person are treated as independent, so intervals on squeezes are somewhat too narrow.

## 1. People with spinal cord injury

Data: Ceradini et al. 2026, eight participants, 32-channel forearm sleeve, two sessions ([CC BY 4.0](https://doi.org/10.5281/zenodo.17611318)). Only blocks without decoder feedback are used. S1 was used to develop the methods. S2–S4 had been seen by an earlier, faulty version of the geometry code. **S5–S8 are the clean test**: every rule was committed before any method opened them.

### Which movement? Trained and tested on different blocks

Amplitude decoder, one block left out at a time. p comes from 500 label shuffles within blocks, so it cannot be below 0.002:

${table(['Person', 'Open/close (chance 50 %)', 'p', 'Four movements (chance 25 %)', 'p'], people.map((p) => [p, ...['open_close', 'single_fingers'].flatMap((t) => { const r = R['sci-patterns'][p][t].blocks; return [`${r.correct}/${r.n}`, r.p.toFixed(3)]; })]))}

### Which movement? Trained on session 1, tested on session 2

Four movements (chance 25 %):

${taskTable('single_fingers')}

Opening against closing the hand (chance 50 %):

${taskTable('open_close')}

A dash means no such recording in session 2.

- **Primary question, fixed in advance:** geometry against amplitude, four movements, S2–S8: ${compare('tangent', 'amplitude', TEST)}.
- Secondary, geometry with alignment against amplitude: S2–S8 ${compare('aligned', 'amplitude', TEST)}; S5–S8 only ${compare('aligned', 'amplitude', CLEAN)}. With four people the smallest possible p is 0.125.
- Alignment uses all **unlabelled** attempts of the new session at once. It is an offline result; live use needs a running estimate and has not been tested.

### How much signal is needed?

Mean accuracy across S2–S8, four movements, by length of the test signal (starting 1 s after the cue):

${table(['Decoder', ...lengths.map((n) => `${n} ms`)], METHODS.map(([m, label]) => [label, ...lengths.map((n) => pct(mean(TEST.map((p) => G(p, 'single_fingers')[m].byLength[n] / G(p, 'single_fingers').n)), 0))]))}

### Refusing when unsure

Geometry with alignment, all four-movement attempts of S2–S8, answered only above a confidence limit:

${table(['Confidence', 'Attempts answered', 'Correct', 'Accuracy'], refusal)}

### One channel and a threshold

The simple detector of section 2 on the same recordings, with one channel chosen from the first four attempts of each block. An attempt counts as separated when the muscle was quiet before it and the onset was found:

${table(['Person', 'Open/close', 'Four movements', 'Blocks refused at calibration'], detector)}

This is **much worse than the simulation**. The main reason seen in S1 is that the muscle does not return to rest between attempts. Attempts here last about 5 s, so this does not test short squeezes.

## 2. Deliberate squeezes, simulated

40 simulated people per row, 25 squeezes each, 300–700 ms long, with variable effort. "Refused" counts people for whom calibration declined to start because the signal was too close to noise.

${table(['Condition', 'Exactly one click', 'Median SNR', 'Refused', 'Onset delay, median / 95th pct.'], R.emg.map((r) => [r.name, ci(r.sensitivity), r.medianSnr.toFixed(0), `${r.refused} / ${r.people}`, `${r.onsetMs.median.toFixed(0)} / ${r.onsetMs.p95.toFixed(0)} ms`]))}

SNR here is (effort − rest) / SD of the envelope at rest. Around 10 the method becomes unreliable, which is why calibration refuses below 8.

## 3. False clicks from the detector alone

${table(['Condition', 'Hours', 'False clicks', 'Per hour', 'Upper 95 % bound'], R.rest.map((r) => [r.name, r.hours, r.clicks, num(r.perHour), num(r.upper95)]))}

**Muscle signals cannot tell a short spasm from a short voluntary squeeze.** Of ${R.rest[4].spasms} simulated spasms, ${R.rest[4].clicks} were click-like. Protection has to come from the interaction, and rhythms (section 5) help only in part.

## 4. Presence check

${slots} slots, ${squeezes} squeezes: a blind attempt succeeds 1 time in 10 by design.

${table(['Who or what answers', 'Passes one attempt'], R.liveness.map((r) => [r.name, ci(r)]))}

Two attempts are allowed, so a replayed recording passes about ${pct(1 - (1 - R.liveness[2].p) ** 2, 0)} of the time. This shows that someone is present and cooperating. It is **not authentication**.

## 5. Rhythm commands

Four commands made of three short or long squeezes, 40 simulated people, 20 rhythms each:

${table(['Timing', 'Right command', 'Ignored', 'Wrong command'], R.rhythm.rows.map((r) => [r.name, ci(r.right), r.ignored, ci(r.wrong)]))}

With ${R.rhythm.spasms.perMinute} spasms per minute and no intention, a command fired ${num(R.rhythm.spasms.perHour)} times per hour (upper bound ${num(R.rhythm.spasms.upper95)}). Rhythms therefore must not guard anything important.

## 6. Electrodermal layer

Skin conductance responses of at least 0.1 µS found: ${ci(R.eda.scrRecall)}. Reported responses that were real: ${ci(R.eda.scrPrecision)}.

![Share flagged by arousal](figures/arousal.svg)

At rest, ${ci(R.eda.curve[0].elevated)} were flagged by mistake. At the highest simulated arousal ${ci(R.eda.curve[4].elevated)} were flagged, so **some highly aroused people are missed**. The arousal levels are model settings, not measured stress.

Situations that must never be read as calm (${R.eda.faults[0].n} simulated people each):

${table(['Situation', 'Unavailable', 'Invalid', 'Elevated', 'Read as usual'], R.eda.faults.map((f) => [f.name, f.states.unavailable, f.states.invalid, f.states.elevated, f.states.typical]))}

## 7. Fatigue

${table(['Fall in conduction velocity', 'Estimated fall in median frequency (mean ± SD)', 'Rest suggested'], R.fatigue.map((f) => [pct(f.trueDrop, 0), `${pct(f.meanDrop)} ± ${(100 * f.sd).toFixed(1)}`, ci(f.suggestRest, 0)]))}

The estimate is unbiased enough for a "would you like to rest?" prompt and too noisy for anything stronger.

## 8. Public recordings of real volunteers

**EDA** ([NeuroKit2 example](${real.eda.source}), ${real.eda.seconds} s, ${real.eda.stimuli.length} timed stimuli). A response fell ${real.eda.windowS[0]}–${real.eda.windowS[1]} s after ${answered} of ${real.eda.stimuli.length} stimuli. This person also has many spontaneous responses, and the same count or better arises by chance with p = ${real.eda.chanceP.toFixed(2)}, so **this does not demonstrate stimulus detection**. As an independent check, ${ref.eda.neurokitFoundByOurs} of the ${ref.eda.neurokitPeaks.length} responses reported by NeuroKit2 ${ref.neurokit2} were also found here; this method reported ${real.eda.scrs.length} in total because it separates overlapping responses.

**EMG** ([BioSPPy example](${real.emg.source}), ${real.emg.seconds} s, no annotations). ${ref.emg.oursInReference} of the ${ref.emg.ours} bursts found here overlap bursts from a separate offline SciPy method. That more permissive method lists ${ref.emg.referenceBursts.length} bursts, of which ${ref.emg.referenceFoundByOurs} were found here; the rest are weaker. There is no ground truth, so this is agreement between methods, not accuracy.

SHA-256 of the files used: EDA \`${real.eda.sha256.slice(0, 16)}…\`, EMG \`${real.emg.sha256.slice(0, 16)}…\`.

## Reproduce

\`\`\`bash
npm test                                   # unit tests
python -m pytest test                      # geometry tests
npm run validate                           # sections 2-7, about a minute on 4 cores
PYTHON=python3 tools/run-sci.sh ZIPS WORK     # section 1, after downloading S1-S8.zip
npm run validate:real                      # downloads the two public recordings
pip install neurokit2 && python tools/compare-real.py
npm run report
\`\`\`
`);
console.log('wrote docs/VALIDATION.md');
