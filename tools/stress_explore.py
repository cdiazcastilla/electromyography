"""Exploratory follow-up of tools/stress_eda.py, planned after its results were known.

Usage: python -I tools/stress_explore.py DATASET_FOLDER
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scipy.stats import spearmanr
from stress_eda import (
    CALM,
    HOW,
    KAPPA,
    PAIR,
    TASK,
    Model,
    auc,
    load_all,
    lopo,
    only,
    refuse,
    sign_flip,
)

BAND = 0.25  # log units of movement


def matched(score, p):
    """AUC over the calm-task pairs of windows with nearly equal movement."""
    c, t = p["y"] == CALM, p["y"] == TASK
    near = np.abs(p["move"][t][:, None] - p["move"][c][None]) < BAND
    d = score[t][:, None] - score[c][None]
    return float(((d > 0) + 0.5 * (d == 0))[near].mean()) if near.sum() >= 10 else None, int(near.sum())


def main(root):
    t2, n2 = ([only(p, PAIR) for p in load_all(root, g)] for g in "Sf")
    out = {"people": [p["name"] for p in n2]}
    L = {h: {p["name"]: Model(t2, PAIR, h, KAPPA).logp(p) for p in n2} for h in HOW}
    margin = lambda h, p: L[h][p["name"]][:, 1] - L[h][p["name"]][:, 0]
    # The offset A(b - m0) shifts all scores of a person equally, so an AUC within a person cannot see it.
    # An AUC over all pairs of windows from different people, and the balanced accuracy, can.
    for h in HOW:
        between = [np.mean([np.mean(margin(h, p)[p["y"] == TASK][:, None] > margin(h, q)[q["y"] == CALM][None]) for q in n2 if q is not p]) for p in n2]
        bal = [np.mean([((margin(h, p) > 0) == (s == TASK))[p["y"] == s].mean() for s in PAIR]) for p in n2]
        out[h] = {"betweenPeople": float(np.mean(between)), "balanced": [float(b) for b in bal]}
    for a, b in (("fitted", "subtract"), ("fitted", "pooled")):
        out[f"{a}-{b}"] = sign_flip(np.array(out[a]["balanced"]) - out[b]["balanced"])
    v = [matched(margin("fitted", p), p) for p in n2]
    use = [a for a, _ in v if a is not None]
    out["matched"] = {"auc": [a for a, _ in v], "pairs": [n for _, n in v], "mean": float(np.mean(use)), "people": len(use), "p": sign_flip(np.array(use) - 0.5)}
    eda = [auc(margin("fitted", p), p["y"] == TASK) for p in n2]
    sign = np.sign(np.mean([p["move"][p["y"] == TASK].mean() - p["move"][p["y"] == CALM].mean() for p in t2]))
    mov = [auc(sign * p["move"], p["y"] == TASK) for p in n2]
    out["movement"] = {"mean": float(np.mean(mov)), "p": sign_flip(np.array(mov) - 0.5), "edaMinusMovement": sign_flip(np.array(eda) - mov), "rho": float(spearmanr(eda, mov)[0])}
    dev = lopo(t2, PAIR, "fitted")
    devauc = [auc(dev[p["name"]][:, 1] - dev[p["name"]][:, 0], p["y"] == TASK) for p in t2]
    r, pv = spearmanr([p["scl"] for p in t2 + n2], devauc + eda)
    out["conductanceLevel"] = {"rho": float(r), "p": float(pv)}
    neg = lambda d: {k: -a for k, a in d.items()}
    sets = refuse((neg(L["fitted"]), neg(dev)), {p["name"]: p["y"] for p in t2 + n2}, lambda q: list(dev), 0.2)
    out["transportedCoverage"] = [[float(sets[p["name"]][p["y"] == s, s].mean()) for s in PAIR] for p in n2]
    ok = np.concatenate([L["fitted"][p["name"]].argmax(1) == p["y"] for p in n2])
    out["forced"] = {"right": int(ok.sum()), "n": len(ok)}
    single = [(sets[p["name"]].sum(1) == 1, L["fitted"][p["name"]].argmax(1) == p["y"], sets[p["name"]][np.arange(len(p["y"])), p["y"]]) for p in n2]
    out["answers"] = [[int(s.sum()), int((s & h).sum()), len(s)] for s, _, h in single]
    # Single answers by the class that was answered: [right, all]
    out["byAnswer"] = [[int(sum(((sets[p["name"]].sum(1) == 1) & sets[p["name"]][:, k] & (p["y"] == k)).sum() for p in n2)),
                        int(sum(((sets[p["name"]].sum(1) == 1) & sets[p["name"]][:, k]).sum() for p in n2))] for k in PAIR]
    print(json.dumps(out, indent=1))
    Path("results/stress-explore.json").write_text(json.dumps(out, indent=1) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
