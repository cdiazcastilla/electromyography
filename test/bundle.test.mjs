import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bundle } from '../tools/build-demo.mjs';

test('dist/demo.html is current (run "npm run build")', () => {
  assert.equal(readFileSync(new URL('../dist/demo.html', import.meta.url), 'utf8'), bundle());
});

test('PRIVACY: the demo contains no network calls or external resources', () => {
  assert.doesNotMatch(bundle(), /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|https?:\/\/|localStorage/);
});
