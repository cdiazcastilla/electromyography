import test from 'node:test';
import assert from 'node:assert/strict';
import { GazeBinder, listenToDeeprVoice } from '../src/security/gaze.js';
import { LivenessChallenge } from '../src/security/liveness.js';
import { decide } from '../src/security/guard.js';
import { BankSession, REVIEW_MESSAGE } from '../src/bank/session.js';

const rng = () => 0.5;
/** Drive a session to the final screen, answering the presence check correctly. */
function toFinal(amount = 'sar-10000') {
  const s = new BankSession({ random: rng });
  let t = 1000;
  for (const id of ['transfer', 'family', amount, 'confirm']) assert.ok(s.select(id, (t += 1000)));
  const c = s.challenge;
  c.sequence.forEach((squeeze, i) => squeeze && s.onset(c.start + i * c.slotMs + 700));
  t = c.start + c.sequence.length * c.slotMs + c.graceMs;
  s.tick(t);
  assert.equal(s.screen, 'final');
  return { s, t };
}

test('gaze must settle on the target before the squeeze', () => {
  const g = new GazeBinder();
  g.look('a', 0); g.look('a', 200); g.look('b', 400); g.look('b', 600);
  assert.equal(g.targetAt(500), null);                     // b only for 100 ms
  g.look('b', 800);
  assert.equal(g.targetAt(750), 'b');
  assert.equal(g.targetAt(3000), null);                    // stale gaze
});

test('looking away after the onset does not move the click', () => {
  const g = new GazeBinder();
  g.look('a', 0); g.look('a', 300); g.look('a', 600); g.look('b', 700); g.look('b', 1200);
  assert.equal(g.targetAt(600), 'a');
});

test('DeeprVoice adapter converts screen to page pixels and ignores foreign messages', () => {
  let handler;
  const win = { location: { origin: 'https://x' }, innerWidth: 1000, outerWidth: 1000, innerHeight: 700, outerHeight: 800, screenX: 50, screenY: 20, addEventListener: (_, h) => { handler = h; }, removeEventListener() {} };
  const seen = [];
  listenToDeeprVoice(win, (x, y) => `${x},${y}`, (id) => seen.push(id));
  const data = { deeprControl: 'mirada', tipo: 'punto', x: 150, y: 220 };
  handler({ source: win, origin: 'https://x', data });
  handler({ source: win, origin: 'https://evil', data });
  handler({ source: {}, origin: 'https://x', data });
  handler({ source: win, origin: 'https://x', data: { ...data, x: '150' } });
  assert.deepEqual(seen, ['100,100']);
});

test('presence check needs squeezes in the right slots and nowhere else', () => {
  const make = () => { const c = new LivenessChallenge({ random: rng }); c.begin(0); return c; };
  const good = make(); good.sequence.forEach((s, i) => s && good.onset(i * 2000 + 600));
  assert.ok(good.passed);
  assert.ok(!make().passed);
  const spam = make(); for (let t = 300; t < 10000; t += 500) spam.onset(t);
  assert.ok(!spam.passed);
});

test('a transfer needs two confirmations and the presence check', () => {
  const { s, t } = toFinal();
  assert.equal(s.balance, 1248050);
  assert.equal(s.select('send', t + 500, { eda: 'typical' }), false); // guard time
  assert.ok(s.select('send', t + 2000, { eda: 'typical' }));
  assert.equal(s.screen, 'complete');
  assert.equal(s.balance, 1248050 - 10000);
});

test('failing the presence check twice sends nothing', () => {
  const s = new BankSession({ random: rng });
  let t = 0;
  for (const id of ['transfer', 'rent', 'sar-10000', 'confirm']) s.select(id, (t += 500));
  for (let i = 0; i < 2; i++) { t = s.challenge.start + 20000; s.tick(t); }
  assert.equal(s.screen, 'stopped');
  assert.equal(s.balance, 1248050);
});

test('PRIVACY: every review reason produces the same screen for the customer', () => {
  const cases = [{ eda: 'elevated' }, { eda: 'typical', kind: 'long' }, { eda: 'typical', emgQuality: 'saturated' }];
  const screens = cases.map((c) => { const { s, t } = toFinal(); s.select('send', t + 2000, c); return JSON.stringify([s.screen, s.title, s.options, s.balance]); });
  assert.equal(new Set(screens).size, 1);
  assert.ok(screens[0].includes(REVIEW_MESSAGE));
  assert.doesNotMatch(REVIEW_MESSAGE, /stress|coerc|duress|help|alert/i);
});

test('SAFETY: EDA can never turn a review into an approval', () => {
  const base = { amount: 10000, livenessPassed: true, covertSignal: false, emgQuality: 'ok' };
  for (const bad of [{ livenessPassed: false }, { covertSignal: true }, { emgQuality: 'lead-off' }])
    for (const eda of ['typical', 'elevated', 'invalid', 'unavailable'])
      assert.equal(decide({ ...base, ...bad, eda }).outcome, 'review');
});

test('EQUITY: people without EDA can still pay; only large amounts need a second person', () => {
  const base = { livenessPassed: true, covertSignal: false, emgQuality: 'ok', eda: 'unavailable' };
  assert.equal(decide({ ...base, amount: 50000 }).outcome, 'complete');
  assert.equal(decide({ ...base, amount: 100000 }).outcome, 'review');
});

test('an idle session returns home and forgets the order', () => {
  const s = new BankSession({ random: rng });
  s.select('transfer', 1000); s.select('rent', 2000);
  s.tick(200000);
  assert.equal(s.screen, 'home');
  assert.deepEqual(s.order, {});
});
