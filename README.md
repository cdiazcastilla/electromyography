# EDA + EMG for accessible, safer banking

A research prototype for people with severe motor disability. **The eyes point, a small muscle contraction confirms, and skin conductance can only add caution.** Prepared for research discussion with SBAHC; it is not endorsed by or affiliated with SBAHC, and no bank is involved.

> **Research prototype. Not a medical device, not a diagnosis, not ready for real money.** All signals and accounts in the demo are simulated, no patient data is used, and all processing happens on the device.

![The demo: after a long squeeze the customer sees only a neutral review message, with live signals beside it](docs/figures/demo.png)

## Try it

Open [`dist/demo.html`](dist/demo.html) in a browser. It is one file and works offline. For development (Node 20 or later, no packages to install):

```bash
npm start
```

Choose a scenario, or drive it yourself: point at a button and hold Space.

| Scenario | What it shows |
| --- | --- |
| Ordinary transfer | Choose, first confirmation, presence check, second confirmation |
| High stress | The transfer is held for review; the customer sees only a neutral message |
| Quiet call for help | A 2-second squeeze at the last step alerts the bank without changing the screen |
| No skin response | The reading is "unavailable", never "calm", and small payments still work |
| Spasms, no intention | Random contractions meet the presence check |

## How it works

```
gaze (pointer or DeeprVoice) ──┐
                               ├─ squeeze bound to the button looked at BEFORE the onset ── bank steps
EMG ─ filter ─ energy ─ click ─┘                                                               │
EMG ─ random squeeze/rest rhythm ─ presence check ─────────────────────────────────────────────┤
EDA ─ quality ─ responses ─ compared with this person's own baseline ─ can only hold ──────────┴─ sent / review
```

| Layer | Role | Where |
| --- | --- | --- |
| EMG | Voluntary click, long squeeze, fatigue prompt | `src/emg/` |
| EDA | Unusual arousal, sensor validity | `src/eda/` |
| Security | Gaze binding, presence check, decision | `src/security/` |
| Bank | Simulated accounts and double confirmation | `src/bank/` |
| Simulators | Motor-unit pool, sudomotor responses | `src/sim/` |

The demo and the validation run the same code.

## Main findings so far (simulation)

- A deliberate squeeze became exactly one click in at least 99.9 % of cases with ordinary signals, even with 10 of 120 motor units left. It fell to 88 % at 3 % effort.
- EMG **cannot** distinguish a short spasm from a short voluntary squeeze. The random presence check cut accidental transfers about 28-fold in a harsh test, but not to zero.
- EDA flagged 90 % of the most aroused simulated people and 1 % at rest. **Stress is not coercion**, and calm is not proof of freedom.
- None of this has been tested on people with disability. See the full [validation report](docs/VALIDATION.md).

More: [scientific basis and limits](docs/SCIENCE.md) · [proposed next studies](docs/STUDY-PLAN.md)

## Connecting DeeprVoice

`listenToDeeprVoice` in `src/security/gaze.js` reads the gaze points that DeeprVoice already posts to its own page (`deeprControl: 'mirada'`, `tipo: 'punto'`). The demo's buttons carry `data-mirada-no`, so DeeprVoice points at them without dwell-clicking. This was tested with synthetic messages only, not with a live camera, and the page must be served from the same origin as DeeprVoice.

## Commands

```bash
npm test
```
```bash
npm run validate && npm run validate:real && npm run report
```
```bash
npm run build
```
