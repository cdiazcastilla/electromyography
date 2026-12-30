# EDA + EMG pattern analysis

Reading intention from muscle signals (EMG) and arousal from skin conductance (EDA), with mathematics that can be inspected and results that can be reproduced. The aim is assistive control for people with severe motor disability.

> **Research prototype. Not a medical device and not a diagnosis.** The demo uses simulated signals. The analysis uses public, published recordings, which are not redistributed here. All processing happens on the device.

![The demo: a taught squeeze rhythm is recognised, with live muscle and skin signals beside it](docs/figures/demo.png)

**Read the paper: [Session Drift and Calibrated Refusal in Riemannian Decoding of Surface EMG After Spinal Cord Injury](paper/paper.pdf)** (preprint, not peer reviewed).

## The questions

1. **Which movement did the person attempt?** Each attempt becomes a covariance matrix, treated as a point on a curved space where distance does not change when electrodes are re-gained or mixed.
2. **Does it still work in the next session?** Each session is re-centred by its own geometric mean, without labels.
3. **When should the system refuse?** Unsure patterns are not answered. Squeeze rhythms are spaced so that one error can never become another command.
4. **Is this skin response unusual for this person?** Each person is compared only with their own baseline. Where the skin gives no information, the answer is "unavailable", never "calm".

The mathematics is explained in [docs/MATHEMATICS.md](docs/MATHEMATICS.md).

## Findings

Eight people with spinal cord injury, public recordings. One person was used for development; the rules were fixed before the last four were opened.

| Trained on session 1, tested on session 2 | Amplitude | Geometry | Geometry + alignment | Chance |
| --- | ---: | ---: | ---: | ---: |
| Opening or closing the hand (6 people) | 83 % | 82 % | **97 %** | 50 % |
| Four movements (7 people) | 53 % | 44 % | 60 % | 25 % |

- **Opening against closing the hand carries over to a new session**: 58 of 60 attempts with alignment.
- **Four movements do not, for everyone.** Four people kept a usable pattern. The other three fell to chance level with every method, although all three were above chance when blocks from both sessions were available for training.
- **Geometry alone did not beat the simple baseline.** That was the main question, and the answer was no (better in 1 person, worse in 4, p = 0.19). The gain with alignment was a secondary question and is not statistically established (p = 0.31).
- **Uncorrected, the decoder does not know when it is wrong**: 98 % confidence at 54 % accuracy. A one-parameter correction, fitted without the new session, cut the calibration error from 0.44 to 0.07. At a 70 % confidence limit it then answered 29 % of attempts, 95 % of them correctly, and stayed silent in the three people for whom decoding failed. It also nearly silenced one person for whom it worked. This analysis is exploratory and needs confirmation.
- **A one-channel threshold is not enough** for these recordings. It works well in simulation and poorly here, because the muscle often stays active between attempts.
- In simulation, squeeze rhythms gave no wrong command in 1,600 attempts, but frequent spasms alone still triggered about six per hour.

Full tables: [validation report](docs/VALIDATION.md). Sources and limits: [scientific basis](docs/SCIENCE.md). Next: [proposed studies](docs/STUDY-PLAN.md).

## Try the demo

Open [`dist/demo.html`](dist/demo.html) in a browser. It is one file and works offline. Squeeze a rhythm with the Space key, teach your own, or watch what spasms, noise and lost motor units do.

## Code

| Part | Where |
| --- | --- |
| Contraction detector, fatigue, rhythms | `src/emg/` |
| Skin conductance: quality, deconvolution, personal baseline | `src/eda/` |
| Covariance geometry and movement patterns | `tools/geometry_sci.py`, `tools/patterns-sci.py` |
| Drift, sequential alignment, temperature scaling | `tools/explore_sci.py` |
| Paper source | `paper/` |
| Gaze binding, presence check | `src/security/` |
| Motor-unit and sudomotor simulators | `src/sim/` |

## Reproduce

The JavaScript needs Node 20 or later and no packages. The geometry needs Python with numpy, scipy and scikit-learn.

```bash
npm test && python -m pytest test
```
```bash
npm run validate && npm run validate:real
```

For the spinal cord injury analysis, download `S1.zip` to `S8.zip` from [Zenodo](https://doi.org/10.5281/zenodo.17611318), then:

```bash
PYTHON=python3 tools/run-sci.sh FOLDER_WITH_ZIPS WORK_FOLDER && npm run report
```

## Author

**Carlos Diaz**, electronic and telecommunications engineer and machine learning engineer, Barranquilla, Colombia · [GitHub](https://github.com/cdiazcastilla) · [LinkedIn](https://linkedin.com/in/cdiazcastilla)

Earlier work this project builds on:

- **[DeeprVoice](https://deeprvoice.com)**, an assistive-communication app for people who lost their voice. Its personal lip reader uses related ideas: a model per person, pose-invariant descriptors (Procrustes alignment), pattern matching (PCA, k-NN, Dynamic Time Warping) and refusal limits set by leave-one-out validation.
- **Sensor models at Henko AI**: posture, mood, heart rate and sleep, with feature engineering, cross-validation and error analysis.

## Data credit

Ceradini M. et al., *Easy-to-use EMG system to decode hand movements in people with spinal cord injury*, 2026. [Article](https://doi.org/10.1088/1741-2552/ae90ec), [data](https://doi.org/10.5281/zenodo.17611318), CC BY 4.0. The authors are not involved in this project.
