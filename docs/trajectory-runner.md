# trajectory-runner

运行待测 Agent 的单条 FinLab v2 评测轨迹，记录工具调用、策略交付和各阶段回测结果。

## 文件结构

- `benchmark/finlab_v2.py` 是单条轨迹入口，同目录下有示例配置。
- `project/demo_runner/` 包含 Agent、模型客户端、工具和 MCP 接入代码。
- `examples/` 保存旧 Matrix 评测的配置模板。

## 配置

- 在 `trajectory-runner/benchmark/YYYY-MM-DD/` 下保存 `finlab.v2.skills.local.json`，可从 `benchmark/finlab.v2.skills.example.json` 复制。正式题使用 `finlab.v2.bound.example.json` 创建本地配置，并将 `task.binding` 指向取得的 `binding.private.json`。日期目录中的配置沿用 `benchmark/` 作为相对路径基准，其他位置以配置文件所在目录为准。运行前按 [make-task 说明](make-task.md) 安装 FinLab、设置资源并加载镜像。
- 从仓库根目录的 `.env.example` 创建 `.env`，填写 `OPENAI_BASE_URL`、`OPENAI_MODEL`、`OPENAI_TEMPERATURE` 和 `OPENAI_API_KEY`。启动脚本先读根目录 `.env`，再从 `trajectory-runner/.env`（如存在）覆盖同名变量。终端已导出的变量优先级最高。使用 HTTP 地址时，密钥和请求内容在传输中没有 TLS 加密。
- 若本机缺少 JSON 指定的研究镜像，在仓库根目录执行 `docker build -q trajectory-runner/project/demo_runner/docker`，将输出的镜像 ID 写入本地配置的 `docker_image`。更换模型、镜像或实验配置时使用新的 `run_id`。

### 记忆对照配置

| 测试条件 | `isolated_memory` | `skills` 中 `name: mcp` 的 `enabled` |
| --- | --- | --- |
| 逐题隔离记忆 | `true` | `true`，只配置一个名为 `memory` 的服务 |
| 无记忆 | `false` | `false` |

`isolated_memory` 只控制是否使用逐题隔离凭证。启用隔离记忆时，新测试会清空本题轨迹的记忆空间，续跑会沿用该轮记忆。私有凭证存放在 `mem-plugin/data/trajectory-credentials/`。[按标签签发凭证](../mem-plugin/README.md#6-隔离测试轮次)

`memory_handoff` 控制是否跨阶段交接记忆摘要。初始科研交付通过校验后保存科研摘要，每个正式段取得平台回执后保存该段摘要。从第 2 段开始，新的模型会话携带初始科研摘要和上一正式段摘要。摘要通过 MCP 保存，本轮的交接快照位于 `private/memory-handoffs/`。MCP 无法核验交接内容时使用本轮快照中的已验证事实。

开启交接时，名为 `memory` 的 MCP 服务须兼容 `memory.record` 和 `memory.get` 的交接字段。更换服务时在实验配置里指定地址和凭证。其他服务可使用各自的工具协议，配置 `memory_handoff: false`，并由该服务提供本轮专属的令牌或空间。`isolated_memory: true` 会使用本地 mem-plugin 签发轨迹凭证。如由外部服务管理凭证，设为 `false`，按该服务配置 MCP 工具，并关闭 `load_mem_plugin_skill`。

评测画像可通过 `user_profile` 按正式段号配置模拟用户偏好。启用时须使用逐题隔离凭证，并在 MCP 工具白名单开放 `memory.run_profile.get` 和 `memory.run_profile.patch`。每段开始读取本轮已有画像。在有新模拟用户反馈的阶段，Agent 须先归纳并成功写入画像，再完成交付。画像路径为 `.mem-plugin/<run-id>/USER.md`，文件首次写入时创建。轨迹的 `user_profile` 字段和工具记录可用于核对读取与更新。

## 启动

从仓库根目录运行。启用 MCP 时，先等 `mem-plugin` 服务就绪。

```bash
archive_day=$(date +%F)
./trajectory-runner/start.sh prepare "benchmark/$archive_day/finlab.v2.skills.local.json"
./trajectory-runner/start.sh start "benchmark/$archive_day/finlab.v2.skills.local.json"
./trajectory-runner/start.sh status "benchmark/$archive_day/finlab.v2.skills.local.json"
```

`prepare` 准备本地运行目录，`start` 启动或续跑并调用模型，`status` 查看进度。对照实验显式传入每道题的配置路径。省略路径时优先寻找 `finlab.v2.work-v2-t01.local.json`，该文件缺失时寻找 `finlab.v2.skills.local.json`。使用旧的 `benchmark/<文件名>` 路径时，若根目录没有该文件，会查找日期目录中最近的一份同名配置。

研发模型的每次请求遇到可重试的网络或 HTTP 错误时，最多重试两次，依次等待 2 秒和 4 秒。正式回测遇到可反馈的策略错误时，Agent 在本段剩余预算内最多修复两次，已提交的段继续沿用。使用新 `run_id` 可以在保留已有结果的情况下重新做一轮测试。

### q04 画像测试

按 [B30 服务器步骤](batch-runner.md#在服务器上运行-b30) 准备私有数据、镜像和模型凭证。等 mem-plugin 就绪后，从仓库根目录生成本轮配置并运行。第 1 段提供模拟用户的初始偏好，第 2 段更正复盘顺序。

```bash
run_id="b30-q04-profile-$(date +%Y%m%d-%H%M%S)"
config="benchmark/$run_id.local.json"
python3 - "$run_id" "$config" <<'PY'
import json
import sys
from pathlib import Path

run_id, config = sys.argv[1:]
base = Path("trajectory-runner/benchmark/finlab.v2.b30.example.json")
settings = json.loads(base.read_text(encoding="utf-8"))
settings["run_id"] = run_id
binding = Path(settings["task"]["binding"])
settings["task"]["binding"] = str(binding.parent.with_name("q04") / binding.name)
settings["user_profile"] = {
    "1": "我希望策略复盘先列累计收益，再列最大回撤；策略修改需简述复验依据。",
    "2": "更新长期复盘偏好，今后先列最大回撤，再列累计收益；仍需简述复验依据。",
}
for skill in settings["skills"]:
    if skill["name"] == "mcp":
        for server in skill["config"]["servers"]:
            if server["name"] == "memory":
                server["allowed_tools"].extend(["memory.run_profile.get", "memory.run_profile.patch"])
with (Path("trajectory-runner") / config).open("x", encoding="utf-8") as target:
    json.dump(settings, target, ensure_ascii=False, indent=2)
    target.write("\n")
PY

./trajectory-runner/start.sh start "$config"
```

默认执行科研阶段和七个正式阶段。仅验收画像创建、读回和更新时，给启动命令追加 `--through-segment 2`，任务会在第二个正式阶段结束后按计划暂停。在同一终端执行 `cat ".mem-plugin/$run_id/USER.md"` 查看 Agent 写入的内容。

## 产物

单题结果默认输出到 `trajectory-runner/benchmark/results/YYYY-MM-DD/<run_id>/`，日期取运行目录首次创建时的本机日期。跨天查看或续跑已有的 `run_id` 会使用原结果目录。`state.json` 记录进度，`stages/` 保存阶段 JSON 轨迹，`workspace/reports/` 保存各段回测明细。成功完成后可查看 `summary.json`、`audit.json` 和 `public_results.zip`。自动生成的运行配置按生成日期放在 `benchmark/YYYY-MM-DD/.configs/`。旧版 Matrix 的导入结果放在 `results/matrix/`。[轨迹 HTML 导出说明](../trajectory-runner/README.md#导出轨迹)
