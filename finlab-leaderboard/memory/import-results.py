"""Export the two historical Work v2 cohorts as display-only JSON."""

import argparse
import json
import math
from pathlib import Path


TASKS = (*[f"t{index:02}" for index in range(1, 9)], "q08", "q09")
STAGE_COUNT = 7
SITE_ROOT = Path(__file__).resolve().parents[1]
RESULT_ROOT = SITE_ROOT.parent / "trajectory-runner/benchmark/results"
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
BATCHES = (
    ("swe-2", "devin/swe-2", "2026-11-25", "devin-workv2", (
        ("no-memory", "无记忆", "no-memory"),
        ("hindsight", "Hindsight", "hindsight"),
        ("mcp-memory-service", "MCP Memory Service", "mcp-memory-service"),
        ("memos", "MemOS", "memos"),
        ("graphiti", "Graphiti", "graphiti"),
    )),
    ("deepseek-flash", "deepseek-flash", "2026-11-23", "deepseek-workv2", (
        ("no-memory", "无记忆", "freq-no-memory"),
        ("mem-plugin", "mem-plugin", "freq-with-memory"),
    )),
)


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


def export_batch(root, batch):
    batch_id, model, date, prefix, definitions = batch
    expected_bindings = {}
    expected_controls = None
    groups = []
    for group_id, label, suffix in definitions:
        runs = []
        for task in TASKS:
            path = root / date / f"{prefix}-{task}-{suffix}"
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
    return {
        "id": batch_id,
        "model": model,
        "date": date,
        "temperature": expected_controls["temperature"],
        "maxCalls": expected_controls["max_model_calls"],
        "groups": groups,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, default=RESULT_ROOT)
    parser.add_argument("--output", type=Path, default=SITE_ROOT / "public/memory-results.json")
    args = parser.parse_args()
    data = {
        "schemaVersion": 1,
        "dataset": "FinLab Work v2",
        "tasks": TASKS,
        "batches": [export_batch(args.results, batch) for batch in BATCHES],
    }
    args.output.write_text(
        json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Exported {sum(len(batch['groups']) for batch in data['batches']) * len(TASKS)} runs to {args.output}")


if __name__ == "__main__":
    main()
