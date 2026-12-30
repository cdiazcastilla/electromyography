"""Run NeuroKit2, an independent toolbox, on the same two public recordings.

    pip install neurokit2 && node tools/validate-real.mjs && python tools/compare-real.py
"""
import json
from pathlib import Path

import neurokit2 as nk
import numpy as np
from scipy import signal

root = Path(__file__).parent.parent
ours = json.loads((root / "results" / "real.json").read_text())

eda = np.genfromtxt(root / "data" / "eda.csv", delimiter=",", names=True)["EDA"]
_, info = nk.eda_process(eda, sampling_rate=100)
nk_peaks = [float(p) / 100 for p, h in zip(info["SCR_Peaks"], info["SCR_Height"]) if np.isfinite(p)]

# Offline, zero-phase reference for EMG: 20-450 Hz, 50 Hz notch, 100 ms RMS,
# mean + 3 SD of the same rest period for at least 50 ms (Hodges & Bui family).
x = np.loadtxt(root / "data" / "emg.txt")
y = signal.sosfiltfilt(signal.butter(2, [20, 450], "band", fs=1000, output="sos"), x - x.mean())
b, a = signal.iirnotch(50, 30, fs=1000)
y = signal.filtfilt(b, a, y)
env = np.sqrt(np.convolve(y**2, np.ones(100) / 100, "same"))
rest = env[1500:11500]
on = np.r_[False, env > rest.mean() + 3 * rest.std(), False]
edges = np.flatnonzero(np.diff(on.astype(int))).reshape(-1, 2)
merged = []
for s, e in edges:
    if merged and s - merged[-1][1] < 250:
        merged[-1][1] = e
    else:
        merged.append([s, e])
ref = [(s / 1000, e / 1000) for s, e in merged if e - s >= 100]
mine = [(b["onset"], b["onset"] + b["duration"]) for b in ours["emg"]["bursts"]]
hit = lambda p, q: p[0] < q[1] and q[0] < p[1]
out = {
    "neurokit2": nk.__version__,
    "eda": {
        "neurokitPeaks": nk_peaks,
        "neurokitFoundByOurs": sum(any(-0.5 < p - s["t"] < 1.5 for s in ours["eda"]["scrs"]) for p in nk_peaks),
    },
    "emg": {
        "referenceBursts": ref,
        "referenceFoundByOurs": sum(any(hit(r, m) for m in mine) for r in ref),
        "oursInReference": sum(any(hit(r, m) for r in ref) for m in mine),
        "ours": len(mine),
    },
}
(root / "results" / "real-reference.json").write_text(json.dumps(out, indent=1) + "\n")
print(json.dumps(out))
