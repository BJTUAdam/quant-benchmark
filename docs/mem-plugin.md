# mem-plugin

为待测 Agent 提供可写入和检索的持久化记忆，通过 MCP Streamable HTTP 接入。目录是独立 Git 子模块。

默认 `MEM_PLUGIN_MEMORY_ARCHITECTURE=session`。L0 保存会话卡片，L1 在不同会话间查找同名实体，L2 依据原话、审核与手写画像提供长期偏好。旧版可配置 `legacy`。[三层会话记忆与升级](../mem-plugin/docs/session-memory.md)

FinLab 在 MCP 工具支持时自动传入 `<run_id>:stage:<index>` 和工具调用 ID。科研和第一段正式回执如果来自同一会话，就共享会话 ID。实际隔离仍依靠每轮凭证。插件不直接读取轨迹文件。普通 Agent 写入的笔记只可提出待审的画像候选。可信宿主导入用户原话后可自动形成有证据的偏好。

## 文件结构

- `src/mem_plugin/` 包含记忆服务、MCP 接口和后台任务。
- `deploy/` 和 `migrations/` 分别保存 PostgreSQL 部署配置和数据库迁移。
- `start.sh` 和 `stop.sh` 启停服务。`skills/mem-plugin/` 提供 Agent 的记忆使用规范。

## 配置

首次从仓库根目录初始化子模块，然后进入 `mem-plugin/` 安装依赖并生成 `.env`。

```bash
git submodule update --init -- mem-plugin
cd mem-plugin
uv sync --locked --extra mcp --extra sqlite
uv run --no-sync python scripts/init_env.py
```

记忆插件使用自己的 `mem-plugin/.env`。选用 `LLM_PROVIDER=openai_compatible` 时，在这里填写 `MEM_PLUGIN_OPENAI_BASE_URL`、`MEM_PLUGIN_OPENAI_MODEL`、`MEM_PLUGIN_OPENAI_API_KEY` 和 `MEM_PLUGIN_OPENAI_TEMPERATURE`。向量检索使用独立的 `EMBEDDING_API_KEY`。Agent 连接插件只需 MCP 地址和对应的 Token。[配置说明](../mem-plugin/README.md#2-配置服务与模型)

## 启动

在仓库根目录执行。旧库先备份。SQLite 启动时自动升级到 v4，已有 PostgreSQL 需先在插件目录运行 `uv run --no-sync alembic upgrade head` 升到 `0013`，终端出现 `"status": "ready"` 后即可运行 Agent。

```bash
./mem-plugin/start.sh
```

在仓库根目录执行 `./mem-plugin/stop.sh`，停止常驻插件的 API、Worker 和 Scheduler。

## 产物

默认数据库保存在 `mem-plugin/data/sqlite/`，也可选择 PostgreSQL。终端用颜色区分服务角色、时间、日志级别和事件名称，设定 `NO_COLOR=1` 可关闭颜色。`data/runtime/` 下的日志文件使用纯文本。

逐题隔离使用同一个 MCP URL，私有连接配置由 `trajectory-runner` 写入 `data/trajectory-credentials/`。[测试轮次说明](../mem-plugin/README.md#6-隔离测试轮次)

启用评测画像后，每个 `run_id` 的文件位于仓库根目录 `.mem-plugin/<run-id>/USER.md`，首次写入时创建。同轮续跑沿用原画像。[评测画像配置](trajectory-runner.md#q04-画像测试)
