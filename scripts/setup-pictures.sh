#!/bin/sh
# Installs FLUX.2 klein (Apache 2.0) and the tool that runs it into .image-ai. About 6 GB. Needs Python 3.11 or later and an Apple silicon Mac.
set -e
cd "$(dirname "$0")/.."
mkdir -p .image-ai
[ -x .image-ai/venv/bin/python ] || "${PYTHON:-python3}" -m venv .image-ai/venv
.image-ai/venv/bin/python -m pip install --disable-pip-version-check -q "mflux==0.25.0"
.image-ai/venv/bin/python -I scripts/download-model.py "$PWD/.image-ai/flux2-klein-4b"
