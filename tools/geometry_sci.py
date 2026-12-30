"""Muscle coordination as geometry: covariance matrices on the SPD manifold.

Usage: python -I tools/geometry_sci.py EXPORTED_FOLDER [S1 ...]

An attempt is described by C, the spatial covariance of the EMG channels. The
matrices live on the manifold of symmetric positive-definite (SPD) matrices with
the affine-invariant distance d(A, B) = || log(A^-1/2 B A^-1/2) ||_F, which any
invertible linear mixing W of the channels (C -> W C W') leaves unchanged.

Decoders, all with shrinkage LDA on top:
  amplitude   log RMS per channel, mean removed (the simple baseline)
  tangent     upper triangle of log(M^-1/2 C M^-1/2), M = Frechet mean of training
  aligned     the same, after moving every block's own Frechet mean to the identity.
              This uses the test block's UNLABELLED attempts, all of them, so it is
              an offline result and not yet a live one.
Questions: next-session accuracy, accuracy against signal length, and accuracy
against the share of attempts answered when unsure attempts are refused.
Record of what was known when. Written on S1. Primary question: with four
movements, trained on session 1 and tested on session 2, does `tangent` beat
`amplitude` across S2-S8? Two-sided exact sign-flip test on the per-person
difference in accuracy. A first version was run on S1-S4 before this file was
committed; test/test_geometry.py then showed that its matrix exponential, and so
its Frechet mean, was wrong. Those results were discarded and the bug fixed. No
other setting was changed. S5-S8 had not been opened by any method at that time,
so they are the clean test; `aligned` is a secondary question.
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy import signal
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis

FS, CHANNELS, SHRINK = 1000, 31, 0.05
LENGTHS = (250, 500, 1000, 2000, 3500)
SOS = signal.butter(4, [20, 450], "band", fs=FS, output="sos")


def spd(f, C):
    """Apply f to the eigenvalues of symmetric matrices."""
    w, V = np.linalg.eigh(C)
    return (V * f(w)[..., None, :]) @ np.swapaxes(V, -1, -2)


def frechet_mean(C, tol=1e-8, steps=100):
    M = C.mean(0)
    for _ in range(steps):
        half, inv = spd(np.sqrt, M), spd(lambda w: w**-0.5, M)
        T = spd(np.log, inv @ C @ inv).mean(0)
        M = half @ spd(np.exp, T) @ half
        if np.linalg.norm(T) < tol:
            break
    return M


def distance(A, B):
    inv = spd(lambda w: w**-0.5, A)
    return np.linalg.norm(spd(np.log, inv @ B @ inv))


def tangent(C, M):
    inv = spd(lambda w: w**-0.5, M)
    L = spd(np.log, inv @ C @ inv)
    i, j = np.triu_indices(C.shape[-1])
    return L[:, i, j] * np.where(i == j, 1, np.sqrt(2))


def align(C, block):
    out = np.empty_like(C)
    for b in np.unique(block):
        inv = spd(lambda w: w**-0.5, frechet_mean(C[block == b]))
        out[block == b] = inv @ C[block == b] @ inv
    return out


def load(folder, person, task):
    y = {"X": [], "y": [], "block": [], "session": []}
    for k, b in enumerate(json.loads((folder / f"{person}.json").read_text())["blocks"]):
        if b["task"] != task:
            continue
        x = np.fromfile(folder / b["file"], np.float32).reshape(-1, b["channels"])[:, :CHANNELS].astype(float)
        x = signal.sosfilt(SOS, x, axis=0)
        for f in (50, 150, 250):
            x = signal.lfilter(*signal.iirnotch(f, 30, fs=FS), x, axis=0)
        for t in b["trials"]:
            s = x[t["start"] + 1000 : t["released"] - 300]
            if len(s) < LENGTHS[0]:
                continue
            for key, v in zip(y, (s, t["movement"], k, b["session"]), strict=True):
                y[key].append(v)
    return y["X"], *(np.array(y[k]) for k in ("y", "block", "session"))


def covariance(s):
    # Shrink towards the diagonal so that
    # dead or duplicated channels do not make the matrix singular.
    C = s.T @ s / len(s) + np.eye(s.shape[1])
    return (1 - SHRINK) * C + SHRINK * np.diag(np.diag(C))


def amplitude(s):
    n = len(s) // 250
    f = np.log(np.median(np.sqrt((s[: n * 250].reshape(n, 250, -1) ** 2).mean(1)), 0) + 1)
    return f - f.mean()


def decode(method, trials, y, block, train, test, length=None):
    """Return (correct, confidence) for the test attempts."""
    cut = [s if length is None or i in set(np.flatnonzero(train)) else s[:length] for i, s in enumerate(trials)]
    if method == "amplitude":
        F = np.array([amplitude(s) for s in cut])
    else:
        C = np.array([covariance(s) for s in cut])
        if method == "aligned":
            C = align(C, block)
        F = tangent(C, frechet_mean(C[train]))
    lda = LinearDiscriminantAnalysis(solver="lsqr", shrinkage="auto").fit(F[train], y[train])
    P = lda.predict_proba(F[test])
    return lda.classes_[P.argmax(1)] == y[test], P.max(1)


def study(folder, person):
    out = {}
    for task in ("open_close", "single_fingers"):
        X, y, block, session = load(folder, person, task)
        if not {1, 2} <= set(session):
            continue
        r = {"classes": len(np.unique(y)), "n": int((session == 2).sum())}
        for m in ("amplitude", "tangent", "aligned"):
            ok, p = decode(m, X, y, block, session == 1, session == 2)
            r[m] = {"correct": int(ok.sum()), "confidence": p.round(4).tolist(), "ok": ok.astype(int).tolist()}
            r[m]["byLength"] = {n: int(decode(m, X, y, block, session == 1, session == 2, n)[0].sum()) for n in LENGTHS}
        out[task] = r
    return out


if __name__ == "__main__":
    folder, only = Path(sys.argv[1]), sys.argv[2:]
    results = {}
    for path in sorted(folder.glob("S?.json")):
        if not only or path.stem in only:
            r = results[path.stem] = study(folder, path.stem)
            print(path.stem, {t: {m: (v[m]["correct"], v["n"], list(v[m]["byLength"].values())) for m in ("amplitude", "tangent", "aligned")} for t, v in r.items()}, flush=True)
    if not only:
        (Path(__file__).parent.parent / "results" / "sci-geometry.json").write_text(json.dumps(results) + "\n")
