"""EXPLORATORY analyses, planned after the main results were known.

Usage: python -I tools/explore_sci.py EXPORTED_FOLDER [S2 ...]
Each has one fixed setting; nothing was tuned on the outcome.
  online   alignment with only the attempts seen so far in the block (the current
           one included) plus the training mean as one pseudo-attempt
  tempered posterior p_T(k) ~ p(k)^(1/T). T minimises the negative log-likelihood of
           session-1 attempts predicted from the OTHER session-1 blocks, so it is
           fitted without the new session. The loss is convex in 1/T.
  drift    affine-invariant distance between block means, within and across sessions
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import minimize_scalar
from scipy.special import logsumexp

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from geometry_sci import (
    LinearDiscriminantAnalysis,
    align,
    covariance,
    distance,
    frechet_mean,
    load,
    spd,
    tangent,
)


def white(C, M):
    inv = spd(lambda w: w**-0.5, M)
    return inv @ C @ inv


def lda_logits(F, y, G):
    lda = LinearDiscriminantAnalysis(solver="lsqr", shrinkage="auto").fit(F, y)
    return lda.classes_, np.atleast_2d(lda.predict_log_proba(G))


def temperature(A, y, block):
    """Leave-one-block-out temperature from training attempts only."""
    L, target = [], []
    for b in np.unique(block):
        te = block == b
        M = frechet_mean(A[~te])
        classes, logits = lda_logits(tangent(A[~te], M), y[~te], tangent(A[te], M))
        L.append(logits)
        target.append(np.searchsorted(classes, y[te]))
    L, target = np.maximum(np.concatenate(L), -700), np.concatenate(target)

    def loss(beta):
        return -(beta * L[np.arange(len(L)), target] - logsumexp(beta * L, axis=1)).mean()

    return 1 / minimize_scalar(loss, bounds=(1e-3, 5), method="bounded").x


def study(folder, person):
    out = {}
    for task in ("open_close", "single_fingers"):
        X, y, block, session = load(folder, person, task)
        if not {1, 2} <= set(session):
            continue
        C = np.array([covariance(s) for s in X])
        train, test = session == 1, session == 2
        A = align(C, block)
        T = temperature(A[train], y[train], block[train])
        M = frechet_mean(A[train])
        classes, L = lda_logits(tangent(A[train], M), y[train], tangent(A[test], M))
        L = np.maximum(L, -700)
        tempered = np.exp(L / T - logsumexp(L / T, axis=1, keepdims=True)).max(1)
        kept = (classes[L.argmax(1)] == y[test]).astype(int)
        base = frechet_mean(C[train])
        for b in np.unique(block[test]):
            idx = np.flatnonzero(block == b)
            for k in range(len(idx)):
                A[idx[k]] = white(C[idx[k]], frechet_mean(np.concatenate([base[None], C[idx[: k + 1]]])))
        F = tangent(A, frechet_mean(A[train]))
        lda = LinearDiscriminantAnalysis(solver="lsqr", shrinkage="auto").fit(F[train], y[train])
        P = lda.predict_proba(F[test])
        ok = lda.classes_[P.argmax(1)] == y[test]
        means = {b: (frechet_mean(C[block == b]), session[block == b][0]) for b in np.unique(block)}
        pairs = [(distance(means[a][0], means[b][0]), means[a][1] == means[b][1]) for a in means for b in means if a < b]
        out[task] = {"online": {"correct": int(ok.sum()), "n": len(ok), "ok": ok.astype(int).tolist(), "confidence": P.max(1).round(4).tolist()},
                     "tempered": {"T": float(T), "ok": kept.tolist(), "confidence": tempered.round(4).tolist()},
                     "driftWithin": [float(d) for d, same in pairs if same], "driftAcross": [float(d) for d, same in pairs if not same]}
    return out


if __name__ == "__main__":
    folder, only = Path(sys.argv[1]), sys.argv[2:]
    r = {p.stem: study(folder, p.stem) for p in sorted(folder.glob("S?.json")) if not only or p.stem in only}
    for p, v in r.items():
        print(p, {t: (d["online"]["correct"], d["online"]["n"], np.round(np.mean(d["driftWithin"]), 1) if d["driftWithin"] else None, np.round(np.mean(d["driftAcross"]), 1)) for t, d in v.items()}, flush=True)
    if only:
        (folder / f"explore-{only[0]}.json").write_text(json.dumps(r))
    else:
        (HERE.parent / "results/sci-explore.json").write_text(json.dumps(r) + "\n")
