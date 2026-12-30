// Fuses the evidence into one decision about a transfer. Two rules shape it:
//
//  1. EDA can only add friction, never remove it and never authorise.
//  2. Missing EDA is not calm EDA, and it must not lock a person out either:
//     absent electrodermal responses are expected in part of the intended users
//     (complete spinal cord injury above T6, some people with ALS).
//
// Stress is not coercion. EDA rises with pain, heat, effort or excitement, so
// an elevated reading starts a neutral review; it is never an accusation.

export const POLICY = {
  capWithoutEda: 50000, // halalas: above this, missing EDA needs a second person
};

/** @returns {{ outcome: 'complete' | 'review', reasons: string[] }} */
export function decide({ amount, eda, livenessPassed, covertSignal, emgQuality }, policy = POLICY) {
  const reasons = [];
  if (!livenessPassed) reasons.push('presence-not-confirmed');
  if (covertSignal) reasons.push('covert-help-signal');
  if (emgQuality !== 'ok') reasons.push('emg-quality');
  if (eda === 'elevated') reasons.push('arousal-above-personal-baseline');
  else if (eda !== 'typical' && amount > policy.capWithoutEda) reasons.push('eda-missing-large-amount');
  return { outcome: reasons.length ? 'review' : 'complete', reasons };
}
