#!/bin/sh
# Full analysis of the public spinal cord injury recordings.
# Usage: PYTHON=python3 tools/run-sci.sh FOLDER_WITH_ZIPS WORK_FOLDER
set -eu
cd "$(dirname "$0")/.."
PY=${PYTHON:-python3}
export OPENBLAS_NUM_THREADS=1
"$PY" -I tools/export-sci.py "$1" "$2"
node tools/validate-sci.mjs "$2" &
"$PY" -I tools/patterns-sci.py "$2" &
"$PY" -I tools/geometry_sci.py "$2" &
wait
"$PY" -I tools/explore_sci.py "$2"
