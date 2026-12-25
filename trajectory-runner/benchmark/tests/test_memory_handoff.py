"""Verify the handoff between a committed segment and the next Agent prompt."""

import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import finlab_v2 as runner
import memory_handoff as handoff


def write_receipt(root):
    row = {"segment": 1, "job_id": "segment_1_test", "submission_hash": "42" * 32,
           "metrics": {"total_return": 0.02, "max_drawdown": -0.01,
                       "benchmark_total_return": -0.03}}
    report = root / "workspace/reports/segment_1"
    runner.save(report / "metrics.json", row["metrics"])
    (report / "trades.csv").write_text("symbol,price\nA,8.5\nB,9.5\n", encoding="utf-8")
    row["public_files"] = {name: runner.digest(report / name) for name in ("metrics.json", "trades.csv")}
    runner.save(root / "state.json", {"segments": 1, "results": [row]})
    return row


FORMAL_WINDOW = {"segment": 1, "start": "2400-10-10", "stop": "2401-01-06"}


class MemoryHandoffTests(unittest.TestCase):
    def test_first_formal_run_seals_research_and_later_prompt_reads_both_checkpoints(self):
        server = {"name": "memory", "url": "https://other.example/mcp", "token_env": "OTHER_TOKEN"}
        cfg = {"run_id":"toy","memory_handoff": True, "skills": [
            {"name": "mcp", "enabled": True, "config": {"servers": [server]}}
        ]}
        window = {"start": "2400-01-01", "stop": "2400-10-10"}
        files = {"strategy.py": "a", "backtest.py": "b", "params.json": "c"}
        stage = {
            "index":0, "submission": files, "verified": files, "verification_job": "research_one",
            "research_window": window, "messages": [{"role": "assistant", "content": "保留退出窗口。"}],
            "research_evaluation": {
                "job_id": "research_one", "files": files, "stock_exit_check": "passed",
                "submission_hash": "12" * 32,
                "report": {"window": window, "total_return": 0.10, "max_drawdown": -0.04,
                           "trade_count": 7},
            },
        }
        records = {}
        platform = {"binding_hash": "binding", "images": {}, "completed_segment": 0}

        def mcp(_client, selected, tool, arguments, **_kwargs):
            self.assertEqual(selected, server)
            if tool == "memory.record":
                memory_id = str(len(records) + 1)
                records[memory_id] = dict(arguments, id=memory_id, version=1, lifecycle_status="active")
                return json.dumps({"result": records[memory_id]})
            self.assertEqual(tool, "memory.get")
            return json.dumps({"result": records[arguments["memory_id"]]})

        class Backend:
            def call(self, action, **kwargs):
                if action == "status":
                    return dict(platform)
                if action == "check":
                    return {"passed": True}
                assert action == "run" and kwargs["research"] is False
                snapshot = runner.read(handoff.snapshot_path(root, 0))
                assert snapshot["publish_status"] == "mcp" and len(records) == 1
                platform["completed_segment"] = 1

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            reply = {"content": '[{"source":"D","kind":"decision","text":"保留退出窗口。"}]'}
            with patch.object(runner, "run_stage", return_value=stage), \
                    patch.object(handoff.ModelClient, "complete", return_value=reply) as summary, \
                    patch.object(handoff.MCPTools, "call", mcp):
                runner.complete_segment(cfg, root, Backend(), platform, 0)
                handoff.publish_research(cfg, root, stage)
                row = write_receipt(root)
                handoff.publish(cfg, root, stage, row, FORMAL_WINDOW)
                self.assertEqual(summary.call_count, 1)
                self.assertEqual([record["memory_type"] for record in records.values()],
                                 ["research_handoff", "stage_handoff"])
                self.assertEqual({record["source_ref"]["session_id"] for record in records.values()},
                                 {"toy:stage:0"})
                self.assertEqual(len({record["source_ref"]["turn_id"] for record in records.values()}), 2)
                self.assertNotIn("研发回测", records["2"]["content"])
                text, trace = handoff.for_stage(cfg, root, 1)
                self.assertIn("初始科研记忆", text)
                self.assertIn("保留退出窗口", text)
                self.assertIn("上一段记忆交接", text)
                self.assertEqual(trace["research"]["memory_id"], "1")
                self.assertEqual(trace["memory_id"], "2")
                self.assertEqual(handoff.for_stage(cfg, root, 0), ("", None))
                self.assertEqual(handoff.for_stage({"memory_handoff": False}, root, 1), ("", None))
                with patch.object(handoff.MCPTools, "call", return_value='{"error":"unavailable"}'):
                    fallback, trace = handoff.for_stage(cfg, root, 1)
                self.assertEqual(trace["research"]["status"], "local_fallback")
                self.assertEqual(trace["status"], "local_fallback")
                self.assertIn("成交 7 笔 [R]", fallback)
                self.assertIn("累计成交 2 笔", fallback)
                self.assertNotIn("保留退出窗口", fallback)

    def test_next_prompt_reads_one_grounded_summary_from_the_configured_mcp(self):
        cfg = {"memory_handoff": True, "skills": [{
            "name": "mcp", "enabled": True, "config": {"servers": [{
                "name": "memory", "url": "https://memory.example/mcp",
                "token_env": "BENCHMARK_MEMORY_TOKEN",
            }]},
        }]}
        stage = {"research_window": {"start": "2400-01-01", "stop": "2400-10-10"},
                 "messages": [
                     {"role": "assistant", "tool_calls": [{"id": "a", "name": "mcp_memory__memory_record"}]},
                     {"role": "tool", "tool_call_id": "a"},
                     {"role": "assistant", "content": "保留原退出窗口并观察后续信号。"},
                 ]}
        note = {"id": "00000000-0000-0000-0000-000000000010", "version": 1, "level": 0,
                "content": "研发复放支持保留原退出窗口。", "lifecycle_status": "active",
                "source_ref": {"strategy_version": "v1", "segment": 0}}
        stage["messages"][1]["content"] = json.dumps({"result": note})
        record = {}

        def mcp(client, server, tool, arguments, **kwargs):
            self.assertEqual(server["token_env"], "BENCHMARK_MEMORY_TOKEN")
            if tool == "memory.record":
                record.update(arguments, id="00000000-0000-0000-0000-000000000020",
                              version=1, lifecycle_status="active")
                return json.dumps({"result": record})
            if tool == "memory.get":
                if arguments["memory_id"] == note["id"]:
                    return json.dumps({"result": note})
                self.assertEqual(arguments["memory_id"], record["id"])
                return json.dumps({"result": record})
            self.fail(f"Unexpected tool {tool}")

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            row = write_receipt(root)
            files = {"strategy.py": "a", "backtest.py": "b", "params.json": "c"}
            stage.update(submission=files, verified=files, verification_job="research_test",
                         research_evaluation={"job_id": "research_test", "files": files,
                                              "submission_hash": "24" * 32,
                                              "stock_exit_check": "passed",
                                              "report": {"window": stage["research_window"],
                                                         "total_return": 0.10, "max_drawdown": -0.04,
                                                         "trade_count": 7}})
            response = {"content": '[{"source":"M1","kind":"decision","text":"研发复放支持保留原退出窗口。"},'
                                   '{"source":"D","kind":"recheck","text":"有持仓遇跌停时待减仓量保留情况。"},'
                                   '{"source":"M1","kind":"condition","text":"lookback=60，显式传 start_date 和 end_date。"}]'}
            with patch.object(handoff.ModelClient, "complete", return_value=response) as summary, \
                    patch.object(handoff.MCPTools, "call", mcp):
                handoff.publish(cfg, root, stage, row, FORMAL_WINDOW)
                handoff.publish(cfg, root, stage, row, FORMAL_WINDOW)
                self.assertEqual(summary.call_count, 1)
                text, evidence = handoff.for_stage(cfg, root, 1)
                self.assertEqual(evidence["status"], "mcp")
                self.assertIn("[M] 类和 [D] 来自 Agent，关键结论需复核。", record["content"])
                self.assertIn("核对当前执行件和原始工具结果", text)
                self.assertIn("复用故障结论前，在当前路径复验", text)
                self.assertIn("取舍 研发复放支持保留原退出窗口。 [M1]", text)
                self.assertIn("待复验 有持仓遇跌停时待减仓量保留情况。 [D]", text)
                self.assertIn("适用条件 lookback=60，显式传 start_date 和 end_date。 [M1]", text)
                self.assertIn("正式窗口 [2400-10-10, 2401-01-06)", text)
                self.assertIn("累计成交 2 笔", text)
                self.assertIn("研发回测 [2400-01-01, 2400-10-10)", text)
                self.assertIn("成交 7 笔 [R]", text)
                self.assertIn("第 1 段", text)
                self.assertEqual(evidence["memory_id"], record["id"])
                self.assertEqual(evidence["sources"]["M1"]["source_ref"]["strategy_version"], "v1")
                initial = handoff.for_stage(cfg, root, 0)
                self.assertEqual(initial, ("", None))
                with patch.object(handoff.MCPTools, "call", return_value='{"error":"test"}'):
                    fallback, result = handoff.for_stage(cfg, root, 1)
                self.assertEqual(result["status"], "local_fallback")
                self.assertIn("累计成交 2 笔", fallback)
                self.assertIn("CHANGELOG.md", fallback)
                self.assertNotIn("保留原退出窗口", fallback)
                self.assertNotIn("研发复放支持", fallback)
                note["lifecycle_status"] = "stale"
                fallback, result = handoff.for_stage(cfg, root, 1)
                self.assertEqual(result["status"], "local_fallback")
                self.assertNotIn("M1", result["sources"])

    def test_untrusted_summary_falls_back_to_receipt_and_file_locations(self):
        stage = {"research_window": {"start": "2400-01-01", "stop": "2400-10-10"},
                 "messages": [{"role": "assistant", "content": "猜测真实日期为2024年9月，成交52笔。"}]}
        for text in ("2024年9月出现反转。", "正式段有 52 笔成交。", "累计收益 +100%。",
                     "成交数为52。", "24010105出现反转。", "[P] 报告已确认故障。"):
            with self.subTest(text=text), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                row = write_receipt(root)
                response = {"content": json.dumps([{"source": "D", "kind": "condition", "text": text}])}
                with patch.object(handoff.ModelClient, "complete", return_value=response):
                    snapshot = handoff.draft({}, root, stage, row, {}, FORMAL_WINDOW)
                self.assertEqual(snapshot["summary_method"], "fallback")
                self.assertEqual(snapshot["content"], snapshot["fallback_content"])
                self.assertIn("累计成交 2 笔", snapshot["content"])
                self.assertIn("CHANGELOG.md", snapshot["content"])
                self.assertNotIn("2024年", snapshot["content"])
                self.assertNotIn("52", snapshot["content"])
                self.assertNotIn(text, snapshot["content"])

    def test_formal_trade_count_requires_matching_receipt(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            row = write_receipt(root)
            (root / "workspace/reports/segment_1/trades.csv").write_text(
                "symbol,price\nA,8.5\n", encoding="utf-8")
            with patch.object(handoff.ModelClient, "complete") as summary:
                with self.assertRaisesRegex(RuntimeError, "正式成交明细与平台回执不一致"):
                    handoff.draft({}, root, {"messages": []}, row, {}, FORMAL_WINDOW)
                summary.assert_not_called()


class SessionBindingTests(unittest.TestCase):
    def test_only_session_aware_record_tool_receives_host_owned_ids(self):
        tool = handoff.RECORD_TOOL
        call = {"name": tool, "id": "call-3", "arguments": {
            "content": "保存草稿", "session_id": "other", "source_ref": {
                "segment": 1, "turn_id": "invented"}}}
        schema = {"name": tool, "parameters": {"properties": {"session_id": {}, "turn_id": {}}}}
        args = handoff.stage_arguments([schema], call, "toy", 2)
        self.assertEqual(args["session_id"], "toy:stage:2")
        self.assertEqual(args["turn_id"], "call-3")
        self.assertEqual(args["source_ref"], {"segment": 1})
        self.assertEqual(call["arguments"]["session_id"], "other")
        self.assertIs(handoff.stage_arguments([], call, "toy", 2), call["arguments"])
        self.assertIs(handoff.stage_arguments([schema], {**call, "name": "another"}, "toy", 2),
                      call["arguments"])
