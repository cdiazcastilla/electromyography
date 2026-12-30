"""Figures, tables and numbers of paper/stress.tex, from results/stress-*.json and the recordings.

Usage: python paper/build_stress.py DATASET_FOLDER
"""
import json
import sys
from pathlib import Path

import matplotlib as mpl
import matplotlib.pyplot as plt
import numpy as np

mpl.use("pdf")
root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / "tools"))
from stress_eda import FS, PHASES, TASK, decompose, read, sign_flip

BLUE, ORANGE, INK, SOFT, GRID = "#257de0", "#d9541a", "#1f2937", "#566270", "#dfe4e4"
plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False, "axes.edgecolor": SOFT, "axes.labelcolor": SOFT,
                     "xtick.color": SOFT, "ytick.color": SOFT, "text.color": INK, "pdf.fonttype": 42})
OUT = root / "paper" / "generated-stress"
OUT.mkdir(exist_ok=True)
D, X = (json.loads((root / f"results/stress-{n}.json").read_text()) for n in ("eda", "explore"))
F = D["fitted"]
num = {}


def save(fig, name):
    fig.savefig(OUT / f"{name}.pdf", bbox_inches="tight", metadata={"CreationDate": None})
    plt.close(fig)


def table(name, rows):
    (OUT / f"{name}.tex").write_text("\n".join(" & ".join(map(str, r)) + r" \\" for r in rows) + "\n")


def pct(v):
    return f"{100 * v:.0f}"


# Figure 1: one recording of the development cohort
y, tags, _, _ = read(Path(sys.argv[1]) / "STRESS" / "S14")
tonic, r, _, _ = decompose(y)
t = np.arange(len(y)) / FS / 60
fig, (a, b) = plt.subplots(2, 1, figsize=(6.9, 3.3), sharex=True, height_ratios=[2.2, 1])
for i, j, c, name in PHASES["S"]:
    if c == TASK:
        for ax in (a, b):
            ax.axvspan(tags[i] / 60, tags[j] / 60, color="#e6edee", lw=0)
for i, j, name in ((3, 4, "Stroop"), (5, 6, "arithmetic"), (7, 12, "opinions,\nsubtraction")):
    a.text((tags[i] + tags[j]) / 120, y.max() * 1.04, name, ha="center", va="bottom", fontsize=8, color=SOFT)
a.plot(t, y, color=BLUE, lw=1.1, label="recorded")
a.plot(t, tonic, color=ORANGE, lw=1.3, label="tonic part")
a.set(ylabel="conductance (µS)")
a.legend(frameon=False, loc="lower left", fontsize=8)
b.vlines(t[r > 0], 0, r[r > 0], color=INK, lw=0.7)
b.set(ylabel="driver (µS)", xlabel="minutes", xlim=(tags[1] / 60, tags[12] / 60 + 0.3), ylim=(0, None))
fig.align_ylabels()
save(fig, "trace")

# Figure 2: accuracy per person
fig, axes = plt.subplots(1, 2, figsize=(6.9, 3.1), sharex=True)
for ax, v, names, title in ((axes[0], F["devAuc"], D["train"], "First cohort (left out in turn)"), (axes[1], F["auc"], D["test"], "Second cohort (never used)")):
    o = np.argsort(v)
    ax.axvline(0.5, color=SOFT, lw=1, ls=(0, (4, 3)))
    ax.axvline(np.mean(v), color=ORANGE, lw=1.4)
    ax.hlines(range(len(v)), 0.5, np.array(v)[o], color=GRID, lw=2.4, zorder=1)
    ax.scatter(np.array(v)[o], range(len(v)), s=26, color=BLUE, zorder=3)
    ax.set_yticks(range(len(v)), [names[k] for k in o], fontsize=7)
    ax.tick_params(axis="y", length=0)
    ax.set_ylim(-0.8, len(v) + 0.6)
    ax.text(np.mean(v) - 0.01, len(v) - 0.1, f"mean {np.mean(v):.2f}", color=INK, fontsize=8, ha="right")
    ax.set_title(title, fontsize=9, loc="left")
    ax.set(xlabel="AUC, task against calm", xlim=(0.2, 1.03))
fig.tight_layout(w_pad=2)
save(fig, "people")

# Figure 3: refusal and exercise
fig, (a, b) = plt.subplots(1, 2, figsize=(6.9, 2.9), width_ratios=[1.25, 1])
ans = np.array(X["answers"])
o = np.argsort(ans[:, 0] / ans[:, 2])
right, wrong = 100 * ans[o, 1] / ans[o, 2], 100 * (ans[o, 0] - ans[o, 1]) / ans[o, 2]
a.barh(range(16), right, height=0.72, color=BLUE, label="answered, right")
a.barh(range(16), wrong, left=right + 0.6 * (wrong > 0), height=0.72, color=ORANGE, label="answered, wrong")
a.barh(range(16), 100 - right - wrong, left=right + wrong + 0.6, height=0.72, color="#e9eded", label="not answered")
a.set_yticks(range(16), [X["people"][k] for k in o], fontsize=7)
a.tick_params(axis="y", length=0)
a.set(xlim=(0, 101), xlabel="windows (%)")
a.legend(frameon=False, ncol=3, fontsize=7.5, loc="lower left", bbox_to_anchor=(-0.08, 1), handlelength=1, columnspacing=1)
C = 100 * np.array(D["exercise"]["fitted"]["confusion"])
b.imshow(C, cmap=mpl.colors.LinearSegmentedColormap.from_list("b", ["#f4f7fb", BLUE]), vmin=0, vmax=100)
for i in range(3):
    for j in range(3):
        b.text(j, i, f"{C[i, j]:.0f} %", ha="center", va="center", color="white" if C[i, j] > 55 else INK)
b.set_xticks(range(3), ["calm", "task", "cycling"])
b.set_yticks(range(3), ["calm", "task", "cycling"])
b.tick_params(length=0)
b.set(xlabel="answer", ylabel="true state")
for s in b.spines.values():
    s.set_visible(False)
fig.tight_layout(w_pad=2)
save(fig, "refusal")

# Tables
name = {"pooled": "No personalization, $A=0$", "subtract": "Baseline subtracted, $A=I$", "fitted": r"Fitted, $A=\hat A$"}
table("personal", [[n, f"{D[h]['distance']:.2f}", f"{np.mean(D[h]['devAuc']):.2f}", f"{np.mean(D[h]['auc']):.2f}", f"{X[h]['betweenPeople']:.2f}", pct(np.mean(D[h]["balanced"]))] for h, n in name.items()])
rows = []
for al in (0.1, 0.2, 0.3):
    for k, n in (("transported", "first cohort"), ("local", "other people, second cohort")):
        q = D[f"conformal{al}"][k]
        rows.append([f"{100 * (1 - al):.0f}", n, pct(q["coverage"][0]), pct(q["coverage"][1]), pct(q["answered"]), f"{q['right']}/{q['answers']}", pct(q["right"] / q["answers"])])
table("conformal", rows)
table("exercise", [[n, *(f"{np.mean(D['exercise'][h][k]):.2f}" for k in ("calmExercise", "taskExercise")), pct(np.mean(D["exercise"][h]["alarm"]))] for h, n in name.items()])

rng = np.random.default_rng(0)
lo, hi = np.percentile(rng.choice(F["auc"], (20000, 16)).mean(1), [2.5, 97.5])
q = D["conformal0.2"]["transported"]
E = D["exercise"]["fitted"]
rep = [v for v in D["selfReport"] if v is not None]
cov = np.array(X["transportedCoverage"])
w = np.array([D["windows"][p] for p in D["test"]])
wt = np.array([D["windows"][p] for p in D["train"]])
num |= {"Auc": f"{np.mean(F['auc']):.2f}", "AucLo": f"{lo:.2f}", "AucHi": f"{hi:.2f}", "AucP": f"{F['vsChance']:.4f}", "AucMin": f"{min(F['auc']):.2f}", "AucMax": f"{max(F['auc']):.2f}",
        "AucBelow": sum(v <= 0.6 for v in F["auc"]), "DevAuc": f"{np.mean(F['devAuc']):.2f}", "Balanced": pct(np.mean(F["balanced"])),
        "Better": D["fittedVsSubtract"]["better"], "Worse": D["fittedVsSubtract"]["worse"], "FitP": f"{D['fittedVsSubtract']['p']:.2f}", "Ties": 16 - D["fittedVsSubtract"]["better"] - D["fittedVsSubtract"]["worse"],
        "BalP": f"{X['fitted-subtract']:.2f}", "Answered": pct(q["answered"]), "AnsRight": q["right"], "AnsN": q["answers"], "AnsAcc": pct(q["right"] / q["answers"]),
        "Forced": pct(X["forced"]["right"] / X["forced"]["n"]), "ForcedN": X["forced"]["n"], "CovCalm": pct(q["coverage"][0]), "CovTask": pct(q["coverage"][1]), "CovLow": int((cov.min(1) < 0.8).sum()),
        "Alarm": pct(np.mean(E["alarm"])), "TaskEx": f"{np.mean(E['taskExercise']):.2f}", "TaskExP": f"{sign_flip(np.array(E['taskExercise']) - 0.5):.3f}", "CalmEx": f"{np.mean(E['calmExercise']):.2f}",
        "TaskRecall": pct(D["exercise"]["fitted"]["confusion"][1][1]), "TaskCalm": pct(D["exercise"]["fitted"]["confusion"][1][0]), "RideN": D["exercise"]["people"], "RideTrain": D["exercise"]["trainPeople"],
        "Move": f"{X['movement']['mean']:.2f}", "MoveP": f"{X['movement']['p']:.3f}", "MoveDiffP": f"{X['movement']['edaMinusMovement']:.2f}", "MoveRho": f"{X['movement']['rho']:.2f}",
        "Matched": f"{X['matched']['mean']:.2f}", "MatchedP": f"{X['matched']['p']:.4f}", "Rep": f"{np.mean(rep):.2f}", "RepPos": sum(v > 0 for v in rep), "RepP": f"{sign_flip(rep):.3f}",
        "LevelRho": f"{X['conductanceLevel']['rho']:.2f}", "LevelP": f"{X['conductanceLevel']['p']:.2f}", "WinCalm": int(w[:, 0].sum()), "WinTask": int(w[:, 1].sum()), "TrCalm": int(wt[:, 0].sum()), "TrTask": int(wt[:, 1].sum())}
A = np.diag(np.array(F["A"]))
B = X["byAnswer"]
num |= {"SayCalm": f"{B[0][0]} of {B[0][1]}", "SayCalmPct": pct(B[0][0] / B[0][1]), "SayTask": f"{B[1][0]} of {B[1][1]}", "SayTaskPct": pct(B[1][0] / B[1][1]),
        "MajorityPct": pct(w[:, 0].sum() / w[:, :2].sum())}
num |= {"ALevel": f"{A[0]:.2f}", "ASlope": f"{A[1]:.2f}", "AMass": f"{A[2]:.2f}", "ACount": f"{A[3]:.2f}"}
(OUT / "numbers.tex").write_text("".join(f"\\newcommand{{\\{k}}}{{{v}}}\n" for k, v in num.items()))
print(num)
