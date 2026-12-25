"""Export audited benchmark runs to the memory leaderboard's data directory."""

import argparse
import json
import math
import re
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile


STAGE_COUNT = 7
SITE_ROOT = Path(__file__).resolve().parents[1]
RESULT_ROOT = SITE_ROOT.parent / "trajectory-runner/benchmark/results"
BATCH_CONFIGS = SITE_ROOT / "memory/batches"
DATA_ROOT = SITE_ROOT / "public/memory-data"
SCHEMA_VERSION = 1
DATA_ID = re.compile(r"[a-z0-9][a-z0-9_-]*")
BINDING_FIELDS = ("dataset_id", "freeze_hash", "approved_spec_hash", "windows", "feeds", "runtime")
CONTROL_FIELDS = (
    "provider", "model", "temperature", "max_tokens", "max_model_calls", "max_data_queries",
    "max_research_calls", "max_strategy_evaluations", "stage_hard_seconds", "docker_image",
    "context_mode", "evidence_driven", "interaction_protocol", "execution_backend", "user_agent",
)
READ_TOOLS = {
    "mcp_hindsight__recall",
    "mcp_mcp_memory__memory_search",
    "mcp_memos__search_memories",
    "mcp_graphiti__search_memory_facts",
    "mcp_memory__memory_search",
}
WRITE_TOOLS = {
    "mcp_hindsight__sync_retain",
    "mcp_mcp_memory__memory_store",
    "mcp_memos__add_memory",
    "mcp_graphiti__add_memory",
    "mcp_memory__memory_record",
}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def number(value):
    return value if type(value) in (int, float) and math.isfinite(value) else None


def stage_row(path, segment, metrics):
    stage = read_json(path / "stages" / f"{segment - 1:02}.json")
    require(stage["index"] == segment - 1 and stage["status"] == "delivered",
            f"{path.name}: stage {segment} was not delivered")
    tools = [
        call.get("name")
        for message in stage["messages"]
        for call in message.get("tool_calls") or []
    ]
    seconds = number(stage["completed"] - stage["started"])
    require(seconds is not None and seconds >= 0, f"{path.name}: invalid stage duration")
    cumulative_return = number(metrics["total_return"])
    require(metrics["scope"] == "cumulative_checkpoint_history"
            and metrics["formal_segment"] == segment and cumulative_return is not None,
            f"{path.name}: invalid account metrics in stage {segment}")
    return {
        "segment": segment,
        "return": cumulative_return,
        "drawdown": number(metrics.get("max_drawdown")),
        "reads": sum(tool in READ_TOOLS for tool in tools),
        "writes": sum(tool in WRITE_TOOLS for tool in tools),
        "calls": stage["calls"] + stage["user_agent"]["model_calls"],
        "seconds": round(seconds, 3),
    }


def run_row(path, task):
    state = read_json(path / "state.json")
    audit = read_json(path / "audit.json")
    summary = read_json(path / "summary.json")
    final = summary["final_continuous_account_metrics"]
    require(state["status"] == "completed" and audit["status"] == "passed"
            and summary["synthetic"] is False and final["synthetic"] is False
            and final["scope"] == "cumulative_checkpoint_history"
            and final["formal_segment"] == STAGE_COUNT,
            f"{path.name}: missing completed, audited continuous-account result")
    segments = summary["segments"]
    require([row["segment"] for row in segments] == list(range(1, STAGE_COUNT + 1)),
            f"{path.name}: invalid segment sequence")
    stages = [stage_row(path, row["segment"], row["metrics"]) for row in segments]
    require(number(final["total_return"]) == stages[-1]["return"],
            f"{path.name}: final and stage returns differ")
    return {
        "task": task,
        "runId": path.name,
        "audit": audit["status"],
        "return": final["total_return"],
        "drawdown": number(final.get("max_drawdown")),
        "sharpe": number(final.get("daily_sharpe")),
        "benchmarkReturn": number(final.get("benchmark_total_return")),
        "excessReturn": number(final.get("excess_return")),
        "equity": number(final.get("final_equity")),
        "stages": stages,
    }


def validate_ids(ids, source):
    require(bool(ids) and all(isinstance(value, str) and DATA_ID.fullmatch(value) for value in ids),
            f"{source}: expected nonempty IDs made of lowercase letters, numbers, hyphens or underscores")
    require(len(ids) == len(set(ids)), f"{source}: duplicate IDs")


def export_batch(root, batch):
    batch_id, model, archive_date = (batch[field] for field in ("id", "model", "date"))
    tasks = batch["tasks"]
    definitions = batch["groups"]
    validate_ids([batch_id], "batch")
    validate_ids(tasks, batch_id)
    group_ids = [group["id"] for group in definitions]
    validate_ids(group_ids, batch_id)
    require(len(group_ids) >= 2 and "no-memory" in group_ids,
            f"{batch_id}: expected a no-memory baseline and at least one memory condition")
    require(date.fromisoformat(archive_date).isoformat() == archive_date,
            f"{batch_id}: date must be YYYY-MM-DD")
    expected_bindings = {}
    expected_controls = None
    groups = []
    definitions = sorted(definitions, key=lambda group: group["id"] != "no-memory")
    for definition in definitions:
        group_id, label, suffix = (definition[field] for field in ("id", "label", "suffix"))
        runs = []
        for task in tasks:
            path = (root / batch["runPattern"].format(date=archive_date, task=task, suffix=suffix)).resolve()
            require(path.is_relative_to(root), f"{batch_id}: run path must stay within the results directory")
            binding = read_json(path / "private/episode/binding.private.json")
            signature = tuple(binding[key] for key in BINDING_FIELDS)
            require(signature == expected_bindings.setdefault(task, signature),
                    f"{path.name}: task data or account rules differ from the baseline")
            config = read_json(path / "lock.json")["config"]
            controls = {key: config[key] for key in CONTROL_FIELDS}
            require(controls["model"] == model, f"{path.name}: unexpected model")
            if expected_controls is None:
                expected_controls = controls
            require(controls == expected_controls, f"{path.name}: evaluation settings differ")
            run = run_row(path, task)
            if group_id == "no-memory":
                require(not any(stage["reads"] or stage["writes"] for stage in run["stages"]),
                        f"{path.name}: baseline contains memory calls")
            runs.append(run)
        groups.append({"id": group_id, "label": label, "runs": runs})
    manifest = {
        "schemaVersion": SCHEMA_VERSION,
        "id": batch_id,
        "model": model,
        "date": archive_date,
        "dataset": batch["dataset"],
        "tasks": tasks,
        "temperature": expected_controls["temperature"],
        "maxCalls": expected_controls["max_model_calls"],
        "groups": [{"id": group["id"], "label": group["label"]} for group in groups],
    }
    return manifest, groups


def write_json(path, value):
    contents = json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as stream:
        temporary_path = Path(stream.name)
        try:
            stream.write(contents)
            stream.close()
            temporary_path.chmod(0o644)
            temporary_path.replace(path)
        finally:
            temporary_path.unlink(missing_ok=True)


def rebuild_index(output):
    entries = []
    for path in output.glob("*/manifest.json"):
        manifest = read_json(path)
        require(manifest["schemaVersion"] == SCHEMA_VERSION and manifest["id"] == path.parent.name,
                f"{path}: batch ID or schema does not match")
        group_ids = [group["id"] for group in manifest["groups"]]
        validate_ids(group_ids, path)
        for group_id in group_ids:
            require((path.parent / group_id / "results.json").is_file(),
                    f"{path}: missing results for {group_id}")
        entries.append({key: manifest[key] for key in ("id", "model", "date", "dataset")})
    require(bool(entries), f"{output}: no batch directories found")
    entries.sort(key=lambda entry: (entry["date"], entry["id"]), reverse=True)
    write_json(output / "index.json", {"schemaVersion": SCHEMA_VERSION, "batches": entries})
    return len(entries)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, default=RESULT_ROOT)
    parser.add_argument("--output", type=Path, default=DATA_ROOT, help="leaderboard data directory")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--batch", type=Path, action="append", help="only import this config (repeatable)")
    mode.add_argument("--reindex", action="store_true", help="index already exported batch directories")
    args = parser.parse_args()

    if not args.reindex:
        try:
            configs = args.batch or sorted(BATCH_CONFIGS.glob("*.json"))
            batches = [read_json(path) for path in configs]
            validate_ids([batch["id"] for batch in batches], "batch configurations")
            exports = [export_batch(args.results.resolve(), batch) for batch in batches]
            for manifest, groups in exports:
                directory = args.output / manifest["id"]
                for group in groups:
                    write_json(directory / group["id"] / "results.json", group)
                write_json(directory / "manifest.json", manifest)
            print(f"Exported {sum(len(group['runs']) for _, groups in exports for group in groups)} runs")
        except (OSError, ValueError, KeyError) as error:
            parser.exit(1, f"Import failed: {error}\n")

    try:
        count = rebuild_index(args.output)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"Index update failed: {error}\n")
    print(f"Indexed {count} batches in {args.output}")


if __name__ == "__main__":
    main()
