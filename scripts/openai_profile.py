"""Render the non-secret OpenAI settings into the JSON consumed by each existing CLI."""
import asyncio
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import UTC, date, datetime
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "mem-plugin"
BENCHMARK = ROOT / "trajectory-runner/benchmark"
RESULTS = BENCHMARK / "results"
DATE_DIR = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
RUN_ID = re.compile(r"[a-z][a-z0-9_-]{0,39}")


def dated_directories(root):
    if not root.is_dir():
        return []
    return sorted(path for path in root.iterdir()
                  if DATE_DIR.fullmatch(path.name) and path.is_dir())


def trajectory_source(path):
    if not path:
        defaults = ("finlab.v2.work-v2-t01.local.json", "finlab.v2.skills.local.json")
        for name in defaults:
            source = trajectory_source(BENCHMARK / name)
            if source.is_file():
                return source
        return BENCHMARK / defaults[-1]
    source = Path(path).resolve()
    if not source.is_file() and source.parent == BENCHMARK:
        for folder in reversed(dated_directories(BENCHMARK)):
            candidate = folder / source.name
            if candidate.is_file():
                return candidate
    return source


def trajectory_config_directory(source):
    if source.parent.parent == BENCHMARK and DATE_DIR.fullmatch(source.parent.name):
        return BENCHMARK
    return source.parent


def trajectory_runs_root(source, config, archive_day, *, reserve=False):
    root = (trajectory_config_directory(source) / config["runs_root"]).resolve()
    if root != RESULTS:
        return root
    run_id = config["run_id"]
    if not RUN_ID.fullmatch(run_id):
        raise ValueError("run_id 无效")

    def locate():
        candidates = [folder for folder in [root, *dated_directories(root)]
                      if (folder / run_id).is_dir()]
        if len(candidates) > 1:
            raise ValueError(f"多处结果目录使用了同一 run_id：{run_id}")
        return candidates[0] if candidates else root / archive_day

    if not reserve:
        return locate()

    import fcntl

    root.mkdir(parents=True, exist_ok=True)
    with (root / ".archive.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        destination = locate()
        (destination / run_id).mkdir(parents=True, exist_ok=True)
        return destination


def trajectory_credential(run):
    # Retain the same memory identity when a standard result is moved into a date folder.
    if run.parent.parent == RESULTS and DATE_DIR.fullmatch(run.parent.name):
        run = RESULTS / run.name
    digest = hashlib.sha256(os.fsencode(run)).hexdigest()
    label = f"trajectory:{run.name}:{digest[:16]}"
    return PLUGIN / "data/trajectory-credentials" / f"{digest}.json", label


def isolated_memory_server(config):
    servers = [server for skill in config.get("skills", [])
               if skill["name"] == "mcp" and skill.get("enabled", True)
               for server in skill["config"].get("servers", [])]
    if len(servers) != 1 or servers[0]["name"] != "memory":
        raise ValueError("隔离记忆需要启用一个名为 memory 的 MCP 服务")
    return servers[0]


def render(kind, source, *, isolated_url=None, status=False, runs_root=None, archive_day=None,
           batch_template=False):
    config = json.loads(source.read_text(encoding="utf-8-sig"))
    if kind == "trajectory" and config.get("user_profile") is not None and config.get("isolated_memory") is not True:
        raise ValueError("评测画像须开启 isolated_memory")
    if not batch_template and config.pop("isolated_memory", False):
        if kind != "trajectory" or (isolated_url is None and not status):
            raise ValueError("隔离记忆配置请使用 trajectory-runner/start.sh 逐题运行")
        server = isolated_memory_server(config)
        server["token_env"] = "FINLAB_ISOLATED_MEMORY_TOKEN"
        if isolated_url is not None:
            server["url"] = isolated_url
    if kind == "batch":
        template = trajectory_source(source.parent / config["template"])
        config["template"] = str(render("trajectory", template, archive_day=archive_day, batch_template=True))
    else:
        url = os.environ["OPENAI_BASE_URL"].strip()
        model = os.environ["OPENAI_MODEL"].strip()
        temperature = float(os.environ["OPENAI_TEMPERATURE"])
        if not url or not model or not 0 <= temperature <= 2:
            raise ValueError("请检查 OPENAI_BASE_URL、OPENAI_MODEL 和 OPENAI_TEMPERATURE（0 到 2）")
        config.update(base_url=url, api_key_env="OPENAI_API_KEY", temperature=temperature)
        for key in ("api_key_file", "thinking", "reasoning_effort"):
            config.pop(key, None)
        if kind == "task":
            config.update(adapter="chat_completions", provider_name="openai_compatible",
                          generation_model=model, review_model=model)
        else:
            config.update(provider="openai_compatible", model=model)

    target_dir = source.parent
    if kind == "trajectory":
        base = trajectory_config_directory(source)
        for key in ("finlab_root", "finlab_python", "runs_root"):
            config[key] = os.path.abspath(base / config[key])
        task = config.get("task", {})
        if task.get("kind") == "bound_task":
            task["binding"] = os.path.abspath(base / task["binding"])
        generated_root = Path(config["runs_root"])
        if generated_root.resolve() == RESULTS:
            generated_root = BENCHMARK / (archive_day or date.today().isoformat())
        target_dir = generated_root / ".configs"
        if runs_root is not None:
            config["runs_root"] = str(runs_root)
        target_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    data = (json.dumps(config, ensure_ascii=False, indent=2) + "\n").encode()
    digest = hashlib.sha256(data).hexdigest()[:16]
    target = target_dir / f".{source.stem}.{digest}.local.json"
    save_profile(target, data)
    return target


def save_profile(target, data):
    if not target.exists() or target.read_bytes() != data:
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temp:
            temp.write(data)
        try:
            os.replace(temp.name, target)
        finally:
            Path(temp.name).unlink(missing_ok=True)


def scoped_memory_connection(run_root, run_id):
    import fcntl

    if not RUN_ID.fullmatch(run_id):
        raise ValueError("run_id 无效")
    run = (run_root / run_id).resolve()
    python = PLUGIN / ".venv/bin/python"
    if not python.is_file():
        raise ValueError("请先准备 mem-plugin 的独立 uv 环境")
    path, label = trajectory_credential(run)
    path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    # The operator CLI reads only the plugin's own configuration.
    process_settings = {"PATH", "HOME", "USER", "LOGNAME", "LANG", "TMPDIR"}
    plugin_env = {k: v for k, v in os.environ.items()
                  if k in process_settings or k.startswith("LC_")}
    with path.with_suffix(".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if not path.is_file():
            try:
                subprocess.run(
                    [str(python), "-I", "-B", "-m", "mem_plugin", "credentials",
                     "issue", "--label", label, "--output", str(path)],
                    cwd=PLUGIN, env=plugin_env, stdout=subprocess.DEVNULL, check=True, timeout=30,
                )
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                raise ValueError("无法签发轨迹 MCP 凭证，请检查 mem-plugin 的迁移和配置") from None
        connection = json.loads(path.read_text())
    header = connection["headers"]["Authorization"]
    if connection["label"] != label or not re.fullmatch(r"Bearer mp_[A-Za-z0-9_-]{43}", header):
        raise ValueError("MCP 凭证与当前轨迹标签不匹配")
    if datetime.fromisoformat(connection["expires_at"]) <= datetime.now(UTC):
        raise ValueError(f"MCP 凭证已过期，请轮换标签 {label} 的凭证文件 {path}")
    return connection["url"], header.removeprefix("Bearer "), label


def reset_trajectory_memory(run, token):
    import fcntl

    from mem_plugin.bootstrap.container import create_note_service
    from mem_plugin.config.settings import load_settings
    from mem_plugin.engine.models import AccessContext
    from mem_plugin.infrastructure.persistence.database import open_database
    from mem_plugin.infrastructure.persistence.postgres.credentials import CredentialStore
    from mem_plugin.infrastructure.persistence.postgres.unit_of_work import PostgresUnitOfWork

    path, label = trajectory_credential(run)
    lock_path = path.with_suffix(".lock")
    if path.is_symlink() or lock_path.is_symlink():
        raise ValueError("轨迹记忆凭证必须是普通文件")
    with lock_path.open("rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        connection = json.loads(path.read_text())
        if connection["label"] != label or connection["headers"]["Authorization"] != "Bearer " + token:
            raise ValueError("轨迹记忆凭证不匹配")
        settings = load_settings()
        database = open_database(settings.database_url)
        try:
            database.check_schema()
            principal = CredentialStore(database.engine).resolve(token)
            if not principal or principal["label"] != label:
                raise ValueError("轨迹记忆凭证已失效")
            namespace = principal["namespace"]
            if connection["namespace"] != namespace or not re.fullmatch(r"client_[0-9a-f]{32}", namespace):
                raise ValueError("轨迹记忆空间不匹配")
            access = AccessContext(namespace, namespace, namespace)
            with PostgresUnitOfWork(database, access) as uow:
                if not uow.nodes.ids(1):
                    return 0
            with create_note_service(settings.database_url, use_models=False) as memory:
                deleted = memory.forget_all(access)
            with PostgresUnitOfWork(database, access) as uow:
                if uow.nodes.ids(1):
                    raise ValueError("轨迹记忆未清空")
            return deleted
        finally:
            database.close()


def initialize_scoped_memory(run, token):
    import fcntl

    marker = run / "private/memory-start.json"
    env = {key: os.environ[key] for key in ("PATH", "HOME", "USER", "LOGNAME", "LANG", "TMPDIR")
           if key in os.environ}
    with (run / ".scheduler.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError("轨迹正在运行") from None
        if marker.exists() or (run / "stages").exists():
            return
        try:
            result = subprocess.run(
                [str(PLUGIN / ".venv/bin/python"), "-I", "-B", str(Path(__file__).resolve()),
                 "reset-trajectory-memory", str(run.resolve())],
                input=token, cwd=PLUGIN, env=env, capture_output=True, text=True, timeout=90, check=True,
            )
            deleted = int(result.stdout.strip())
        except (OSError, subprocess.SubprocessError, ValueError):
            raise ValueError("无法确认测试记忆已清空") from None
        marker.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=marker.parent, delete=False) as temp:
            temp.write(json.dumps({"deleted": deleted}).encode("utf-8"))
        try:
            os.replace(temp.name, marker)
        finally:
            Path(temp.name).unlink(missing_ok=True)
        print(f"本次测试从空记忆开始，已清理 {deleted} 条旧记录", flush=True)


async def check_memory_service(url, token, required):
    from fastmcp import Client

    try:
        async with Client(url, auth=token, timeout=5, init_timeout=5) as client:
            tools = {item.name for item in await client.list_tools()}
            if not required <= tools:
                raise ValueError("MCP 缺少必需的记忆工具")
    except Exception:
        raise ValueError("无法用轨迹凭证连接常驻 mem-plugin，请确认服务已启动并完成迁移") from None


def connect_scoped_memory(config, run_root, *, starting):
    server = isolated_memory_server(config)
    url, token, label = scoped_memory_connection(run_root, config["run_id"])
    if starting:
        required = set(server.get("allowed_tools", ("memory.search", "memory.record")))
        if config.get("memory_handoff"):
            required.update(("memory.record", "memory.get"))
        if config.get("user_profile") is not None:
            required.update(("memory.run_profile.get", "memory.run_profile.patch"))
        asyncio.run(check_memory_service(url, token, required))
        print(f"已连接常驻记忆服务，轨迹标签 {label}", flush=True)
    os.environ.pop("MEM_PLUGIN_MCP_TOKEN", None)
    os.environ["FINLAB_ISOLATED_MEMORY_TOKEN"] = token
    return url, token


def prepare_scoped_run(command, run, token):
    if subprocess.run(command, stdout=subprocess.DEVNULL).returncode:
        raise ValueError("轨迹准备失败")
    initialize_scoped_memory(run, token)


def start_batch_trajectory(source, target, runner):
    config = json.loads(Path(source).read_text(encoding="utf-8-sig"))
    if config.pop("isolated_memory", False) is not True:
        raise ValueError("该批跑轨迹未启用隔离记忆")
    root = Path(config["runs_root"])
    url, token = connect_scoped_memory(config, root, starting=True)
    isolated_memory_server(config).update(url=url, token_env="FINLAB_ISOLATED_MEMORY_TOKEN")
    save_profile(Path(target), (json.dumps(config, ensure_ascii=False, indent=2) + "\n").encode())
    command = [sys.executable, "-I", "-B", runner]
    args = ["--config", target]
    prepare_scoped_run([*command, "prepare", *args], root / config["run_id"], token)
    os.execv(sys.executable, [*command, "start", *args])


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "reset-trajectory-memory":
        try:
            print(reset_trajectory_memory(Path(sys.argv[2]).resolve(), sys.stdin.read().strip()))
        except Exception:
            sys.exit("无法校验或清理轨迹记忆")
        sys.exit(0)
    if len(sys.argv) == 5 and sys.argv[1] == "batch-trajectory":
        try:
            start_batch_trajectory(*sys.argv[2:])
        except (KeyError, OSError, ValueError) as error:
            sys.exit(f"FAILED: {error}")
    kind, template, *command = sys.argv[1:]
    try:
        needs_key = any(arg in command for arg in ("generate", "start", "run", "--api"))
        if needs_key and "--help" not in command and not os.environ.get("OPENAI_API_KEY", "").strip():
            sys.exit("请先在 quant-benchmark/.env 填写 OPENAI_API_KEY。")
        source = trajectory_source(template) if kind == "trajectory" else Path(template).resolve()
        archive_day = date.today().isoformat()
        status = "status" in command
        isolated_url = None
        runs_root = None
        if kind == "trajectory":
            config = json.loads(source.read_text(encoding="utf-8-sig"))
            reserve = not status and "--help" not in command and (
                "start" in command or "prepare" in command
            )
            runs_root = trajectory_runs_root(source, config, archive_day, reserve=reserve)
            if config.get("isolated_memory") and not status:
                isolated_url, token = connect_scoped_memory(config, runs_root, starting="start" in command)
        profile = render(kind, source, isolated_url=isolated_url, status=status,
                         runs_root=runs_root, archive_day=archive_day)
        args = [str(profile) if arg == "{profile}" else arg for arg in command]
        if kind == "trajectory" and isolated_url and "start" in command and "--help" not in command:
            prepare = [*args[:command.index("start")], "prepare", "--config", str(profile)]
            prepare_scoped_run(prepare, runs_root / config["run_id"], token)
        os.execvp(args[0], args)
    except (KeyError, OSError, ValueError) as error:
        sys.exit(f"无法生成实验配置，请核对模板及根目录 .env。{error}")
