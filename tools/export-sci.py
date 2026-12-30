"""Convert the public spinal cord injury EMG set (CC BY 4.0) for validate-sci.mjs.

Ceradini et al. 2026, data: https://doi.org/10.5281/zenodo.17611318
Usage: python -I tools/export-sci.py FOLDER_WITH_ZIPS OUTPUT_FOLDER [S1 S2 ...]
Only open-loop blocks are used: there the timing follows the cue, not a decoder.
Recordings must stay outside the repository.
"""
import io
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
from scipy.io import loadmat

source, target = Path(sys.argv[1]), Path(sys.argv[2])
target.mkdir(parents=True, exist_ok=True)
for archive in sorted(source.glob("S?.zip")):
    person = archive.stem
    if sys.argv[3:] and person not in sys.argv[3:]:
        continue
    blocks = []
    with zipfile.ZipFile(archive) as z:
        for name in sorted(n for n in z.namelist() if n.split("/")[-1].startswith("block_") and n.endswith(".mat")):
            raw = z.read(name)
            head = loadmat(io.BytesIO(raw), simplify_cells=True, variable_names=["mode", "task", "session_num", "sampling_rate"])
            if head["mode"] != "open_loop":
                continue
            d = loadmat(io.BytesIO(raw), simplify_cells=True, variable_names=["emg_raw", "time", "events"])
            time = np.asarray(d["time"], float)
            trials, trial = [], None
            for e in d["events"]:
                n, i = e["event_name"], int(np.searchsorted(time, e["timestamp"]))
                if n.startswith("grasp_start_"):
                    trial = {"start": i, "movement": n.rsplit("_", 1)[1]}
                elif n == "grasp_released" and trial:
                    trial["released"] = i
                elif n == "trial_end" and trial:
                    trials.append({**trial, "end": i})
                    trial = None
            file = f"{person}_{Path(name).stem}.f32"
            x = np.asarray(d["emg_raw"], np.float32)
            x.tofile(target / file)
            blocks.append({"file": file, "task": head["task"], "session": int(head["session_num"]), "fs": int(head["sampling_rate"]),
                           "samples": x.shape[0], "channels": x.shape[1], "trials": trials,
                           "largestGapS": float(np.diff(time).max()), "clockS": float(time[-1] - time[0])})
    (target / f"{person}.json").write_text(json.dumps({"person": person, "blocks": blocks}))
    print(person, [(b["task"], b["session"], len(b["trials"]), b["samples"], round(b["clockS"], 1), round(b["largestGapS"], 3)) for b in blocks])
