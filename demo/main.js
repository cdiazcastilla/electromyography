import { EmgSimulator } from '../src/sim/emg.js';
import { EdaSimulator, EDA_FS } from '../src/sim/eda.js';
import { calibrateEmgFromSimulator, calibrateEdaFromSimulator } from '../src/calibration.js';
import { RHYTHM, RhythmBook } from '../src/emg/rhythm.js';
import { listenToDeeprVoice } from '../src/security/gaze.js';
import { Engine } from '../src/engine.js';

const $ = (id) => document.getElementById(id);
const EFFORT = 0.35;

const SCENARIOS = [
  { id: 'try', label: 'You try', hint: 'Hold Space or the squeeze button: under 1 second is short, about 2 seconds is long. Then rest for 2 seconds.' },
  { id: 'watch', label: 'Watch', hint: 'A simulated person opens messages, goes home, makes a mistake that opens nothing, then switches on the lights.' },
  { id: 'spasm', label: 'Spasms, no intention', hint: 'Random spasms only. Most patterns are refused, but now and then one matches: this is the known weak point.' },
  { id: 'aroused', label: 'High arousal', arousal: 100, hint: 'The skin signal rises above this person\'s own baseline. The muscle patterns still work.' },
  { id: 'noskin', label: 'No skin response', skin: 'none', hint: 'As after a high spinal cord injury. The reading is "unavailable", never "calm".' },
];
let engine, emgSim, edaSim, scenario = SCENARIOS[0], pilot, seed = 11;
let looking = null, squeezeUntil = 0, holding = false, holdStart = 0, spasmUntil = 0, edaCarry = 0, message = 'waiting';
const youDrive = () => !['watch', 'spasm'].includes(scenario.id);

const stateText = {
  typical: 'usual for this person', elevated: 'above personal baseline', invalid: 'no valid reading', unavailable: 'unavailable for this person',
};

const APPS = { lights: 'Lights', messages: 'Messages', music: 'Music', home: 'Home' };
const WATCH = [['LSS', 6000], ['LLL', 5000], ['SSS', 5000], ['SSL', 6000]];
let book = new RhythmBook({ lights: 'SSL', messages: 'LSS', home: 'LLL' }), launcher = null;
const inWords = (code) => [...code].map((c) => (c === 'L' ? 'long' : 'short')).join(', ');

function openApp(view, note = '') { launcher = { view, note, takes: [] }; engine.clear(); looking = null; draw.screen = null; }
function finishRhythm({ code, target }) {
  const { view, takes } = launcher;
  if (code === 'S' && target) return openApp(target);       // look at a button and squeeze once
  if (view !== 'teach') {
    const command = code && book.find(code);
    if (command) return openApp(command, `Recognised: ${inWords(code)}.`);
    launcher.note = code ? `${inWords(code)}: not a known rhythm. Nothing was opened.` : 'A squeeze was unclear. Nothing was opened.';
    return;
  }
  const problem = code ? book.problem('music', code) : { reason: 'unclear' };
  if (!problem && (!takes.length || takes[0] === code)) {
    takes.push(code);
    launcher.note = `Repetition ${takes.length} of ${RHYTHM.takes}: ${inWords(code)}.`;
    if (takes.length === RHYTHM.takes) { book.teach('music', takes); openApp('home', `Saved. ${inWords(code)} now opens music.`); }
    return;
  }
  launcher.takes = [];
  launcher.note = `${{ unclear: 'A squeeze was unclear.', length: `Use ${RHYTHM.minLength} to ${RHYTHM.maxLength} squeezes.`, 'too-similar': `Too close to the rhythm for ${APPS[problem?.other]?.toLowerCase()}.` }[problem?.reason] ?? 'That was different from the last one.'} Start again.`;
}
function drawLauncher() {
  const { view, note } = launcher, key = `launcher ${view} ${note}`;
  if (draw.screen !== key) {
    draw.screen = key;
    $('panel-title').textContent = { home: 'Squeeze a rhythm to open something', teach: `Squeeze your own rhythm for music, ${RHYTHM.takes} times` }[view] ?? `${APPS[view]}: open`;
    const list = Object.assign(document.createElement('ul'), { className: 'rhythms' });
    if (view !== 'teach') list.append(...Object.entries(APPS).filter(([id]) => id !== view).map(([id, label]) => {
      const li = document.createElement('li'), code = book.codes.get(id);
      li.append(Object.assign(document.createElement('span'), { textContent: label }), Object.assign(document.createElement('b'), { textContent: code ? inWords(code) : 'not taught yet' }));
      return li;
    }));
    const said = Object.assign(document.createElement('p'), { className: 'said', textContent: note });
    said.setAttribute('role', 'status');
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: view === 'teach' ? 'Cancel' : 'Teach a rhythm for music' });
    button.dataset.target = view === 'teach' ? 'home' : 'teach'; button.dataset.miradaNo = '';
    $('options').replaceChildren(list, said, ...(youDrive() ? [button] : []));
  }
}

const emgTrace = [], edaTrace = [];
const EMG_SECONDS = 5, EDA_SECONDS = 90, STEP = 4;          // keep the peak of every 4 ms

const pushSkin = () => {
  const x = edaSim.step($('arousal').value / 100), d = engine.pushEda(x);
  edaTrace.push({ x, t: d.t, valid: d.valid });
  if (edaTrace.length > EDA_SECONDS * EDA_FS) edaTrace.shift();
};
const skipAhead = () => { for (let i = 0; i < 90 * EDA_FS; i++) pushSkin(); };

function build() {
  seed++;
  emgSim = new EmgSimulator({ seed, units: Number($('muscle').value) });
  edaSim = new EdaSimulator({ seed, responsive: $('skin').value !== 'none' });
  engine = new Engine({
    emgCalibration: calibrateEmgFromSimulator(emgSim, EFFORT), eda: calibrateEdaFromSimulator(edaSim),
  });
  edaSim.attached = $('skin').value !== 'off';
  emgTrace.length = edaTrace.length = 0;
  squeezeUntil = spasmUntil = 0; holding = false; looking = null; message = 'waiting';
  pilot = { next: 0, step: 0 };
  openApp('home');
  skipAhead();
  draw.screen = null;
}

function choose(s) {
  scenario = s;
  $('arousal').value = s.arousal ?? 0; $('arousal-out').textContent = `${$('arousal').value} %`;
  $('skin').value = s.skin ?? 'ok';
  $('hint').textContent = s.hint;
  for (const b of $('scenarios').children) b.setAttribute('aria-pressed', String(b.dataset.id === s.id));
  build();
}

// The simulated person squeezes the same simulated muscle as you.
function drivePilot(t) {
  const p = pilot;
  if (youDrive() || t < p.next) return;
  if (scenario.id === 'spasm') { p.next = t + 1200 + Math.random() * 3500; spasmUntil = t + 1000 * Math.exp((Math.random() + Math.random() + Math.random() - 1.5) * 1.6); return; }
  if (!p.plan?.length) {
    const [code, rest] = WATCH[p.step++ % WATCH.length];
    p.plan = [[1500, false], ...[...code].flatMap((c) => [[c === 'L' ? 1900 : 450, true], [800, false]]), [rest, false]];
  }
  const [ms, on] = p.plan.shift();
  if (on) squeezeUntil = t + ms;
  p.next = t + ms;
}

function advance(ms) {
  for (let i = 0; i < ms; i++) {
    const t = engine.t;
    drivePilot(t);
    if (t % 33 < 1) engine.look(looking);
    const on = holding || (squeezeUntil > 0 && t < squeezeUntil) || t < spasmUntil;
    const { event: e, rhythm } = engine.pushEmg(emgSim.step(on ? EFFORT : 0)), s = engine.emg.last;
    if (rhythm) finishRhythm(rhythm);
    if (e) message = { onset: 'squeeze started', click: 'short squeeze', long: 'long squeeze', rejected: `refused: ${e.reason}` }[e.type];
    if (t % STEP < 1) emgTrace.push({ x: s.filtered, env: s.envelope });
    else if (Math.abs(s.filtered) > Math.abs(emgTrace.at(-1)?.x ?? Infinity)) emgTrace.at(-1).x = s.filtered;
    if (emgTrace.length > (EMG_SECONDS * 1000) / STEP) emgTrace.shift();
    edaCarry += EDA_FS / 1000;
    if (edaCarry >= 1) { edaCarry--; pushSkin(); }
  }
}

// ---- drawing ----
const hover = {};
for (const id of ['emg', 'eda']) {
  $(id).addEventListener('pointermove', (e) => { hover[id] = e.offsetX; });
  $(id).addEventListener('pointerleave', () => { hover[id] = null; });
}
const css = (name) => { css.probe.style.color = `var(${name})`; return getComputedStyle(css.probe).color; };
css.probe = document.body.appendChild(Object.assign(document.createElement('i'), { hidden: true }));

function plot(id, { min, max, ticks, unit, count, series, marks = [], line, read }) {
  const c = $(id), w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const g = c.getContext('2d'), left = 44, X = (i) => left + (i / (count - 1)) * (w - left - 6), Y = (v) => 8 + (1 - (v - min) / (max - min)) * (h - 16);
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  g.font = '13px system-ui, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle';
  for (const t of ticks) {
    g.strokeStyle = css('--rule'); g.lineWidth = 1; g.beginPath(); g.moveTo(left, Y(t)); g.lineTo(w, Y(t)); g.stroke();
    g.fillStyle = css('--soft'); g.fillText(t, left - 6, Y(t));
  }
  for (const s of series) {
    g.strokeStyle = css(s.color); g.lineWidth = s.width; g.globalAlpha = s.alpha ?? 1; g.lineJoin = 'round'; g.beginPath();
    let pen = false;
    s.values.forEach((v, i) => { if (!Number.isFinite(v)) { pen = false; return; } const x = X(count - s.values.length + i), y = Y(Math.max(min, Math.min(max, v))); pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; });
    g.stroke(); g.globalAlpha = 1;
  }
  if (line !== undefined) { g.setLineDash([6, 4]); g.strokeStyle = css('--s2'); g.lineWidth = 2; g.beginPath(); g.moveTo(left, Y(line)); g.lineTo(w, Y(line)); g.stroke(); g.setLineDash([]); }
  for (const m of marks) { g.beginPath(); g.arc(X(m.i), Y(m.v), 4.5, 0, 7); g.fillStyle = css('--s2'); g.fill(); g.strokeStyle = css('--bg'); g.lineWidth = 2; g.stroke(); }
  let i = count - 1;
  if (hover[id] >= left) { i = Math.round(((hover[id] - left) / (w - left - 6)) * (count - 1)); g.strokeStyle = css('--soft'); g.lineWidth = 1; g.beginPath(); g.moveTo(hover[id], 4); g.lineTo(hover[id], h - 4); g.stroke(); }
  const v = read(i);
  $(`${id}-read`).textContent = Number.isFinite(v) ? `${v.toFixed(1)} ${unit}` : 'no data';
}

function draw() {
  drawLauncher();
  for (const b of $('options').querySelectorAll('button')) b.classList.toggle('gaze', b.dataset.target === looking);
  $('squeeze').classList.toggle('on', engine.emg.active);
  $('emg-state').textContent = engine.emg.quality === 'ok' ? message : 'check the electrode';
  const a = engine.eda.assess();
  $('eda-state').textContent = a.index === null ? stateText[a.state] : `responses per minute ${a.ratePerMin.toFixed(0)}, baseline ${a.baselinePerMin.toFixed(0)}: ${stateText[a.state]}`;

  const { on } = engine.emg.c, top = Math.max(60, Math.ceil(engine.emg.c.effort / 20) * 60);
  const n = (EMG_SECONDS * 1000) / STEP;
  plot('emg', { min: -top, max: top, ticks: [-top, 0, top], unit: 'µV envelope', count: n, line: on, read: (i) => emgTrace[i - (n - emgTrace.length)]?.env,
    series: [{ values: emgTrace.map((p) => p.x), color: '--soft', width: 1, alpha: 0.6 }, { values: emgTrace.map((p) => p.env), color: '--s1', width: 2 }] });
  const ok = edaTrace.filter((p) => p.valid).map((p) => p.x), m = EDA_SECONDS * EDA_FS;
  const lo = Math.floor(Math.min(...(ok.length ? ok : [0])) - 0.3), hi = Math.ceil(Math.max(...(ok.length ? ok : [1])) + 0.3), start = edaTrace[0]?.t ?? 0;
  const marks = engine.eda.scrs.filter((s) => s.t >= start).map((s) => { const i = Math.round((s.t - start) * EDA_FS); return { i: i + m - edaTrace.length, v: edaTrace[i]?.x ?? lo }; });
  plot('eda', { min: Math.max(0, lo), max: hi, ticks: [Math.max(0, lo), hi], unit: 'µS', count: m, marks, read: (i) => { const p = edaTrace[i - (m - edaTrace.length)]; return p?.valid ? p.x : NaN; },
    series: [{ values: edaTrace.map((p) => (p.valid ? p.x : NaN)), color: '--s1', width: 2 }] });
}

// ---- input: gaze (pointer, focus or DeeprVoice) and muscle (hold) ----
const targetOf = (el) => el?.closest?.('[data-target]')?.dataset.target ?? null;
const manual = (fn) => (e) => { if (youDrive()) fn(e); };
document.addEventListener('pointermove', manual((e) => { if (e.target.id !== 'squeeze') looking = targetOf(e.target); }));
document.addEventListener('focusin', manual((e) => { const t = targetOf(e.target); if (t) looking = t; }));
listenToDeeprVoice(window, (x, y, errorPx) => {
  // Forgive the tracker's own error: take the nearest button within it.
  let best = null, reach = Math.min(80, errorPx);
  for (const b of $('options').querySelectorAll('button')) {
    const r = b.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (d <= reach) { reach = d; best = b.dataset.target; }
  }
  return best;
}, manual((id) => { looking = id; }));

const press = () => { if (!holding) { holding = true; holdStart = engine.t; } };
const release = () => { if (holding) { holding = false; squeezeUntil = Math.max(squeezeUntil, holdStart + 350); } };
$('squeeze').addEventListener('pointerdown', manual(press));
$('options').addEventListener('pointerdown', manual((e) => { if (targetOf(e.target)) { looking = targetOf(e.target); setTimeout(press, 0); } }));
for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, release);
document.addEventListener('keydown', manual((e) => { if (e.code === 'Space' && !['SELECT', 'INPUT'].includes(e.target.tagName) && !e.target.closest('nav, #lab')) { e.preventDefault(); press(); } }));
document.addEventListener('keyup', (e) => { if (e.code === 'Space') release(); });

$('scenarios').replaceChildren(...SCENARIOS.map((s) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: s.label });
  b.dataset.id = s.id; b.addEventListener('click', () => choose(s)); return b;
}));
$('arousal').addEventListener('input', () => { $('arousal-out').textContent = `${$('arousal').value} %`; });
$('arousal').addEventListener('change', skipAhead);
$('skin').addEventListener('change', build);
$('muscle').addEventListener('change', build);
$('spasm').addEventListener('click', () => { spasmUntil = engine.t + 200 + Math.random() * 600; });
$('bump').addEventListener('click', () => { emgSim.bump(500); edaSim.bump(3); });

choose(SCENARIOS[0]);
let last = performance.now();
const frame = (now) => { advance(Math.min(100, Math.round(now - last))); last = now; draw(); requestAnimationFrame(frame); };
requestAnimationFrame(frame);
