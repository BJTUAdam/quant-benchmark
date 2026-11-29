#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
action=${1:-start}
config=${2:-}
if [[ "$action" == "--help" || "$action" == "-h" ]]; then
    echo "用法: ./start.sh [start|prepare|status] [轨迹 JSON 路径] [--through-segment N]"
    exit 0
fi
env_files=(--env-file ../.env)
if [[ -f .env ]]; then
    env_files+=(--env-file .env)
fi
exec uv run --locked --extra mcp "${env_files[@]}" \
    python -I -B ../scripts/openai_profile.py trajectory "$config" \
    python -I -B benchmark/finlab_v2.py "$action" --config '{profile}' "${@:3}"
