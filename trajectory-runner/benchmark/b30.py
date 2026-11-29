"""Check and launch the B30 public tasks using their imported FinLab bindings."""
from __future__ import annotations

import argparse
from functools import cache
from hashlib import file_digest
import json
from pathlib import Path
import re
import subprocess
import sys
from zipfile import BadZipFile, ZipFile

RUNNER = Path(__file__).resolve().parents[1]
FINLAB = RUNNER.parent / "make-task/task_generator"
PUBLIC = FINLAB / "work_v2/b30/public_tasks"
sys.path.insert(0, str(RUNNER.parent / "scripts"))
sys.path.insert(0, str(RUNNER / "project/demo_runner"))
from finlab_v2_adapter import Backend, read
from model_client import MAX_MODEL_CALLS
from openai_profile import trajectory_config_directory, trajectory_source


@cache
def snapshot_sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def check_task(archive: Path) -> tuple[Path, str]:
    with ZipFile(archive) as package:
        entry = json.loads(package.read("task_input.draft.json"))
    path = trajectory_source(RUNNER / "benchmark" / f"finlab.v2.b30-{archive.stem.lower()}.local.json")
    if not path.is_file():
        return path, f"缺少轨迹配置 {path.name}"
    config = read(path)
    if not 1 <= int(config.get("max_model_calls", 80)) <= MAX_MODEL_CALLS:
        return path, f"max_model_calls 须在 1–{MAX_MODEL_CALLS} 之间"
    base = trajectory_config_directory(path)
    binding_path = (base / config["task"]["binding"]).resolve()
    if not binding_path.is_file():
        return path, f"缺少 {binding_path.relative_to(FINLAB) if binding_path.is_relative_to(FINLAB) else binding_path}"
    binding = read(binding_path)
    if binding.get("candidate_id") != entry["candidate_id"]:
        return path, "绑定的候选题 ID 与公开题包不一致"
    frozen = (binding_path.parent / binding["frozen_dir"]).resolve()
    manifest_path = frozen / "manifest.private.json"
    snapshot = frozen / "snapshot.sqlite"
    if not manifest_path.is_file() or not snapshot.is_file():
        return path, "缺少冻结版本的 manifest.private.json 或 snapshot.sqlite"
    manifest = read(manifest_path)
    if manifest.get("dataset_id") != entry["dataset_id"]:
        return path, "冻结数据版本与公开题包的 dataset_id 不一致"

    problems = []
    if snapshot_sha256(snapshot) != manifest.get("snapshot_sha256"):
        problems.append(f"{manifest['dataset_id']}/snapshot.sqlite 校验失败")
    runtime = (base / config["finlab_root"]).resolve()
    required_files = ("finlab/runtime.py", "registry/tasks.sqlite", "deployment/images.lock.json")
    missing = [name for name in required_files if not (runtime / name).is_file()]
    if missing:
        problems.append(f"运行时 {runtime.name} 缺少 " + "、".join(missing))
    if problems:
        return path, "。".join(problems)

    from docker_sandbox import inspect_image

    inspect_image(config["docker_image"])
    config["finlab_root"] = str(runtime)
    config["finlab_python"] = str(base / config["finlab_python"])
    report = Backend(config, RUNNER).call("preflight", binding=str(binding_path))
    problems = ", ".join(f"{item['check']}={item['code']}" for item in report["blockers"])
    return path, problems


def main() -> int:
    parser = argparse.ArgumentParser(description="预检或运行 B30，省略题号时处理全部 30 道题")
    parser.add_argument("action", choices=("check", "start"))
    parser.add_argument("task", nargs="?", help="公开题包文件名去掉 .zip，例如 MINA-002 或 q08")
    args = parser.parse_args()
    archives = sorted(PUBLIC.glob("*.zip"))
    if args.task:
        archives = [path for path in archives if path.stem.casefold() == args.task.casefold()]
    elif len(archives) != 30:
        parser.error("public_tasks 目录须包含 B30 的 30 份公开 ZIP")
    if not archives or any(not re.fullmatch(r"[A-Za-z][A-Za-z0-9-]*", p.stem) for p in archives):
        parser.error("找不到有效的 B30 公开题包")

    ready = []
    snapshot_sha256.cache_clear()
    for archive in archives:
        try:
            config, problem = check_task(archive)
        except (BadZipFile, OSError, KeyError, TypeError, ValueError, RuntimeError,
                subprocess.SubprocessError) as exc:
            print(f"{archive.stem}  预检失败（{type(exc).__name__}）", flush=True)
            continue
        print(f"{archive.stem}  {problem or '就绪'}", flush=True)
        if not problem:
            ready.append(config)
    print(f"预检通过 {len(ready)}/{len(archives)} 道题", flush=True)
    if len(ready) != len(archives):
        return 1
    if args.action == "check":
        return 0

    failures = []
    for config in ready:
        result = subprocess.run([str(RUNNER / "start.sh"), "start", str(config)], cwd=RUNNER)
        if result.returncode:
            failures.append(config.name)
    if failures:
        print("运行失败 " + "、".join(failures), file=sys.stderr)
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
