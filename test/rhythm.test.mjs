import test from 'node:test';
import assert from 'node:assert/strict';
import { RhythmBook, RhythmReader, editDistance } from '../src/emg/rhythm.js';

const book = () => new RhythmBook({ lights: 'SSL', messages: 'LSS', home: 'LLL' });

test('edit distance', () => {
  assert.equal(editDistance('SSL', 'SSL'), 0);
  assert.equal(editDistance('SSL', 'SL'), 1);
  assert.equal(editDistance('SSL', 'LSS'), 2);
  assert.equal(editDistance('', 'SSS'), 3);
});

test('SAFETY: no single error turns one command into another', () => {
  const b = book();
  for (const [command, code] of b.codes) {
    const errors = new Set();
    for (let i = 0; i <= code.length; i++) for (const c of 'SL') {
      errors.add(code.slice(0, i) + c + code.slice(i));                       // extra
      if (i < code.length) { errors.add(code.slice(0, i) + code.slice(i + 1)); errors.add(code.slice(0, i) + c + code.slice(i + 1)); }
    }
    errors.delete(code);
    for (const e of errors) assert.equal(b.find(e), null, `${command}: ${e}`);
  }
});

test('teaching needs identical takes and a clearly different rhythm', () => {
  const b = book();
  assert.equal(b.teach('music', ['SLS', 'SLS', 'SSS']).reason, 'not-the-same');
  assert.equal(b.teach('music', ['SSS', 'SSS', 'SSS']).reason, 'too-similar');
  assert.equal(b.teach('music', ['SL', 'SL', 'SL']).reason, 'length');
  assert.equal(b.find('SLS'), null);
  assert.equal(b.teach('music', ['SLS', 'SLS', 'SLS']), null);
  assert.equal(b.find('SLS'), 'music');
  assert.equal(b.teach('lights', ['SSL', 'SSL', 'SSL']), null); // re-teaching itself is fine
});

test('a rhythm ends with a pause, never in the middle of a squeeze', () => {
  const r = new RhythmReader();
  r.push({ type: 'click', onset: 0, duration: 400 });
  r.push({ type: 'long', onset: 1000, duration: 1900 });
  assert.equal(r.tick(4000, false), null);
  assert.equal(r.tick(6000, true), null);
  assert.deepEqual(r.tick(6000, false), { code: 'SL' });
  assert.equal(r.tick(9000, false), null);
});

test('one doubtful squeeze spoils the rhythm', () => {
  const r = new RhythmReader();
  r.push({ type: 'click', onset: 0, duration: 400 });
  r.push({ type: 'rejected', reason: 'ambiguous', onset: 1000, duration: 1150 });
  assert.deepEqual(r.tick(9000, false), { code: null });
});
