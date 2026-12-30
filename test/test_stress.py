import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent / "tools"))
from scipy.signal import lfilter
from stress_eda import FS, TASK, Model, auc, decompose, pvalues, response, sign_flip


def test_decomposition_recovers_a_known_driver():
    rng = np.random.default_rng(1)
    n = 600 * FS
    r = np.zeros(n)
    at = rng.choice(np.arange(40, n - 80, 48), 25, replace=False)
    r[at] = rng.uniform(0.1, 0.5, 25)
    num, den, _ = response()
    tonic = 3 + np.sin(np.arange(n) / FS / 90)
    _, r_hat, gap, _ = decompose(tonic + lfilter(num, den, r) + rng.normal(0, 0.003, n))
    assert gap < 2e-3
    assert np.corrcoef(np.convolve(r, np.ones(9), "same"), np.convolve(r_hat, np.ones(9), "same"))[0, 1] > 0.95
    assert abs(r_hat.sum() / r.sum() - 1) < 0.15


def test_smooth_signal_with_noise_has_no_responses():
    rng = np.random.default_rng(2)
    n = 600 * FS
    y = 2 + np.cos(np.arange(n) / FS / 120) + rng.normal(0, 0.02, n)
    assert decompose(y)[1].sum() < 0.05


def simulate(rng, n, B=1.0, E=0.6, shift=1.0):
    people = []
    for k in range(n):
        u = rng.normal(0, B, 3)
        y = np.repeat([0, 1], 12)
        X = u * [1, 0.5, 0.0] + rng.normal(0, 1, (24, 3)) + shift * y[:, None]
        people.append({"name": str(k), "b": u + rng.normal(0, E, 3), "X": X, "y": y})
    return people


def test_fitted_personalization_beats_both_extremes_when_the_truth_is_between():
    rng = np.random.default_rng(3)
    train, test = simulate(rng, 200, B=2), simulate(rng, 200, B=2)
    a = {h: np.mean([Model(train, [0, 1], h).distance()]) for h in ("pooled", "subtract", "fitted")}
    assert a["fitted"] > a["pooled"] and a["fitted"] > a["subtract"]
    m = Model(train, [0, 1], "fitted")
    acc = np.mean([(m.logp(p).argmax(1) == p["y"]).mean() for p in test])
    for h in ("pooled", "subtract"):
        q = Model(train, [0, 1], h)
        assert acc > np.mean([(q.logp(p).argmax(1) == p["y"]).mean() for p in test])


def test_hierarchical_conformal_coverage_with_strongly_dependent_windows():
    rng = np.random.default_rng(4)
    hit = []
    for _ in range(1500):
        s = [rng.normal() * 2 + rng.normal(size=rng.integers(2, 20)) for _ in range(16)]
        hit.append(np.mean(pvalues(s[1:], s[0]) > 0.2))
    assert 0.78 < np.mean(hit) < 0.88


def test_small_statistics():
    assert auc(np.array([1, 2, 3, 4]), np.array([False, False, True, True])) == 1
    assert sign_flip([1, 1, 1]) == 0.25
    assert TASK == 1
