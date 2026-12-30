"""Figures, tables and numbers of the paper, from results/ and the recordings.

Usage: python paper/build.py EXPORTED_FOLDER   (after tools/run-sci.sh, explore_sci.py and validate-real)
Then, inside paper/: pdflatex main && pdflatex main
"""
import json
import sys
from itertools import product
from pathlib import Path

import matplotlib
import numpy as np
from scipy import signal

matplotlib.use("pdf")
import matplotlib.pyplot as plt

root, sci = Path(__file__).parent.parent, Path(sys.argv[1])
R = json.loads((root / "results/sci-geometry.json").read_text())
W = json.loads((root / "results/sci-patterns.json").read_text())
X = json.loads((root / "results/sci-explore.json").read_text())
EDA = json.loads((root / "results/real.json").read_text())["eda"]
INK, SOFT, GRID, BLUE, ORANGE = "#14161a", "#566066", "#dfe4e5", "#257de0", "#d9541a"
plt.rcParams.update({"font.family": "sans-serif", "font.size": 9, "axes.edgecolor": SOFT, "text.color": INK, "axes.labelcolor": SOFT,
                     "xtick.color": SOFT, "ytick.color": SOFT, "axes.spines.top": False, "axes.spines.right": False, "pdf.fonttype": 42})


OUT = root / "paper" / "generated"
OUT.mkdir(exist_ok=True)


def save(fig, name):
    fig.savefig(OUT / f"{name}.pdf", bbox_inches="tight", metadata={"CreationDate": None})
    plt.close(fig)


# Figure 1: real muscle activity against the cues (participant S1, first block)
b = json.loads((sci / "S1.json").read_text())["blocks"][0]
x = np.fromfile(sci / b["file"], np.float32).reshape(-1, 32)[:, 6].astype(float)
x = signal.sosfiltfilt(signal.butter(4, [20, 450], "band", fs=1000, output="sos"), x)
for f in (50, 150, 250):
    x = signal.filtfilt(*signal.iirnotch(f, 30, fs=1000), x)
env = np.sqrt(np.convolve(x**2, np.ones(250) / 250, "same"))
fig, ax = plt.subplots(figsize=(6.9, 1.9))
t = np.arange(len(x)) / 1000
for q in b["trials"]:
    ax.axvspan(q["start"] / 1000, q["released"] / 1000, color="#e6eef0", lw=0)
ax.plot(t[::50], env[::50], color=BLUE, lw=1.4)
ax.set(xlim=(8, 105), ylim=(0, None), xlabel="seconds", ylabel="EMG envelope\n(recorded units)")
save(fig, "signal")

# Figure 2: next-session accuracy, one row per person
fig, axes = plt.subplots(1, 2, figsize=(6.9, 2.9), sharey=True)
people = [f"S{i}" for i in range(2, 9)]
for ax, task, title, chance in ((axes[0], "open_close", "Open or close the hand", 50), (axes[1], "single_fingers", "Four movements", 25)):
    ax.axvline(chance, color=SOFT, lw=1, ls=(0, (4, 3)))
    ax.text(chance + 2, -0.7, "chance", ha="left", color=SOFT, fontsize=8)
    for i, p in enumerate(people):
        if task not in R[p]:
            ax.text(chance + 4, i, "not recorded", va="center", color=SOFT, fontsize=8)
            continue
        r = R[p][task]
        a, g = (100 * r[m]["correct"] / r["n"] for m in ("amplitude", "aligned"))
        ax.plot([a, g], [i, i], color=GRID, lw=3, zorder=1)
        ax.scatter(a, i, s=62 if a == g else 40, facecolor="white", edgecolor=ORANGE, lw=1.8, zorder=2, label="Amplitude" if p == "S2" else None)
        ax.scatter(g, i, s=22 if a == g else 40, color=BLUE, zorder=3, label="Geometry + alignment" if p == "S2" else None)
    ax.set(xlim=(0, 104), ylim=(6.6, -1.1), title=title, xlabel="correct in the new session (%)")
    ax.set_yticks(range(7), people)
    ax.grid(axis="x", color=GRID, lw=0.7)
    ax.set_axisbelow(True)
    ax.tick_params(length=0)
h, lab = axes[0].get_legend_handles_labels()
fig.legend(h, lab, loc="upper center", ncol=2, frameon=False, bbox_to_anchor=(0.5, 1.07))
fig.tight_layout()
save(fig, "sessions")

# Figure 3: real skin conductance with the responses found
y = np.loadtxt(root / "data/eda.csv", delimiter=",", skiprows=1, usecols=1)
fig, ax = plt.subplots(figsize=(6.9, 1.9))
t = np.arange(len(y)) / 100
ax.plot(t[::10], y[::10], color=BLUE, lw=1.4)
at = np.array([s["t"] for s in EDA["scrs"]])
ax.scatter(at, np.interp(at, t, y), s=26, color=ORANGE, edgecolor="white", lw=0.8, zorder=3)
for s in EDA["stimuli"]:
    ax.axvline(s, color=SOFT, lw=1, ls=(0, (4, 3)))
ax.set(xlim=(0, len(y) / 100), xlabel="seconds", ylabel="skin conductance\n(µS)")
save(fig, "eda")

FOUR, TWO, ALL = "single_fingers", "open_close", [f"S{i}" for i in range(1, 9)]
CLEAN = ["S5", "S6", "S7", "S8"]
macros = {}


def cell(r):
    return f"{r['correct']}/{r['n']}" if "n" in r else r


def mean_acc(get, who, task):
    return 100 * np.mean([get(p)["correct"] / R[p][task]["n"] for p in who if task in R[p]])


def table(name, lines):
    (OUT / f"{name}.tex").write_text("\n".join(" & ".join(map(str, row)) + r" \\" if not isinstance(row, str) else row for row in lines) + "\n")


# Table: next-session accuracy
METHODS = [("Amplitude (baseline)", lambda t: lambda p: R[p][t]["amplitude"]), ("Tangent space", lambda t: lambda p: R[p][t]["tangent"]),
           ("Tangent space, aligned", lambda t: lambda p: R[p][t]["aligned"]), (r"Aligned, sequential$^\dagger$", lambda t: lambda p: X[p][t]["online"])]
lines = []
for task, title in ((TWO, r"\multicolumn{11}{l}{\textit{Opening against closing the hand (chance 50\,\%)}}\\"), (FOUR, r"\addlinespace\multicolumn{11}{l}{\textit{Four movements (chance 25\,\%)}}\\")):
    lines.append(title)
    for name, g in METHODS:
        get = g(task)
        lines.append([name, *(f"{get(p)['correct']}/{R[p][task]['n']}" if task in R[p] else "--" for p in ALL), f"{mean_acc(get, people, task):.0f}", f"{mean_acc(get, CLEAN, task):.0f}"])
table("sessions", lines)


def sign_flip(get, base, who, task=FOUR):
    d = np.array([(get(p)["correct"] - base(p)["correct"]) / R[p][task]["n"] for p in who if task in R[p]])
    p = np.mean([abs((d * s).sum()) >= abs(d.sum()) - 1e-12 for s in product([1, -1], repeat=len(d))])
    return int((d > 1e-12).sum()), int((d < -1e-12).sum()), p


amp, tan, ali = (METHODS[i][1](FOUR) for i in range(3))
for key, g, who in (("Tan", tan, people), ("Ali", ali, people), ("AliClean", ali, CLEAN)):
    b, w, p = sign_flip(g, amp, who)
    macros |= {f"{key}Better": b, f"{key}Worse": w, f"{key}P": f"{p:.2f}", f"{key}Min": f"{2.0 ** (1 - b - w) + 1e-9:.3f}"}

# Table: across blocks, both sessions available
table("blocks", [[p, *(v for t in (TWO, FOUR) for v in (f"{W[p][t]['blocks']['correct']}/{W[p][t]['blocks']['n']}", f"{W[p][t]['blocks']['p']:.3f}"))] for p in ALL])
assert all(W[p][t]["blocks"]["p"] < 0.05 for p in ALL for t in (TWO, FOUR))


# Calibration
def pool(get):
    return np.array([q for p in people for q in zip(get(p)["ok"], get(p)["confidence"], strict=True)], float)


def ece(v):
    b = np.minimum((v[:, 1] * 10).astype(int), 9)
    return sum(abs(v[b == k, 0].sum() - v[b == k, 1].sum()) for k in range(10)) / len(v)


def aurc(v):
    o = v[np.argsort(-v[:, 1], kind="stable"), 0]
    return np.mean(1 - np.cumsum(o) / np.arange(1, len(o) + 1))


raw, tem = pool(ali), pool(lambda p: X[p][FOUR]["tempered"])
table("calibration", [[n, f"{100 * v[:, 0].mean():.0f}", f"{100 * v[:, 1].mean():.0f}", f"{ece(v):.2f}", f"{aurc(v):.2f}",
                       *(f"{100 * (v[:, 1] >= c).mean():.0f} / {100 * v[v[:, 1] >= c, 0].mean():.0f}" for c in (0.5, 0.7, 0.9))] for n, v in (("Before", raw), ("After scaling", tem))])
macros |= {"EceRaw": f"{ece(raw):.2f}", "EceTem": f"{ece(tem):.2f}", "AurcRaw": f"{aurc(raw):.2f}", "AurcTem": f"{aurc(tem):.2f}", "ConfRaw": f"{100 * raw[:, 1].mean():.0f}",
           "NFour": len(raw), "AccFour": f"{100 * raw[:, 0].mean():.0f}"}
keep = tem[tem[:, 1] >= 0.7]
macros |= {"KeepN": len(keep), "KeepK": int(keep[:, 0].sum()), "KeepShare": f"{100 * len(keep) / len(tem):.0f}", "KeepAcc": f"{100 * keep[:, 0].mean():.0f}"}
rk = raw[raw[:, 1] >= 0.7]
macros |= {"RawKeepShare": f"{100 * len(rk) / len(raw):.0f}", "RawKeepAcc": f"{100 * rk[:, 0].mean():.0f}"}
rows, closer = [], 0
for p in people:
    t, a = X[p][FOUR]["tempered"], R[p][FOUR]["aligned"]
    acc, c0, c1 = 100 * np.mean(t["ok"]), 100 * np.mean(a["confidence"]), 100 * np.mean(t["confidence"])
    closer += abs(c1 - acc) < abs(c0 - acc) - 0.5
    T = f"{t['T']:.0f}" if t["T"] > 1 else f"{t['T']:.1f}" + r"$^\ddagger$" * (t["T"] < 0.201)
    rows.append([p, T, f"{acc:.0f}", f"{c0:.0f}", f"{c1:.0f}", sum(c >= 0.7 for c in t["confidence"]), f"{sum(o for o, c in zip(t['ok'], t['confidence'], strict=True) if c >= 0.7)}", len(t["ok"])])
table("temperature", rows)
macros["Closer"] = closer

# Figure: drift against accuracy, and reliability
fig, (a, b) = plt.subplots(1, 2, figsize=(6.9, 2.8))
for p in ALL:
    d, r = X[p][FOUR], R[p][FOUR]
    x0, x1 = np.mean(d["driftWithin"]), np.mean(d["driftAcross"])
    y0 = ALL.index(p)
    a.plot([x0, x1], [y0, y0], color=GRID, lw=3, zorder=1)
    a.scatter(x0, y0, s=40, facecolor="white", edgecolor=ORANGE, lw=1.8, zorder=2, label="same session" if y0 == 0 else None)
    a.scatter(x1, y0, s=40, color=BLUE, zorder=3, label="other session" if y0 == 0 else None)
    a.text(14.2, y0, f"{100 * r['aligned']['correct'] / r['n']:.0f} %", va="center", ha="left", color=INK, fontsize=8)
a.text(14.2, -1, "accuracy", ha="left", color=SOFT, fontsize=8)
a.set(xlim=(0, 14), ylim=(7.6, -1.5), xlabel="distance between block means")
a.set_yticks(range(8), ALL)
a.tick_params(length=0)
a.legend(frameon=False, loc="upper left", bbox_to_anchor=(-0.05, 1.2), ncol=2, fontsize=8, handletextpad=0.2)
b.plot([0, 100], [0, 100], color=SOFT, lw=1, ls=(0, (4, 3)))
b.text(30, 36, "perfect calibration", rotation=37, color=SOFT, fontsize=8, ha="center")
for v, c, n, fill in ((raw, ORANGE, "before", "white"), (tem, BLUE, "after scaling", BLUE)):
    k = np.minimum((v[:, 1] * 5).astype(int), 4)
    pts = [(100 * v[k == i, 1].mean(), 100 * v[k == i, 0].mean(), (k == i).sum()) for i in range(5) if (k == i).sum() >= 5]
    b.plot([q[0] for q in pts], [q[1] for q in pts], color=c, lw=1.4)
    b.scatter([q[0] for q in pts], [q[1] for q in pts], s=[14 + q[2] for q in pts], facecolor=fill, edgecolor=c, lw=1.8, zorder=3, label=n)
b.set(xlim=(0, 104), ylim=(0, 104), xlabel="stated confidence (%)", ylabel="correct (%)")
b.legend(frameon=False, loc="upper left", bbox_to_anchor=(-0.05, 1.2), ncol=2, fontsize=8, handletextpad=0.2, markerscale=0.6)
fig.tight_layout(w_pad=4)
save(fig, "drift")

pairs = [(np.mean(v["driftWithin"]), np.mean(v["driftAcross"])) for p in ALL for v in X[p].values()]
macros |= {"DriftMore": sum(q[1] > q[0] for q in pairs), "DriftAll": len(pairs)}
online = METHODS[3][1](TWO)
macros |= {"TwoK": sum(R[p][TWO]["aligned"]["correct"] for p in people if TWO in R[p]), "TwoN": sum(R[p][TWO]["n"] for p in people if TWO in R[p]),
           "OnTwo": f"{mean_acc(online, people, TWO):.0f}", "OnFour": f"{mean_acc(METHODS[3][1](FOUR), people, FOUR):.0f}",
           "AliFour": f"{mean_acc(ali, people, FOUR):.0f}", "AmpFour": f"{mean_acc(amp, people, FOUR):.0f}", "TanFour": f"{mean_acc(tan, people, FOUR):.0f}",
           "AliTwo": f"{mean_acc(METHODS[2][1](TWO), people, TWO):.0f}", "AmpTwo": f"{mean_acc(METHODS[0][1](TWO), people, TWO):.0f}"}
LEN = (250, 500, 1000, 2000, 3500)
table("length", [[n, *(f"{100 * np.mean([R[p][FOUR][m]['byLength'][str(k)] / R[p][FOUR]['n'] for p in people]):.0f}" for k in LEN)] for m, n in (("amplitude", "Amplitude"), ("tangent", "Tangent space"), ("aligned", "Tangent space, aligned"))])

# One-channel detector, simulation and EDA
D = json.loads((root / "results/sci.json").read_text())


def det(blocks, task):
    q = [z for z in blocks if z["task"] == task]
    return f"{sum(z['separated'] for z in q)}/{sum(z['attempts'] for z in q)}"


table("detector", [["Open/close", *(det(z["blocks"], TWO) for z in D)], ["Four movements", *(det(z["blocks"], FOUR) for z in D)], ["Blocks refused", *(f"{sum(not q['usable'] for q in z['blocks'])}/{len(z['blocks'])}" for z in D)]])
rhythm, eda = (json.loads((root / f"results/{n}.json").read_text()) for n in ("rhythm", "eda"))
macros |= {"RhythmN": sum(r["wrong"]["n"] for r in rhythm["rows"]), "RhythmWrong": sum(r["wrong"]["k"] for r in rhythm["rows"]), "RhythmSpasm": f"{rhythm['spasms']['perHour']:.1f}",
           "ScrRecall": f"{100 * eda['scrRecall']['p']:.0f}", "ArousalMax": f"{100 * eda['curve'][-1]['elevated']['p']:.0f}", "ArousalRest": f"{100 * eda['curve'][0]['elevated']['p']:.0f}",
           "EdaHit": sum(bool(q) for q in EDA["answered"]), "EdaStim": len(EDA["stimuli"]), "EdaP": f"{EDA['chanceP']:.2f}"}
(OUT / "numbers.tex").write_text("".join(f"\\newcommand{{\\{k}}}{{{v}}}\n" for k, v in macros.items()))
print(macros)
