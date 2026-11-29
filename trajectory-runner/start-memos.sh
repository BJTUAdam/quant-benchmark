#!/usr/bin/env bash
set -euo pipefail

runner=$(cd -- "$(dirname -- "$0")" && pwd)
memory_root=~/workspace/memory
day=${1:-}
task=${2:-}
if [[ ! "$day" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ || ! "$task" =~ ^(t0[1-8]|q0[89])$ ]]; then
    echo "用法: bash trajectory-runner/start-memos.sh YYYY-MM-DD <题号>" >&2
    exit 2
fi

config="$runner/benchmark/$day/finlab.v2.work-v2-$task.devin-memos.local.json"
read -r run_id port < <(python3 -B - "$config" <<'PY'
import json
import re
import sys
from pathlib import Path

config = json.loads(Path(sys.argv[1]).read_bytes())
skill, = [item for item in config["skills"] if item["name"] == "mcp" and item["enabled"]]
server, = skill["config"]["servers"]
endpoint = re.fullmatch(r"http://127\.0\.0\.1:(1815[0-9])/mcp", server["url"])
run_id = config["run_id"]
if server["name"] != "memos" or not endpoint or not re.fullmatch(r"[a-z0-9-]{1,40}", run_id):
    sys.exit("MemOS 配置无效")
print(run_id, endpoint[1])
PY
)

for target in 18106:rerank 18105:MemOS-api; do
    port_to_check=${target%%:*}
    service=${target#*:}
    if ! curl -fs --noproxy '*' --max-time 3 -o /dev/null "http://127.0.0.1:$port_to_check/health"; then
        echo "请先启动 $service：~/workspace/memory/start.sh $service" >&2
        exit 1
    fi
done

umask 077
service_dir="$runner/benchmark/results/$day/.memos/$run_id"
mkdir -p -- "$service_dir"
exec 9>"$service_dir/run.lock"
if ! flock -n 9; then
    echo "已有进程在运行 $run_id" >&2
    exit 1
fi

endpoint="http://127.0.0.1:$port"
if curl -s --noproxy '*' --max-time 2 -o /dev/null "$endpoint/health"; then
    echo "端口 $port 已被使用，请释放端口后再启动 $run_id" >&2
    exit 1
fi

python="$memory_root/.venvs/MemOS/bin/python"
setsid uv run --no-project --no-python-downloads --python "$python" \
    --env-file "$runner/.env" -- "$python" -B "$runner/../scripts/serve_benchmark_memos.py" \
    --scope "qb-$day-$run_id" --port "$port" >>"$service_dir/service.log" 2>&1 9>&- &
service_pid=$!

stop_service() {
    kill -TERM -- "-$service_pid" 2>/dev/null || kill -TERM "$service_pid" 2>/dev/null || true
    wait "$service_pid" 2>/dev/null || true
}
trap stop_service EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ready=false
for ((attempt = 0; attempt < 30; attempt++)); do
    kill -0 "$service_pid" 2>/dev/null || break
    if curl -fs --noproxy '*' --max-time 1 -o /dev/null "$endpoint/health"; then
        ready=true
        break
    fi
    sleep 1
done
if [[ "$ready" != true ]]; then
    echo "MemOS MCP 未就绪，请查看 $service_dir/service.log" >&2
    exit 1
fi

cd -- "$runner"
printf 'MemOS MCP 已就绪，正在启动 %s\n' "$run_id"
"$runner/start.sh" start "$config"
