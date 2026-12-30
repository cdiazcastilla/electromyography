"""Mental stress from wrist electrodermal activity (EDA) in people the model has never seen.

Data: Hongn et al., Wearable Device Dataset from Induced Stress and Structured Exercise
Sessions, doi:10.5281/zenodo.13993658, CC BY 4.0. The recordings are not redistributed.

Usage: python -I tools/stress_eda.py DATASET_FOLDER develop   (first cohort only, S01-S18)
       python -I tools/stress_eda.py DATASET_FOLDER test      (second cohort, f01-f18, once)

1 Decomposition. Conductance = smooth tonic spline + sparse non-negative driver * response.
  One convex problem, solved to a certified duality gap.
2 Personalization. A window x of class s in a person with baseline b is modelled as
  x = m_s + A (b - m_0) + noise. A = 0 ignores the person, A = I subtracts the baseline,
  and the least-squares A minimises the residual covariance, hence the Gaussian error.
3 Refusal. Hierarchical conformal p-values: people, not windows, are exchangeable.
"""
import csv
import json
import sys
from datetime import datetime
from itertools import product
from pathlib import Path

import numpy as np
from scipy.interpolate import BSpline
from scipy.linalg import cho_solve_banded, cholesky_banded
from scipy.signal import lfilter
from scipy.stats import rankdata, spearmanr

FS, RISE, DECAY, KNOT, FLOOR = 4, 0.75, 2.0, 20.0, 0.01  # Hz, s, s, s, microsiemens
WIN, EPS = 30, 0.05
CALM, TASK, EXERCISE = 0, 1, 2
# f13: bad fit of the wristband, also excluded by the authors of the data. f07 is kept: only its optical and temperature
# sensors were covered. Recordings split in two files (names ending in _a, _b) or ended early (ending in _) are not used.
EXCLUDED = {"f13"}
# (start tag, end tag, class, self-report column); tag 0 is the start of the recording.
PHASES = {
    "S": [(1, 2, None, "Baseline"), (3, 4, TASK, "Stroop"), (4, 5, CALM, "First Rest"), (5, 6, TASK, "TMCT"), (6, 7, CALM, "Second Rest"),
          (7, 8, TASK, "Real Opinion"), (9, 10, TASK, "Opposite Opinion"), (11, 12, TASK, "Subtract")],
    "f": [(0, 1, None, "Baseline"), (2, 3, TASK, "TMCT"), (3, 4, CALM, "First Rest"), (4, 5, TASK, "Real Opinion"), (6, 7, TASK, "Opposite Opinion"),
          (7, 8, CALM, "Second Rest"), (8, 9, TASK, "Subtract")],
}
RIDE = {"S": (1, 11), "f": (1, 6)}  # first and last tag of the loaded part of the aerobic session


# 1 Decomposition ------------------------------------------------------------

def response():
    a, b = np.exp(-1 / (FS * DECAY)), np.exp(-1 / (FS * RISE))
    n = np.arange(int(20 * DECAY * FS))
    h = a**n - b**n
    return np.array([0, a - b]) / h.max(), np.array([1, -(a + b), a * b]), h / h.max()


class Spline:
    """Least-squares projection on cubic splines with a knot every KNOT seconds."""

    def __init__(self, n):
        x = np.arange(n) / FS
        inner = np.linspace(0, x[-1], max(2, round(x[-1] / KNOT) + 1))
        self.B = BSpline.design_matrix(x, np.r_[[inner[0]] * 3, inner, [inner[-1]] * 3], 3).tocsr()
        G = (self.B.T @ self.B).tocsc()
        band = np.zeros((4, G.shape[0]))
        for k in range(4):
            band[k, : G.shape[0] - k] = G.diagonal(-k)
        band[0] += 1e-9
        self.c = cholesky_banded(band, lower=True)

    def fit(self, y):
        return self.B @ cho_solve_banded((self.c, True), self.B.T @ y)


def noise(y):
    """Robust noise level from second differences (white noise: variance 6 sigma^2)."""
    d = np.diff(y, 2)
    return 1.4826 * np.median(np.abs(d - np.median(d))) / np.sqrt(6)


def decompose(y, tol=1e-3, steps=6000):
    """min over r >= 0 and splines t of 0.5 |y - h*r - t|^2 + lam sum(r). Returns t, r and the relative duality gap."""
    num, den, h = response()
    S = Spline(len(y))
    out = lambda v: v - S.fit(v)
    K = lambda r: lfilter(num, den, r)
    KT = lambda v: lfilter(num, den, v[::-1])[::-1]
    lam = max(FLOOR * (h @ h), noise(y) * np.sqrt(h @ h) * np.sqrt(2 * np.log(len(y))))
    target = out(y)
    L = h.sum() ** 2
    r = z = np.zeros(len(y))
    t = 1.0
    for k in range(steps):
        g = KT(out(K(z)) - target)
        new = np.maximum(z - (g + lam) / L, 0)
        if (z - new) @ (new - r) > 0:  # adaptive restart
            t, z = 1.0, r
            continue
        t2 = (1 + np.sqrt(1 + 4 * t * t)) / 2
        z, r, t = new + (t - 1) / t2 * (new - r), new, t2
        if k % 50 == 49:
            e = target - out(K(r))
            primal = 0.5 * e @ e + lam * r.sum()
            th = e * min(1, lam / max(KT(e).max(), 1e-12))
            gap = primal - (0.5 * target @ target - 0.5 * (target - th) @ (target - th))
            if gap <= tol * primal:
                break
    e = target - out(K(r))
    primal = 0.5 * e @ e + lam * r.sum()
    th = e * min(1, lam / max(KT(e).max(), 1e-12))
    gap = primal - (0.5 * target @ target - 0.5 * (target - th) @ (target - th))
    return S.fit(y - K(r)), r, float(gap / max(primal, 1e-12)), float(lam)


# Reading --------------------------------------------------------------------

def stamp(s):
    return datetime.fromisoformat(s.strip()).timestamp()


def read(folder):
    raw = (folder / "EDA.csv").read_text().split()
    lines = (folder / "EDA.csv").read_text().splitlines()
    start = stamp(lines[0])
    assert float(lines[1]) == FS, raw[:4]
    y = np.array([float(v) for v in lines[2:]])
    tags = [0.0] + [stamp(s) - start for s in (folder / "tags.csv").read_text().splitlines() if s.strip()]
    acc = (folder / "ACC.csv").read_text().splitlines()
    fa = float(acc[1].split(",")[0])
    a = np.array([[float(v) for v in row.split(",")] for row in acc[2:]]) / 64
    m = np.linalg.norm(a, axis=1)
    return y, tags, m, fa


def features(y):
    tonic, r, gap, _ = decompose(y)
    level = np.log(np.maximum(tonic, 0) + EPS)
    burst = (r > 0) & (np.r_[0, r[:-1]] <= 0)

    def at(t0, t1):
        i, j = int(t0 * FS), int(t1 * FS)
        s = level[i:j]
        x = (np.arange(len(s)) - (len(s) - 1) / 2) / FS
        sec = (j - i) / FS
        return [s.mean(), 60 * (x @ s) / (x @ x), np.log(r[i:j].sum() / sec + EPS), np.sqrt(burst[i:j].sum() * 30 / sec)]

    return at, len(y) / FS, gap


def cut(t0, t1):
    if t1 - t0 < WIN:
        return [(t0, t1)] if t1 - t0 >= 20 else []
    return [(t0 + k * WIN, t0 + (k + 1) * WIN) for k in range(int((t1 - t0) // WIN))]


def person(root, name):
    """Baseline vector, windows, classes, movement and self-report column of each window."""
    y, tags, m, fa = read(root / "STRESS" / name)
    at, end, gap = features(y)
    base, X, c, move, phase = [], [], [], [], []
    for a, b, label, col in PHASES[name[0]]:
        if b >= len(tags):
            continue
        t0, t1 = tags[a], min(tags[b], end)
        if label is None:
            base = [at(*w) for w in cut(t0 + min(30, (t1 - t0) / 3), t1)]
            continue
        if label == CALM:  # second half of each rest, as in the paper of the data
            t0 = (t0 + t1) / 2
        for w in cut(t0, t1):
            X.append(at(*w))
            c.append(label)
            phase.append(col)
            move.append(np.log(m[int(w[0] * fa):int(w[1] * fa)].std() + 1e-3))
    ride = root / "AEROBIC" / name
    n = 0
    if (ride / "EDA.csv").exists():
        y2, tags2, _, _ = read(ride)
        a, b = RIDE[name[0]]
        if len(tags2) > b:
            at2, end2, gap2 = features(y2)
            gap = max(gap, gap2)
            for w in cut(tags2[a], min(tags2[b], end2)):
                X.append(at2(*w))
                c.append(EXERCISE)
                phase.append("Ride")
                move.append(np.nan)
                n += 1
    return {"name": name, "b": np.mean(base, 0), "X": np.array(X), "y": np.array(c), "move": np.array(move), "phase": phase, "gap": gap,
            "scl": float(np.median(y)), "ride": n}


# 2 Personalization ----------------------------------------------------------

class Model:
    def __init__(self, people, classes, how, kappa=0.0):
        """how: 'pooled' (A=0), 'subtract' (A=I) or 'fitted' (ridge towards I)."""
        self.classes = classes
        d = people[0]["X"].shape[1]
        self.m0 = np.mean([p["b"] for p in people], 0)
        means = {s: [(p["X"][p["y"] == s].mean(0), p["b"]) for p in people if (p["y"] == s).any()] for s in classes}
        self.A = np.zeros((d, d)) if how == "pooled" else np.eye(d)
        if how == "fitted":
            Sbb, Sxb, n = np.zeros((d, d)), np.zeros((d, d)), 0
            for v in means.values():
                x, b = np.array([q[0] for q in v]), np.array([q[1] for q in v])
                x, b = x - x.mean(0), b - b.mean(0)
                Sbb += b.T @ b
                Sxb += x.T @ b
                n += len(v)
            D = kappa * np.diag(np.diag(Sbb))
            self.A = np.linalg.solve((Sbb + D).T, (Sxb + D).T).T
        self.mu = np.array([np.mean([x - self.A @ (b - self.m0) for x, b in means[s]], 0) for s in classes])
        S, w = np.zeros((d, d)), 0
        for p in people:
            for k, s in enumerate(classes):
                e = p["X"][p["y"] == s] - self.A @ (p["b"] - self.m0) - self.mu[k]
                if len(e):
                    S += e.T @ e / len(e)  # every person and class has equal weight
                    w += 1
        S /= w
        self.S = 0.95 * S + 0.05 * np.diag(np.diag(S))
        self.W = np.linalg.solve(self.S, self.mu.T).T
        self.c = -0.5 * np.sum(self.W * self.mu, 1)

    def logp(self, p, X=None):
        g = ((p["X"] if X is None else X) - self.A @ (p["b"] - self.m0)) @ self.W.T + self.c
        g -= g.max(1, keepdims=True)
        return g - np.log(np.exp(g).sum(1, keepdims=True))

    def distance(self):
        d = self.mu[1] - self.mu[0]
        return float(np.sqrt(d @ np.linalg.solve(self.S, d)))


def auc(score, positive):
    r, n1 = rankdata(score), positive.sum()
    n0 = len(positive) - n1
    return float((r[positive].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


def pair_auc(L, y, a, b):
    keep = (y == a) | (y == b)
    return auc((L[:, b] - L[:, a])[keep], y[keep] == b)


# 3 Hierarchical conformal prediction ----------------------------------------

def pvalues(cal, new):
    """cal: list with one array of non-conformity scores per person. Weight 1/(n+1) per person."""
    out = np.ones(len(new)) / (len(cal) + 1)
    for s in cal:
        out += np.mean(np.asarray(s)[None] >= np.asarray(new)[:, None], 1) / (len(cal) + 1)
    return out


def refuse(scores, truth, cal, alpha):
    """Prediction sets. scores[name]: -log posterior, windows x classes. cal(name): names used for calibration."""
    sets = {}
    for name in scores[0]:
        L = scores[0][name]
        P = np.array([pvalues([scores[1][q][truth[q] == k, k] for q in cal(name)], L[:, k]) for k in range(L.shape[1])]).T
        sets[name] = P > alpha
    return sets


def summary(sets, people, classes):
    """Person-averaged coverage per class, share with one answer, and correctness of those answers."""
    cov = {s: [] for s in classes}
    one, right, n = [], 0, 0
    for p in people:
        keep = np.isin(p["y"], classes)
        A, y = sets[p["name"]], p["y"][keep]
        k = np.searchsorted(classes, y)
        hit = A[np.arange(len(y)), k]
        for s in classes:
            cov[s].append(hit[y == s].mean())
        single = A.sum(1) == 1
        one.append(single.mean())
        right += int((single & hit).sum())
        n += int(single.sum())
    return {"coverage": [float(np.mean(cov[s])) for s in classes], "answered": float(np.mean(one)), "answers": n, "right": right,
            "perPerson": [float(v) for v in one]}


def sign_flip(d):
    d = np.asarray(d, float)
    if len(d) <= 16:
        s = np.array(list(product([1, -1], repeat=len(d))))
        return float(np.mean(np.abs(s @ d) >= abs(d.sum()) - 1e-12))
    s = np.random.default_rng(0).choice([1, -1], (200000, len(d)))
    return float((1 + np.sum(np.abs(s @ d) >= abs(d.sum()) - 1e-12)) / 200001)


# Study ----------------------------------------------------------------------

HOW = ("pooled", "subtract", "fitted")
KAPPA = 0.3  # chosen on the first cohort, see develop()
PAIR = [CALM, TASK]


def only(p, classes):
    k = np.isin(p["y"], classes)
    return {**p, "X": p["X"][k], "y": p["y"][k], "move": p["move"][k], "phase": [c for c, q in zip(p["phase"], k, strict=True) if q]}


def motion(people, train):
    """Movement alone with baseline-free scoring: is it only the arm?"""
    sign = np.sign(np.mean([p["move"][p["y"] == TASK].mean() - p["move"][p["y"] == CALM].mean() for p in train]))
    return [auc(sign * p["move"], p["y"] == TASK) for p in people]


def lopo(people, classes, how, kappa=KAPPA):
    return {p["name"]: Model([q for q in people if q is not p], classes, how, kappa).logp(p) for p in people}


def load_all(root, prefix):
    names = sorted(d.name for d in (root / "STRESS").iterdir() if d.name[0] == prefix and "_" not in d.name and d.name not in EXCLUDED)
    people = [person(root, n) for n in names]
    good = [p for p in people if len(p["b"]) and np.isfinite(p["b"]).all() and {CALM, TASK} <= set(p["y"])]
    print(len(good), "people;", "dropped:", sorted(set(names) - {p["name"] for p in good}), "worst gap", max(p["gap"] for p in good))
    return good


def reports(root, people):
    out = {}
    for f in ("Stress_Level_v1.csv", "Stress_Level_v2.csv"):
        for row in csv.DictReader((root / f).read_text().splitlines()):
            out[row[""]] = {k: float(v) for k, v in row.items() if k}
    return {p["name"]: out[p["name"]] for p in people}


def develop(root):
    people = load_all(root, "S")
    two = [only(p, PAIR) for p in people]
    res = {}
    print("chosen kappa", KAPPA)
    for how, kappas in (("pooled", [0]), ("subtract", [0]), ("fitted", [0, 0.1, 0.3, 1, 3, 10])):
        for k in kappas:
            L = lopo(two, PAIR, how, k)
            a = [auc(L[p["name"]][:, 1] - L[p["name"]][:, 0], p["y"] == TASK) for p in two]
            m = Model(two, PAIR, how, k)
            res[f"{how} {k}"] = {"auc": a, "mean": float(np.mean(a)), "distance": m.distance()}
            print(f"{how:9s} kappa {k:<4} mean AUC {np.mean(a):.3f}  distance {m.distance():.2f}  A diag {np.round(np.diag(m.A), 2)}")
    print("movement", np.round(np.mean(motion(two, two)), 3))
    ride = [p for p in people if p["ride"]]
    for how in HOW:
        L = lopo(ride, [0, 1, 2], how)
        print(how, "task vs exercise", np.round(np.mean([pair_auc(L[p["name"]], p["y"], 1, 2) for p in ride]), 3), "calm vs exercise",
              np.round(np.mean([pair_auc(L[p["name"]], p["y"], 0, 2) for p in ride]), 3), len(ride))
    for p in people:
        print(p["name"], "scl", round(p["scl"], 3), "windows", np.bincount(p["y"]), "base", np.round(p["b"], 2))
    return res


def test(root):
    """Every quantity is fixed before this function is run on the second cohort."""
    train, new = load_all(root, "S"), load_all(root, "f")
    t2, n2 = [only(p, PAIR) for p in train], [only(p, PAIR) for p in new]
    truth = {p["name"]: p["y"] for p in t2 + n2}
    out = {"train": [p["name"] for p in train], "test": [p["name"] for p in new], "windows": {p["name"]: np.bincount(p["y"], minlength=3).tolist() for p in train + new},
           "scl": {p["name"]: p["scl"] for p in train + new}, "gap": max(p["gap"] for p in train + new)}
    models = {h: Model(t2, PAIR, h, KAPPA) for h in HOW}
    L = {h: {p["name"]: m.logp(p) for p in n2} for h, m in models.items()}
    Ltrain = {h: lopo(t2, PAIR, h) for h in HOW}
    for h in HOW:
        a = [auc(L[h][p["name"]][:, 1] - L[h][p["name"]][:, 0], p["y"] == TASK) for p in n2]
        dev = [auc(Ltrain[h][p["name"]][:, 1] - Ltrain[h][p["name"]][:, 0], p["y"] == TASK) for p in t2]
        bal = [np.mean([(L[h][p["name"]].argmax(1) == p["y"])[p["y"] == s].mean() for s in PAIR]) for p in n2]
        conf = np.concatenate([np.exp(L[h][p["name"]]).max(1) for p in n2]).mean()
        out[h] = {"auc": a, "devAuc": dev, "balanced": [float(b) for b in bal], "confidence": float(conf), "vsChance": sign_flip(np.array(a) - 0.5),
                  "distance": models[h].distance(), "A": models[h].A.tolist()}
    out["fittedVsSubtract"] = {"p": sign_flip(np.array(out["fitted"]["auc"]) - out["subtract"]["auc"]),
                      "better": int(np.sum(np.array(out["fitted"]["auc"]) > out["subtract"]["auc"])), "worse": int(np.sum(np.array(out["fitted"]["auc"]) < out["subtract"]["auc"]))}
    out["movement"] = motion(n2, t2)
    neg = lambda d: {k: -v for k, v in d.items()}
    names = [p["name"] for p in n2]
    for alpha in (0.1, 0.2, 0.3):
        local = refuse((neg(L["fitted"]), neg(L["fitted"])), truth, lambda q: [r for r in names if r != q], alpha)
        moved = refuse((neg(L["fitted"]), neg(Ltrain["fitted"])), truth, lambda q: list(Ltrain["fitted"]), alpha)
        out[f"conformal{alpha}"] = {"local": summary(local, n2, PAIR), "transported": summary(moved, n2, PAIR)}
    out["transport"] = {"b": {p["name"]: p["b"].tolist() for p in train + new}}
    ride_train, ride_new = [p for p in train if p["ride"]], [p for p in new if p["ride"]]
    out["exercise"] = {"people": len(ride_new), "trainPeople": len(ride_train)}
    for h in HOW:
        m = Model(ride_train, [0, 1, 2], h, KAPPA)
        G = {p["name"]: m.logp(p) for p in ride_new}
        C = np.zeros((3, 3))
        for p in ride_new:
            for s in range(3):
                C[s] += np.bincount(G[p["name"]][p["y"] == s].argmax(1), minlength=3) / (p["y"] == s).sum()
        out["exercise"][h] = {"confusion": (C / len(ride_new)).tolist(), "taskExercise": [pair_auc(G[p["name"]], p["y"], 1, 2) for p in ride_new],
                              "calmExercise": [pair_auc(G[p["name"]], p["y"], 0, 2) for p in ride_new],
                              # the two-class stress model applied to cycling: how often does it call exercise "stress"?
                              "alarm": [float((models[h].logp(p, p["X"][p["y"] == 2]).argmax(1) == 1).mean()) for p in ride_new]}
    rep, rho = reports(root, n2), []
    for p in n2:
        sc = L["fitted"][p["name"]]
        cols = sorted(set(p["phase"]))
        v = [np.mean((sc[:, 1] - sc[:, 0])[[c == q for q in p["phase"]]]) for c in cols]
        q = [rep[p["name"]][c] for c in cols]
        rho.append(float(spearmanr(v, q)[0]) if len(set(q)) > 1 else None)
    out["selfReport"] = rho
    print(json.dumps({k: v for k, v in out.items() if k not in ("transport", "windows", "scl")}, indent=1))
    return out


if __name__ == "__main__":
    root = Path(sys.argv[1])
    if sys.argv[2] == "develop":
        r = develop(root)
        Path("results/stress-develop.json").write_text(json.dumps(r, indent=1) + "\n")
    elif sys.argv[2] == "test":
        Path("results/stress-eda.json").write_text(json.dumps(test(root), indent=1) + "\n")
