"""验证专项 Skill 在 v2 阶段中仍通过受控核心工具记录额度与轨迹。"""
from __future__ import annotations

import json
import pathlib
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import Mock, patch


HERE = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parents[1] / "scripts"))
import finlab_v2 as runner
import openai_profile
from finlab_v2_exit_probe import exercise_exit
from finlab_v2_worker import formal_pnl


RESEARCH_WINDOW = {"start": "2399-01-01", "stop": "2400-01-01"}
RESEARCH_SUMMARY = {
    "window": RESEARCH_WINDOW, "total_return": 0.02, "max_drawdown": -0.01, "trade_count": 2,
    "fills_by_side": {"buy": 2, "sell": 0},
}


def write_non_stock_profile(workspace):
    runner.save(workspace / "runtime_profile.json", {"frequency": "daily", "instruments": [{"asset_type": "FUND"}]})


class FinLabV2SpecialistSkillTests(unittest.TestCase):
    def test_formal_pnl_reconciles_partial_fifo_sales_across_segments(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            trades = ("symbol,side,quantity,price,commission,timestamp\n"
                      "A,buy,4,10,1,2400-01-04T16:00:00+08:00\nA,buy,2,15,1,2400-01-05T16:00:00+08:00\n")
            state = {"completed_segment": 2, "commits": []}
            windows = [{"start": "2399-12-01", "stop": "2400-01-01"},
                       {"start": "2400-01-01", "stop": "2400-02-01"},
                       {"start": "2400-02-01", "stop": "2400-03-01"}]
            for segment, cash, equity, quantity, benchmark in ((1, 928, 1000, 6, 0),
                                                                 (2, 996, 1022, 2, 0.01)):
                job_id = f"segment_{segment}_test"
                job = root / "jobs" / job_id
                artifacts = job / "artifacts"
                runner.save(artifacts / "account.private.json",
                            {"cash": cash, "equity": equity, "positions": {"A": quantity}})
                runner.save(artifacts / "public/metrics.json",
                            {"final_equity": equity, "benchmark_total_return": benchmark})
                runner.save(artifacts / "public/run_manifest.json", {"window": windows[segment]})
                equity_csv = "timestamp,equity\n2400-01-30T16:00:00+08:00,1000\n"
                if segment == 2:
                    equity_csv += "2400-02-04T16:00:00+08:00,1011\n2400-02-28T16:00:00+08:00,1022\n"
                    trades += "A,buy,1,12,1,2400-02-04T16:00:00+08:00\nA,sell,5,14,1,2400-02-05T16:00:00+08:00\n"
                (artifacts / "public/equity.csv").write_text(equity_csv, encoding="utf-8")
                (artifacts / "public/trades.csv").write_text(trades, encoding="utf-8")
                commit = {"job_id": job_id, "segment": segment, "submission_hash": str(segment),
                          "hashes": {p.relative_to(artifacts).as_posix(): runner.digest(p)
                                     for p in artifacts.rglob("*") if p.is_file()}}
                runner.save(job / "receipt.private.json", {**commit, "research": False})
                state["commits"].append(commit)
            finlab = types.ModuleType("finlab")
            binding = {"windows": windows, "runtime": {"initial_cash": 1000, "frequency": "daily",
                                   "corporate_actions": [
                                       {"symbol": "A", "type": "dividend", "date": "2400-02-05", "value": 2},
                                       {"symbol": "A", "type": "dividend", "date": "2400-03-01", "value": 10},
                                   ],
                                   "instruments": [{"asset_type": "STOCK", "multiplier": 1}]}}
            view = types.SimpleNamespace(mapping=types.SimpleNamespace(shift=lambda value, _: value))
            finlab.runtime = types.SimpleNamespace(load_episode=lambda _: (root, binding, state, view))
            common = types.SimpleNamespace(read=runner.read, file_hash=runner.digest, LabError=RuntimeError)
            backend = Mock()
            backend.call.side_effect = lambda action, *, segment: formal_pnl(root, segment)
            stage = {"index": 2, "research_calls": 0, "data_queries": 0, "evaluations": 0}
            tools = runner.Tools(backend, root, {"evidence_driven": True}, stage, Mock())
            registry = runner.SkillRegistry([{"name": "strategy_evaluation", "enabled": True, "config": {}}])
            registry.discover({tool["name"] for tool in runner.TOOLS})
            registry.bind_core(tools.execute, {tool["name"] for tool in runner.CORE_TOOLS})
            with patch.dict(sys.modules, {"finlab": finlab, "finlab.common": common}):
                output = json.loads(registry.execute("strategy_attribute_pnl", {}))
                backend.call.assert_called_once_with("formal_pnl", segment=2)
                result = output["result"]
                self.assertTrue(result["reconciliation"]["passed"])
                pnl = result["segment_result"]
                self.assertEqual((pnl["gross_realized_pnl"], pnl["unrealized_pnl_change"],
                                  pnl["cash_dividend_income"], pnl["execution_cost"], pnl["net_pnl"], pnl["fills"]),
                                 (15, -3, 12, 2, 22, 2))
                self.assertEqual(result["cumulative"]["execution_cost"], 4)
                self.assertAlmostEqual(pnl["benchmark_return"], 0.01)
                self.assertEqual(output["budget"]["research_calls"], 0)
                self.assertIn("error", json.loads(registry.execute("strategy_attribute_pnl", {"segment": 1})))
                (artifacts / "public/trades.csv").write_text("tampered", encoding="utf-8")
                failure = json.loads(registry.execute("strategy_attribute_pnl", {}))
                self.assertEqual(failure["error"], "ARTIFACT_CHANGED")

    def test_decision_guidance_matches_the_stage_and_visible_feedback(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            report = root / "workspace" / "reports" / "segment_1" / "metrics.json"
            report.parent.mkdir(parents=True)
            report.write_text('{"total_return": 0.125}', encoding="utf-8")
            (root / "workspace" / "TASK.md").write_text("公开任务", encoding="utf-8")
            backend = types.SimpleNamespace(call=lambda _: {
                f"research_visible_{key}": day for key, day in RESEARCH_WINDOW.items()
            })

            initial = runner.public_prompt(root, 0, backend)
            review = runner.public_prompt(root, 1, backend)

            self.assertIn("首版研发规则", initial)
            self.assertNotIn("total_return", initial)
            self.assertNotIn("复盘决策规则", initial)
            self.assertIn("复盘决策规则", review)
            self.assertIn("默认保留当前策略", review)
            self.assertIn('"total_return": 0.125', review)
            self.assertNotIn("首版研发规则", review)

    def test_specialist_calls_use_existing_tool_budgets_and_stage_audit_messages(self):
        class Backend:
            def __init__(self, cfg, root):
                self.root = root

            def call(self, action, **kwargs):
                replies = {
                    "status": {"research_visible_start": "2399-01-01", "research_visible_stop": "2400-01-01"},
                    "query": {"rows": []},
                    "check": {"passed": True, "errors": [], "submission_hash": "submission"},
                    "run": {"job_id": "test"},
                    "research_summary": RESEARCH_SUMMARY,
                }
                return replies[action]

        class User:
            settings = {"timeout_seconds": 1}

            def __init__(self, *args):
                pass

            def begin(self, event_id, ctx, message_index, **kwargs):
                event = {"context": ctx}
                self.state["events"].append(event)
                return event

            def finish(self, record):
                return {"role": "user", "content": "请继续。"}

        with tempfile.TemporaryDirectory(dir=HERE) as tmp:
            root = pathlib.Path(tmp)
            workspace = root / "workspace"
            workspace.mkdir()
            for name in runner.SUBMISSION:
                (workspace / name).write_text("initial", encoding="utf-8")
            (workspace / "TASK.md").write_text("test task", encoding="utf-8")
            write_non_stock_profile(workspace)
            cfg = runner.read(HERE / "finlab.v2.demo.example.json")
            cfg.update(max_model_calls=4, skills=[
                {"name": "data_access", "enabled": True, "config": {}},
                {"name": "backtesting", "enabled": True, "config": {}},
                {"name": "strategy_evaluation", "enabled": True, "config": {}},
                {"name": "news_sentiment", "enabled": True, "config": {}},
            ])
            calls = [
                {"id": "data", "name": "data_query_market", "arguments": {"api": "daily"}},
                {"id": "backtest", "name": "backtest_run_local", "arguments": {"code": "print(1)"}},
                {"id": "evaluate", "name": "strategy_evaluate", "arguments": {"code": "print(2)"}},
                {"id": "news", "name": "news_query_text", "arguments": {"api": "news"}},
                {"id": "score", "name": "news_score_sentiment", "arguments": {"code": "print(3)"}},
                {"id": "log", "name": "append_changelog", "arguments": {"content": "decision"}},
                {"id": "check", "name": "run_backtest", "arguments": {}},
            ]
            replies = iter([
                {"content": "", "tool_calls": calls},
                {"content": "完成", "tool_calls": []},
                {"content": "完成", "tool_calls": []},
            ])
            offered = []

            class Model:
                def __init__(self, cfg):
                    pass

                def complete(self, messages, tools):
                    offered.append(tools)
                    return next(replies)

            with patch.object(runner, "Backend", Backend), patch.object(runner, "UserAgent", User), \
                 patch.object(runner, "ModelClient", Model), \
                 patch("finlab_v2_adapter.sandbox_research", return_value=types.SimpleNamespace(
                     returncode=0, stdout="ok", stderr="")):
                stage = runner.run_stage(cfg, root, 0)

            self.assertEqual(stage["status"], "delivered")
            self.assertEqual((stage["data_queries"], stage["research_calls"], stage["evaluations"]), (2, 3, 1))
            self.assertEqual(len(offered[0]), len(runner.TOOLS) + 6)
            self.assertIn("strategy_attribute_pnl", {tool["name"] for tool in offered[0]})
            names = {message.get("tool_call_id") for message in stage["messages"] if message["role"] == "tool"}
            self.assertTrue({"data", "backtest", "evaluate", "news", "score"} <= names)
            self.assertIn("数据调用管理 Skill", stage["messages"][0]["content"])
            self.assertIn("新闻情绪评估 Skill", stage["messages"][0]["content"])
            self.assertEqual(json.loads(next(message["content"] for message in stage["messages"]
                                              if message.get("tool_call_id") == "data"))["budget"]["data_queries"], 1)

    def test_formal_failure_returns_to_agent_and_keeps_previous_delivery(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            workspace = root / "workspace"
            workspace.mkdir()
            for name in runner.SUBMISSION:
                (workspace / name).write_text("initial", encoding="utf-8")
            (workspace / "TASK.md").write_text("test task", encoding="utf-8")
            write_non_stock_profile(workspace)
            cfg = runner.read(HERE / "finlab.v2.demo.example.json")
            cfg.update(evidence_driven=False, skills=[])
            validated = []
            submitted = []
            requests = []
            platform = {"binding_hash": "binding", "images": {}, "completed_segment": 0,
                        "research_visible_start": "2399-01-01", "research_visible_stop": "2400-01-01"}

            class Backend:
                def call(self, action, **kwargs):
                    if action == "status":
                        return dict(platform)
                    if action == "check":
                        return {"passed": True, "submission_hash": "submission"}
                    if action == "research_summary":
                        return RESEARCH_SUMMARY
                    if action == "run" and kwargs["research"]:
                        validated.append(kwargs["submission"])
                        return {"job_id": "research"}
                    assert action == "run"
                    submitted.append(pathlib.Path(kwargs["submission"]).name)
                    if len(submitted) == 1:
                        raise runner.BackendError("BACKTEST_FAILED", "ORDER_NOT_ACTIVE")
                    platform["completed_segment"] = 1
                    return {"job_id": "formal"}

                root = workspace.parent

            class Model:
                def __init__(self, cfg):
                    pass

                def complete(self, messages, tools):
                    requests.append(messages[-1]["content"])
                    attempt = len(requests)
                    if attempt in {2, 4}:
                        return {"content": "交付", "tool_calls": []}
                    calls = [
                        {"id": f"code_{attempt}", "name": "write_file",
                         "arguments": {"path": "strategy.py", "content": f"strategy version {attempt}"}},
                        {"id": f"log_{attempt}", "name": "append_changelog",
                         "arguments": {"content": f"decision {attempt}"}},
                        {"id": f"check_{attempt}", "name": "run_backtest", "arguments": {}},
                    ]
                    return {"content": "", "tool_calls": calls}

            backend = Backend()
            with patch.object(runner, "Backend", return_value=backend), \
                 patch.object(runner, "ModelClient", Model), patch.object(runner.time, "sleep") as sleep:
                stage, _, current = runner.complete_segment(cfg, root, backend, platform, 0)

            self.assertEqual(current["completed_segment"], 1)
            self.assertEqual(submitted, ["00", "00-retry-1"])
            self.assertEqual(len(validated), 2)
            self.assertIn("ORDER_NOT_ACTIVE", requests[2])
            self.assertNotIn("2400-", requests[2])
            self.assertAlmostEqual(sleep.call_args.args[0], 2, delta=0.25)
            self.assertEqual(stage["formal_retries"][0]["submission"],
                             runner.fingerprint(root / "deliveries/00", runner.SUBMISSION))
            self.assertEqual(stage["submission"], runner.fingerprint(root / "deliveries/00-retry-1", runner.SUBMISSION))

    def test_trusted_baseline_candidate_and_restoration(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            workspace = root / "workspace"
            workspace.mkdir()
            for name in runner.SUBMISSION:
                (workspace / name).write_text("initial", encoding="utf-8")
            backend = types.SimpleNamespace(root=root, call=Mock(side_effect=[
                {"passed": True, "submission_hash": "first"}, {"job_id": "research_first"},
                RESEARCH_SUMMARY,
                {"passed": True, "submission_hash": "second"},
                {"passed": True, "submission_hash": "third"}, {"job_id": "research_third"},
                {**RESEARCH_SUMMARY, "total_return": 0.03},
            ]))
            cfg = runner.read(HERE / "finlab.v2.demo.example.json")
            stage = dict(calls=0, research_calls=0, data_queries=0, evaluations=0, research_window=RESEARCH_WINDOW)
            tools = runner.Tools(backend, workspace, cfg, stage, lambda: None)
            with patch.object(tools, "check_stock_exit", side_effect=["passed", "oversell", "passed"]):
                def run(name, **args):
                    return json.loads(tools.execute(name, args))

                validated = run("run_backtest", baseline=True)
                self.assertIn("execution_note", validated["result"])
                self.assertEqual(validated["result"]["baseline"], RESEARCH_SUMMARY)
                self.assertTrue(validated["budget"]["execution_verified"])
                run("run_backtest")
                self.assertEqual(backend.call.call_count, 3)
                run("write_file", path="strategy.py", content="updated")
                self.assertFalse(tools.status()["execution_verified"])
                invalid = run("run_backtest")
                self.assertEqual(invalid["result"]["stock_exit_check"], "oversell")
                self.assertFalse(invalid["budget"]["execution_verified"])
                self.assertTrue(run("restore_verified_strategy")["budget"]["execution_verified"])
                self.assertEqual((workspace / "strategy.py").read_text(), "initial")
                self.assertEqual((workspace / "RESEARCH.md").read_text(), "initial")
                run("write_file", path="params.json", content="new candidate")
                result = run("run_backtest")["result"]
                self.assertEqual(result["research"]["total_return"], 0.03)
                self.assertEqual(result["baseline"], RESEARCH_SUMMARY)

    def test_stock_exit_probe_requires_an_exit_and_respects_sellable_quantity(self):
        symbol = "000001.SZ"

        class Context:
            def __init__(self, event, params, memory):
                self.__dict__.update(event, params=params, memory=memory, orders=[])

        class Strategy:
            def initialize(self, ctx):
                pass

            def on_trade(self, ctx, event):
                if event["side"] == "OrderSide.Buy" and ctx.params["mode"] != "ignores_enum":
                    ctx.memory["confirmed"] = event["quantity"]

            def on_bars(self, ctx):
                if (not ctx.memory.get("confirmed") or ctx.bars[symbol]["close"] >= 18
                        or ctx.params["mode"] == "disabled"):
                    return
                field = "positions" if ctx.params["mode"] == "total" else "available_positions"
                quantity = ctx.portfolio[field][symbol]
                if quantity:
                    ctx.orders.append({"side": "sell", "symbol": symbol, "quantity": quantity})

        for mode, expected in (("disabled", "no_exit"), ("total", "oversell"),
                               ("sellable", "passed"), ("ignores_enum", "no_exit")):
            with self.subTest(mode=mode):
                self.assertEqual(exercise_exit(Strategy, Context, {"mode": mode}, symbol, 100), expected)

    def test_stock_exit_probe_loads_sdk_with_callback_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            workspace = pathlib.Path(tmp)
            (workspace / "sdk_reference.txt").write_text(
                "from .common import callback_failure\n"
                "class Context:\n"
                "    def __init__(self, event, params, memory):\n"
                "        self.__dict__.update(event, params=params, memory=memory, orders=[])\n",
                encoding="utf-8",
            )
            (workspace / "strategy.py").write_text(
                "class Strategy:\n"
                "    def initialize(self, ctx): pass\n"
                "    def on_trade(self, ctx, event): pass\n"
                "    def on_bars(self, ctx):\n"
                "        qty = ctx.portfolio['available_positions']['000001.SZ']\n"
                "        if qty and ctx.bars['000001.SZ']['close'] < 18:\n"
                "            ctx.orders.append(dict(symbol='000001.SZ', side='sell', quantity=qty))\n",
                encoding="utf-8",
            )
            runner.save(workspace / "params.json", {})
            runner.save(workspace / "exit_instrument.json", {"symbol": "000001.SZ", "lot_size": 100})
            probe = HERE.parent / "project/demo_runner/finlab_v2_exit_probe.py"
            result = subprocess.run([sys.executable, "-B", str(probe)], cwd=workspace,
                                    capture_output=True, text=True, timeout=20, check=True)
            self.assertEqual(result.stdout.strip(), "passed")

    def test_test_memory_reset_is_scoped_to_fresh_start(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch.dict(openai_profile.os.environ, {"FINLAB_ISOLATED_MEMORY_TOKEN": "sample-token"}), \
             patch.object(openai_profile.subprocess, "run", return_value=types.SimpleNamespace(stdout="3\n")) as reset:
            root = pathlib.Path(tmp)
            openai_profile.initialize_scoped_memory(root, "sample-token")
            marker = root / "private/memory-start.json"
            self.assertEqual(runner.read(marker), {"deleted": 3})
            self.assertEqual(reset.call_args.kwargs["input"], "sample-token")
            self.assertNotIn("FINLAB_ISOLATED_MEMORY_TOKEN", reset.call_args.kwargs["env"])
            openai_profile.initialize_scoped_memory(root, "sample-token")
            marker.unlink()
            (root / "stages").mkdir()
            openai_profile.initialize_scoped_memory(root, "sample-token")
            reset.assert_called_once()


if __name__ == "__main__":
    unittest.main()
