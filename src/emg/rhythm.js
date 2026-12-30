// Personal commands made of short (S) and long (L) squeezes, ended by a pause.
//
// Any two commands must be at least two edits apart (a missed, an extra or a
// misread squeeze is one edit). A single error therefore matches NOTHING; it can
// never open the wrong thing. Unknown rhythms are ignored.
//
// A rhythm opens a screen. It is not a password: there are few of them, they can
// be watched, and spasms can produce one, so it must not guard anything important.

export const RHYTHM = { pauseMs: 2000, minLength: 3, maxLength: 6, minDistance: 2, takes: 3 };

export function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

export class RhythmBook {
  constructor(entries = {}) {
    this.codes = new Map();
    for (const [command, code] of Object.entries(entries)) {
      const problem = this.problem(command, code);
      if (problem) throw new Error(`${command}: ${problem.reason}`);
      this.codes.set(command, code);
    }
  }
  /** Why `code` cannot be used for `command`, or null if it can. */
  problem(command, code) {
    if (!/^[SL]*$/.test(code) || code.length < RHYTHM.minLength || code.length > RHYTHM.maxLength) return { reason: 'length' };
    for (const [other, c] of this.codes) if (other !== command && editDistance(code, c) < RHYTHM.minDistance) return { reason: 'too-similar', other };
    return null;
  }
  /** Learn from several repetitions; all must agree. Returns null when saved. */
  teach(command, takes) {
    if (takes.length < RHYTHM.takes || takes.some((c) => c !== takes[0])) return { reason: 'not-the-same' };
    const problem = this.problem(command, takes[0]);
    if (!problem) this.codes.set(command, takes[0]);
    return problem;
  }
  find(code) {
    for (const [command, c] of this.codes) if (c === code) return command;
    return null;
  }
}

/** Turns detector events into finished rhythms. */
export class RhythmReader {
  constructor() { this.clear(); }
  clear() { this.code = ''; this.unclear = false; this.lastEnd = null; }
  push(event) {
    if (!event || event.type === 'onset') return;
    // One squeeze of doubtful length spoils the whole rhythm: never guess.
    if (event.type === 'rejected') this.unclear = true;
    else this.code += event.type === 'long' ? 'L' : 'S';
    this.lastEnd = event.onset + event.duration;
  }
  /** Returns { code } once the pause has passed (code is null if unclear). */
  tick(t, active) {
    if (this.lastEnd === null || active || t - this.lastEnd < RHYTHM.pauseMs) return null;
    const result = { code: this.unclear ? null : this.code };
    this.clear();
    return result;
  }
}
