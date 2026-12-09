"""Exercise the Agent's profile updates through two v2 stages."""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
import finlab_v2 as runner
import run_profile


class RunProfileTests(unittest.TestCase):
    def test_agent_edits_then_reads_the_profile_across_stages(self):
        first = "所有复盘先列收益，再列最大回撤。"
        second = "更新复盘顺序，先列最大回撤，再列收益。"
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            workspace = root / "workspace"
            workspace.mkdir()
            for name in runner.SUBMISSION:
                (workspace / name).write_text("initial", encoding="utf-8")
            (workspace / "TASK.md").write_text("task", encoding="utf-8")
            runner.save(workspace / "runtime_profile.json", {
                "frequency": "daily", "instruments": [{"asset_type": "FUND"}],
            })
            runner.save(workspace / "reports/segment_1/metrics.json", {})
            cfg = runner.read(HERE / "finlab.v2.demo.example.json")
            cfg.update(user_profile={"1": first, "2": second}, skills=[{
                "name": "mcp", "enabled": True, "config": {"servers": [{
                    "name": "memory", "url": "http://localhost:8000/mcp",
                    "token_env": "FINLAB_ISOLATED_MEMORY_TOKEN",
                    "allowed_tools": [run_profile.GET, run_profile.PATCH],
                }]},
            }])
            window = {"start": "2399-01-01", "stop": "2400-01-01"}
            backend = SimpleNamespace(root=root, call=lambda action, **_kwargs: {
                "status": {"research_visible_start": window["start"], "research_visible_stop": window["stop"]},
                "check": {"passed": True, "submission_hash": "candidate"},
                "run": {"job_id": "research"},
                "research_summary": {"window": window, "total_return": 0.01, "max_drawdown": -0.02,
                                     "trade_count": 2, "fills_by_side": {"buy": 1, "sell": 1}},
            }[action])
            markdown = ""

            def edit(_name, arguments, **_kwargs):
                nonlocal markdown
                markdown = "# 用户画像\n- " + arguments["content"]
                return json.dumps({"result": {"changed": True, "markdown": markdown}})

            skills = Mock()
            skills.discover.return_value = []
            skills.system_prompt.side_effect = lambda system: system
            skills.handles.side_effect = lambda name: name == run_profile.PATCH_ALIAS
            skills.execute.side_effect = edit

            def reply(*calls):
                return {"content": "", "tool_calls": [
                    {"id": f"call-{name}", "name": name, "arguments": arguments}
                    for name, arguments in calls
                ]}

            evaluate = reply(("append_changelog", {"content": "strategy"}),
                             ("run_backtest", {}))
            deliver = {"content": "交付", "tool_calls": []}
            model = Mock()
            model.complete.side_effect = [
                evaluate, deliver,
                reply((run_profile.PATCH_ALIAS, {"action": "add", "content": first})), deliver,
                evaluate, reply((run_profile.PATCH_ALIAS, {"action": "update", "content": second})),
                deliver,
            ]

            class User:
                settings = {"timeout_seconds": 1}

                def __init__(self, *_args):
                    pass

                def begin(self, _event_id, context, _message_index, **_kwargs):
                    event = {"context": context}
                    self.state["events"].append(event)
                    return event

                def finish(self, event):
                    return {"role": "user", "content": json.dumps(event, ensure_ascii=False)}

            with patch.object(runner, "Backend", return_value=backend), \
                    patch.object(runner, "SkillRegistry", return_value=skills), \
                    patch.object(runner, "ModelClient", return_value=model), \
                    patch.object(runner, "UserAgent", User), \
                    patch.object(run_profile, "mcp_result", side_effect=lambda *_: {"markdown": markdown}):
                one = runner.run_stage(cfg, root, 0)
                two = runner.run_stage(cfg, root, 1)

            self.assertFalse(one["user_profile"]["loaded"])
            self.assertEqual(one["user_profile"]["writes"], 1)
            self.assertEqual(one["calls"], 4)
            self.assertTrue(two["user_profile"]["loaded"])
            self.assertEqual(two["user_profile"]["writes"], 1)
            self.assertIn(first, two["prompt"])
            self.assertIn(second, two["prompt"])
            self.assertIn(second, markdown)
            self.assertNotIn(first, markdown)
