import test from 'node:test';
import assert from 'node:assert/strict';
import { GazeBinder, listenToDeeprVoice } from '../src/security/gaze.js';
import { LivenessChallenge } from '../src/security/liveness.js';

const rng = () => 0.5;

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
