import { decide } from '../security/guard.js';
import { LivenessChallenge } from '../security/liveness.js';

// Simulated bank. No network, no real accounts. Money is integer halalas.
//
// home -> balance
// home -> payee -> amount -> review (1st confirmation) -> presence check
//      -> final (2nd confirmation, buttons swapped, short guard time) -> result

export const formatSar = (h) =>
  `SAR ${(h / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const REVIEW_MESSAGE = 'Your transfer was received and will be processed after a routine check.';

const PAYEES = [
  { id: 'family', label: 'Family' },
  { id: 'rent', label: 'Rent' },
  { id: 'electricity', label: 'Electricity' },
];
const AMOUNTS = [10000, 25000, 50000, 100000];

export class BankSession {
  constructor({ balance = 1248050, timeoutMs = 120000, guardMs = 1500, random = Math.random, policy } = {}) {
    Object.assign(this, { balance, timeoutMs, guardMs, random, policy });
    this.log = [];              // bank-side record, never shown to the customer
    this.go('home', 0);
  }

  go(screen, t) {
    this.screen = screen;
    this.since = t;
    if (screen === 'home') { this.order = {}; this.attempts = 0; this.challenge = null; }
    if (screen === 'presence') {
      this.attempts++;
      this.challenge = new LivenessChallenge({ random: this.random });
      this.challenge.begin(t + 1500);     // time to read the instructions
    }
  }

  get options() {
    const back = { id: 'cancel', label: 'Cancel' };
    const { order } = this;
    switch (this.screen) {
      case 'home': return [{ id: 'balance', label: 'Check balance' }, { id: 'transfer', label: 'Transfer money' }];
      case 'balance': return [{ id: 'home', label: 'Back' }];
      case 'payee': return [...PAYEES, back];
      case 'amount': return [...AMOUNTS.map((a) => ({ id: `sar-${a}`, label: formatSar(a) })), back];
      case 'review': return [{ id: 'confirm', label: 'Continue' }, back];
      // Swapped on purpose: repeating the previous action lands on Cancel.
      case 'final': return [back, { id: 'send', label: `Send ${formatSar(order.amount)}` }];
      case 'presence': return [];
      default: return [{ id: 'home', label: 'Done' }];
    }
  }

  get title() {
    const { order } = this;
    return {
      home: 'What would you like to do?',
      balance: `Balance: ${formatSar(this.balance)}`,
      payee: 'Who do you want to pay?',
      amount: `How much to ${order.payee?.label}?`,
      review: `Send ${formatSar(order.amount ?? 0)} to ${order.payee?.label}?`,
      presence: 'Follow the rhythm: squeeze when shown, rest otherwise',
      final: `Final confirmation: ${formatSar(order.amount ?? 0)} to ${order.payee?.label}`,
      complete: `Sent. New balance: ${formatSar(this.balance)}`,
      review_result: REVIEW_MESSAGE,
      stopped: 'Nothing was sent. You can try again when you are ready.',
    }[this.screen];
  }

  /**
   * Apply a gaze-bound squeeze. `kind` is 'click' or 'long'. Returns true if used.
   * On the final screen a LONG squeeze on "Send" is a covert call for help: the
   * customer sees the ordinary review message, the bank sees the flag.
   */
  select(id, t, { kind = 'click', eda = 'invalid', emgQuality = 'ok' } = {}) {
    if (!this.options.some((o) => o.id === id)) return false;
    if (kind === 'long' && !(this.screen === 'final' && id === 'send')) return false;
    if (id === 'cancel') { this.go('home', t); return true; }
    switch (this.screen) {
      case 'home': this.go(id === 'balance' ? 'balance' : 'payee', t); return true;
      case 'payee': this.order.payee = PAYEES.find((p) => p.id === id); this.go('amount', t); return true;
      case 'amount': this.order.amount = Number(id.slice(4)); this.go('review', t); return true;
      case 'review': this.go('presence', t); return true;
      case 'final': {
        if (t - this.since < this.guardMs) return false;
        const { amount, payee } = this.order;
        if (amount > this.balance) { this.go('stopped', t); return true; }
        const decision = decide({ amount, eda, emgQuality, covertSignal: kind === 'long', livenessPassed: this.challenge?.passed === true }, this.policy);
        this.log.push({ t, payee: payee.id, amount, eda, ...decision });
        if (decision.outcome === 'complete') this.balance -= amount;
        this.go(decision.outcome === 'complete' ? 'complete' : 'review_result', t);
        return true;
      }
      default: this.go('home', t); return true;
    }
  }

  onset(t) { if (this.screen === 'presence') this.challenge.onset(t); }

  tick(t) {
    if (this.screen === 'presence' && this.challenge.finished(t)) {
      if (this.challenge.passed) this.go('final', t);
      else this.go(this.attempts < 2 ? 'presence' : 'stopped', t);
    } else if (this.screen !== 'home' && t - this.since > this.timeoutMs) this.go('home', t);
  }
}
