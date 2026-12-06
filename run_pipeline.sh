#!/usr/bin/env bash
# Rebuild everything from scratch: synthetic raw data -> clean -> rules engine -> SQL -> JSON
set -euo pipefail
cd "$(dirname "$0")"
Rscript R/01_simulate.R
Rscript R/02_clean.R > /dev/null
Rscript R/04_export.R
