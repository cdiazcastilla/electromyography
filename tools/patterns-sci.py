"""Which movement was attempted? Pattern classification on the public SCI EMG set.

Usage: python -I tools/patterns-sci.py EXPORTED_FOLDER [S1 ...]
Method fixed on participant S1 before S2-S8 were opened: log RMS of 31 channels
(channel 32 is dead in S1) during the hold, average level removed so that the pattern and not the
strength decides, shrinkage LDA. Tests: leave one block out, and train on
session 1 / test on session 2. Labels are permuted within blocks for p values.
Changed after freezing: one S2 trial lost most of its samples in a recording gap
and stopped the script. Trials without one full 250 ms window are now left out
and counted in "excluded". Nothing else changed.
Needs numpy, scipy and scikit-learn.
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy import signal
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis

folder, only = Path(sys.argv[1]), sys.argv[2:]
PERMUTATIONS = 500
SOS = signal.butter(4, [20, 450], "band", fs=1000, output="sos")


def features(block):
    y = np.fromfile(folder / block["file"], np.float32).reshape(-1, block["channels"])[:, :31].astype(float)
    y = signal.sosfilt(SOS, y, axis=0)
    for f in (50, 150, 250):
        y = signal.lfilter(*signal.iirnotch(f, 30, fs=1000), y, axis=0)
    out, movements = [], []
    for t in block["trials"]:
        s = y[t["start"] + 1000 : t["released"] - 300]
        n = len(s) // 250
        if n < 1:
            continue
        movements.append(t["movement"])
        rms = np.sqrt((s[: n * 250].reshape(n, 250, -1) ** 2).mean(1))
        f = np.log(np.median(rms, 0) + 1)
        out.append(f - f.mean())
    return np.array(out), movements


def correct(X, y, group, held_out):
    ok = np.full(len(y), np.nan)
    for g in held_out:
        te = group == g
        ok[te] = LinearDiscriminantAnalysis(solver="lsqr", shrinkage="auto").fit(X[~te], y[~te]).predict(X[te]) == y[te]
    return ok[~np.isnan(ok)]


def test(X, y, block, group, held_out, rng):
    k = correct(X, y, group, held_out)
    better = 0
    for _ in range(PERMUTATIONS):
        z = y.copy()
        for b in np.unique(block):
            z[block == b] = rng.permutation(z[block == b])
        better += correct(X, z, group, held_out).mean() >= k.mean()
    return {"correct": int(k.sum()), "n": len(k), "p": (better + 1) / (PERMUTATIONS + 1)}


results = {}
for path in sorted(folder.glob("S?.json")):
    person = path.stem
    if only and person not in only:
        continue
    blocks, rng, results[person] = json.loads(path.read_text())["blocks"], np.random.default_rng(0), {}
    for task in ("open_close", "single_fingers"):
        rows = [(i, b, *features(b)) for i, b in enumerate(blocks) if b["task"] == task and b["trials"]]
        if len(rows) < 2:
            continue
        X = np.vstack([f for _, _, f, _ in rows])
        y = np.array([m for *_, movements in rows for m in movements])
        block = np.concatenate([[i] * len(f) for i, _, f, _ in rows])
        session = np.concatenate([[b["session"]] * len(f) for _, b, f, _ in rows])
        r = {"classes": len(np.unique(y)), "excluded": sum(len(b["trials"]) - len(f) for _, b, f, _ in rows), "blocks": test(X, y, block, block, np.unique(block), rng)}
        if {1, 2} <= set(session):
            r["nextSession"] = test(X, y, block, session, [2], rng)
        results[person][task] = r
    print(person, json.dumps(results[person]), flush=True)
if not only:
    (Path(__file__).parent.parent / "results" / "sci-patterns.json").write_text(json.dumps(results, indent=1) + "\n")
