"""Reference filter designs and outputs from SciPy, an independent implementation.

    pip install numpy scipy && python tools/make-fixtures.py
"""
import json
from pathlib import Path

import numpy as np
import scipy
from scipy import signal

FS = 1000
rng = np.random.default_rng(0)
x = rng.normal(size=400)
hp = signal.butter(2, 20, "highpass", fs=FS, output="sos")
lp = signal.butter(2, 450, "lowpass", fs=FS, output="sos")
b, a = signal.iirnotch(60, 30, fs=FS)
no = np.r_[b, a][None, :]
sos = np.vstack([hp, no, lp])
zi = signal.sosfilt_zi(sos) * x[0]
y, _ = signal.sosfilt(sos, x, zi=zi)
lp4 = signal.butter(4, 0.5, "lowpass", fs=8, output="sos")
f, p = signal.periodogram(x[:256], FS, window="hann", detrend="constant")
out = {
    "scipy": scipy.__version__,
    "highpass20": np.delete(hp[0], 3).tolist(),
    "lowpass450": np.delete(lp[0], 3).tolist(),
    "notch60": np.delete(no[0], 3).tolist(),
    "input": x.tolist(),
    "output": y.tolist(),
    "eda_freqs": [0.05, 0.25, 0.5, 1, 2],
    "eda_gain": np.abs(signal.freqz_sos(lp4, [0.05, 0.25, 0.5, 1, 2], fs=8)[1]).tolist(),
    "spectrum": (p[1:-1] / p[1:-1].sum()).tolist(),
}
path = Path(__file__).parent.parent / "test" / "fixtures" / "scipy.json"
path.write_text(json.dumps(out))
print("wrote", path)
