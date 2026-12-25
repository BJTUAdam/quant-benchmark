# batch-runner

按任务清单批量调用 `trajectory-runner`，控制并发、重试和断点续跑，并汇总结果。

## 文件结构

- `batchctl.py` 提供预检、运行、状态查询和报表入口。
- `spec.py`、`scheduler.py`、`store.py` 和 `report.py` 管理配置、调度、状态和汇总。
- `batch.example.json` 是批次配置模板。`batch.b30.json` 按交付清单的顺序登记 B30 的 30 道题。

## 配置

- 将 `batch.example.json` 另存为同目录下的 `batch.local.json`，设置 `batch_id`、`concurrency` 和 `jobs`。`template` 指向轨迹配置，`python` 指向轨迹运行环境的解释器。更换实验配置时使用新的 `batch_id`。
- 模型配置与单题入口一致。优先级从高到低为终端已导出的变量、`trajectory-runner/.env`（如存在）、根目录 `.env`。模板启用 `isolated_memory` 时，批跑会为每个 `run_id` 签发并使用独立的 MCP 凭证。续跑复用原记忆空间，新一轮尝试使用新空间。[单条轨迹配置](trajectory-runner.md)

## 启动

从仓库根目录执行。先在 `trajectory-runner/` 中运行 `uv sync --locked --extra mcp`，准备批次配置所用的解释器。`check` 校验批次，`run` 启动或续跑。省略配置路径时使用 `batch.local.json`。

```bash
./batch-runner/start.sh check batch.local.json
./batch-runner/start.sh run batch.local.json
```

## 在服务器上运行 B30

服务器需要 Linux x86-64、Python 3.12（内置 SQLite 3.38 或更新版本）、uv 和 Docker。用能访问 Docker 的普通账号运行，服务器需能访问模型网关。批跑默认并发 1，每题预留 4096 MB 内存。调整并发时，同时为 mem-plugin 和系统留出内存，并确认模型网关的并发额度。

1. 先将需要的 `mem-plugin` 版本提交并推送到其独立仓库，再把指向该提交的子模块引用随 `quant-benchmark` 的 PR 合并。服务器上使用 `git clone --recurse-submodules`。已克隆的目录在更新 `main` 后执行 `git submodule update --init --recursive`。
2. 通过 SSH 将本机 `make-task/task_generator/work_v2/b30/` 下的 `platform_private/` 和 `runtime-local/` 复制到服务器的同一相对路径。保持目录结构，包含五套运行时的 `registry/tasks.sqlite`、`deployment/images.lock.json` 和已确认的资源配置 `.finlab/operator.json`。该交付的绑定按每题 2 CPU、4096 MB 校验资源配置。公开的 `public_tasks/*.zip` 由 Git 提供。
3. 通过 `docker image save` 和 `docker image load` 迁移本地已验收的 B30 OCI 镜像。镜像 ID 清单来自 `runtime-local/docker-image-map.private.json` 的值，另需轨迹模板 `docker_image` 引用的镜像 ID。需要保留原镜像 ID，以通过校验和重现同一运行环境。

   在本机仓库根目录执行。将 `benchmark-host` 替换为 SSH 主机，将 `~/quant-benchmark/` 替换为服务器上的已克隆目录。

```bash
b30=make-task/task_generator/work_v2/b30
rsync -aR --exclude=__pycache__ --exclude='*.pyc' \
  "./$b30/platform_private" "./$b30/runtime-local" benchmark-host:~/quant-benchmark/

mapfile -t images < <(python3 - <<'PY'
import json
from pathlib import Path

paths = Path('make-task/task_generator/work_v2/b30/runtime-local/docker-image-map.private.json')
template = Path('trajectory-runner/benchmark/finlab.v2.b30.example.json')
images = set(json.loads(paths.read_text()).values())
images.add(json.loads(template.read_text())['docker_image'])
print(*sorted(images), sep='\n')
PY
)
docker image save "${images[@]}" | ssh benchmark-host 'docker image load'
```

4. 进入服务器上的仓库根目录并安装环境。把根目录 `.env.example` 复制为 `.env`，填写 `OPENAI_API_KEY`。样例使用 `http://8.216.60.181:3425/v1` 和 `devin/swe-2-1`，温度为 0。初始化 `mem-plugin/.env` 后使用 `MEM_PLUGIN_DB_BACKEND=sqlite`，设置 `LLM_PROVIDER=openai_compatible`。将同一模型地址和名称分别填入 `MEM_PLUGIN_OPENAI_BASE_URL` 和 `MEM_PLUGIN_OPENAI_MODEL`，单独填写 `MEM_PLUGIN_OPENAI_API_KEY`，并设置 `MEM_PLUGIN_OPENAI_TEMPERATURE=0` 和 `EMBEDDING_ENABLED=false`。如沿用重排，填写 `RERANK_*` 并启用 `RETRIEVAL_RERANK_ENABLED`。

```bash
uv sync --project trajectory-runner --locked --extra mcp --python 3.12
uv sync --project make-task/task_generator --python 3.12
(cd mem-plugin && uv sync --locked --extra mcp --extra sqlite --python 3.12)
(cd mem-plugin && uv run --no-sync python scripts/init_env.py)
```

5. 在一个 `tmux` 会话运行 `./mem-plugin/start.sh`。SQLite 在首次启动时初始化。等服务显示 `ready` 后，在另一个会话运行以下命令。`check` 校验 30 题配置、绑定和镜像。`run` 会调用模型，重新执行同一条命令可从已有批次状态继续。

```bash
./batch-runner/start.sh check batch.b30.json
./batch-runner/start.sh run batch.b30.json
```

使用已有 PostgreSQL 数据时，先按 [mem-plugin 部署说明](../mem-plugin/README.md#3-启动服务) 设置后端。默认 B30 批次启用隔离记忆和阶段摘要。要验证模拟用户画像的创建和跨阶段更新，使用 [q04 画像测试](trajectory-runner.md#q04-画像测试)。

## 产物

示例写入 `trajectory-runner/benchmark/results/batches/<batch_id>/`。`runs/` 保存各条轨迹，`logs/` 保存日志，`batch.db` 保存调度状态，`report.json` 和 `report.csv` 提供批次汇总。

B30 的默认批次目录为 `trajectory-runner/benchmark/results/batches/b30s21/`。使用 `./batch-runner/start.sh status batch.b30.json` 查看进度，使用 `./batch-runner/start.sh report batch.b30.json` 更新汇总。
