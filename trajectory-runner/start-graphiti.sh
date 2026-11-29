#!/usr/bin/env bash
set -euo pipefail

runner=$(cd -- "$(dirname -- "$0")" && pwd)
memory_root=$(cd -- ~/workspace/memory && pwd)
day=${1:-}
task=${2:-}
if [[ ! "$day" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ || ! "$task" =~ ^(t0[1-8]|q0[89])$ ]]; then
    echo "用法: bash trajectory-runner/start-graphiti.sh YYYY-MM-DD <题号>" >&2
    exit 2
fi

config="$runner/benchmark/$day/finlab.v2.work-v2-$task.devin-graphiti.local.json"
read -r run_id port < <(python3 -B - "$config" <<'PY'
import json
import re
import sys
from pathlib import Path

config = json.loads(Path(sys.argv[1]).read_bytes())
skill, = [item for item in config["skills"] if item["name"] == "mcp" and item["enabled"]]
server, = skill["config"]["servers"]
endpoint = re.fullmatch(r"http://127\.0\.0\.1:(1814[0-9])/mcp/", server["url"])
run_id = config["run_id"]
if server["name"] != "graphiti" or not endpoint or not re.fullmatch(r"[a-z0-9-]{1,40}", run_id):
    sys.exit("Graphiti 配置无效")
print(run_id, endpoint[1])
PY
)

umask 077
service_root="$runner/benchmark/results/$day/.graphiti"
service_dir="$service_root/$run_id"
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

(
    flock 8
    docker compose -f "$memory_root/compare.compose.yml" --profile graphiti \
        up -d --wait --pull never graphiti-db
) 8>"$runner/benchmark/results/.graphiti-db.lock"

python="$memory_root/.venvs/graphiti/bin/python"
(
    cd -- "$memory_root/graphiti/mcp_server"
    export GRAPHITI_TELEMETRY_ENABLED=false
    exec setsid uv run --no-project --no-python-downloads --python "$python" \
        --env-file "$memory_root/graphiti/.env" -- "$python" -B \
        "$runner/../scripts/serve_benchmark_graphiti.py" --memory-root "$memory_root" \
        --group-id "qb-$day-$run_id" --port "$port"
) >>"$service_dir/service.log" 2>&1 9>&- &
service_pid=$!

stop_service() {
    kill -TERM -- "-$service_pid" 2>/dev/null || kill -TERM "$service_pid" 2>/dev/null || true
    wait "$service_pid" 2>/dev/null || true
}
trap stop_service EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ready=false
for ((attempt = 0; attempt < 90; attempt++)); do
    kill -0 "$service_pid" 2>/dev/null || break
    if curl -fs --noproxy '*' --max-time 1 -o /dev/null "$endpoint/health"; then
        ready=true
        break
    fi
    sleep 1
done
if [[ "$ready" != true ]]; then
    echo "Graphiti 未就绪，请查看 $service_dir/service.log" >&2
    exit 1
fi

cd -- "$runner"
if ! uv run --locked --extra mcp --env-file .env python -B - "$endpoint/mcp/" <<'PY'
import asyncio
import json
import os
import sys

from fastmcp import Client


async def check():
    async with Client(sys.argv[1], auth=os.environ["GRAPHITI_MCP_TOKEN"],
                      timeout=10, init_timeout=10) as client:
        tools = {tool.name for tool in await client.list_tools()}
        if tools != {"add_memory", "search_memory_facts", "get_status"}:
            return False
        status = await client.call_tool("get_status")
        return (status.structured_content or json.loads(status.content[0].text)).get("status") == "ok"


try:
    connected = asyncio.run(check())
except Exception:
    connected = False
sys.exit(0 if connected else 1)
PY
then
    echo "Graphiti 工具或 Neo4j 连接检查失败，请查看 $service_dir/service.log" >&2
    exit 1
fi

printf 'Graphiti 已就绪，正在启动 %s\n' "$run_id"
result=0
"$runner/start.sh" start "$config" || result=$?
if ! curl -fs --noproxy '*' --max-time 120 -X POST -o /dev/null "$endpoint/drain"; then
    echo "未能等到 Graphiti 写入队列清空，请查看 $service_dir/service.log" >&2
fi
exit "$result"
